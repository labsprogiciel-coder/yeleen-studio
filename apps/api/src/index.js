import { captureException, setUser } from '@sentry/cloudflare'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { AuthError, verifyClerkToken } from './auth.js'
import { falClient } from './fal.js'
import { buildInput, endpointFor, runwareInput } from './inputs.js'
import { legacyOpen } from './legacy.js'
import { STORING, advanceJob, isActive, openWebhook, providerCancel, sameToken, sealWebhook, webhookToken } from './jobs.js'
import { TOPUP_COUNTRIES, findPack, toE164 } from '@studio/catalog/packs'
import { VIDEO_MODELS, audioBilledSecs } from '@studio/catalog'
import { REFS_CHARS } from '@studio/catalog/text'
import { findTool } from '@studio/catalog/tools'
import { slotTokens } from '@studio/catalog/template-slots'
import { addFavorite, assetView, catalog, deleteAsset, getAsset, insertUpload, ITEM_ID, listAssets, listFavorites, listTemplates, purgeFile, removeFavorite, reviveUpload, SCOPES, templateSource, videoTemplate } from './library.js'
import { mediaInfo } from './media.js'
import { ENHANCE_ENDPOINT, ENHANCE_MODEL, MAX_CHARS, MIN_CHARS, REFS_TIMEOUT, cleanExisting, cleanOutput, enhanceInput, parseRefs, parseShots, refsAllowed, refsHave, refsModel, refsRoom, shotModel, today } from './enhance.js'
import { ledgerOf } from './mirror.js'
import { checkedText, isBlocked } from './moderation.js'
import { PaygateError, paygateClient, verifySignature } from './paygate.js'
import { priceJob } from './pricing.js'
import { runwareClient } from './runware.js'
import { higgsfieldClient } from './higgsfield.js'
import { serveFile, uploadKey } from './storage.js'
import { newReference, recheckTopup, topupView } from './topups.js'
import { avatarUrl, ensureUser, getUser, markWelcomed } from './users.js'
import { hasPaid, recordSource, referralCode, sourceOf } from './share.js'
import { KINDS as PRODUCTION_KINDS, PRODUCTION_ID, createProduction, deleteProduction, getProduction, listProductions, updateProduction } from './productions.js'
import { SEASON_MIN_CONCEPT, SEASON_TIMEOUT, SEASON_WRITERS, parseSeason } from './season.js'
import { adminApp, admins, isAdmin } from './admin.js'
import { emitMeta, markRegistration, metaConfig, metaConsent, metaContext, registrationEvent, topupEvent } from './meta.js'
import { templateUploadApp } from './adminTemplates.js'

export { Account } from './account-do.js'

/**
 * API du studio. Le navigateur ne parle jamais à fal : tout passe ici (prix serveur, débit, appel, remboursement).
 * Chaque route (hors /health, /files et les webhooks) exige un jeton de session Clerk ; le compte est le `sub` du jeton. En local
 * (ENV=dev) sans CLERK_ISSUER, un compte `demo` unique sert à développer sans connexion. Les fichiers restent chez fal
 * (adresses temporaires) tant que R2 n'est pas branché. Une génération avance par l'interrogation de l'interface, par le webhook
 * de fal (si WEBHOOK_SECRET est réglé) et par le réveil du Durable Object du compte : elle se termine même page fermée (voir jobs.js).
 * Quand le bucket R2 (`FILES`) existe, chaque sortie y est copiée à la fin de la génération et servie par `/files/…`.
 * Les jetons s'achètent en FCFA par Mobile Money via paygate (`/topups`) ; paygate confirme par `/webhooks/payments` (signé).
 */
const app = new Hono()

const allowedOrigins = (env) => (env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean)

