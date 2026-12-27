import { captureException, setUser } from '@sentry/cloudflare'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { AuthError, verifyClerkToken } from './auth.js'
import { falClient } from './fal.js'
import { legacyOpen } from './legacy.js'
import { STORING, advanceJob, isActive, openWebhook, providerCancel, sameToken, webhookToken } from './jobs.js'
import { TOPUP_COUNTRIES, findPack, toE164 } from '@studio/catalog/packs'
import { BRIEF_CHARS, REFS_CHARS, enhanceMax } from '@studio/catalog/text'
import { allowedSeconds, assumedBrief, episodeSeconds, isDirect, isNarrated, scriptBrief, sequencesOf } from '@studio/catalog/episodes'
import { isStills } from '@studio/catalog/stills'
import { addFavorite, assetView, catalog, deleteAsset, getAsset, insertUpload, ITEM_ID, listAssets, listFavorites, listTemplates, purgeFile, removeFavorite, reviveUpload, SCOPES } from './library.js'
import { mediaInfo } from './media.js'
import { ENHANCE_ENDPOINT, ENHANCE_MODEL, MIN_CHARS, REFS_TIMEOUT, citedNames, cleanExisting, cleanEnglish, cleanOutput, enhanceInput, fitBrief, longBrief, parseRefs, parseShots, splitEnglish, wantsEnglish, refsAllowed, refsHave, refsModel, refsRoom, shotModel, today, textInput } from './enhance.js'
import { ledgerOf } from './mirror.js'
import { isBlocked } from './moderation.js'
import { PaygateError, paygateClient, verifySignature } from './paygate.js'
import { serveFile, uploadKey } from './storage.js'
import { newReference, recheckTopup, topupView } from './topups.js'
import { avatarUrl, ensureUser, getUser, markWelcomed } from './users.js'
import { hasPaid, recordSource, referralCode, sourceOf } from './share.js'
import { KINDS as PRODUCTION_KINDS, PRODUCTION_ID, createProduction, getProduction, listProductions, updateProduction } from './productions.js'
import { IDEA_TIMEOUT, IDEA_WRITERS, SEASON_MIN_CONCEPT, SEASON_TIMEOUT, SEASON_WRITERS, parseIdea } from './season.js'
import { WRITE_MARGIN } from './writes.js'
import { adminApp, admins, isAdmin } from './admin.js'
import { emitMeta, markRegistration, metaConfig, metaConsent, metaContext, registrationEvent, topupEvent } from './meta.js'
import { handleUserCreated, verifySvix } from './clerk.js'
import { templateUploadApp } from './adminTemplates.js'
import { englishPairs } from './english.js'
import { REQUEST_KEY, createJob, jobView, refreshJob } from './createJob.js'
import {
  SCRIPT_TIMEOUT, SCRIPT_TIMEOUT_STILLS, episodeHook, episodeOf, generable, generateEpisode, getEpisode, isMultiPart, isRunningRow, askedFor, askedText, directTooLong, launchFiles, listEpisodes, listEpisodesView, putScript, removeProduction, runningIn, scriptInput,
  scriptParts, scriptScreened,
} from './episodes.js'

export { Account } from './account-do.js'

/**
 * API du studio. Le navigateur ne parle jamais à fal : tout passe ici (prix serveur, débit, appel, remboursement).
 * Chaque route (hors /health, /files et les webhooks) exige un jeton de session Clerk ; le compte est le `sub` du jeton. En local
 * (ENV=dev) sans CLERK_ISSUER, un compte `demo` unique sert à développer sans connexion. Les fichiers restent chez fal
 * (adresses temporaires) tant que R2 n'est pas branché. Une génération avance par l'interrogation de l'interface, par le webhook
 * de fal (si WEBHOOK_SECRET est réglé) et par le réveil du Durable Object du compte : elle se termine même page fermée (voir jobs.js).
 * Quand le bucket R2 (`FILES`) existe, chaque sortie y est copiée à la fin de la génération et servie par `/files/…`.
 * Les jetons s'achètent en FCFA par Mobile Money via paygate (`/topups`) ; paygate confirme par `/webhooks/payments` (signé).
 * Clerk signale les comptes créés par `/webhooks/clerk` (signé par Svix) : inscription transmise à Meta avec l'accord (clerk.js).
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
/**
 * Contexte d'une génération (voir createJob.js) pris dans la requête : compte, origine des adresses /files, administrateur, Durable
 * Object du compte (POST et GET), tâches de fond. Le webhook de fal construit le sien (sans requête de l'utilisateur).
 */
const jobCtx = (c) => ({
  env: c.env, uid: accountId(c), origin: new URL(c.req.url).origin, admin: isAdmin(c),
  acct: (path, body) => call(c, path, body),
  read: (path) => account(c).fetch(`https://account${path}`).then((r) => r.json()),
  waitUntil: (p) => { try { c.executionCtx.waitUntil(p) } catch { /* tests, ou pas de contexte d'exécution : l'appelant attend lui-même */ } },
})
const reply = (c, { status, body }) => c.json(body, status)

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

