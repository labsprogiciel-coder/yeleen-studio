/**
 * Client de l'API du studio (apps/api). Le navigateur ne parle jamais à fal : tout passe par l'API,
 * qui calcule le prix, débite les jetons, appelle fal et rembourse en cas d'échec.
 * Sans `VITE_API_URL`, `apiEnabled` est faux et l'application reste sur le moteur simulé.
 */
const BASE = import.meta.env?.VITE_API_URL?.replace(/\/$/, '')
export const apiEnabled = Boolean(BASE)
/** Adresse publique d'un fichier du bucket servi par l'API (`/files/<clé>`), ou null sans API. */
export const fileUrl = (key) => (BASE ? `${BASE}/files/${key}` : null)

export class ApiError extends Error {
  constructor(status, body) {
    super(body?.error ?? `HTTP ${status}`)
    this.status = status
    this.body = body ?? {}
  }
}

// Fournisseur du jeton de session Clerk (installé par lib/auth.jsx) ; absent en développement sans Clerk.
let tokenGetter = null
export const setTokenGetter = (fn) => { tokenGetter = fn }
async function authHeader() {
  if (!tokenGetter) return {}
  try {
    const token = await tokenGetter()
    return token ? { authorization: `Bearer ${token}` } : {}
  } catch { return {} } // jeton introuvable : l'API répondra 401 et l'interface invitera à se reconnecter
}

async function request(path, init) {
  const signal = init?.signal
  let res
  try {
    res = await fetch(`${BASE}${path}`, { headers: { 'content-type': 'application/json', ...(await authHeader()) }, ...init })
  } catch {
    throw signal?.aborted ? aborted() : new ApiError(0, { error: 'unreachable' }) // annulé, ou API éteinte / hors réseau
  }
  const body = await res.json().catch(() => ({}))
  if (signal?.aborted) throw aborted()
  if (!res.ok) throw new ApiError(res.status, body)
  return body
}

// Un envoi `keepalive` (page qui se ferme ou passe en arrière-plan) est refusé par les navigateurs au-delà de 64 Ko : plus lourd, il part comme
// un envoi ordinaire, qui aboutit tant que la page vit ; la copie de secours (productionSaver.js) couvre le reste.
const KEEPALIVE_MAX = 60_000
export const keepaliveOf = (body, asked) => (asked && new TextEncoder().encode(body).length <= KEEPALIVE_MAX ? { keepalive: true } : {})
const sendProduction = (path, method, data, keepalive) => { const body = JSON.stringify(data); return request(path, { method, body, ...keepaliveOf(body, keepalive) }) }

