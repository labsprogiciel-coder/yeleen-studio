import { SIGNUP_WINDOW, markRegistration, metaClient, metaConfig, metaConsent, normEmail, registrationEvent, sha256, transientStatus, unmarkRegistration } from './meta.js'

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
 * Envoi différé : l'inscription n'est pas envoyée tout de suite mais confiée au Durable Object du compte (contexte ci-dessus gardé
 * dans son stockage), qui l'envoie SIGNUP_DELAY (15 min) plus tard par son réveil (account-do.js, flushSignup). Le refus a pu ne pas
 * atteindre Clerk avant l'ouverture du lien (réseau coupé) : le navigateur qui a refusé retire alors l'accord dès qu'il se connecte
 * (POST /me/ads-consent, voir apps/web/src/lib/auth.jsx), ce qui annule l'envoi en attente, ou l'empêche s'il arrive avant le webhook.
 * Sans Durable Object (ACCOUNT absent), l'envoi part tout de suite. Un navigateur qui accepte signale l'inscription lui-même
 * (POST /me/registration) : l'envoi différé trouve alors la marque de `meta_events` et ne part pas.
 * Le message n'est acquitté (200) qu'une fois l'inscription mise en attente (ou envoyée) et ce retrait faits ; sinon 500, et Svix
 * renvoie le même message (plusieurs essais pendant environ un jour), le retrait est redemandé. Envoi direct : sur un échec passager
 * (pas de réponse, délai dépassé, 429, 5xx), la marque de `meta_events` est retirée et la réponse est 500, l'inscription repart avec le
 * même identifiant ; sur un refus (autre 4xx : jeton révoqué, compte supprimé…), 200 et l'erreur journalisée : un nouvel essai
 * échouerait pareil, et Svix finirait par couper le point d'arrivée ; la marque est retirée quand même, POST /me/registration peut
 * encore l'envoyer. Envoi différé : le Durable Object refait ses essais lui-même (SIGNUP_RETRY).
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

/**
 * Retire `meta` des `unsafeMetadata` du compte (fusion de Clerk : une clé à null est effacée). Rend 'done' si Clerk l'a fait, 'retry'
 * sur un échec passager (pas de réponse, 429, 5xx), 'failed' sur un refus (clé fausse, compte supprimé), 'off' sans CLERK_SECRET_KEY
 * (rien n'est demandé).
 */
export async function forgetSignupMeta(env, uid, f = fetch) {
  const key = String(env.CLERK_SECRET_KEY ?? '').trim()
  if (!key) return 'off'
  try {
    const res = await f(`${CLERK_API}/users/${encodeURIComponent(uid)}/metadata`, {
      method: 'PATCH',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ unsafe_metadata: { meta: null } }),
      signal: AbortSignal.timeout(5000),
    })
    if (res.ok) return 'done'
    console.error('Clerk : retrait de unsafeMetadata.meta refusé', res.status)
    return transientStatus(res.status) ? 'retry' : 'failed'
  } catch (e) {
    console.error('Clerk : retrait de unsafeMetadata.meta impossible', e?.name ?? 'erreur')
    return 'retry'
  }
}

/** Délai avant l'envoi d'une inscription signalée par le webhook : le navigateur qui a refusé a ce temps pour l'annuler. */
export const SIGNUP_DELAY = 15 * 60_000
/** Nouveaux essais d'un envoi différé après un échec passager (Meta sans réponse, 429, 5xx ; D1 en panne), puis abandon. */
export const SIGNUP_RETRY = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000, 3 * 3600_000]

/**
 * Traite un message `user.created` déjà vérifié, jusqu'au bout (inscription confiée au Durable Object du compte, ou envoyée à Meta
 * sans lui ; retrait de `meta` chez Clerk) : rend { ok, handled, reason?, retry? }. `retry` : un envoi, la mise en attente ou le retrait
 * a échoué, le message doit être renvoyé (réponse 500). `db` : base D1 (table `meta_events`). `defer(uid, attente)` (facultatif) : met
 * l'inscription en attente dans le Durable Object du compte, qui l'envoie SIGNUP_DELAY plus tard sauf si l'accord est retiré entre-temps
 * (voir account-do.js, flushSignup) ; rend { cancelled } quand il l'a déjà été, { done } quand l'attente est déjà terminée.
 */