// Inscription à signaler à Meta : le site la demande après la connexion, avec l'accord seulement. Envoyée une fois par compte depuis
// le serveur, dans les 24 h qui suivent sa création (table `meta_events`), par cette demande ou par le webhook Clerk s'il est passé
// avant ; la réponse donne au pixel du site le même identifiant d'événement (le compte haché) tant que le compte est récent.
// Sans API Conversions configurée, rien n'est écrit : l'inscription reste à signaler si elle l'est plus tard, dans les 24 h.
app.post('/me/registration', async (c) => {
  if (!metaConfig(c.env)) return c.json({ ok: true, registered: false, reason: 'not_configured' })
  if (!c.env.DB) return c.json({ error: 'db_unavailable' }, 503)
  const body = await c.req.json().catch(() => ({}))
  if (!metaConsent(body?.meta)) return c.json({ ok: true, registered: false, reason: 'no_consent' })
  const id = accountId(c)
  const out = await markRegistration(c.env.DB, id)
  if (!out.ok) return c.json(out, 404)
  const { email, first, ...view } = out
  if (first) {
    const ctx = await metaFrom(c, body.meta, c.get('claims')?.email ?? email) // e-mail du jeton, sinon celui du profil
    if (ctx) await background(c, emitMeta(c.env, async () => [await registrationEvent({ uid: id, eventId: out.eventId, ctx })]))
  }
  return c.json(view)
})

// Accord retiré dans le site (« Refuser ») : le contexte gardé avec les recharges du compte (adresse IP, navigateur, cookies du pixel)
// est effacé tout de suite ; une recharge lancée avant ne sera pas signalée à Meta quand elle sera payée. L'inscription mise en attente
// par le webhook de Clerk est annulée (le site l'envoie aussi à la connexion d'un navigateur qui a refusé, voir clerk.js).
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

// Productions (D1, voir productions.js) : podcast, série courte, série faceless, conte animé et, plus tard, pub, clip… L'état du panneau, gardé d'un appareil à l'autre.
// Une production d'un autre compte est introuvable (404), jamais interdite : son existence n'est pas révélée. Écritures derrière notBlocked.
// Corps JSON de 1 Mo au plus (413 too_large), illisible ou autre chose qu'un objet : 400 bad_request (jamais un 500 ni un 503).
// La borne compte des octets et tient avant toute lecture complète : content-length annoncé trop grand → refus sans lire ; sans
// content-length (envoi par morceaux) ou s'il ment, le flux est lu morceau par morceau et coupé dès que 1 Mo est dépassé.
const MAX_PRODUCTION_BODY = 1024 * 1024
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
// Une génération d'épisode en cours (clips ou fusions) : 409 running, rien n'est supprimé (ses clips restent suivis et payés, sa
// vidéo arrive dans Créations). Sinon la production part avec ses scripts et l'état de ses épisodes (les vidéos restent dans Créations),
// en une transaction conditionnée à l'absence d'exécution en cours : un lancement simultané ne peut pas s'y glisser (voir
// removeProduction et startRun dans episodes.js).
app.delete('/productions/:id', notBlocked, withDb(async (c, db) => {
  const id = c.req.param('id')
  const uid = accountId(c)
  if (!PRODUCTION_ID.test(id)) return c.json({ error: 'not_found' }, 404)
  if (await runningIn(db, uid, id)) return c.json({ error: 'running' }, 409) // réponse rapide ; removeProduction revérifie atomiquement
  const done = await removeProduction(jobCtx(c), db, uid, id)
  if (done === 'running') return c.json({ error: 'running' }, 409)
  if (done === 'not_found') return c.json({ error: 'not_found' }, 404)
  return c.json({ ok: true })
}))
/**
 * Écritures par l'IA (saison, script d'épisode) : l'appel à fal dure 90 à 150 s, plus qu'une connexion mobile ne tient. La route
 * contrôle la demande, la confie au Durable Object du compte (`/write/start` : fiche et quotas d'un bloc, voir writes.js) et répond ;
 * le réveil du compte fait l'appel, garde le résultat et règle les quotas, que le client soit encore là ou non.
 * `wait` faux (corps `{ async: true }`) : 202 { write } aussitôt, le site suit la fiche (GET …/writes/:wid) ; aussi quand la demande
 * rejoint une écriture déjà en cours pour la même cible. `wait` vrai (ancien site encore ouvert dans un onglet, sans `async`) : la
 * route attend ici la fin de la fiche, relue chaque seconde pendant le délai de l'appel plus WRITE_MARGIN et WRITE_WAIT_EXTRA au plus
 * (au-delà : 502 provider, l'écriture continue), puis répond exactement comme avant : 200 avec le résultat et `remaining`, ou l'erreur
 * de la fiche avec son code. Si ce client coupe, l'écriture se termine et se règle quand même, et la fiche n'est pas marquée vue :
 * elle l'est seulement quand la réponse part (voir `answered`), pour que le site rouvert retrouve le résultat que personne n'a reçu.
 * Refus du compte : le 429 d'avant, corps compris (`busy` ; `daily_failures { max }` ; `daily_limit { ok: false, max }`).
 */
