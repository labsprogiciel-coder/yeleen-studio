import { errorDetail } from './redact.js'

/**
 * API Conversions de Meta (mesure des publicités Facebook et Instagram, envoyée par le serveur), sans dépendance : elle tourne telle
 * quelle dans le Worker et dans le Durable Object du compte. Éteinte sans META_PIXEL_ID (variable) et META_CAPI_TOKEN (secret) :
 * rien n'est alors ni gardé ni envoyé. META_TEST_EVENT_CODE (facultatif) range les événements dans l'outil de test de Meta.
 *
 * Rien ne part sans l'accord donné dans le navigateur : le site envoie `meta: { consent: true, fbp?, fbc?, url }` dans le corps des
 * demandes concernées (apps/web/src/lib/metaPixel.js) ; sans ce champ, aucun événement. Événements, chacun avec l'identifiant que le
 * pixel du site reprend (Meta n'en compte qu'un) :
 * - `CompleteRegistration` : une fois par compte, dans les 24 h qui suivent sa création, identifiant = identifiant du compte Clerk
 *   haché (SHA-256, le même que `external_id` : l'identifiant en clair ne part pas) (table `meta_events`). Deux chemins, le premier arrivé l'envoie : le webhook Clerk `user.created` (clerk.js), avec l'accord et les
 *   cookies rangés dans la tentative d'inscription par le navigateur où l'e-mail a été saisi ; ou POST /me/registration, que le site
 *   demande après la connexion avec l'accord ;
 * - `InitiateCheckout` : une nouvelle recharge (POST /topups), identifiant = référence de la recharge ;
 * - `Purchase` : la recharge payée, une seule fois, au crédit des cauris dans le Durable Object (`/topup/apply`, crédit idempotent
 *   par référence), quel que soit le chemin (webhook de paygate, suivi, revérification de l'administration).
 *
 * Ce qui part : le nom de l'événement, sa date, l'adresse de la page sans paramètres, le montant en FCFA (XOF) et le pack ; l'adresse
 * IP et le navigateur de la demande (en clair : Meta les exige ainsi), les cookies `_fbp` / `_fbc` du pixel ; l'identifiant du compte,
 * l'e-mail (minuscules, sans espaces) et le numéro Mobile Money (chiffres seuls, indicatif compris) hachés en SHA-256.
 * Ce qui ne part pas : ni consigne, ni fichier, ni identifiant ou e-mail en clair. Le jeton d'accès voyage dans le corps de la demande,
 * jamais dans l'adresse (gardée par les journaux), et n'apparaît dans aucun message d'erreur.
 * Pour l'achat, accord, adresse IP, navigateur et cookies sont gardés avec la recharge (`topup.meta`, stockage du compte) à son
 * ouverture, puis effacés dès qu'elle est payée, échouée ou expirée, quel que soit le chemin (webhook, suivi, refus de paygate) ;
 * au plus tard META_KEEP après son ouverture (recharge abandonnée : réveil du compte), ou dès que l'accord est retiré dans le site
 * (POST /me/ads-consent). Passé ce délai, la recharge payée est créditée sans événement.
 */
export const GRAPH = 'https://graph.facebook.com/v25.0'
const TIMEOUT = 5000 // ms : au-delà, l'envoi est abandonné (tâche de fond, la demande de l'utilisateur n'attend pas)
const PIXEL = /^\d{6,20}$/
export const FBP = /^fb\.[0-2]\.\d{10,16}\.\d{1,20}$/
export const FBC = /^fb\.[0-2]\.\d{10,16}\.[\w-]{10,500}$/
export const SIGNUP_WINDOW = 24 * 3600_000 // une inscription n'est signalée que dans les 24 h qui suivent la création du compte
export const META_KEEP = 24 * 3600_000 // contexte d'une recharge (`topup.meta`) gardé au plus 24 h, même si elle n'aboutit jamais
const REGISTRATION = 'CompleteRegistration'

/** { pixelId, token, testCode } si l'API Conversions est configurée, sinon null (tout le reste est alors sans effet). */
export function metaConfig(env = {}) {
  const pixelId = String(env.META_PIXEL_ID ?? '').trim()
  const token = String(env.META_CAPI_TOKEN ?? '').trim()
  if (!PIXEL.test(pixelId) || !token) return null
  return { pixelId, token, testCode: String(env.META_TEST_EVENT_CODE ?? '').trim() || null }
}