export const api = {
  wallet: () => request('/wallet'),
  createJob: (spec) => request('/jobs', { method: 'POST', body: JSON.stringify(spec) }),
  job: (id) => request(`/jobs/${id}`),
  /** Arrêt d'une génération ; `queued` : seulement si elle attend encore (déjà commencée, le serveur la laisse continuer). */
  cancelJob: (id, { queued = false } = {}) => request(`/jobs/${id}/cancel${queued ? '?queued=1' : ''}`, { method: 'POST' }),
  /**
   * Recharges Mobile Money : moyen disponible pour ce numéro, lancement (ou nouvel essai avec `reference` et `preAuthCode`), suivi, historique.
   * Le numéro part dans le corps, pas dans l'adresse (gardée par les journaux de l'API), sauf repli vers une API d'avant ce changement
   * (`postOrLegacy`).
   */
  topupOptions: (q) => postOrLegacy('/topups/options', q, () => `/topups/options?${new URLSearchParams(q)}`),
  createTopup: (spec) => request('/topups', { method: 'POST', body: JSON.stringify(spec) }),
  topup: (reference) => request(`/topups/${encodeURIComponent(reference)}`),
  topups: () => request('/topups'),
  /** Ma bibliothèque (fichiers générés et importés, gardés par l'API), favoris des deux bibliothèques, historique des cauris. */
  assets: (q = {}) => request(`/assets?${new URLSearchParams(q)}`),
  deleteAsset: (id) => request(`/assets/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  favorites: () => request('/favorites'),
  /** Vidéos à refaire (Modèles), publiques. */
  templates: () => request('/templates'),
  setFavorite: (scope, id, on) => request(`/favorites/${scope}/${encodeURIComponent(id)}`, { method: on ? 'PUT' : 'DELETE' }),
  ledger: (q = {}) => request(`/ledger?${new URLSearchParams(q)}`),
  /** Partage : mon code (liens `?ref=`) et le filigrane de mes exports ; première source du compte (une fois). */
  share: () => request('/share'),
  recordSource: (t) => request('/me/source', { method: 'POST', body: JSON.stringify(t) }),
  /**
   * Mesure publicitaire (Meta), envoyée seulement avec l'accord du navigateur : `meta` = { consent, fbp?, fbc?, url } (lib/metaPixel.js).
   * Rend { registered, eventId } : `registered` vrai une seule fois par compte, dans les 24 h qui suivent sa création.
   */
  metaRegistration: (meta) => post('/me/registration', { meta }),
  /** Accord retiré (« Refuser ») : l'API efface le contexte publicitaire gardé avec les recharges du compte. */
  withdrawAdsConsent: () => post('/me/ads-consent', { consent: false }),
  /**
   * Productions (podcast, série courte, plus tard pub, clip…) : l'état d'un panneau à étapes, gardé par l'API (voir lib/productions.js).
   * Écriture conditionnelle : `rev` est la version modifiée ; une autre version stockée répond 409 { error: 'conflict', production }.
   * `keepalive` : l'envoi survit à la fermeture de la page (dernier enregistrement à `pagehide`).
   */
  productions: (kind) => request(`/productions${kind ? `?${new URLSearchParams({ kind })}` : ''}`),
  createProduction: (spec, { keepalive = false } = {}) => sendProduction('/productions', 'POST', spec, keepalive),
  production: (id) => request(`/productions/${enc(id)}`),
  saveProduction: (id, patch, { keepalive = false } = {}) => sendProduction(`/productions/${enc(id)}`, 'PATCH', patch, keepalive),
  deleteProduction: (id) => request(`/productions/${enc(id)}`, { method: 'DELETE' }),
  /**
   * « Écrire la saison avec l’IA » d'un podcast ou d'une série enregistrés. L'écriture dure une à deux minutes et se fait côté serveur,
   * page ouverte ou non : la route répond tout de suite 202 { write: { id, name: 'season', ep: null, status: 'running', startedAt } }
   * (`async: true`), et l'écriture se suit par `productionWrite` (voir lib/aiWrites.js `followWrite`, qui rend à la fin l'ancienne
   * réponse : { season: [{ id, title, summary }], remaining }). Une API d'avant ce changement ignore `async` et répond 200 avec cette
   * réponse directement. Rien n'est enregistré dans la production (le site intègre la saison à son document). Gratuit, quota par jour
   * (429 daily_limit | daily_failures | busy), 400 concept_too_short { min }, 422 moderation ; une écriture ratée porte son erreur
   * dans `write.error` ({ error, status } : moderation 422, provider 502…).
   */
  writeSeason: (id) => post(`/productions/${enc(id)}/season`, { async: true }),
  /**
   * Une écriture de l'IA (saison ou script) de la production : { write: { id, name, ep, status: 'running' | 'done' | 'failed', startedAt,
   * … } } ; `done` porte le résultat ({ season } ou { episode, script }) et `remaining`, `failed` porte `error` ({ error, status, … }).
   * 404 write_not_found : inconnue, effacée, ou d'une autre production. `signal` (AbortSignal) : le suivi annule une relecture restée
   * sans réponse (requête bloquée sur un réseau mobile), qui rejette alors avec ApiError(0, { error: 'aborted' }).
   */
  productionWrite: (id, wid, { signal } = {}) => request(`/productions/${enc(id)}/writes/${enc(wid)}`, signal ? { signal } : undefined),
  /** Accusé de réception d'une écriture terminée (son issue a été montrée) : elle ne revient plus dans `writes` de GET …/episodes. */
  seenProductionWrite: (id, wid) => post(`/productions/${enc(id)}/writes/${enc(wid)}/seen`, {}),
  /**
   * « Générer l'épisode » d'un podcast ou d'une série enregistrés (voir lib/episodeRun.js) : l'état des épisodes (script, génération,
   * vidéo), les modèles proposés et leur devis pour la durée de la production ; lire fait avancer les générations en cours.
   * `writes` : les écritures de l'IA de la production en cours, ou terminées sans accusé de réception (mêmes vues que
   * `productionWrite`) : le site reprend d'ici une écriture lancée avant une coupure ou dans une autre page.
   */
  episodes: (id) => request(`/productions/${enc(id)}/episodes`),
  /** Script d'un épisode écrit par l'utilisateur (vide : effacé), gardé par l'API : { episode }. 400 script_too_long { max }. */
  saveEpisodeScript: (id, ep, script) => request(`/productions/${enc(id)}/episodes/${enc(ep)}/script`, { method: 'PUT', body: JSON.stringify({ script }) }),
  /**
   * « Écrire le script avec l'IA » (gratuit, quota par jour), comme `writeSeason` : 202 { write } tout de suite (`name: 'script'`, `ep`),
   * à suivre par `productionWrite` jusqu'à { episode, script, remaining } ; le script est enregistré par l'API, page ouverte ou non.
   * API d'avant ce changement : 200 { episode, script, remaining } directement.
   */
  writeEpisodeScript: (id, ep, { model, launch } = {}) => post(`/productions/${enc(id)}/episodes/${enc(ep)}/script`, { ...(model ? { model } : {}), ...(launch ? { launch } : {}), async: true }),
  /**
   * Lance (ou reprend après un échec) la génération payante d'un épisode : { requestId, model, resolution, expectedCost, fresh? } →
   * { episode, balance, cost, mode }. La même `requestId` rejouée rend l'exécution déjà lancée, sans second débit.
   */
  generateEpisode: (id, ep, spec) => post(`/productions/${enc(id)}/episodes/${enc(ep)}`, spec),
  /** « Améliorer » : réécrit l'instruction pour le modèle choisi ({ text, kind: 'video' | 'image', modelId }) ; gratuit, quota par jour. */
  enhance: (spec) => request('/enhance', { method: 'POST', body: JSON.stringify(spec) }),
  /** Dépose un fichier d'entrée (image, audio) chez le fournisseur ; renvoie son adresse. */
  upload: async (file) => (await sendFile(`/uploads?name=${encodeURIComponent(file.name)}`, file)).url,
  /** Importe un fichier dans Ma bibliothèque (gardé dans R2, retrouvé sur tous les appareils) ; renvoie l'asset du serveur. */
  importAsset: async (file, meta = {}) => (await sendFile(`/assets?${new URLSearchParams(Object.entries(meta).filter(([, v]) => v != null))}`, file)).asset,

  /**
   * Administration (réservée aux comptes listés dans ADMIN_USER_IDS côté API, qui répond 403 aux autres). Chaque action porte
   * dans son corps JSON une clé d'idempotence `adm_…` (une par ouverture de fenêtre) et un motif ; l'en-tête resterait perdu (voir `request`).
   */
  adminMe: () => request('/admin/me'),
  /** Recherche (e-mail, numéro…) : le texte part dans le corps, pas dans l'adresse (gardée par les journaux de l'API), sauf repli (`postOrLegacy`). */
  adminUsers: (q = '') => postOrLegacy('/admin/users/search', { q }, () => `/admin/users?${new URLSearchParams({ q })}`),
  adminUser: (uid) => request(`/admin/users/${enc(uid)}`),
  adminAdjust: (uid, { key, direction, amount, reason }) => post(`/admin/users/${enc(uid)}/adjust`, { key, direction, amount, reason }),
  adminRefund: (uid, jobId, { key, amount, reason }) => post(`/admin/users/${enc(uid)}/jobs/${enc(jobId)}/refund`, { key, ...(amount != null ? { amount } : {}), reason }),
  adminCancel: (uid, jobId, { key, reason }) => post(`/admin/users/${enc(uid)}/jobs/${enc(jobId)}/cancel`, { key, reason }),
  adminBlock: (uid, { key, blocked, reason }) => post(`/admin/users/${enc(uid)}/block`, { key, blocked, reason }),
  adminTopups: (q = {}) => request(`/admin/topups?${new URLSearchParams(Object.entries(q).filter(([, v]) => v != null && v !== '' && v !== false))}`),
  adminRecheck: (uid, reference, { key, reason }) => post(`/admin/users/${enc(uid)}/topups/${enc(reference)}/recheck`, { key, reason }),
  adminJobs: (scope = 'active') => request(`/admin/jobs?${new URLSearchParams({ scope })}`),
  /** Modèles (vidéos à refaire) : liste complète (publiés ou non), un modèle, création, enregistrement, publication, ordre, suppression. */
  adminTemplates: () => request('/admin/templates'),
  adminTemplate: (id) => request(`/admin/templates/${enc(id)}`),
  adminCreateTemplate: (spec) => post('/admin/templates', spec),
  adminSaveTemplate: (id, spec) => request(`/admin/templates/${enc(id)}`, { method: 'PUT', body: JSON.stringify(spec) }),
  adminPublishTemplate: (id, published) => post(`/admin/templates/${enc(id)}/publish`, { published }),
  adminOrderTemplates: (ids) => post('/admin/templates/order', { ids }),
  adminDeleteTemplate: (id) => request(`/admin/templates/${enc(id)}`, { method: 'DELETE' }),
  /** Le modèle tel que Cinéma le reçoit (même forme que GET /templates), publié ou non : pour « Essayer sur mon compte ». */
  adminPreviewTemplate: (id) => request(`/admin/templates/${enc(id)}/preview`),
  /**
   * Dépose un fichier d'un modèle (vidéo d'exemple, source Genjutsu, fichier fixe d'une entrée), tel quel : il doit être déjà léger.
   * `role` : `video` | `source` | `input`. Rend { key, url, size, contentType, secs? } (secs : durée mesurée d'une source).
   *
   * En deux temps : un ticket de dépôt (demande ordinaire, jeton de session frais), puis le fichier envoyé à l'adresse du ticket, avec
   * le ticket dans l'en-tête `authorization: Ticket …` et sans jeton de session. Un gros fichier sur une connexion lente met des
   * minutes à arriver, bien plus que la vie du jeton de session (environ une minute) ; le ticket, lui, vaut au moins 30 minutes et un
   * seul dépôt. API d'avant ce changement (route du ticket inconnue) ou sans WEBHOOK_SECRET (503 `uploads_not_configured`) :
   * l'ancien dépôt direct, avec le jeton de session.
   * `onProgress(loaded, total)` : avancement de l'envoi du fichier (octets), appelé pendant l'envoi. `signal` (AbortSignal) : « Annuler »
   * arrête l'envoi en cours (XHR interrompu, ou fetch) et rejette avec ApiError(0, { error: 'aborted' }) ; rien n'est renvoyé après.
   */
  adminUploadTemplateFile: async (id, file, role, { retryWait = 1500, onProgress, signal } = {}) => {
    const type = file.type || 'application/octet-stream'
    // Le stockage (R2) a répondu une erreur passagère (503 storage_error) : le fichier est renvoyé une fois, sous une clé neuve et
    // avec un nouveau ticket (le premier peut avoir été consommé).
    for (let n = 0; ; n++) {
      let url
      let headers = { 'content-type': type }
      if (signal?.aborted) throw aborted() // annulé avant même le ticket
      try {
        const tk = await post(`/admin/templates/${enc(id)}/uploads`, { role, type, size: file.size, name: file.name }, signal)
        url = tk.url
        headers = { ...headers, authorization: `Ticket ${tk.ticket}` }
      } catch (e) {
        // Route inconnue (404 sans code d'erreur de l'API, ou 405) : API d'avant ce changement ; tickets non configurés (503
        // `uploads_not_configured`, développement local sans WEBHOOK_SECRET) : la route directe reste servie. Un 404 `not_found`
        // (modèle supprimé) ou un autre refus (401, 403, 413…) remonte tel quel.
        if (!(e instanceof ApiError && ((e.status === 404 && !e.body?.error) || e.status === 405 || (e.status === 503 && e.body?.error === 'uploads_not_configured')))) throw e
        url = `${BASE}/admin/templates/${enc(id)}/files?${new URLSearchParams({ role, name: file.name })}`
        headers = { ...headers, ...(await authHeader()) }
      }
      if (signal?.aborted) throw aborted()
      const { status, ok, body } = await sendBody(url, file, headers, onProgress, signal)
      if (ok) return body
      if (n === 0 && status === 503 && body?.error === 'storage_error') {
        await new Promise((r) => setTimeout(r, retryWait))
        if (signal?.aborted) throw aborted()
        continue
      }
      throw new ApiError(status, body)
    }
  },
}

/**
 * Pourcentage envoyé (entier) d'un envoi { sent, total } : 0 sans avancement, au plus 99 tant qu'il reste des octets à envoyer
 * (l'arrondi ne montre pas « 100 % » avant la fin), 100 seulement quand tout est parti (sent ≥ total).
 */
export const uploadPercent = (p) => {
  if (!p) return 0
  if (p.sent >= p.total) return 100
  return Math.min(99, Math.max(0, Math.round((p.sent / Math.max(1, p.total)) * 100)))
}

const enc = encodeURIComponent
/** Envoi annulé par l'utilisateur (AbortSignal) : pas une panne, l'interface n'affiche aucun message. */
const aborted = () => new ApiError(0, { error: 'aborted' })
export const isAborted = (e) => e instanceof ApiError && e.body?.error === 'aborted'
const post = (path, body, signal) => request(path, { method: 'POST', body: JSON.stringify(body), ...(signal ? { signal } : {}) })

/**
 * POST avec les données dans le corps ; si l'API ne connaît pas encore cette route (404 ou 405 : API d'avant ce changement, le site
 * et l'API se publient séparément, sans ordre, et l'API peut être revenue en arrière), une seule nouvelle demande par l'ancienne
 * forme GET (`legacy()`, données dans l'adresse). Repli à retirer à la version suivante, avec les anciennes routes de l'API
 * (refusées par elle après LEGACY_UNTIL, voir apps/api/src/legacy.js).
 */
async function postOrLegacy(path, body, legacy) {
  try {
    return await post(path, body)
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 405)) return request(legacy())
    throw e
  }
}

/**
 * POST du fichier `file` à `url` : { status, ok, body } (corps JSON, {} s'il est illisible). Avec `onProgress` et XMLHttpRequest
 * (navigateur), l'envoi passe par XHR, seul à rendre l'avancement de l'envoi (`upload.onprogress`) ; sinon par fetch. Réseau coupé ou
 * envoi interrompu : ApiError(0, unreachable), comme `request` ; annulé par `signal` : ApiError(0, aborted).
 */
function sendBody(url, file, headers, onProgress, signal) {
  if (!onProgress || typeof XMLHttpRequest === 'undefined') {
    return fetch(url, { method: 'POST', body: file, headers, ...(signal ? { signal } : {}) }).then(
      async (res) => {
        const body = await res.json().catch(() => ({}))
        if (signal?.aborted) throw aborted() // annulé pendant la lecture de la réponse : pas un succès ni un corps vide
        return { status: res.status, ok: res.ok, body }
      },
      () => { throw signal?.aborted ? aborted() : new ApiError(0, { error: 'unreachable' }) },
    )
  }
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    const stop = () => xhr.abort()
    signal?.addEventListener('abort', stop, { once: true })
    const done = (fn) => (...a) => { signal?.removeEventListener('abort', stop); fn(...a) }
    xhr.open('POST', url)
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v)
    xhr.upload.onprogress = (e) => { try { onProgress(e.loaded, e.lengthComputable ? e.total : file.size) } catch { /* affichage seulement */ } }
    xhr.onload = done(() => {
      if (signal?.aborted) { reject(aborted()); return } // annulé juste à la fin : rien n'est rendu
      let body = {}
      try { body = JSON.parse(xhr.responseText) ?? {} } catch { /* corps illisible */ }
      if (!body || typeof body !== 'object') body = {}
      resolve({ status: xhr.status, ok: xhr.status >= 200 && xhr.status < 300, body })
    })
    xhr.onerror = xhr.onabort = xhr.ontimeout = done(() => reject(signal?.aborted ? aborted() : new ApiError(0, { error: 'unreachable' })))
    xhr.send(file)
  })
}

async function sendFile(path, file) {
  let res
  try {
    res = await fetch(`${BASE}${path}`, { method: 'POST', headers: { 'content-type': file.type, ...(await authHeader()) }, body: file })
  } catch {
    throw new ApiError(0, { error: 'unreachable' })
  }
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(res.status, body)
  return body
}