const WRITE_WAIT_EVERY = 1000
const WRITE_WAIT_EXTRA = 5000
const WRITE_ID = /^[\w-]{1,64}$/
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms) })
const readAccount = (c, path) => account(c).fetch(`https://account${path}`).then((r) => r.json())
/**
 * La réponse de l'attente (même corps JSON, même code, même type qu'avec `c.json`), qui marque la fiche vue (`seen`) au moment où elle
 * part, pas avant. Marquée avant de répondre, une fiche dont le client venait de couper (réseau mobile) n'était plus reproposée à la
 * réouverture du projet : la saison, gardée nulle part ailleurs, était perdue. Jamais marquée, une saison bien reçue par l'ancien
 * site serait intégrée une seconde fois par le site rechargé, par-dessus les retouches faites depuis.
 * Le corps est donc un flux en deux temps, lu à la demande (`highWaterMark: 0`, rien n'est préparé d'avance) : le runtime prend le
 * JSON, l'écrit au client, puis revient chercher la suite ; c'est là que la fiche est marquée, puis le flux fermé. Client parti :
 * la réponse n'est pas lue, ou son écriture échoue et le flux est annulé, et la fiche reste à voir. (Vérifié sur workerd : client
 * présent → marquée ; client parti pendant l'attente, avec ou sans `waitUntil` en cours → flux annulé, pas marquée.) Reste le cas
 * qu'aucun serveur ne voit : la connexion morte sans le dire, où les octets partent dans le vide.
 */
function answered(c, body, status, seen) {
  const bytes = new TextEncoder().encode(JSON.stringify(body))
  let sent = false
  const stream = new ReadableStream({
    async pull(controller) {
      if (!sent) { sent = true; controller.enqueue(bytes); return }
      try { await seen() } catch (e) { console.error('écriture IA (vue)', e?.message) } // pas marquée : reproposée à la réouverture
      controller.close()
    },
  }, { highWaterMark: 0 })
  return c.body(stream, status, { 'Content-Type': 'application/json' })
}
async function startWrite(c, { wait, ...write }) {
  const started = await call(c, '/write/start', { ...write, day: today() })
  if (!started.ok) {
    const { ok, status, ...body } = started
    return c.json(body.error === 'daily_limit' ? { ok, ...body } : body, status)
  }
  if (!wait) return c.json({ write: started.write }, 202)
  const read = `/write/get?id=${encodeURIComponent(started.write.id)}&production=${encodeURIComponent(write.production)}`
  const until = Date.now() + write.task.timeout + WRITE_MARGIN + WRITE_WAIT_EXTRA
  let w = started.write
  while (w?.status === 'running' && Date.now() < until) {
    await sleep(WRITE_WAIT_EVERY)
    w = await readAccount(c, read)
  }
  if (!w || w.status === 'running') return c.json({ error: 'provider' }, 502)
  // Lue par ce client, elle ne sera pas reproposée à la réouverture ; s'il a coupé avant, elle le sera (voir `answered`).
  const seen = () => call(c, '/write/seen', { id: w.id, production: write.production })
  if (w.status === 'failed') {
    const { error, status, ...extra } = w.error
    return answered(c, { ...extra, error }, status, seen)
  }
  const { id, name, ep, status, startedAt, ...result } = w
  return answered(c, result, 200, seen) // { season, remaining } ou { episode, script, remaining, title? }
}
const wantsAsync = async (c) => (await c.req.json().catch(() => null))?.async === true

/**
 * « Écrire la saison avec l’IA » (podcast, série courte, série faceless ou conte animé, voir SEASON_WRITERS dans season.js) : lit la production enregistrée (le site
 * sauvegarde d'abord) et propose un titre et un résumé pour chacun de ses `format.episodes` épisodes. Corps {} ou { async: true }.
 * Avec `async` : 202 { write } (fiche à suivre, voir startWrite) ; sans : 200 { season: [{ id, title, summary }], remaining }, comme
 * avant. La saison n'est pas enregistrée dans D1 : le site l'intègre à son document, que la sauvegarde automatique écrit (PATCH), sans
 * conflit de version ; la fiche la garde WRITE_KEEP, pour le site qui rouvre le projet après une coupure.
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
  // Podcast et série : les épisodes déjà générés restent (le site les garde à leur place) ; la saison s'écrit autour d'eux.
  const ran = isNarrated(production.kind) ? null : new Set((await listEpisodes(db, accountId(c), id)).filter((r) => r.run_id).map((r) => r.ep_id))
  const made = ran ? d.season.map((e, i) => ({ ...e, n: i + 1 })).filter((e) => ran.has(e.id)) : []
  const input = writer.input({ ...production, made }, c.env.ENHANCE_MODEL ?? ENHANCE_MODEL)
  return startWrite(c, {
    name: 'season', production: production.id, ep: null, wait: !(await wantsAsync(c)),
    max: Number(c.env.MAX_SEASON_PER_DAY ?? 5), failures: Number(c.env.MAX_SEASON_FAILURES_PER_DAY ?? 5),
    task: { input, timeout: SEASON_TIMEOUT, kind: production.kind, n: d.format.episodes },
  })
}))
/**
 * « Proposer une idée avec l’IA » (vidéo faceless ou conte animé, voir IDEA_WRITERS dans season.js) : lit la production enregistrée (le
 * site sauvegarde d'abord) et propose UNE idée de vidéo ou de conte, différente de celles déjà dans sa saison (leurs titres et leurs
 * résumés partent dans le prompt). Corps {} (rien n'en est lu). 200 { idea: { title, summary }, remaining } : une ligne chacun, titre de
 * 70 caractères au plus, résumé de 220 au plus. Rien n'est enregistré : le site met l'idée dans son document (le résumé d'une unité de
 * la saison), que la sauvegarde automatique écrit (PATCH).
 * 404 not_found (absente ou d'un autre compte), 400 not_writable (autre `kind`), 422 moderation (entrée, avant tout quota ; ou sortie,
 * l'échec reste compté). Appel court (IDEA_TIMEOUT), fait dans la requête comme les références (voir limitedValue).
 * Gratuit, aucun débit, avec ses propres compteurs (`idea`, `idea-fail`), jamais ceux de la saison ni du script : MAX_IDEA_PER_DAY idées
 * par jour et par compte (30 par défaut, 429 daily_limit), MAX_IDEA_FAILURES_PER_DAY échecs (5 par défaut, 429 daily_failures, ou 429
 * busy si d'autres propositions du compte sont en cours) ; panne ou réponse illisible : 502 provider.
 */