const enc = new TextEncoder()
/** SHA-256 en hexadécimal (minuscules), comme Meta l'attend. */
export async function sha256(s) {
  const buf = await crypto.subtle.digest('SHA-256', enc.encode(s))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** E-mail normalisé pour Meta (sans espaces, en minuscules), ou null s'il n'en a pas la forme. */
export function normEmail(v) {
  if (typeof v !== 'string') return null
  const e = v.trim().toLowerCase()
  return e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null
}

/** Numéro normalisé pour Meta : chiffres seuls, indicatif compris, sans « + » ni « 00 » (« +226 70 12 34 56 » → « 22670123456 »). */
export function normPhone(v) {
  if (typeof v !== 'string') return null
  let d = v.replace(/\D/g, '')
  if (d.startsWith('00')) d = d.slice(2)
  return d.length >= 8 && d.length <= 15 ? d : null
}

/** Adresse de page sans paramètres ni fragment (un lien de paiement ou un jeton peut s'y trouver), http(s) seulement ; sinon null. */
export function pageUrl(v) {
  if (typeof v !== 'string' || v.length > 2000) return null
  try {
    const u = new URL(v)
    return (u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password ? `${u.origin}${u.pathname}` : null
  } catch { return null }
}

/** Champ `meta` reçu du navigateur : { fbp, fbc, url } (une valeur invalide devient null), ou null sans `consent: true`. */
export function metaConsent(input) {
  if (!input || typeof input !== 'object' || input.consent !== true) return null
  const fbp = typeof input.fbp === 'string' && FBP.test(input.fbp) ? input.fbp : null
  const fbc = typeof input.fbc === 'string' && FBC.test(input.fbc) ? input.fbc : null
  return { fbp, fbc, url: pageUrl(input.url) }
}

const text = (v, max) => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : null)

/**
 * Contexte d'un événement, pris pendant la demande de l'utilisateur : accord et cookies du navigateur, adresse IP, navigateur et
 * e-mail haché (`em`). null sans accord ou sans configuration : rien n'est alors gardé, ni l'adresse IP ni le navigateur.
 */
export async function metaContext(env, { input, ip, ua, email, now = Date.now() }) {
  if (!metaConfig(env)) return null
  const m = metaConsent(input)
  if (!m) return null
  const e = normEmail(email)
  return { ...m, ip: text(ip, 64), ua: text(ua, 512), em: e ? await sha256(e) : null, at: now }
}

/** Contexte encore utilisable (moins de META_KEEP depuis l'ouverture de la recharge) ; sinon il doit être effacé, sans envoi. */
export const metaFresh = (ctx, now = Date.now()) => Boolean(ctx) && Number.isFinite(ctx.at) && now - ctx.at < META_KEEP

/** `user_data` de Meta : identifiant du compte, e-mail et numéro hachés ; adresse IP, navigateur et cookies en clair. Sans champ vide. */
export async function userData({ uid, ctx = {}, phone }) {
  const ph = normPhone(phone)
  const out = {
    external_id: uid ? await sha256(uid) : null,
    em: ctx.em ?? null,
    ph: ph ? await sha256(ph) : null,
    client_ip_address: ctx.ip ?? null,
    client_user_agent: ctx.ua ?? null,
    fbp: ctx.fbp ?? null,
    fbc: ctx.fbc ?? null,
  }
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v))
}

/** Un événement du site (`action_source: 'website'`), daté en secondes. */
export function metaEvent({ name, id, url, user, custom, now = Date.now() }) {
  return {
    event_name: name,
    event_time: Math.floor(now / 1000),
    event_id: id,
    action_source: 'website',
    ...(url ? { event_source_url: url } : {}),
    user_data: user,
    ...(custom ? { custom_data: custom } : {}),
  }
}

/** Montant d'une recharge : FCFA entiers (XOF), et le pack. */
const topupData = (t) => ({ value: t.amountFcfa, currency: 'XOF', content_ids: [t.pack], content_type: 'product' })

/** Recharge ouverte (`InitiateCheckout`) ou payée (`Purchase`) : identifiant = référence de la recharge, comme le pixel du site. */
export async function topupEvent(name, { uid, topup, ctx, now = Date.now() }) {
  return metaEvent({ name, id: topup.reference, url: ctx.url, user: await userData({ uid, ctx, phone: topup.phone }), custom: topupData(topup), now })
}

/** Inscription (`CompleteRegistration`), avec l'identifiant rendu au site. */
export async function registrationEvent({ uid, eventId, ctx, now = Date.now() }) {
  return metaEvent({ name: REGISTRATION, id: eventId, url: ctx.url, user: await userData({ uid, ctx }), now })
}

