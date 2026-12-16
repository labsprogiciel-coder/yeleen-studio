import { emitMeta, markRegistration, metaConfig, metaConsent, normEmail, registrationEvent, sha256 } from './meta.js'

/**
 * Webhook de Clerk (POST /webhooks/clerk), signé par Svix : seul `user.created` sert, pour signaler l'inscription à Meta
 * (`CompleteRegistration`, voir meta.js) même quand le lien de connexion s'ouvre dans un autre navigateur ou dans l'application de
 * messagerie, où l'accord du bandeau n'a pas été donné.
 *
 * L'accord vient du navigateur où l'e-mail a été saisi : le site range `meta: { consent: true, fbp?, fbc?, url, ua }` dans les
 * `unsafeMetadata` de la tentative d'inscription (apps/web/src/lib/metaPixel.js, signupMetadata), que Clerk recopie sur le compte
 * créé. Sans `consent: true`, rien ne part (le site y met `consent: false` si la personne refuse avant d'ouvrir le lien). L'événement
 * porte l'identifiant du compte haché, comme celui du pixel du site et celui de
 * POST /me/registration : Meta n'en compte qu'un, et `meta_events` empêche le serveur de l'envoyer deux fois.
 * Ce qui part : l'identifiant du compte et l'e-mail principal hachés (SHA-256), le navigateur et les cookies `_fbp` / `_fbc` rangés par
 * le site, l'adresse de la page sans paramètres. Pas d'adresse IP : Clerk ne la donne pas.
 * Avec CLERK_SECRET_KEY (facultatif), `meta` est ensuite retiré des `unsafeMetadata` du compte (API de Clerk) : rien n'y reste.
 *
 * Réglages : CLERK_WEBHOOK_SECRET (secret, `whsec_…`, donné par Clerk à la création du point d'arrivée, événement `user.created`).
 * Sans lui, 503 et rien n'est fait.
 */

const TOLERANCE = 300 // secondes : un message plus ancien (ou daté du futur) est refusé, contre le rejeu
const CLERK_API = 'https://api.clerk.com/v1'
const enc = new TextEncoder()

const b64decode = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
const b64encode = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)))

/** Comparaison en temps constant de deux chaînes de même longueur. */
function safeEqual(a, b) {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

/** Clé HMAC d'un secret Svix (`whsec_<base64>`), ou null s'il n'en a pas la forme. */
async function svixKey(secret) {
  const m = /^whsec_([A-Za-z0-9+/=]{16,})$/.exec(String(secret ?? '').trim())
  if (!m) return null
  let raw
  try { raw = b64decode(m[1]) } catch { return null }
  return crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
}

/** Signature Svix (`v1,<base64>`) d'un corps : `<id>.<horodatage>.<corps>` signé par HMAC-SHA256. */
export async function svixSign(secret, id, timestamp, body) {
  const key = await svixKey(secret)
  if (!key) throw new Error('secret Svix invalide')
  return `v1,${b64encode(await crypto.subtle.sign('HMAC', key, enc.encode(`${id}.${timestamp}.${body}`)))}`
}

/**
 * Vérifie un message Svix : en-têtes `svix-id`, `svix-timestamp` (secondes) et `svix-signature` (une ou plusieurs `v1,<base64>`
 * séparées par des espaces, une seule doit correspondre). Faux si un en-tête manque, si l'horodatage s'écarte de plus de 5 minutes ou
 * si aucune signature ne correspond.
 */
export async function verifySvix(secret, { id, timestamp, signature }, body, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (typeof id !== 'string' || !/^[\w-]{1,200}$/.test(id)) return false
  if (typeof timestamp !== 'string' || !/^\d{9,12}$/.test(timestamp)) return false
  if (Math.abs(nowSeconds - Number(timestamp)) > TOLERANCE) return false
  if (typeof signature !== 'string' || !signature) return false
  let expected
  try { expected = await svixSign(secret, id, timestamp, body) } catch { return false }
  return signature.split(' ').some((s) => safeEqual(s.trim(), expected))
}

/** E-mail principal d'un compte Clerk (`email_addresses`, `primary_email_address_id`), sinon le premier ; null s'il n'y en a pas. */
export function primaryEmail(user) {
  const list = Array.isArray(user?.email_addresses) ? user.email_addresses : []
  const main = list.find((e) => e?.id === user?.primary_email_address_id) ?? list[0]
  return typeof main?.email_address === 'string' ? main.email_address : null
}

const UA = (v) => (typeof v === 'string' && v.length > 0 && v.length <= 512 ? v : null)

/**
 * Contexte Meta d'un compte créé : `unsafe_metadata.meta` rangé par le site (accord, cookies, adresse, navigateur) et l'e-mail principal
 * haché. null sans `consent: true` ou sans API Conversions configurée.
 */
export async function signupContext(env, user, now = Date.now()) {
  if (!metaConfig(env)) return null
  const input = user?.unsafe_metadata?.meta
  const m = metaConsent(input)
  if (!m) return null
  const e = normEmail(primaryEmail(user))
  return { ...m, ip: null, ua: UA(input.ua), em: e ? await sha256(e) : null, at: now }
}

/** Retire `meta` des `unsafeMetadata` du compte (fusion de Clerk : une clé à null est effacée). Sans CLERK_SECRET_KEY : rien. */
export async function forgetSignupMeta(env, uid, f = fetch) {
  const key = String(env.CLERK_SECRET_KEY ?? '').trim()
  if (!key) return false
  try {
    const res = await f(`${CLERK_API}/users/${encodeURIComponent(uid)}/metadata`, {
      method: 'PATCH',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ unsafe_metadata: { meta: null } }),
      signal: AbortSignal.timeout(5000),
    })
    if (!res.ok) console.error('Clerk : retrait de unsafeMetadata.meta refusé', res.status)
    return res.ok
  } catch (e) {
    console.error('Clerk : retrait de unsafeMetadata.meta impossible', e?.name ?? 'erreur')
    return false
  }
}

/**
 * Traite un message `user.created` déjà vérifié : rend { ok, handled, reason? } et, s'il y a quelque chose à envoyer, une tâche de fond
 * (`task`, jamais rejetée) à confier à waitUntil. `db` : base D1 (table `meta_events`).
 */
export async function handleUserCreated(env, db, user, now = Date.now()) {
  const uid = user?.id
  if (typeof uid !== 'string' || !/^[\w-]{3,100}$/.test(uid)) return { ok: false, reason: 'invalid_user' }
  const hasMeta = user?.unsafe_metadata && typeof user.unsafe_metadata === 'object' && 'meta' in user.unsafe_metadata
  const forget = hasMeta ? forgetSignupMeta(env, uid) : null
  const ctx = await signupContext(env, user, now)
  if (!ctx) return { ok: true, handled: false, reason: metaConfig(env) ? 'no_consent' : 'not_configured', task: forget }
  const createdAt = Number.isFinite(user.created_at) ? user.created_at : now
  const out = await markRegistration(db, uid, { now, createdAt })
  if (!out.ok || !out.first) return { ok: true, handled: false, reason: out.reason ?? 'already', task: forget }
  const sent = emitMeta(env, async () => [await registrationEvent({ uid, eventId: out.eventId, ctx, now })])
  return { ok: true, handled: true, task: Promise.all([sent, forget]) }
}