export async function handleUserCreated(env, db, user, now = Date.now(), { defer = null } = {}) {
  const uid = user?.id
  if (typeof uid !== 'string' || !/^[\w-]{3,100}$/.test(uid)) return { ok: false, reason: 'invalid_user' }
  const hasMeta = user?.unsafe_metadata && typeof user.unsafe_metadata === 'object' && 'meta' in user.unsafe_metadata
  const forget = hasMeta ? forgetSignupMeta(env, uid) : Promise.resolve('off')
  const out = await report(env, db, user, uid, now, defer).catch(async (e) => { await forget; throw e })
  if ((await forget) === 'retry' && out.ok) return { ok: false, handled: out.handled, reason: 'clerk_cleanup_failed', retry: true }
  return out
}

/** Inscription d'un compte créé : mise en attente (avec `defer`), sinon envoyée tout de suite (voir handleUserCreated). */
async function report(env, db, user, uid, now, defer) {
  const ctx = await signupContext(env, user, now)
  if (!ctx) return { ok: true, handled: false, reason: metaConfig(env) ? 'no_consent' : 'not_configured' }
  const createdAt = Number.isFinite(user.created_at) ? user.created_at : now
  if (now - createdAt > SIGNUP_WINDOW) return { ok: true, handled: false, reason: 'too_late' }
  if (!defer) return sendRegistration(env, db, uid, ctx, { now, createdAt })
  try {
    const r = await defer(uid, { ctx, createdAt, sendAt: now + SIGNUP_DELAY })
    if (r?.cancelled) return { ok: true, handled: false, reason: 'withdrawn' }
    return r?.done ? { ok: true, handled: false, reason: 'already' } : { ok: true, handled: true, deferred: true }
  } catch (e) {
    console.error('Clerk : mise en attente de l’inscription impossible', e?.message ?? 'erreur')
    return { ok: false, handled: false, reason: 'defer_failed', retry: true }
  }
}

/**
 * Envoie `CompleteRegistration` à Meta, une fois par compte (marque de `meta_events`) : rend { ok, handled, reason?, retry? }. Sur un
 * échec, la marque est retirée ; `retry` sur un échec passager (pas de réponse, délai dépassé, 429, 5xx), un refus (autre 4xx) n'en a pas.
 * L'heure de l'événement est celle du contexte (`ctx.at` : réception du webhook), même pour un envoi différé. `wanted()` (facultatif) :
 * relu juste avant l'envoi, faux s'il ne doit plus partir (accord retiré entre-temps).
 */
export async function sendRegistration(env, db, uid, ctx, { now = Date.now(), createdAt = null, wanted = null } = {}) {
  const cfg = metaConfig(env)
  if (!cfg) return { ok: true, handled: false, reason: 'not_configured' }
  const out = await markRegistration(db, uid, { now, createdAt })
  if (!out.ok || !out.first) return { ok: true, handled: false, reason: out.reason ?? 'already' }
  // Envoi différé : l'accord a pu être retiré pendant l'aller-retour vers D1 (`wanted` le relit juste avant l'envoi).
  if (wanted && !(await wanted())) { await unmarkRegistration(db, uid, out.eventId); return { ok: true, handled: false, reason: 'withdrawn' } }
  try {
    await metaClient(cfg).send([await registrationEvent({ uid, eventId: out.eventId, ctx, now: Number.isFinite(ctx.at) ? ctx.at : now })])
    return { ok: true, handled: true }
  } catch (e) {
    console.error('Meta (API Conversions)', e?.message ?? 'erreur')
    await unmarkRegistration(db, uid, out.eventId)
    if (transientStatus(e?.status ?? 0)) return { ok: false, handled: false, reason: 'meta_failed', retry: true }
    return { ok: true, handled: false, reason: 'meta_rejected' }
  }
}