export class MetaError extends Error {
  constructor(status, body, token) {
    let detail = errorDetail(body ?? '').slice(0, 300) // sans e-mail ni numéro renvoyés : le message part dans les journaux
    if (token) detail = detail.split(token).join('[jeton]')
    super(`meta events ${status}: ${detail}`)
    this.status = status
  }
}

const parse = async (res) => {
  const t = await res.text()
  try { return JSON.parse(t) } catch { return t }
}

/** Échec passager (pas de réponse, délai dépassé, 429, 5xx) : un nouvel essai a des chances d'aboutir ; pas un refus (4xx). */
export const transientStatus = (status) => status === 0 || status === 429 || status >= 500

/** Client minimal de l'API Conversions : `send(events)` (POST /<pixel>/events), jeton dans le corps, délai court. */
export function metaClient({ pixelId, token, testCode = null, fetch: f = fetch, timeout = TIMEOUT }) {
  if (!pixelId || !token) throw new Error('META_PIXEL_ID ou META_CAPI_TOKEN manquant')
  return {
    async send(events) {
      let res
      try {
        res = await f(`${GRAPH}/${pixelId}/events`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ data: events, access_token: token, ...(testCode ? { test_event_code: testCode } : {}) }),
          signal: AbortSignal.timeout(timeout),
        })
      } catch (e) {
        throw new MetaError(0, e?.name === 'TimeoutError' ? 'timeout' : 'unreachable')
      }
      const body = await parse(res)
      if (!res.ok) throw new MetaError(res.status, body, token)
      return body
    },
  }
}

/**
 * Envoi en tâche de fond : `build()` rend les événements (hachage compris). Rend null sans configuration (rien n'est construit), sinon
 * une promesse jamais rejetée (vrai si Meta a accepté) : à confier à waitUntil. Un échec est journalisé, sans jeton ni donnée en clair.
 */
export function emitMeta(env, build) {
  const cfg = metaConfig(env)
  if (!cfg) return null
  return (async () => {
    const events = (await build())?.filter(Boolean) ?? []
    if (!events.length) return false
    await metaClient(cfg).send(events)
    return true
  })().catch((e) => { console.error('Meta (API Conversions)', e.message); return false })
}

/**
 * Inscription à signaler (D1, table `meta_events`) : dans les 24 h qui suivent la création du compte. `createdAt` : date de création
 * donnée par Clerk (webhook, la ligne `users` peut ne pas encore exister) ; sans elle, celle du profil D1.
 * Rend { ok, registered, first, eventId, email, reason? } :
 * - `registered` : le compte est récent, le pixel du site peut envoyer l'inscription avec `eventId` (Meta n'en garde qu'une) ;
 * - `first` : cette demande est la première à la marquer, c'est à elle de l'envoyer depuis le serveur (une seule fois par compte) ;
 * - `eventId` : l'identifiant du compte haché (celui gardé dans `meta_events` s'il y est déjà) ;
 * - `email` (profil D1) sert de repli quand le jeton de session n'en porte pas.
 */
export async function markRegistration(db, id, { now = Date.now(), createdAt = null } = {}) {
  let created = createdAt
  let email = null
  if (!Number.isFinite(created)) {
    const user = await db.prepare('SELECT created_at, email FROM users WHERE id = ?1').bind(id).first()
    if (!user) return { ok: false, error: 'not_found' }
    created = user.created_at
    email = user.email ?? null
  }
  if (now - created > SIGNUP_WINDOW) return { ok: true, registered: false, reason: 'too_late' }
  const eventId = await sha256(id)
  const r = await db.prepare('INSERT INTO meta_events (user_id, event, event_id, created_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT DO NOTHING')
    .bind(id, REGISTRATION, eventId, now).run()
  const first = (r.meta?.changes ?? 0) > 0
  // Déjà marquée : l'identifiant gardé (les inscriptions marquées avant le webhook portent un identifiant `reg_…`).
  const kept = first ? null : await db.prepare('SELECT event_id FROM meta_events WHERE user_id = ?1 AND event = ?2').bind(id, REGISTRATION).first()
  return { ok: true, registered: true, first, eventId: kept?.event_id ?? eventId, email }
}

/**
 * Rend une inscription de nouveau à signaler (webhook Clerk, quand Meta a refusé ou n'a pas répondu) : la marque posée par
 * `markRegistration` (même `eventId`) est retirée, pour que le nouvel essai de Clerk l'envoie avec le même identifiant d'événement.
 */
export async function unmarkRegistration(db, id, eventId) {
  await db.prepare('DELETE FROM meta_events WHERE user_id = ?1 AND event = ?2 AND event_id = ?3').bind(id, REGISTRATION, eventId).run()
}