app.use('*', async (c, next) => {
  const allowed = allowedOrigins(c.env)
  return cors({ origin: (o) => (allowed.includes(o) ? o : null), allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'], allowHeaders: ['content-type', 'range', 'authorization'], exposeHeaders: ['content-range', 'accept-ranges', 'content-length'] })(c, next)
})

// Garde : tout passe par ici sauf la santé, la Bibliothèque Yeleen et les vidéos à refaire (publiques), les fichiers (adresses non devinables, lus par <img> et <video> sans en-tête), les webhooks
// et le dépôt des fichiers de modèle par ticket (`/template-uploads/…`, le ticket tient lieu de jeton de session : voir adminTemplates.js).
const OPEN = (p) => p === '/health' || p === '/catalog' || p === '/templates' || p.startsWith('/files/') || p.startsWith('/webhooks/') || p.startsWith('/template-uploads/')
app.use('*', async (c, next) => {
  if (c.req.method === 'OPTIONS' || OPEN(c.req.path)) return next()
  if (c.env.ENV === 'dev' && !c.env.CLERK_ISSUER) { c.set('uid', 'demo'); await provision(c); return next() } // développement local seulement
  if (!c.env.CLERK_ISSUER) return c.json({ error: 'auth_not_configured' }, 503) // en production, sans configuration : tout est refusé
  try {
    const token = (c.req.header('authorization') ?? '').replace(/^Bearer\s+/i, '')
    const { sub, claims } = await verifyClerkToken(token, { issuer: c.env.CLERK_ISSUER, authorizedParties: allowedOrigins(c.env) })
    c.set('uid', sub)
    c.set('claims', claims)
  } catch (e) {
    if (!(e instanceof AuthError)) throw e
    return c.json({ error: e.reason === 'jwks_unavailable' ? 'auth_unavailable' : 'unauthorized', reason: e.reason }, e.reason === 'jwks_unavailable' ? 503 : 401)
  }
  await provision(c, c.get('claims'))
  setUser({ id: accountId(c) }) // Sentry : le compte seulement (sans effet si Sentry n'est pas actif)
  return next()
})
// Administration (voir admin.js) : après la garde, réservée aux comptes de ADMIN_USER_IDS ; les autres reçoivent 403.
app.use('/admin/*', async (c, next) => (isAdmin(c) ? next() : c.json({ error: 'forbidden' }, 403)))

const accountId = (c) => c.get('uid')
// Le Durable Object d'un compte. Son nom (le `sub` Clerk) lui est passé dans `x-account` : il en a besoin pour ses copies dans D1.
const accountStub = (env, uid) => {
  const stub = env.ACCOUNT.get(env.ACCOUNT.idFromName(uid))
  return { fetch: (url, init = {}) => stub.fetch(url, { ...init, headers: { ...init.headers, 'x-account': uid } }) }
}
const account = (c) => accountStub(c.env, accountId(c))
const short = (v) => (typeof v === 'string' && v.length > 0 && v.length <= 200 ? v : null)
/**
 * Profil dans D1 à chaque utilisateur authentifié (voir users.js), et crédit de bienvenue unique s'il est configuré (WELCOME_JETONS, 0 par défaut :
 * l'argent offert est une décision de produit). Une panne de D1 est journalisée mais ne bloque jamais la requête.
 */
async function provision(c, claims = {}) {
  const db = c.env.DB
  if (!db) return
  const id = accountId(c)
  try {
    const user = await ensureUser(db, id, { email: short(claims.email), name: short(claims.name ?? claims.full_name), country: short(c.req.raw.cf?.country), avatarUrl: avatarUrl(claims) })
    const welcome = Number(c.env.WELCOME_JETONS ?? 0)
    if (welcome > 0 && !user.welcomedAt) {
      const credited = await call(c, '/credit', { paymentId: 'welcome', amount: welcome }) // idempotent : rejoué, il ne crédite pas deux fois
      if (credited.ok) await markWelcomed(db, id)
    }
  } catch (e) {
    console.error('utilisateurs (D1)', e.message)
  }
}

const call = async (c, path, body) => {
  const res = await account(c).fetch(`https://account${path}`, body === undefined ? undefined : { method: 'POST', body: JSON.stringify(body) })
  return res.json()
}
const fal = (c) => falClient({ key: c.env.FAL_KEY })
const runware = (c) => runwareClient({ key: c.env.RUNWARE_KEY })
const onRunware = (model) => model.provider === 'runware' // voir le catalogue : Seedance 2.5, Kling 3.0, Veo 3.1 Lite
const higgsfield = (c) => higgsfieldClient({ key: c.env.HIGGSFIELD_KEY })
const onHiggsfield = (model) => model.provider === 'higgsfield' // Soul 2, Soul Cinema, Soul Standard (image), Cinema Studio 4.0 (vidéo), Genjutsu et Genjutsu Light (outils)

// Compte bloqué par un administrateur (voir account-do.js) : plus de recharge, d'import ni d'« Améliorer ». Les générations sont
// refusées par le Durable Object lui-même (`/job/reserve`).
const notBlocked = async (c, next) => ((await call(c, '/blocked')).blocked ? c.json({ error: 'account_blocked' }, 403) : next())

const MAX_UPLOAD = 25 * 1024 * 1024
const MAX_VIDEO_UPLOAD = 60 * 1024 * 1024 // une vidéo de téléphone de 30 s en 1080p ; le fichier est gardé en mémoire le temps de l'envoi
const UPLOAD_TYPES = /^(image\/(png|jpeg|webp|gif)|audio\/(mpeg|mp3|wav|x-wav|mp4|x-m4a|aac|ogg|webm|flac)|video\/(mp4|quicktime|webm))$/

app.get('/health', (c) => c.json({ ok: true }))

// Fichiers d'entrée (image de départ, image de fin, audio) : déposés chez fal, l'adresse revient ici.
app.post('/uploads', notBlocked, async (c) => {
  const type = (c.req.header('content-type') ?? '').split(';')[0]
  if (!UPLOAD_TYPES.test(type)) return c.json({ error: 'unsupported_type' }, 415)
  const max = type.startsWith('video/') ? MAX_VIDEO_UPLOAD : MAX_UPLOAD
  if (Number(c.req.header('content-length') ?? 0) > max) return c.json({ error: 'too_large' }, 413)
  const bytes = await c.req.arrayBuffer()
  if (!bytes.byteLength) return c.json({ error: 'empty' }, 400)
  if (bytes.byteLength > max) return c.json({ error: 'too_large' }, 413)
  const name = (c.req.query('name') ?? 'fichier').replace(/[^\w.-]+/g, '_').slice(0, 80)
  try {
    const url = await fal(c).upload(bytes, type, name)
    // Durée et taille mesurées ici, gardées pour le compte : un outil facturé pour une durée maximale vérifie le fichier avant le débit.
    const info = /^(video|audio)\//.test(type) ? mediaInfo(bytes, type) : null
    if (info) await call(c, '/media/put', { url, ...info })
    return c.json({ url, ...(info ?? {}) })
  } catch (e) {
    console.error('upload fal', e.message)
    return c.json({ error: 'provider' }, 502)
  }
})
app.get('/wallet', async (c) => c.json(await call(c, '/balance')))
// Mon profil (D1), mon solde et mon blocage éventuel (Durable Object).
app.get('/me', async (c) => {
  if (!c.env.DB) return c.json({ error: 'db_unavailable' }, 503)
  const user = await getUser(c.env.DB, accountId(c))
  if (!user) return c.json({ error: 'not_found' }, 404)
  return c.json({ ...user, balance: (await call(c, '/balance')).balance, blocked: Boolean((await call(c, '/blocked')).blocked) })
})

// Partage (voir share.js) : mon code de partage (pour les liens `?ref=`) et le filigrane de mes exports (tant qu'aucune recharge n'a abouti).
app.get('/share', async (c) => {
  if (!c.env.DB) return c.json({ error: 'db_unavailable' }, 503)
  const id = accountId(c)
  const [code, paid] = await Promise.all([referralCode(c.env.DB, id), hasPaid(c.env.DB, id)])
  return c.json({ code, watermark: !paid })
})
// Première source du compte (utm_* et `ref` du premier lien suivi, gardés par le navigateur) : une seule fois, peu après l'inscription.
app.post('/me/source', async (c) => {
  if (!c.env.DB) return c.json({ error: 'db_unavailable' }, 503)
  const src = sourceOf(await c.req.json().catch(() => ({})))
  if (!src) return c.json({ ok: true, recorded: false, reason: 'empty' })
  const out = await recordSource(c.env.DB, accountId(c), src)
  return c.json(out, out.ok ? 200 : 404)
})

// Mesure publicitaire (Meta, voir meta.js) : seulement avec l'accord donné dans le navigateur (`meta` dans le corps) et si l'API
// Conversions est configurée. Le contexte (adresse IP, navigateur, cookies du pixel, e-mail haché) est pris pendant la demande de
// l'utilisateur ; l'envoi se fait après la réponse et ne la retarde ni ne la fait échouer.
const metaFrom = (c, input, email = c.get('claims')?.email) => metaContext(c.env, { input, ip: c.req.header('cf-connecting-ip'), ua: c.req.header('user-agent'), email })
/** Tâche de fond qui ne rejette jamais : confiée au runtime ; sans contexte d'exécution (tests), attendue sur place. */
async function background(c, p) {
  if (!p) return
  try { c.executionCtx.waitUntil(p) } catch { await p }
}

// Inscription à signaler à Meta : le site la demande après la connexion, avec l'accord seulement. Une fois par compte, dans les 24 h
// qui suivent sa création (table `meta_events`) ; la réponse donne au pixel du site le même identifiant d'événement que l'API.
// Sans API Conversions configurée, rien n'est écrit : l'inscription reste à signaler si elle l'est plus tard, dans les 24 h.
app.post('/me/registration', async (c) => {
  if (!metaConfig(c.env)) return c.json({ ok: true, registered: false, reason: 'not_configured' })
  if (!c.env.DB) return c.json({ error: 'db_unavailable' }, 503)
  const body = await c.req.json().catch(() => ({}))
  if (!metaConsent(body?.meta)) return c.json({ ok: true, registered: false, reason: 'no_consent' })
  const id = accountId(c)
  const out = await markRegistration(c.env.DB, id)
  if (!out.ok) return c.json(out, 404)
  const { email, ...view } = out
  if (out.registered) {
    const ctx = await metaFrom(c, body.meta, c.get('claims')?.email ?? email) // e-mail du jeton, sinon celui du profil
    if (ctx) await background(c, emitMeta(c.env, async () => [await registrationEvent({ uid: id, eventId: out.eventId, ctx })]))
  }
  return c.json(view)
})

// Accord retiré dans le site (« Refuser ») : le contexte gardé avec les recharges du compte (adresse IP, navigateur, cookies du pixel)
// est effacé tout de suite ; une recharge lancée avant ne sera pas signalée à Meta quand elle sera payée. Sans effet s'il n'y en a pas.
app.post('/me/ads-consent', async (c) => {
  const body = await c.req.json().catch(() => ({}))
  if (body?.consent !== false) return c.json({ error: 'invalid_consent' }, 400) // seul le retrait passe par ici ; l'accord suit chaque demande
  await call(c, '/topup/forget-meta', {})
  return c.json({ ok: true })
})

// Ma bibliothèque (D1) : fichiers générés gardés dans R2, du plus récent au plus ancien ; `kind`, `before` et `limit` en option.
const withDb = (handler) => async (c) => {
  if (!c.env.DB) return c.json({ error: 'db_unavailable' }, 503)
  try {
    return await handler(c, c.env.DB)
  } catch (e) {
    console.error('bibliothèque (D1)', e.message)
    return c.json({ error: 'db_unavailable' }, 503)
  }
}
app.get('/assets', withDb(async (c, db) => {
  const { kind, limit, before } = c.req.query()
  return c.json({ assets: await listAssets(db, accountId(c), { origin: new URL(c.req.url).origin, kind, limit, before }) })
}))
// Import dans Ma bibliothèque : le fichier (corps de la requête, avec sa longueur) est écrit dans R2 sous `uploads/<compte>/…`, puis
// enregistré dans `assets` (source `upload`). Il suit ainsi l'utilisateur sur tous ses appareils. `name`, `secs`, `width`, `height` en paramètres.
// (Une génération utilise toujours POST /uploads : ses fichiers d'entrée vont chez fal, qui doit pouvoir les lire.)
const IMPORT_TYPES = /^(image\/(png|jpeg|webp|gif)|video\/(mp4|webm|quicktime)|audio\/(mpeg|mp3|wav|x-wav|mp4|x-m4a|aac|ogg|webm|flac))$/
const MAX_IMPORT = { image: 25 * 1024 * 1024, audio: 25 * 1024 * 1024, video: 100 * 1024 * 1024 }
const STREAM_FROM = 25 * 1024 * 1024 // au-delà, le corps est envoyé à R2 en flux, sans être chargé en mémoire
const num = (v, max) => { const n = Number(v); return v != null && v !== '' && Number.isFinite(n) && n > 0 && n <= max ? n : null }
const IMPORT_KEY = /^[\w.-]{8,80}$/
/**
 * Identifiant d'un import. Avec une clé du client (`key`, stable pour un même fichier), il est dérivé du compte et de la clé : un nouvel
 * essai (réponse perdue, synchronisation suivante) retombe sur le même asset au lieu d'en créer un second. Sans clé, il est aléatoire.
 */
async function importId(account, key) {
  if (!key) return `up-${crypto.randomUUID()}`
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${account}:${key}`))
  return `up-${[...new Uint8Array(digest).slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('')}`
}
app.post('/assets', notBlocked, withDb(async (c, db) => {
  const bucket = c.env.FILES
  if (!bucket) return c.json({ error: 'storage_unavailable' }, 503)
  const type = (c.req.header('content-type') ?? '').split(';')[0].trim().toLowerCase()
  if (!IMPORT_TYPES.test(type)) return c.json({ error: 'unsupported_type' }, 415)
  const kind = type.split('/')[0]
  const length = Number(c.req.header('content-length') ?? 0)
  if (!length) return c.json({ error: 'length_required' }, 411)
  if (length > MAX_IMPORT[kind]) return c.json({ error: 'too_large', max: MAX_IMPORT[kind] }, 413)
  const q = c.req.query()
  const name = (q.name ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 120) || 'Fichier importé'
  if (q.key != null && !IMPORT_KEY.test(q.key)) return c.json({ error: 'invalid_key' }, 400)
  const origin = new URL(c.req.url).origin
  const id = await importId(accountId(c), q.key)
  const known = q.key ? await getAsset(db, accountId(c), id) : null
  if (known && !known.deleted_at) return c.json({ asset: assetView(known, origin), replay: true }) // déjà reçu : rien n'est réécrit
  // Déjà reçu puis supprimé (son fichier est effacé de R2) : l'import est refait en entier, jamais rendu avec une adresse sans fichier.
  // Son fichier prend alors une clé R2 neuve : une suppression en cours n'efface que l'ancienne clé, jamais ce qui vient d'être écrit,
  // et deux envois simultanés n'écrivent pas l'un sur l'autre.
  const key = uploadKey(accountId(c), known ? `${id}-${crypto.randomUUID()}` : id, type)
  const body = length > STREAM_FROM ? c.req.raw.body : await c.req.arrayBuffer()
  const stored = await bucket.put(key, body, { httpMetadata: { contentType: type } })
  const bytes = stored?.size ?? length
  if (!bytes || bytes > MAX_IMPORT[kind]) { await bucket.delete(key); return c.json({ error: bytes ? 'too_large' : 'empty' }, bytes ? 413 : 400) }
  const upload = { id, kind, name, key, contentType: type, bytes, secs: num(q.secs, 6 * 3600), width: num(q.width, 20000), height: num(q.height, 20000) }
  if (known) {
    let row
    try {
      row = await reviveUpload(db, accountId(c), upload, known.r2_key)
    } catch (e) {
      // D1 refuse : le fichier écrit n'est effacé que si la ligne, relue, ne pointe pas sur lui. Relecture impossible : il reste
      // (la reprise a pu être enregistrée malgré l'erreur ; mieux vaut un fichier en trop qu'une ligne visible sans fichier).
      const now = await getAsset(db, accountId(c), id).then((r) => ({ row: r }), () => null)
      if (now && now.row?.r2_key !== key) await bucket.delete(key).catch(() => {})
      else if (!now) console.error('import rejoué : fichier laissé dans R2, ligne illisible', id, key)
      throw e
    }
    if (!row) {
      // Un autre envoi du même import a repris la ligne (ou elle a changé) : ce fichier-ci, sous sa propre clé, n'est à personne.
      await bucket.delete(key).catch((e) => console.error('import rejoué : fichier perdant resté dans R2', id, key, e.message))
      const winner = await getAsset(db, accountId(c), id)
      if (winner && !winner.deleted_at) return c.json({ asset: assetView(winner, origin), replay: true })
      return c.json({ error: 'storage_unavailable' }, 503)
    }
    // L'ancien fichier est effacé s'il traînait encore (suppression inachevée), sauf si une autre ligne visible l'utilise.
    await purgeFile(db, bucket, { id, r2_key: known.r2_key })
    return c.json({ asset: assetView(row, origin) }, 201)
  }
  try {
    const row = await insertUpload(db, accountId(c), upload)
    return c.json({ asset: assetView(row, origin) }, 201)
  } catch (e) {
    // Deux envois simultanés du même import : le premier a gagné, son fichier (même clé R2) reste.
    const winner = q.key ? await getAsset(db, accountId(c), id).catch(() => null) : null
    if (winner && !winner.deleted_at) return c.json({ asset: assetView(winner, origin), replay: true })
    await bucket.delete(key).catch(() => {}) // pas de fichier orphelin dans R2 si D1 refuse
    throw e
  }
}))
// Suppression réelle : la ligne est marquée et le fichier effacé de R2 (voir deleteAsset). Les copies hors de R2 (cache des navigateurs
// et du CDN, fichiers déposés chez un fournisseur) ne sont pas effacées d'ici.
app.delete('/assets/:id', withDb(async (c, db) => (await deleteAsset(db, accountId(c), c.req.param('id'), { bucket: c.env.FILES }) ? c.json({ ok: true }) : c.json({ error: 'not_found' }, 404))))

// Favoris, dans Ma bibliothèque (`mine`, identifiant d'un fichier) et dans la Bibliothèque Yeleen (`yeleen`, identifiant du catalogue).
app.get('/favorites', withDb(async (c, db) => c.json({ favorites: await listFavorites(db, accountId(c)) })))
const favorite = (add) => withDb(async (c, db) => {
  const { scope, id } = c.req.param()
  if (!SCOPES.includes(scope) || !ITEM_ID.test(id)) return c.json({ error: 'invalid_favorite' }, 400)
  await (add ? addFavorite(db, accountId(c), scope, id) : removeFavorite(db, accountId(c), scope, id))
  return c.json({ ok: true })
})
app.put('/favorites/:scope/:id', favorite(true))
app.delete('/favorites/:scope/:id', favorite(false))

// Productions (D1, voir productions.js) : podcast, série courte et, plus tard, pub, clip… L'état du panneau, gardé d'un appareil à l'autre.
// Une production d'un autre compte est introuvable (404), jamais interdite : son existence n'est pas révélée. Écritures derrière notBlocked.
// Corps JSON de 64 Ko au plus (413 too_large), illisible ou autre chose qu'un objet : 400 bad_request (jamais un 500 ni un 503).
// La borne compte des octets et tient avant toute lecture complète : content-length annoncé trop grand → refus sans lire ; sans
// content-length (envoi par morceaux) ou s'il ment, le flux est lu morceau par morceau et coupé dès que 64 Ko sont dépassés.
const MAX_PRODUCTION_BODY = 64 * 1024
async function boundedText(req, max) {
  if (!req.body) return ''
  const reader = req.body.getReader()
  const parts = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > max) { reader.cancel().catch(() => {}); return null }
    parts.push(value)
  }
  const all = new Uint8Array(size)
  let at = 0
  for (const p of parts) { all.set(p, at); at += p.byteLength }
  return new TextDecoder().decode(all)
}
async function productionBody(c) {
  if (Number(c.req.header('content-length') ?? 0) > MAX_PRODUCTION_BODY) return { error: 'too_large', status: 413 }
  let raw
  try { raw = await boundedText(c.req.raw, MAX_PRODUCTION_BODY) } catch { return { error: 'bad_request', status: 400 } } // flux interrompu
  if (raw == null) return { error: 'too_large', status: 413 }
  try {
    const body = JSON.parse(raw)
    if (body && typeof body === 'object' && !Array.isArray(body)) return { body }
  } catch { /* JSON illisible */ }
  return { error: 'bad_request', status: 400 }
}
const productionError = (c, out) => c.json(out, { bad_kind: 400, not_found: 404, too_large: 413, too_many: 409, conflict: 409 }[out.error] ?? 400)
app.get('/productions', withDb(async (c, db) => {
  const kind = c.req.query('kind')
  if (kind != null && !PRODUCTION_KINDS.includes(kind)) return c.json({ error: 'bad_kind' }, 400)
  return c.json({ productions: await listProductions(db, accountId(c), kind) })
}))
app.post('/productions', notBlocked, withDb(async (c, db) => {
  const { body, error, status } = await productionBody(c)
  if (error) return c.json({ error }, status)
  if (!PRODUCTION_KINDS.includes(body.kind)) return c.json({ error: 'bad_kind' }, 400)
  const out = await createProduction(db, accountId(c), { kind: body.kind, title: body.title, data: body.data })
  return out.error ? productionError(c, out) : c.json(out, 201)
}))
app.get('/productions/:id', withDb(async (c, db) => {
  const id = c.req.param('id')
  const production = PRODUCTION_ID.test(id) ? await getProduction(db, accountId(c), id) : null
  return production ? c.json({ production }) : c.json({ error: 'not_found' }, 404)
}))
// `rev` : la version modifiée (entier). Autre version stockée : 409 { error: 'conflict', production } avec la version courante.
app.patch('/productions/:id', notBlocked, withDb(async (c, db) => {
  const { body, error, status } = await productionBody(c)
  if (error) return c.json({ error }, status)
  if (!Number.isSafeInteger(body.rev)) return c.json({ error: 'bad_request' }, 400)
  const id = c.req.param('id')
  if (!PRODUCTION_ID.test(id)) return c.json({ error: 'not_found' }, 404)
  const out = await updateProduction(db, accountId(c), id, { rev: body.rev, title: body.title, data: body.data })
  return out.error ? productionError(c, out) : c.json(out)
}))
app.delete('/productions/:id', notBlocked, withDb(async (c, db) => {
  const id = c.req.param('id')
  return PRODUCTION_ID.test(id) && await deleteProduction(db, accountId(c), id) ? c.json({ ok: true }) : c.json({ error: 'not_found' }, 404)
}))
/**
 * « Écrire la saison avec l’IA » (podcast ou série courte, voir SEASON_WRITERS dans season.js) : lit la production enregistrée (le site
 * sauvegarde d'abord) et propose un titre et un résumé pour chacun de ses `format.episodes` épisodes. Réponse { season: [{ id, title,
 * summary }], remaining } ; la saison n'est pas enregistrée ici : le site l'intègre à son document, que la sauvegarde automatique écrit
 * (PATCH), sans conflit de version.
 * 404 not_found (absente ou d'un autre compte), 400 not_writable (`kind` sans écriture), 400 concept_too_short { min } (concept ou pitch
 * de moins de SEASON_MIN_CONCEPT caractères), 422 moderation (entrée, avant tout quota ; ou sortie, l'échec reste compté).
 * Quotas communs à tous les `kind` (un seul budget d'écritures de saison par compte et par jour).
 * Gratuit, aucun débit : MAX_SEASON_PER_DAY écritures par jour et par compte (5 par défaut, 429 daily_limit), MAX_SEASON_FAILURES_PER_DAY
 * échecs (5 par défaut, 429 daily_failures, ou 429 busy si d'autres écritures du compte sont en cours) ; panne ou réponse illisible : 502 provider.
 */
app.post('/productions/:id/season', notBlocked, withDb(async (c, db) => {
  const id = c.req.param('id')
  const production = PRODUCTION_ID.test(id) ? await getProduction(db, accountId(c), id) : null
  if (!production) return c.json({ error: 'not_found' }, 404)
  const writer = Object.hasOwn(SEASON_WRITERS, production.kind) ? SEASON_WRITERS[production.kind] : null
  if (!writer) return c.json({ error: 'not_writable' }, 400)
  const d = production.data
  if (d.concept.trim().length < SEASON_MIN_CONCEPT) return c.json({ error: 'concept_too_short', min: SEASON_MIN_CONCEPT }, 400)
  if (isBlocked(writer.screened(production).join('\n'))) return c.json({ error: 'moderation' }, 422)
  const input = writer.input(production, c.env.ENHANCE_MODEL ?? ENHANCE_MODEL)
  const n = d.format.episodes
  return limitedText(c, {
    name: 'season', label: 'saison', max: Number(c.env.MAX_SEASON_PER_DAY ?? 5), failures: Number(c.env.MAX_SEASON_FAILURES_PER_DAY ?? 5),
    async ask() {
      const r = await fal(c).run(ENHANCE_ENDPOINT, input, { timeout: SEASON_TIMEOUT })
      if (r.error) throw new Error(String(r.error))
      return parseSeason(r.output, { n, partial: r.partial === true, limits: writer.limits })
    },
    said: (season) => season.flatMap((e) => [e.title, e.summary]).join('\n'),
    reply: (season) => ({ season }),
  })
}))

// Bibliothèque Yeleen (D1, publique), au format de `public/catalog/yeleen.json` : le site la lit en réglant VITE_CATALOG_URL sur cette adresse.
app.get('/catalog', withDb(async (c, db) => {
  c.header('cache-control', 'public, max-age=300')
  return c.json(await catalog(db))
}))

// Mon historique de jetons (D1) : débits, remboursements, recharges, du plus récent au plus ancien ; `before` pour la page suivante.
// Vidéos à refaire (Modèles) : publiques comme la Bibliothèque Yeleen.
app.get('/templates', withDb(async (c, db) => {
  c.header('cache-control', 'public, max-age=300')
  return c.json(await listTemplates(db, new URL(c.req.url).origin))
}))

app.get('/ledger', async (c) => {
  if (!c.env.DB) return c.json({ error: 'db_unavailable' }, 503)
  const { limit, before } = c.req.query()
  try {
    return c.json({ entries: await ledgerOf(c.env.DB, accountId(c), { limit, before }) })
  } catch (e) {
    console.error('grand livre (D1)', e.message)
    return c.json({ error: 'db_unavailable' }, 503)
  }
})

/**
 * Ce que la génération garde de sa demande, pour l'historique (copié dans D1, table `jobs`) : le texte (plans d'une vidéo séparés par « / »),
 * 2 000 caractères au plus, et les réglages (résolution, format, durée…) en JSON, sans les textes ni la clé de demande.
 */
function requestOf(req, texts) {
  const { prompt, plans, requestId, kind, modelId, inputs, ...rest } = req
  const params = JSON.stringify({ ...rest, ...(plans ? { durations: plans.map((p) => p.dur) } : {}) })
  return { prompt: texts.map((t) => t.trim()).filter(Boolean).join(' / ').slice(0, 2000) || null, params: params.length <= 4000 ? params : null, secs: typeof req.secs === 'number' ? req.secs : null }
}

/**
 * Outil facturé pour une durée ou une résolution maximale (`maxSecs`, `maxP`) : chaque vidéo ou audio fourni doit avoir été
 * téléversé et mesuré par ce compte (POST /uploads) et rester dans ces limites. Sinon le prix débité ne couvrirait pas le coût.
 */
const measured = (c, url) => account(c).fetch(`https://account/media/get?url=${encodeURIComponent(url)}`).then((r) => r.json())
/** Durée d'un fichier fixe d'un modèle (clé R2), lue dans son en-tête ; null s'il manque ou si son format n'est pas mesuré. */
async function fixedSecs(bucket, key) {
  try {
    const obj = await bucket?.get(key)
    return obj ? mediaInfo(await new Response(obj.body).arrayBuffer(), obj.httpMetadata?.contentType ?? '')?.secs ?? null : null
  } catch (e) {
    console.error('mesure du fichier fixe', e.message)
    return null
  }
}
async function mediaIssue(c, tool, inputs) {
  if (!tool.maxSecs && !tool.maxP) return null
  for (const f of tool.inputs.filter((x) => x.type === 'video' || x.type === 'audio')) {
    const m = await measured(c, inputs[f.key])
    if (!m) return 'unmeasured_media'
    if (tool.maxSecs && m.secs > tool.maxSecs + 0.5) return 'media_too_long'
    if (tool.minSecs && !(m.secs >= tool.minSecs)) return 'media_too_short'
    if (tool.maxP && !(m.short > 0)) return 'unmeasured_media' // taille de l'image inconnue : rien ne garantit la résolution
    if (tool.maxP && m.short > tool.maxP) return 'media_too_large'
  }
  return null
}

// Soumission : contrôle du texte et prix serveur → débit → envoi au fournisseur du modèle (fal ou Runware). Si l'envoi échoue,
// remboursement immédiat.
// « Améliorer » (bouton étincelle des zones de texte) : réécrit l'instruction pour le modèle choisi, écrit un script de voix off
// (kind: 'voice', dans la langue choisie) ou précise le texte d'un modèle de la page Modèles (kind: 'template', workflowId + field).
// Gratuit, MAX_ENHANCE_PER_DAY fois par jour et par compte (30 par défaut, partagé) ; un échec ne compte pas. Le texte est contrôlé
// avant et après, comme une génération. La proposition de références (kind: 'refs') a ses bornes et ses quotas : voir proposeRefs.
app.post('/enhance', notBlocked, async (c) => {
  const req = await c.req.json().catch(() => ({}))
  const kind = ['image', 'edit', 'voice', 'template', 'shots', 'refs'].includes(req.kind) ? req.kind : 'video' // avant les bornes du texte
  if (kind === 'refs') return proposeRefs(c, req)
  const text = typeof req.text === 'string' ? req.text.trim() : ''
  if (text.length < MIN_CHARS || text.length > MAX_CHARS) return c.json({ error: 'invalid_text', min: MIN_CHARS, max: MAX_CHARS }, 400)
  const input = enhanceInput({ text, kind, modelId: req.modelId, language: req.language, workflowId: req.workflowId, field: req.field }, c.env.ENHANCE_MODEL ?? ENHANCE_MODEL)
  if (!input) return c.json({ error: 'not_enhanceable' }, 400) // champ de modèle inconnu ou à garder tel quel, modèle vidéo sans plans multiples
  if (isBlocked(text)) return c.json({ error: 'moderation' }, 422)
  const day = today()
  const quota = await call(c, '/quota/use', { name: 'enhance', day, max: Number(c.env.MAX_ENHANCE_PER_DAY ?? 30) })
  if (!quota.ok) return c.json(quota, 429) // { error: 'daily_limit', max }
  const undo = () => call(c, '/quota/use', { name: 'enhance', day, undo: true })
  let out
  try {
    const r = await fal(c).run(ENHANCE_ENDPOINT, input)
    if (r.error) throw new Error(String(r.error))
    out = kind === 'shots' ? parseShots(r.output, text, shotModel(req.modelId)) : cleanOutput(r.output, text)
  } catch (e) {
    console.error('améliorer', e.message)
    await undo()
    return c.json({ error: 'provider' }, 502)
  }
  if (!out) { await undo(); return c.json({ error: 'provider' }, 502) }
  if (isBlocked(kind === 'shots' ? out.map((p) => p.text).join('\n') : out)) { await undo(); return c.json({ error: 'moderation' }, 422) }
  return c.json({ ...(kind === 'shots' ? { plans: out } : { text: out }), remaining: quota.remaining })
})

/**
 * « Créer les références avec l’IA » : lit le scénario (`text`, REFS_CHARS) d'un modèle à références (`modelId`) et propose les
 * personnages, lieux et objets à créer en image. Requête { kind: 'refs', modelId, text, ratio, have: { images, audios }, existing: [noms] },
 * réponse { refs: [{ kind, name, role, prompt, describe }], look, skipped: [{ name, reason }], remaining }.
 * Essai réservé : REFS_ALLOW (identifiants séparés par des virgules, « * » pour tous ; vide : les administrateurs seulement), 403 sinon.
 * Gratuit, MAX_REFS_PER_DAY fois par jour (10 par défaut, distinct des 30 « Améliorer »). Un échec rend la proposition mais compte dans
 * MAX_REFS_FAILURES_PER_DAY (5 par défaut) : fal facture l'appel même quand la réponse est inutilisable. Au-delà, plus d'appel du jour
 * (429 daily_failures), ou 429 busy si d'autres propositions du compte sont encore en cours (elles occupent le plafond d'avance).
 */
async function proposeRefs(c, req) {
  if (!refsAllowed(c.env.REFS_ALLOW, accountId(c), isAdmin(c))) return c.json({ error: 'refs_not_allowed' }, 403)
  const text = typeof req.text === 'string' ? req.text.trim() : ''
  if (text.length < REFS_CHARS.min || text.length > REFS_CHARS.max) return c.json({ error: 'invalid_text', min: REFS_CHARS.min, max: REFS_CHARS.max }, 400)
  const model = refsModel(req.modelId)
  if (!model) return c.json({ error: 'not_enhanceable' }, 400) // modèle sans images de référence
  const room = refsRoom(model, refsHave(req.have))
  if (!room) return c.json({ error: 'no_room', max: model.caps.references.images }, 400) // plus de place d'image : rien à proposer
  const existing = cleanExisting(req.existing)
  if (isBlocked(text) || isBlocked(existing.join('\n'))) return c.json({ error: 'moderation' }, 422)
  const input = enhanceInput({ text, kind: 'refs', modelId: model.id, room, existing }, c.env.ENHANCE_MODEL ?? ENHANCE_MODEL)
  return limitedText(c, {
    name: 'refs', label: 'références', max: Number(c.env.MAX_REFS_PER_DAY ?? 10), failures: Number(c.env.MAX_REFS_FAILURES_PER_DAY ?? 5),
    async ask() {
      const r = await fal(c).run(ENHANCE_ENDPOINT, input, { timeout: REFS_TIMEOUT })
      if (r.error) throw new Error(String(r.error))
      return parseRefs(r.output, { room, existing, partial: r.partial === true }) // `partial` : sortie coupée à max_tokens, JSON tronqué
    },
    said: (out) => [out.look, ...out.refs.flatMap((r) => [r.name, r.role, r.prompt, r.describe]), ...out.skipped.map((s) => s.name)].join('\n'),
    reply: (out) => out,
  })
}
const BUSY_MAX = 1_000_000

/**
 * Appel gratuit au modèle de texte limité par jour et par compte, avec un plafond d'échecs : propositions de références (`refs`),
 * écriture d'une saison (`season`). Quotas du Durable Object : `<name>` (succès du jour, `max`), `<name>-fail` (échecs du jour,
 * `failures`) et `<name>-busy` (appels en cours). `ask()` appelle fal et rend la réponse lue, ou null si elle est inutilisable (une
 * exception : panne du fournisseur) ; `said(out)` : le texte contrôlé par la modération ; `reply(out)` : le corps rendu, plus `remaining`.
 * Un échec (fournisseur, réponse illisible, modération de la sortie) rend le quota du jour mais reste compté dans les échecs : fal
 * facture l'appel même quand la réponse est inutilisable.
 */
async function limitedText(c, { name, label, max, failures, ask, said, reply }) {
  const day = today()
  // Appels en cours (`<name>-busy`) : un plafond d'échecs atteint à cause d'eux n'est pas « revenez demain » mais « en cours ».
  // Un appel interrompu (Worker arrêté) garde sa place jusqu'au lendemain : le message seul en dépend, jamais un appel de plus.
  const busy = await call(c, '/quota/use', { name: `${name}-busy`, day, max: BUSY_MAX })
  const others = busy.ok ? BUSY_MAX - 1 - busy.remaining : 0
  try {
    // L'échec est compté d'avance et rendu au succès : le plafond tient même pour des appels simultanés, sans lecture à part.
    const fails = await call(c, '/quota/use', { name: `${name}-fail`, day, max: failures })
    if (!fails.ok) return others > 0 ? c.json({ error: 'busy' }, 429) : c.json({ error: 'daily_failures', max: fails.max }, 429)
    const quota = await call(c, '/quota/use', { name, day, max })
    if (!quota.ok) { await call(c, '/quota/use', { name: `${name}-fail`, day, undo: true }); return c.json(quota, 429) } // { error: 'daily_limit', max }
    const failed = async (error, status) => { await call(c, '/quota/use', { name, day, undo: true }); return c.json({ error }, status) } // l'échec reste compté
    let out
    try {
      out = await ask()
    } catch (e) {
      console.error(label, e.message)
      return failed('provider', 502)
    }
    if (!out) return failed('provider', 502)
    if (isBlocked(said(out))) return failed('moderation', 422)
    await call(c, '/quota/use', { name: `${name}-fail`, day, undo: true })
    return c.json({ ...reply(out), remaining: quota.remaining })
  } finally {
    if (busy.ok) await call(c, '/quota/use', { name: `${name}-busy`, day, undo: true })
  }
}

/**
 * Fichiers d'une vidéo à refaire, dans l'ordre des entrées (la source d'une image créée ne va pas au modèle vidéo) : fixes → adresse
 * du modèle (sûre), fournies ou créées → adresse envoyée par l'application pour cet `idx`. Rend { files, trusted } ou { error }
 * (`template_input_missing` et son `idx` : entrée obligatoire absente).
 */
function templateFiles(inputs, given, origin, texts = []) {
  const sent = new Map((Array.isArray(given) ? given : []).filter((x) => Number.isInteger(x?.idx) && typeof x.url === 'string').map((x) => [x.idx, x.url]))
  const files = {}
  const trusted = []
  const elements = []
  const references = []
  // Jetons « @Element2 », « @Image2 » : numérotés dans l'ordre de chaque famille. Une facultative omise ne doit être suivie d'aucune
  // autre de sa famille (sinon les suivantes changeraient de numéro) : la première omise est alors demandée.
  const family = (i) => (i.slot === 'element' ? 'element' : i.slot === 'reference' ? i.kind : null)
  const skipped = {}
  const tokens = slotTokens(inputs)
  const joined = texts.filter((x) => typeof x === 'string').join('\n')
  const cites = (tok) => new RegExp(`${tok}(?!\\d)`).test(joined)
  for (const i of [...inputs].sort((a, b) => a.idx - b.idx)) {
    if (i.slot === 'source') continue
    const f = family(i)
    let url
    if (i.mode === 'fixed') {
      if (!i.file) return { error: { error: 'template_input_missing', idx: i.idx } }
      url = `${origin}/files/${i.file}`
      trusted.push(url)
    } else {
      url = sent.get(i.idx)
      if (!url) {
        if (!(i.mode === 'user' && i.optional)) return { error: { error: 'template_input_missing', idx: i.idx } }
        // Omise mais citée par le texte (« @Element2 ») : le fournisseur recevrait un jeton sans fichier.
        if (tokens[i.idx] && cites(tokens[i.idx])) return { error: { error: 'template_input_missing', idx: i.idx } }
        if (f) skipped[f] ??= i.idx
        continue
      }
    }
    if (f && skipped[f] != null) return { error: { error: 'template_input_missing', idx: skipped[f] } }
    if (i.slot === 'start') files.startImageUrl = url
    else if (i.slot === 'end') files.endImageUrl = url
    else if (i.slot === 'audio') files.audioUrl = url
    else if (i.slot === 'element') elements.push({ kind: i.kind, url })
    else if (i.slot === 'reference') references.push({ kind: i.kind, url })
  }
  if (elements.length) files.elements = elements
  if (references.length) { files.references = references; files.task = 'reference' }
  return { files, trusted }
}

app.post('/jobs', async (c) => {
  let req = await c.req.json()
  // Vidéo à refaire par Genjutsu : la source (la vidéo du modèle), sa durée et la consigne viennent de D1 ; l'application ne fournit
  // que les photos (une par rôle, dans l'ordre) et la résolution.
  // Un administrateur essaie aussi les modèles non publiés (« Essayer sur mon compte »), facturés normalement.
  let tpl = null
  if (req.kind === 'tool' && req.template != null) {
    if (!c.env.DB) return c.json({ error: 'db_unavailable' }, 503)
    tpl = await templateSource(c.env.DB, req.template, { unpublished: isAdmin(c) })
    if (!tpl || tpl.tool !== req.modelId) return c.json({ error: 'unknown_template' }, 400)
    const images = req.inputs?.images
    if (!Array.isArray(images) || images.length !== tpl.roles.length) return c.json({ error: 'invalid_file_url' }, 400)
    req.inputs = { images, resolution: req.inputs?.resolution, video: `${new URL(c.req.url).origin}/files/${tpl.sourceKey}`, prompt: tpl.prompt }
  }
  // Vidéo à refaire par le générateur de vidéos : ses entrées font foi. Les fichiers fixes sont ceux du modèle (servis par /files, sûrs) ;
  // l'application ne fournit que ses entrées à elle (`templateInputs`, adresses fal) ; tout autre fichier envoyé est ignoré.
  let trusted = tpl ? [req.inputs.video] : []
  if (req.kind === 'video' && req.template != null) {
    if (!c.env.DB) return c.json({ error: 'db_unavailable' }, 503)
    const vt = await videoTemplate(c.env.DB, req.template, { unpublished: isAdmin(c) })
    if (!vt) return c.json({ error: 'unknown_template' }, 400)
    if (req.modelId !== vt.modelId) return c.json({ error: 'template_model_mismatch' }, 400)
    const built = templateFiles(vt.inputs, req.templateInputs, new URL(c.req.url).origin, Array.isArray(req.plans) ? req.plans.map((p) => p?.text) : [])
    if (built.error) return c.json(built.error, 400)
    const { templateInputs, startImageUrl, endImageUrl, audioUrl, elements, references, task, ...rest } = req
    req = { ...rest, ...built.files }
    trusted = built.trusted
  }
  // Vidéo dont la durée est celle de l'audio fourni : le prix suit la durée mesurée au téléversement (POST /uploads), jamais celle
  // qu'annonce l'application. Audio fixe d'un modèle (fichier du serveur) : mesuré dans R2 ; format non mesuré : durée maximale.
  const fromAudio = req.kind === 'video' ? VIDEO_MODELS.find((m) => m.id === req.modelId)?.caps.duration.fromAudio : null
  if (fromAudio && typeof req.audioUrl === 'string') {
    if (trusted.includes(req.audioUrl)) {
      const secs = await fixedSecs(c.env.FILES, req.audioUrl.slice(`${new URL(c.req.url).origin}/files/`.length))
      req = { ...req, secs: secs > 0 ? audioBilledSecs(fromAudio, secs) : fromAudio.max }
    } else {
      const m = await measured(c, req.audioUrl)
      if (!(m?.secs > 0)) return c.json({ error: 'unmeasured_media' }, 400)
      // Au-dessus du maximum : même marge que les outils (un MP3 mesuré par ses trames dépasse un peu la durée qu'affiche le navigateur).
      if (m.secs < fromAudio.min - 0.05 || m.secs > fromAudio.max + 0.5) return c.json({ error: 'invalid_duration' }, 400)
      req = { ...req, secs: audioBilledSecs(fromAudio, m.secs) }
    }
  }
  // Outil facturé à la seconde de sa source (Genjutsu) : la durée mesurée au téléversement fixe le prix (sans mesure : la durée maximale).
  const bySecs = req.kind === 'tool' && !tpl ? findTool(req.modelId)?.bySecs : null
  const src = bySecs && typeof req.inputs?.[bySecs] === 'string' ? await measured(c, req.inputs[bySecs]) : null
  const price = priceJob(req, { secs: tpl ? tpl.secs : src?.secs, trusted })
  if (!price.ok) return c.json({ error: price.error }, 400)
  const texts = req.kind === 'video' ? req.plans.map((p) => p.text)
    : req.kind === 'tool' ? price.model.inputs.filter((f) => f.type === 'text').map((f) => req.inputs?.[f.key] ?? '')
      : req.kind === 'workflow' ? Object.values(req.inputs ?? {}).filter((v) => typeof v === 'string') : [req.prompt ?? '']
  if (isBlocked(checkedText(req, texts))) return c.json({ error: 'moderation' }, 422)
  // Garde-fou tant qu'il n'y a ni connexion ni plafond par compte : on refuse une seule demande très coûteuse.
  const cap = Number(c.env.MAX_JOB_COST ?? 600) // 600 : une vidéo Genjutsu de 20 s en 720p (environ 490 cauris) passe
  if (price.cost > cap) return c.json({ error: 'too_expensive', max: cap }, 400)
  // Sans clé Runware, ses modèles sont refusés avant tout débit : les servir chez fal coûterait plus que leur prix au catalogue.
  if (onRunware(price.model) && !c.env.RUNWARE_KEY) return c.json({ error: 'provider_unavailable' }, 503)
  if (onHiggsfield(price.model) && !c.env.HIGGSFIELD_KEY) return c.json({ error: 'provider_unavailable' }, 503)
  if (req.kind === 'tool' && !tpl) { // la source d'un modèle est mesurée d'avance (template_genjutsu.secs)
    const issue = await mediaIssue(c, price.model, req.inputs ?? {})
    if (issue) return c.json({ error: issue }, 400)
  }

  const id = crypto.randomUUID()
  // Clé de demande : la même demande rejouée (double clic, nouvel essai après une coupure) ne coûte qu'une fois, et rend toujours la
  // même génération, même échouée (jamais un second envoi au fournisseur sous la même clé).
  const key = typeof req.requestId === 'string' && /^[\w.-]{8,80}$/.test(req.requestId) ? req.requestId : null
  const provider = onRunware(price.model) ? 'runware' : onHiggsfield(price.model) ? 'higgsfield' : 'fal'
  const endpoint = endpointFor(price.model, req)
  const origin = new URL(c.req.url).origin
  // Réservation : la place, le débit et la génération (`submitting` : pas encore envoyée) sont écrits par une seule requête du compte.
  // Si la suite s'arrête quand même (Worker interrompu, erreur), le réveil du compte la fait échouer et la rembourse (voir SUBMIT_DEADLINE).
  const draft = { id, kind: req.kind, modelId: price.model.id, provider, endpoint, cost: price.cost, count: price.count, status: 'IN_QUEUE', submitting: true, origin, createdAt: Date.now(), ...requestOf(req, texts) }
  // Génération déjà enregistrée (même clé, ou terminée pendant l'envoi) : rendue avec son vrai statut, 202 si elle est encore active.
  const existing = (job, balance, extra = {}) => c.json({ ...view(job), cost: job.cost ?? price.cost, balance, ...extra }, isActive(job) ? 202 : 200)
  const r = await call(c, '/job/reserve', { key, max: Number(c.env.MAX_ACTIVE_JOBS ?? 6), job: draft })
  if (r.existing) return existing(r.job ?? { id: r.existing, status: 'IN_QUEUE' }, r.balance, { deduped: true })
  // { error: 'too_many_active', max }, compte bloqué, ou { error: 'insufficient', missing } : le message que l'interface affiche déjà
  if (!r.ok) return c.json(r, r.error === 'account_blocked' ? 403 : r.error === 'too_many_active' ? 429 : 402)

  // La suite (envoi au fournisseur, enregistrement, échec remboursé) est confiée à waitUntil : si le client coupe pendant l'envoi,
  // elle va quand même au bout, et la génération acceptée par le fournisseur est enregistrée et suivie (le nouvel essai avec la même
  // clé, ou l'historique, la retrouve) au lieu d'être remboursée par le réveil alors que le fournisseur la facture.
  // Limite : après la coupure, waitUntil ne laisse qu'environ 30 s. Un envoi qui traîne plus longtemps retombe sur le réveil
  // (SUBMIT_DEADLINE : échec et remboursement, sans annulation chez le fournisseur).
  const finish = async () => {
    let sub
    try {
      const withUser = { ...req, count: price.count, endUserId: accountId(c) }
      sub = provider === 'runware' ? await runware(c).submit(runwareInput(price.model, withUser))
        : provider === 'higgsfield' ? await higgsfield(c).submit(endpoint, buildInput(req.kind, price.model, withUser), { idempotencyKey: id })
        : await fal(c).submit(endpoint, buildInput(req.kind, price.model, withUser), { webhookUrl: await falWebhook(c, origin, id) })
    } catch (e) {
      console.error(`submit ${provider}`, e.message)
      const policy = e?.isContentPolicy === true // FalError, RunwareError ou HiggsfieldError
      // Remboursée et notée FAILED d'un coup : la génération existe, le nouvel essai de l'interface (même clé) et son suivi la retrouvent.
      const back = await call(c, '/job/fail', { jobId: id, failure: policy ? 'moderation' : 'provider' })
      return c.json({ error: policy ? 'moderation' : 'provider', refunded: back.refunded ?? back.job?.refund ?? 0, balance: back.balance }, policy ? 422 : 502)
    }

    // Runware n'a pas de file visible ni d'annulation : la génération est « en cours » dès l'envoi (et une annulation n'est pas remboursée).
    const status = provider === 'runware' ? 'IN_PROGRESS' : 'IN_QUEUE'
    const { submitting, ...kept } = draft
    const job = { ...kept, status, ...(provider === 'runware' ? { startedAt: Date.now() } : {}), ...sub }
    let put
    try {
      put = await call(c, '/job/put', job)
    } catch (e) {
      await providerCancel(c.env, job) // jamais enregistrée : le réveil rembourse la réservation, on tente d'arrêter le fournisseur
      throw e
    }
    // Refusée : échouée par le réveil (envoi trop long) ou annulée par l'administration entre-temps, donc déjà remboursée.
    if (put.ok === false) {
      await providerCancel(c.env, job)
      return existing(put.job ?? job, (await call(c, '/balance')).balance)
    }
    return c.json({ jobId: id, status, cost: price.cost, balance: r.balance }, 202)
  }
  // Jamais rejetée (waitUntil ne doit pas recevoir de rejet) : l'erreur est rendue à la route, qui la relance comme avant.
  const work = finish().then((res) => ({ res }), (err) => ({ err }))
  try { c.executionCtx.waitUntil(work) } catch { /* tests, ou pas de contexte d'exécution : la route attend elle-même */ }
  const out = await work
  if (out.err) throw out.err
  return out.res
})

// `timeout` (délai dépassé, voir jobs.js) est présenté comme `provider` : c'est le message que l'interface connaît (« n'a pas répondu à temps »).
const view = (job, extra = {}) => ({ jobId: job.id, status: job.status, outputs: job.outputs, failure: job.failure === 'timeout' ? 'provider' : job.failure, refund: job.refund ?? 0, ...extra })
const ended = (job) => !isActive(job)

// Suivi par l'interface : on fait avancer la génération tant qu'elle est active (voir jobs.js ; le webhook et le réveil du compte aussi).
app.get('/jobs/:id', async (c) => {
  const job = await account(c).fetch(`https://account/job/get?id=${c.req.param('id')}`).then((r) => r.json())
  if (!job) return c.json({ error: 'not_found' }, 404)
  if (ended(job)) return c.json(view(job, { balance: (await call(c, '/balance')).balance }))
  try {
    const { job: next, balance, ...extra } = await advanceJob({ env: c.env, acct: (path, body) => call(c, path, body), accountId: accountId(c), origin: new URL(c.req.url).origin, job })
    return c.json(view(next, { ...extra, balance: balance ?? (await call(c, '/balance')).balance }))
  } catch (e) {
    console.error(`suivi ${job.provider ?? 'fal'}`, e.message) // erreur passagère : l'interface réessaiera
    return c.json({ error: 'upstream' }, 502)
  }
})

// Fichiers générés, conservés dans R2. Accès par adresse (non devinable) tant qu'il n'y a pas de comptes.
app.get('/files/*', (c) => serveFile(c.env.FILES, c.req.path.slice('/files/'.length), c.req.raw.headers))

// Annulation : remboursement complet si la génération n'a pas commencé ; sinon le fournisseur la facture, rien n'est remboursé.
// Avec `?queued=1`, une génération déjà commencée n'est pas annulée (rendue telle quelle).
// Runware ne sait pas annuler : la génération continue chez lui (et lui est payée), on cesse seulement de la suivre.
app.post('/jobs/:id/cancel', async (c) => {
  const getJob = () => account(c).fetch(`https://account/job/get?id=${c.req.param('id')}`).then((r) => r.json())
  let job = await getJob()
  if (!job) return c.json({ error: 'not_found' }, 404)
  if (job.status !== 'IN_QUEUE' && job.status !== 'IN_PROGRESS') return c.json(view(job))
  // Fichiers en cours de copie : terminée chez le fournisseur, elle va se terminer ; ni annulation chez lui ni ici (le Durable Object
  // refuse aussi, pour une copie commencée après cette lecture).
  const storing = (j) => j.storingAt && Date.now() - j.storingAt < STORING
  const balance = async () => (await call(c, '/balance')).balance
  // En cours d'envoi au fournisseur : pas encore annulable (l'annuler ici la noterait CANCELED pendant que le fournisseur la démarre).
  if (job.submitting) return c.json(view(job, { balance: await balance() }))
  if (storing(job)) return c.json(view({ ...job, status: 'IN_PROGRESS' }, { balance: await balance() }))
  // L'état enregistré peut dater (il n'avance qu'au suivi, au webhook ou au réveil) : on relit d'abord l'état chez le fournisseur,
  // comme l'annulation de l'administration. Runware : jamais remboursé ni annulé chez lui, rien à relire.
  if (job.provider !== 'runware') {
    try {
      await advanceJob({ env: c.env, acct: (path, body) => call(c, path, body), accountId: accountId(c), origin: job.origin ?? new URL(c.req.url).origin, job })
    } catch (e) {
      console.error(`suivi avant annulation ${job.provider ?? 'fal'}`, e.message)
      // Terminée chez le fournisseur mais résultat illisible pour l'instant : l'annuler perdrait ses fichiers, elle reste en cours.
      if (e.completedAtProvider) return c.json(view({ ...job, status: 'IN_PROGRESS' }, { balance: await balance() }))
      // Autre erreur passagère : état inconnu. L'annulation continue ; elle n'est remboursée que si le fournisseur la confirme.
    }
    job = (await getJob()) ?? job
    if (ended(job)) return c.json(view(job, { balance: await balance() })) // terminée pendant ce suivi : rendue telle quelle
    if (storing(job)) return c.json(view({ ...job, status: 'IN_PROGRESS' }, { balance: await balance() }))
  }
  // `?queued=1` (« Arrêter les images en attente ») : seulement si elle attend encore ; déjà en cours, elle continue et sera livrée.
  if (c.req.query('queued') === '1' && job.status !== 'IN_QUEUE') return c.json(view(job, { balance: await balance() }))
  const confirmed = await providerCancel(c.env, job)
  // En file mais annulation en erreur chez le fournisseur : l'annuler ici ferait payer une génération jamais reçue. Elle reste
  // active et suivie (ni remboursée ni perdue) ; l'utilisateur peut réannuler.
  if (confirmed === null && job.status === 'IN_QUEUE') return c.json(view(job, { balance: await balance() }))
  // Vérification, remboursement et CANCELED en une requête du compte : terminée entre-temps (webhook, suivi), elle reste telle quelle.
  // Remboursée seulement si elle est encore en file et que le fournisseur a confirmé l'annulation.
  const r = await call(c, '/job/cancel', { jobId: job.id, user: true, refundable: job.status === 'IN_QUEUE' && confirmed === true })
  return c.json(view(r.job ?? job, { balance: r.balance ?? (await balance()) }))
})

/**
 * Adresse du webhook fal d'une génération : `?k=<jeton opaque>` (compte et génération chiffrés, voir sealWebhook dans jobs.js), pour
 * que ni fal ni les journaux qui gardent l'adresse ne voient le compte. Sans WEBHOOK_SECRET, pas de webhook.
 */
async function falWebhook(c, origin, jobId) {
  if (!c.env.WEBHOOK_SECRET) return undefined
  return `${origin}/webhooks/fal?${new URLSearchParams({ k: await sealWebhook(c.env.WEBHOOK_SECRET, accountId(c), jobId) })}`
}

/**
 * Compte et génération d'un appel du webhook fal, ou null : jeton opaque `k`, ou ancienne forme `a`, `j`, `t` (HMAC) des générations
 * envoyées avant ce changement, acceptée jusqu'à LEGACY_UNTIL seulement (legacy.js).
 */
async function falHookTarget(secret, { k, a, j, t }) {
  if (!secret) return null
  if (k) return openWebhook(secret, k)
  if (legacyOpen() && a && j && sameToken(t, await webhookToken(secret, a, j))) return { accountId: a, jobId: j }
  return null
}

/**
 * Webhook de fal : la génération est terminée chez fal. Le corps n'est pas lu : on fait avancer la génération comme le suivi, en
 * relisant l'état et le résultat chez fal avec notre clé ; le jeton de l'adresse prouve que c'est bien notre génération.
 * La suite (copie dans R2, remboursement) se fait après la réponse ; si elle échoue, le réveil du compte la reprendra.
 */
app.post('/webhooks/fal', async (c) => {
  const hook = await falHookTarget(c.env.WEBHOOK_SECRET, c.req.query())
  if (!hook) return c.json({ error: 'unauthorized' }, 401)
  const { accountId: a, jobId: j } = hook
  const stub = accountStub(c.env, a)
  const acct = async (path, body) => (await stub.fetch(`https://account${path}`, { method: 'POST', body: JSON.stringify(body) })).json()
  const job = await stub.fetch(`https://account/job/get?id=${encodeURIComponent(j)}`).then((r) => r.json())
  if (!job || !isActive(job)) return c.json({ ok: true })
  const work = advanceJob({ env: c.env, acct, accountId: a, origin: job.origin ?? new URL(c.req.url).origin, job }).catch((e) => console.error('webhook fal', e.message))
  let ctx = null
  try { ctx = c.executionCtx } catch { /* tests : pas de contexte d'exécution */ }
  if (ctx) ctx.waitUntil(work)
  else await work
  return c.json({ ok: true })
})

// ── Recharges Mobile Money (paygate) ──────────────────────────────────────────
// Le prix vient du catalogue (packs), jamais du navigateur. La recharge est enregistrée dans le compte avant l'appel à paygate,
// avec la référence et le compte dans `metadata` : le webhook sait ainsi quel compte créditer, même s'il arrive avant notre réponse.

const paygate = (c) => (c.env.PAYGATE_URL && c.env.PAYGATE_KEY ? paygateClient({ url: c.env.PAYGATE_URL, key: c.env.PAYGATE_KEY }) : null)
const topupCountries = (env) => (env.TOPUP_COUNTRIES ?? 'BF').split(',').map((s) => s.trim()).filter((k) => TOPUP_COUNTRIES[k])
const getTopup = (c, ref) => account(c).fetch(`https://account/topup/get?ref=${encodeURIComponent(ref)}`).then((r) => r.json())
const PRE_AUTH_CODE = /^[A-Za-z0-9]{3,16}$/

/** Pays, opérateur et numéro (E.164) d'une demande, ou l'erreur à renvoyer. */
function payer(c, { country = 'BF', operator, phone }) {
  if (!topupCountries(c.env).includes(country)) return { error: 'unsupported_country' }
  if (!TOPUP_COUNTRIES[country].operators.includes(operator)) return { error: 'invalid_operator' }
  const e164 = toE164(phone, country)
  return e164 ? { country, operator, phone: e164 } : { error: 'invalid_phone' }
}

/** Retour de Wave (https seulement) : TOPUP_RETURN_URL, sinon la première origine https du site + /recharge/retour. */
function returnUrls(env, reference) {
  const base = env.TOPUP_RETURN_URL ?? (() => { const o = allowedOrigins(env).find((x) => x.startsWith('https://')); return o && `${o}/recharge/retour` })()
  if (!base?.startsWith('https://')) return {}
  const u = (result) => `${base}${base.includes('?') ? '&' : '?'}ref=${reference}&result=${result}`
  return { successUrl: u('success'), failedUrl: u('failed') }
}

// Erreur paygate → réponse : sa clé ou une adresse fausse sont nos pannes (502) ; le reste (montant, numéro…) est renvoyé tel quel.
const ours = (e) => !(e instanceof PaygateError) || e.status >= 500 || e.status === 401 || e.status === 404

// Avant d'afficher le bouton de paiement : ce moyen marche-t-il pour ce numéro, avec quelles limites et quelle validation (`authType`).
// Le numéro voyage dans le corps (POST) : une adresse est gardée par les journaux du Worker, un corps non. Le GET avec le numéro
// dans l'adresse reste accepté le temps qu'un site déjà chargé (d'avant ce changement) soit remplacé, jusqu'à LEGACY_UNTIL (legacy.js),
// puis 410 ; à retirer à la version suivante.
app.post('/topups/options', notBlocked, async (c) => topupOptions(c, await c.req.json().catch(() => ({}))))
app.get('/topups/options', async (c, next) => (legacyOpen() ? next() : c.json({ error: 'gone' }, 410)), notBlocked, async (c) => topupOptions(c, c.req.query()))

async function topupOptions(c, q) {
  if (!q || typeof q !== 'object') q = {}
  const pg = paygate(c)
  if (!pg) return c.json({ error: 'payments_not_configured' }, 503)
  const who = payer(c, q)
  if (who.error) return c.json({ error: who.error }, 400)
  const amount = q.pack ? findPack(q.pack)?.fcfa : q.amount ? Number(q.amount) : undefined
  if (amount !== undefined && !(Number.isInteger(amount) && amount > 0)) return c.json({ error: 'invalid_amount' }, 400)
  try {
    return c.json({ ...(await pg.methods({ operator: who.operator, phone: who.phone, amount })), country: who.country, operator: who.operator, phone: who.phone })
  } catch (e) {
    if (ours(e)) { console.error('moyens paygate', e.message); return c.json({ error: 'provider' }, 502) }
    return c.json({ error: e.code }, e.status)
  }
}

app.get('/topups', async (c) => c.json({ topups: (await account(c).fetch('https://account/topup/list').then((r) => r.json())).map(topupView) }))

// Recharge : pack du catalogue → enregistrement → encaissement paygate. Orange Burkina exige d'abord un code à usage unique :
// paygate répond 422 sans rien créer, la recharge passe en `awaiting_code`, et on renvoie la même demande avec `reference` et `preAuthCode`.
app.post('/topups', notBlocked, async (c) => {
  const pg = paygate(c)
  if (!pg) return c.json({ error: 'payments_not_configured' }, 503)
  const req = await c.req.json().catch(() => ({}))
  const pack = findPack(req.pack)
  if (!pack) return c.json({ error: 'unknown_pack' }, 400)
  const who = payer(c, req)
  if (who.error) return c.json({ error: who.error }, 400)
  const code = typeof req.preAuthCode === 'string' && req.preAuthCode.trim() ? req.preAuthCode.trim() : null
  if (code && !PRE_AUTH_CODE.test(code)) return c.json({ error: 'invalid_pre_auth_code' }, 400)

  let topup
  let ctx = null // mesure publicitaire (Meta) : une nouvelle recharge, avec l'accord seulement
  if (req.reference) {
    // Nouvel essai (code reçu, ou coupure réseau) : mêmes détails, sinon paygate refuserait ; une recharge déjà lancée ne se relance pas.
    topup = typeof req.reference === 'string' ? await getTopup(c, req.reference) : null
    if (!topup) return c.json({ error: 'not_found' }, 404)
    const same = topup.pack === pack.id && topup.phone === who.phone && topup.operator === who.operator
    if (!same || (topup.status !== 'pending' && topup.status !== 'awaiting_code')) return c.json({ error: 'cannot_retry', topup: topupView(topup) }, 409)
  } else {
    const now = Date.now()
    ctx = await metaFrom(c, req.meta)
    topup = { reference: newReference(now), pack: pack.id, amountFcfa: pack.fcfa, jetons: pack.jetons, operator: who.operator, phone: who.phone, country: who.country, status: 'pending', createdAt: now, updatedAt: now, ...(ctx ? { meta: ctx } : {}) }
    const opened = await call(c, '/topup/open', { topup, max: Number(c.env.MAX_OPEN_TOPUPS ?? 3) })
    if (!opened.ok) return c.json(opened, opened.error === 'account_blocked' ? 403 : 429) // { error: 'too_many_open', max }
    // Gardé avec la recharge pour l'achat (`Purchase`, envoyé par le Durable Object au crédit), effacé dès qu'elle se termine.
    if (ctx) await background(c, emitMeta(c.env, async () => [await topupEvent('InitiateCheckout', { uid: accountId(c), topup, ctx })]))
  }

  const patch = (fields) => call(c, '/topup/patch', { reference: topup.reference, from: ['pending', 'awaiting_code'], ...fields })
  let payment
  try {
    payment = await pg.collect({
      reference: topup.reference, amount: topup.amountFcfa, rail: 'mobile_money', operator: topup.operator, phone: topup.phone,
      metadata: { account: accountId(c), pack: topup.pack }, ...(code ? { preAuthCode: code } : {}), ...returnUrls(c.env, topup.reference),
    })
  } catch (e) {
    if (ours(e)) {
      // Rien ne dit que paygate n'a pas enregistré le paiement : on garde `pending`, un nouvel essai avec la même référence est sans risque.
      console.error('encaissement paygate', e.message)
      return c.json({ error: 'provider', topup: topupView(topup) }, 502)
    }
    if (e.code === 'pre_auth_code_required') {
      const r = await patch({ status: 'awaiting_code', codeInstructions: e.detail.codeInstructions ?? null })
      return c.json({ topup: topupView(r.topup ?? topup) })
    }
    if (e.code === 'invalid_pre_auth_code') return c.json({ error: e.code, topup: topupView(topup) }, 400) // rien n'est créé : on peut retaper le code
    if (e.status === 409) return c.json({ error: e.code, topup: topupView(topup) }, 409) // déjà créé chez paygate avec d'autres détails : le webhook dira la suite
    const r = await patch({ status: 'failed', failure: e.code })
    return c.json({ error: e.code, min: e.detail.min, max: e.detail.max, topup: topupView(r.topup ?? topup) }, e.status)
  }
  const out = await call(c, '/topup/apply', { reference: topup.reference, payment })
  return c.json({ topup: topupView(out.topup), balance: out.balance }, 201)
})

// Suivi par l'interface. Le webhook fait foi ; s'il tarde (plus de 30 s), on lit le paiement chez paygate, au plus toutes les 10 s.
app.get('/topups/:reference', async (c) => {
  let t = await getTopup(c, c.req.param('reference'))
  if (!t) return c.json({ error: 'not_found' }, 404)
  const pg = paygate(c)
  const now = Date.now()
  if (pg && (t.status === 'processing' || t.status === 'pending') && now - t.createdAt > 30_000 && now - (t.checkedAt ?? 0) > 10_000) {
    t = (await recheckTopup({ pg, acct: (path, body) => call(c, path, body), topup: t, now })).topup // voir topups.js
  }
  return c.json({ topup: topupView(t), balance: (await call(c, '/balance')).balance })
})

// Confirmations de paygate. Signature vérifiée sur le corps brut ; au moins une fois et dans le désordre : tout est idempotent
// (crédit par référence), et un 2xx rapide évite les nouvelles tentatives. Les jetons crédités sont ceux enregistrés, jamais recalculés.
const PAYMENT_EVENTS = ['payment.completed', 'payment.failed', 'payment.expired']
app.post('/webhooks/payments', async (c) => {
  const secret = c.env.PAYGATE_WEBHOOK_SECRET
  if (!secret) return c.json({ error: 'payments_not_configured' }, 503)
  const raw = await c.req.text()
  if (!(await verifySignature(secret, raw, c.req.header('paygate-signature') ?? null))) return c.json({ error: 'bad_signature' }, 401)
  let event
  try { event = JSON.parse(raw) } catch { return c.json({ error: 'invalid_json' }, 400) }
  const p = event?.data
  if (event?.type === 'payment.mismatch') console.error('paygate : paiement non conforme, rien n’est crédité', event.id, p?.reference)
  if (!PAYMENT_EVENTS.includes(event?.type)) return c.json({ ok: true, ignored: event?.type ?? null }) // ping, payment.unknown (versements), types futurs

  const uid = p?.metadata?.account
  if (typeof uid !== 'string' || !/^[\w-]{3,100}$/.test(uid) || typeof p.reference !== 'string') {
    console.error('webhook paygate sans compte', event.id)
    return c.json({ ok: true, ignored: 'no_account' })
  }
  const stub = accountStub(c.env, uid)
  const res = await stub.fetch('https://account/topup/apply', { method: 'POST', body: JSON.stringify({ reference: p.reference, payment: p, late: event.late === true }) })
  if (res.status === 404) { console.error('webhook paygate : recharge inconnue', p.reference); return c.json({ ok: true, ignored: 'unknown_reference' }) }
  const out = await res.json()
  if (out.mismatch) console.error('paygate : montant différent de la recharge, rien n’est crédité', p.reference, p.amount)
  if (out.credited && out.topup.late) console.warn('paygate : paiement tardif crédité', p.reference)
  return c.json({ ok: true })
})

app.route('/template-uploads', templateUploadApp({ isAdminId: (env, uid) => admins(env).includes(uid) }))
app.route('/admin', adminApp({ accountStub, paygate: (env) => paygate({ env }), providerCancel }))

// Erreur imprévue dans une route : Hono la transforme en réponse 500 sans la relancer, donc l'enveloppe Sentry du Worker
// (withSentry, voir worker.js) ne la voit pas. On l'envoie ici (sans effet si Sentry n'est pas actif), puis la même réponse.
app.onError((err, c) => {
  captureException(err)
  console.error(err)
  return c.text('Internal Server Error', 500)
})

export default app