app.post('/productions/:id/idea', notBlocked, withDb(async (c, db) => {
  const id = c.req.param('id')
  const production = PRODUCTION_ID.test(id) ? await getProduction(db, accountId(c), id) : null
  if (!production) return c.json({ error: 'not_found' }, 404)
  const writer = Object.hasOwn(IDEA_WRITERS, production.kind) ? IDEA_WRITERS[production.kind] : null
  if (!writer) return c.json({ error: 'not_writable' }, 400)
  if (isBlocked(writer.screened(production).join('\n'))) return c.json({ error: 'moderation' }, 422)
  const input = writer.input(production, c.env.ENHANCE_MODEL ?? ENHANCE_MODEL)
  return limitedText(c, {
    name: 'idea', label: 'idée', max: Number(c.env.MAX_IDEA_PER_DAY ?? 30), failures: Number(c.env.MAX_IDEA_FAILURES_PER_DAY ?? 5),
    ttl: IDEA_TIMEOUT + LEASE_MARGIN,
    async ask() {
      const r = await fal(c).run(ENHANCE_ENDPOINT, textInput(input), { timeout: IDEA_TIMEOUT })
      if (r.error) throw new Error(String(r.error))
      return parseIdea(r.output, { partial: r.partial === true, limits: writer.limits, numbered: writer.numbered }) // `partial` : sortie coupée
    },
    said: (idea) => `${idea.title}\n${idea.summary}`,
    reply: (idea) => ({ idea }),
  })
}))
// Suivi d'une écriture par l'IA de cette production (saison ou script) : 200 { write: { id, name, ep, status: 'running'|'done'|'failed',
// startedAt, …résultat et `remaining` (terminée), error: { error, status, … } (en échec) } } ; 404 write_not_found si elle est inconnue,
// effacée ou d'une autre production. Une lecture du Durable Object, sans D1 : interrogée toutes les deux secondes par le site. Simple
// lecture : pas derrière `notBlocked`.
app.get('/productions/:id/writes/:wid', async (c) => {
  const { id, wid } = c.req.param()
  const write = PRODUCTION_ID.test(id) && WRITE_ID.test(wid) ? await readAccount(c, `/write/get?id=${wid}&production=${id}`) : null
  return write ? c.json({ write }) : c.json({ error: 'write_not_found' }, 404)
})
// Le site a vu la fin de l'écriture (résultat intégré ou erreur affichée) : elle ne lui sera plus reproposée à la réouverture du
// projet. Rejouée, inconnue ou déjà effacée : 200 aussi. Rien n'est créé : pas derrière `notBlocked` non plus.
app.post('/productions/:id/writes/:wid/seen', async (c) => {
  const { id, wid } = c.req.param()
  if (PRODUCTION_ID.test(id) && WRITE_ID.test(wid)) await call(c, '/write/seen', { id: wid, production: id })
  return c.json({ ok: true })
})

// ── Épisodes (« Générer l'épisode N », podcast, série courte, vidéo faceless et conte animé) : voir episodes.js et le README (contrat complet) ──
const ownProduction = async (c, db) => {
  const id = c.req.param('id')
  return PRODUCTION_ID.test(id) ? getProduction(db, accountId(c), id) : null
}
const EP_ID = /^[\w-]{1,40}$/
/**
 * Demandes dont viennent les scripts d'une production. Un script d'avant ces empreintes est tenu pour tiré de la demande telle
 * qu'elle est à cette première lecture (durée et modèle de sa dernière génération, s'il y en a une), et c'est gardé : une demande changée
 * ensuite, puis rouverte plus tard, appelle bien un nouveau script. Podcast et série : une vidéo déjà « à régénérer » à cette première
 * lecture a un script d'avant sa description actuelle ; il n'est tenu pour tiré d'aucune demande, la refaire en écrit un nouveau. De même
 * un script écrit pour plusieurs clips (une à plusieurs minutes), sauf podcast en autant de séquences : trop long pour un clip unique.
 */
const CLIP_CHARS_MAX = 20 // par seconde : un script de clip en demande 10 à 13, tout compris (scriptChars)
async function scriptBriefs(c, production, view) {
  const kept = await readAccount(c, `/write/briefs?production=${production.id}`)
  const { kind, data } = production
  const assumed = {}
  for (const e of view.episodes) {
    const ep = data.season.find((x) => x.id === e.id)
    if (!ep || kept[e.id] || !String(e.script ?? '').trim()) continue
    const ran = isStills(e.run?.model) ? view.defaultModel : e.run?.model
    const modelId = view.models.some((m) => m.id === ran) ? ran : view.defaultModel
    if (e.stale && !isDirect(kind)) { assumed[e.id] = assumedBrief('?', e.script); continue }
    const secs = e.run?.seconds ?? episodeSeconds(kind, data, modelId)
    const stills = isStills(modelId)
    const n = sequencesOf(kind, e.run?.seconds ? { format: { sequences: e.run.sequences } } : data)
    if (!stills && (!allowedSeconds(kind, secs / n, modelId) || (n === 1 && isMultiPart(e.script)) || e.script.length > secs * CLIP_CHARS_MAX)) { assumed[e.id] = assumedBrief('?', e.script); continue }
    const at = { ...data, format: { ...data.format, ...(stills ? { minutes: secs / 60 } : { seconds: secs / n, ...(kind === 'podcast' ? { sequences: n } : {}) }) } }
    assumed[e.id] = assumedBrief(scriptBrief({ kind, data: at, ep, modelId }), e.script)
  }
  if (!Object.keys(assumed).length) return kept
  return call(c, '/write/briefs', { production: production.id, assumed })
}
// L'état de chaque épisode (les exécutions en cours avancent au passage), les modèles proposés et leur devis pour cette production,
// plus `writes` : ses écritures par l'IA en cours, ou terminées et pas encore vues (saison comprise), pour que le site reprenne leur
// suivi en rouvrant le projet, sans autre requête. Une lecture du Durable Object, faite AVANT celle de D1 : une écriture de script
// listée `done` a donc déjà son script dans les épisodes rendus avec elle. Si cette lecture échoue, elle est refaite une fois ; encore
// en échec, 503 : `writes: []` voudrait dire « plus rien en cours » au site, qui laisserait partir le texte retenu pendant une écriture.
app.get('/productions/:id/episodes', withDb(async (c, db) => {
  const production = await ownProduction(c, db)
  if (!production) return c.json({ error: 'not_found' }, 404)
  if (!generable(production.kind)) return c.json({ error: 'not_generable' }, 400)
  const listed = () => readAccount(c, `/write/list?production=${production.id}`)
  const writes = await listed().catch((e) => { console.error('écritures IA (liste)', e.message); return listed() })
  const view = await listEpisodesView(jobCtx(c), db, production)
  // La demande dont vient chaque script (`briefs`), pour savoir s'il sert encore ou s'il faut en écrire un autre.
  const briefs = view.status === 200 ? { briefs: await scriptBriefs(c, production, view.body).catch(() => ({})) } : {}
  return reply(c, view.status === 200 ? { ...view, body: { ...view.body, writes, ...briefs } } : view)
}))
// Le script d'un épisode, écrit ou modifié par l'utilisateur (vide : effacé) : gratuit, scriptMax(kind) caractères au plus.
app.put('/productions/:id/episodes/:ep/script', notBlocked, withDb(async (c, db) => {
  const production = await ownProduction(c, db)
  if (!production) return c.json({ error: 'not_found' }, 404)
  if (!EP_ID.test(c.req.param('ep'))) return c.json({ error: 'episode_not_found' }, 404)
  return reply(c, await putScript(jobCtx(c), db, production, c.req.param('ep'), await c.req.json().catch(() => null)))
}))
// « Écrire le script avec l'IA » : gratuit, MAX_SCRIPT_PER_DAY par jour et par compte (30 par défaut), MAX_SCRIPT_FAILURES_PER_DAY
// échecs (5 par défaut). Corps { model? } ou { model?, async: true } : avec `async`, 202 { write } (fiche à suivre, voir startWrite) ;
// sans, 200 { episode, script, remaining } comme avant. Le script écrit remplace celui de l'épisode : il est enregistré dans D1 par le
// réveil du compte, même si le client n'est plus là. Refus du modèle : 422 refused { reason }. Unité sans titre ni résumé : 400
// episode_empty (une idée seule, dans le résumé, suffit). Le modèle propose aussi un titre, rendu avec
// le script (`title`, une ligne de 70 caractères au plus, 60 pour une série, absent s'il n'y en a pas d'utilisable) dans le corps 200 comme dans la fiche ;
// il n'est pas enregistré dans la production : le site le met dans sa saison.
// `launch: { requestId, resolution, expectedCost, files? }` (avec `async` et `model`) : une fois le script enregistré, le
// compte lance lui-même la génération (generateEpisode, mêmes contrôles), page ouverte ou non ; son issue est rendue avec l'écriture
// (`launch`). Refus immédiats : 409 running, 402 insufficient, 400 pour des fichiers que le modèle ne prend pas.
app.post('/productions/:id/episodes/:ep/script', notBlocked, withDb(async (c, db) => {
  const production = await ownProduction(c, db)
  if (!production) return c.json({ error: 'not_found' }, 404)
  const epId = c.req.param('ep')
  if (!EP_ID.test(epId)) return c.json({ error: 'episode_not_found' }, 404)
  const { ep, error } = episodeOf(production, epId)
  if (error) return reply(c, error)
  if (!`${ep.title}${ep.summary}`.trim()) return c.json({ error: 'episode_empty' }, 400)
  const body = await c.req.json().catch(() => ({}))
  const { parts, engine, error: bad } = scriptParts(production, typeof body?.model === 'string' ? body.model : undefined)
  if (bad) return reply(c, bad)
  // Vidéo faceless ou animation en un seul clip, et pub : la demande part telle quelle au modèle vidéo, aucune IA n'écrit de script.
  const direct = isDirect(production.kind) && engine === 'clips' ? askedText(ep) : null
  if (production.kind === 'pub' && !direct) return c.json({ error: 'episode_empty' }, 400)
  if (isBlocked(scriptScreened(production, ep, { direct: Boolean(direct) }).join('\n'))) return c.json({ error: 'moderation' }, 422)
  const n = production.data.season.findIndex((e) => e.id === epId) + 1
  const modelId = typeof body?.model === 'string' ? body.model : undefined
  let launch = null
  if (body?.launch != null) {
    // « Générer la vidéo » en un clic : le lancement est contrôlé tout de suite pour ce qui peut l'être, puis fait après le script.
    const l = body.launch
    if (typeof l !== 'object' || body.async !== true || typeof modelId !== 'string') return c.json({ error: 'bad_request' }, 400)
    if (typeof l.requestId !== 'string' || !REQUEST_KEY.test(l.requestId)) return c.json({ error: 'invalid_request_id' }, 400)
    if (!Number.isFinite(l.expectedCost)) return c.json({ error: 'bad_request' }, 400)
    const { files, error: badFiles } = launchFiles(production, modelId, l.files)
    if (badFiles) return reply(c, badFiles)
    // Demande envoyée telle quelle, trop longue pour ce modèle : dit tout de suite, avant de l'enregistrer comme script.
    const over = direct && directTooLong(production, ep, n, modelId, files)
    if (over) return reply(c, over)
    const row = await getEpisode(db, accountId(c), production.id, epId)
    if (isRunningRow(row)) return c.json({ error: 'running' }, 409)
    const { balance } = await readAccount(c, '/balance')
    if (Number.isFinite(balance) && balance < l.expectedCost) return c.json({ error: 'insufficient', balance, cost: l.expectedCost }, 402)
    const { origin, admin } = jobCtx(c)
    launch = { requestId: l.requestId, model: modelId, resolution: typeof l.resolution === 'string' ? l.resolution : undefined, expectedCost: l.expectedCost, fresh: true, files, english: englishPairs(l.english, BRIEF_CHARS), origin, admin, asked: askedFor(production, ep) }
  }
  const input = direct ? null : scriptInput(production, ep, n, parts, c.env.ENHANCE_MODEL ?? ENHANCE_MODEL, { engine })
  return startWrite(c, {
    name: 'script', production: production.id, ep: epId, wait: body?.async !== true,
    max: Number(c.env.MAX_SCRIPT_PER_DAY ?? 30), failures: Number(c.env.MAX_SCRIPT_FAILURES_PER_DAY ?? 5),
    // « Images + voix off » : un script plus long (blocs d’images et narration), donc plus de temps.
    task: { ...(direct ? { direct } : { input }), timeout: engine === 'stills' ? SCRIPT_TIMEOUT_STILLS : SCRIPT_TIMEOUT, kind: production.kind, n: parts.length, engine,
      brief: scriptBrief({ kind: production.kind, data: production.data, ep, modelId }), ...(launch ? { launch } : {}) },
  })
}))
// Lance (ou reprend après un échec) la génération payante d'un épisode : { requestId, model, resolution, expectedCost, fresh? }.
app.post('/productions/:id/episodes/:ep', notBlocked, withDb(async (c, db) => {
  const production = await ownProduction(c, db)
  if (!production) return c.json({ error: 'not_found' }, 404)
  if (!EP_ID.test(c.req.param('ep'))) return c.json({ error: 'episode_not_found' }, 404)
  return reply(c, await generateEpisode(jobCtx(c), db, production, c.req.param('ep'), await c.req.json().catch(() => ({}))))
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

// « Améliorer » (bouton étincelle des zones de texte) : réécrit l'instruction pour le modèle choisi, écrit un script de voix off
// (kind: 'voice', dans la langue choisie) ou précise le texte d'un modèle de la page Modèles (kind: 'template', workflowId + field).
// La demande d'une vidéo faceless ou d'une animation (kind: 'brief', minutes, ou seconds pour un clip animé), ou celle d'un épisode de podcast ou de série (`show`,
// seconds ; `cites` : les noms que « @ » y cite), est précisée pour l'IA qui en écrira le script ; déjà longue, elle est gardée en entier (longBrief).
// Un texte qui part tel quel à un modèle d'image ou de vidéo revient aussi en anglais (`english`, ou par plan) : l'application le rend avec
// la génération, et c'est lui que le modèle reçoit (voir english.js).
// Gratuit, MAX_ENHANCE_PER_DAY fois par jour et par compte (30 par défaut, partagé) ; un échec ne compte pas. Le texte est contrôlé
// avant et après, comme une génération. La proposition de références (kind: 'refs') a ses bornes et ses quotas : voir proposeRefs.
app.post('/enhance', notBlocked, async (c) => {
  const req = await c.req.json().catch(() => ({}))
  const kind = ['image', 'edit', 'voice', 'template', 'shots', 'refs', 'brief'].includes(req.kind) ? req.kind : 'video' // avant les bornes du texte
  if (kind === 'refs') return proposeRefs(c, req)
  const text = typeof req.text === 'string' ? req.text.trim() : ''
  const max = enhanceMax(kind)
  if (text.length < MIN_CHARS || text.length > max) return c.json({ error: 'invalid_text', min: MIN_CHARS, max }, 400)
  const long = kind === 'brief' && longBrief(text, req.show)
  const input = enhanceInput({ text, kind, modelId: req.modelId, language: req.language, workflowId: req.workflowId, field: req.field, minutes: req.minutes, show: req.show, seconds: req.seconds, cites: req.cites, format: req.format }, c.env.ENHANCE_MODEL ?? ENHANCE_MODEL)
  if (!input) return c.json({ error: 'not_enhanceable' }, 400) // champ de modèle inconnu ou à garder tel quel, modèle vidéo sans plans multiples
  if (isBlocked(text)) return c.json({ error: 'moderation' }, 422)
  const day = today()
  const quota = await call(c, '/quota/use', { name: 'enhance', day, max: Number(c.env.MAX_ENHANCE_PER_DAY ?? 30) })
  if (!quota.ok) return c.json(quota, 429) // { error: 'daily_limit', max }
  const undo = () => call(c, '/quota/use', { name: 'enhance', day, undo: true })
  let out
  let english = null // la même réponse en anglais, pour le modèle d'image ou de vidéo ; absente, le texte part tel quel
  try {
    const r = await fal(c).run(ENHANCE_ENDPOINT, textInput(input), long ? { timeout: REFS_TIMEOUT } : undefined)
    if (r.error) throw new Error(String(r.error))
    if (kind === 'shots') out = parseShots(r.output, text, shotModel(req.modelId))
    else {
      const two = wantsEnglish({ ...req, kind }) ? splitEnglish(r.output, r.partial === true) : { text: r.output, english: null }
      out = cleanOutput(two.text, text, kind === 'brief' ? max * 2 : max, kind === 'brief' ? citedNames(text, req.cites) : [])
      // Une longue demande n'est jamais remplacée par une réponse coupée (jetons épuisés), résumée, ou plus longue que le champ : elle reste telle quelle.
      if (long && ((r.partial === true && two.text === r.output) || out?.length < text.length * 0.7)) throw new Error('longue demande raccourcie')
      if (long && out?.length > max) { await undo(); return c.json({ error: 'brief_full', max }, 422) }
      if (kind === 'brief') out = fitBrief(out)
      english = cleanEnglish(two.english, two.text, out, max)
    }
  } catch (e) {
    console.error('améliorer', e.message)
    await undo()
    return c.json({ error: 'provider' }, 502)
  }
  if (!out) { await undo(); return c.json({ error: 'provider' }, 502) }
  if (isBlocked(kind === 'shots' ? out.flatMap((p) => [p.text, p.english ?? '']).join('\n') : `${out}\n${english ?? ''}`)) { await undo(); return c.json({ error: 'moderation' }, 422) }
  return c.json({ ...(kind === 'shots' ? { plans: out } : { text: out, ...(english ? { english } : {}) }), remaining: quota.remaining })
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
    ttl: REFS_TIMEOUT + LEASE_MARGIN,
    async ask() {
      const r = await fal(c).run(ENHANCE_ENDPOINT, textInput(input), { timeout: REFS_TIMEOUT })
      if (r.error) throw new Error(String(r.error))
      return parseRefs(r.output, { room, existing, partial: r.partial === true }) // `partial` : sortie coupée à max_tokens, JSON tronqué
    },
    said: (out) => [out.look, ...out.refs.flatMap((r) => [r.name, r.role, r.prompt, r.describe]), ...out.skipped.map((s) => s.name)].join('\n'),
    reply: (out) => out,
  })
}
const LEASE_MARGIN = 30_000 // ajouté au délai de l'appel : au-delà, une requête interrompue ne compte plus parmi les appels en cours

/**
 * Appel gratuit au modèle de texte, fait dans la requête, limité par jour et par compte, avec un plafond d'échecs : les propositions de
 * références (`refs`) et d'idée de vidéo ou de conte (`idea`). (La saison et le script d'épisode, plus longs, passent par le réveil du compte : voir startWrite et writes.js.)
 * Quotas du Durable Object : `<name>` (succès du jour, `max`) et `<name>-fail` (échecs du jour, `failures`) ; les appels en cours sont
 * des baux (`/lease/take`, `ttl` : le délai de l'appel plus LEASE_MARGIN). `ask()` appelle fal et rend la réponse lue, ou null si elle
 * est inutilisable (une exception : panne du fournisseur) ; `said(out)` : le texte contrôlé par la modération.
 * Rend { value, remaining } ou { response } (l'erreur à renvoyer).
 * Un échec (fournisseur, réponse illisible, modération de la sortie) rend le quota du jour mais reste compté dans les échecs : fal
 * facture l'appel même quand la réponse est inutilisable.
 * Tout le travail est confié au runtime (waitUntil) puis attendu : si le client coupe pendant l'appel, ce qui rend le quota et le bail
 * a encore 30 s pour se faire.
 */
async function limitedValue(c, { name, label, max, failures, ttl, ask, said }) {
  const work = (async () => {
    const day = today()
    // Appels en cours (baux) : un plafond d'échecs atteint à cause d'eux n'est pas « revenez demain » mais « en cours ».
    // Le bail d'un appel interrompu (Worker arrêté) expire seul : le message ne dit plus « en cours » jusqu'au lendemain.
    const lease = await call(c, '/lease/take', { name, ttl })
    const others = lease.ok ? lease.others : 0
    try {
      // L'échec est compté d'avance et rendu au succès : le plafond tient même pour des appels simultanés, sans lecture à part.
      const fails = await call(c, '/quota/use', { name: `${name}-fail`, day, max: failures })
      if (!fails.ok) return { response: others > 0 ? c.json({ error: 'busy' }, 429) : c.json({ error: 'daily_failures', max: fails.max }, 429) }
      const quota = await call(c, '/quota/use', { name, day, max })
      if (!quota.ok) { await call(c, '/quota/use', { name: `${name}-fail`, day, undo: true }); return { response: c.json(quota, 429) } } // { error: 'daily_limit', max }
      // L'échec reste compté.
      const failed = async (error, status) => { await call(c, '/quota/use', { name, day, undo: true }); return { response: c.json({ error }, status) } }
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
      return { value: out, remaining: quota.remaining }
    } finally {
      if (lease.ok) await call(c, '/lease/drop', { name, id: lease.id })
    }
  })()
  try { c.executionCtx.waitUntil(work) } catch { /* tests, ou pas de contexte d'exécution : attendu ci-dessous */ }
  return work
}
/** limitedValue, puis la réponse : `reply(out)` (le corps rendu), plus `remaining`. */
async function limitedText(c, { reply, ...opts }) {
  const r = await limitedValue(c, opts)
  return r.response ?? c.json({ ...reply(r.value), remaining: r.remaining })
}

// Soumission : contrôle du texte et prix serveur → débit → envoi au fournisseur du modèle (fal, Runware ou Higgsfield). Si l'envoi
// échoue, remboursement immédiat. Voir createJob.js (aussi appelé par le serveur pour les clips et les fusions d'un épisode).
app.post('/jobs', async (c) => reply(c, await createJob(jobCtx(c), await c.req.json())))

const view = jobView
const ended = (job) => !isActive(job)

// Suivi par l'interface : on fait avancer la génération tant qu'elle est active (voir jobs.js ; le webhook et le réveil du compte aussi).
app.get('/jobs/:id', async (c) => reply(c, await refreshJob(jobCtx(c), c.req.param('id'))))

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
  const read = (path) => stub.fetch(`https://account${path}`).then((r) => r.json())
  const job = await read(`/job/get?id=${encodeURIComponent(j)}`)
  if (!job || (!isActive(job) && !job.episode)) return c.json({ ok: true })
  const origin = job.origin ?? new URL(c.req.url).origin
  // Génération d'un épisode : une fois terminée, l'épisode avance (fusion suivante lancée, vidéo prête, échec), sans attendre une lecture.
  const ep = { env: c.env, uid: a, origin, admin: false, acct, read, waitUntil: (p) => { try { c.executionCtx.waitUntil(p) } catch { } } }
  const work = (async () => {
    const next = isActive(job) ? (await advanceJob({ env: c.env, acct, accountId: a, origin, job })).job : job
    if (next?.episode) await episodeHook(ep, c.env.DB, next)
  })().catch((e) => console.error('webhook fal', e.message))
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
// Webhook de Clerk (signé par Svix, voir clerk.js) : `user.created` signale l'inscription à Meta (après 15 min d'attente) avec l'accord
// que le site a rangé dans la tentative d'inscription, même quand le lien de connexion s'ouvre dans un autre navigateur. Les autres types sont ignorés (200).
// Une erreur (base absente) rend 503 : Svix renvoie le message plus tard.
app.post('/webhooks/clerk', async (c) => {
  const secret = c.env.CLERK_WEBHOOK_SECRET
  if (!secret) return c.json({ error: 'clerk_webhook_not_configured' }, 503)
  const raw = await c.req.text()
  const headers = { id: c.req.header('svix-id'), timestamp: c.req.header('svix-timestamp'), signature: c.req.header('svix-signature') }
  if (!(await verifySvix(secret, headers, raw))) return c.json({ error: 'bad_signature' }, 401)
  let event
  try { event = JSON.parse(raw) } catch { return c.json({ error: 'invalid_json' }, 400) }
  if (event?.type !== 'user.created') return c.json({ ok: true, ignored: event?.type ?? null })
  if (!c.env.DB) return c.json({ error: 'db_unavailable' }, 503)
  // Traité avant de répondre : un échec (mise en attente, Meta, retrait chez Clerk) rend 500, et Svix renvoie le message (voir clerk.js).
  // L'inscription est mise en attente dans le Durable Object du compte, qui l'envoie 15 min plus tard sauf accord retiré entre-temps.
  const defer = c.env.ACCOUNT ? async (uid, pending) => {
    const res = await accountStub(c.env, uid).fetch('https://account/signup/defer', { method: 'POST', body: JSON.stringify(pending) })
    if (!res.ok) throw new Error(`compte ${res.status}`)
    return res.json()
  } : null
  const { retry, ...out } = await handleUserCreated(c.env, c.env.DB, event.data, Date.now(), { defer })
  return c.json(out, out.ok ? 200 : retry ? 500 : 400)
})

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
