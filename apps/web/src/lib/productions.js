/**
 * Productions : les créations en plusieurs étapes d'un compte (un podcast, une série courte, une série faceless, un conte animé ; plus tard une pub,
 * un clip…),
 * gardées par l'API (routes /productions, apps/api/src/productions.js) pour suivre l'utilisateur d'un appareil à l'autre.
 * Sans rapport avec les « projets » de lib/projects.js (dossiers locaux de Créations).
 *
 * Même interface avec ou sans API :
 *   listProductions(kind)                  → [{ id, kind, title, rev, created_at, updated_at }], les plus récentes d'abord, 50 au plus
 *   createProduction(kind, { title, data }) → production { id, kind, title, data, rev, created_at, updated_at }
 *   getProduction(id)                      → production
 *   saveProduction(id, { rev, title, data }) → production (rev + 1)
 *   deleteProduction(id)                   → true
 *   writeSeason(id)                        → { write } (écriture lancée côté serveur, à suivre : lib/aiWrites.js), ou d'une API plus
 *                                            ancienne { season: [{ id, title, summary }], remaining } (podcast, série, faceless, conte ; avec l'API seulement)
 * Les refus sont des ApiError, comme ceux de l'API : 400 bad_kind | bad_request, 404 not_found, 409 too_many,
 * 409 conflict (avec `body.production`, la version courante : `rev` n'est plus celui stocké), 413 too_large.
 *
 * Sans `VITE_API_URL` (moteur simulé), un repli local fait la même chose dans ce navigateur (localStorage `studio.productions.v1`,
 * mémoire si le stockage est refusé), révisions et conflits compris : deux onglets ouverts sur le même podcast se contredisent comme
 * deux appareils. `localProductions({ storage, now, newId })` en fabrique un autre (tests).
 * Les opérations locales écrivent avant de rendre la main (aucune attente) : un enregistrement lancé à la fermeture de la page aboutit.
 */
import { ApiError, api, apiEnabled } from './api.js'
import { MAX_DATA_BYTES, dataBytes, normalizeTitle } from './productionShape.js'
import { normalizePodcast } from './podcastData.js'
import { normalizeDrama } from './dramaData.js'
import { normalizeFaceless } from './facelessData.js'
import { normalizeConte } from './conteData.js'

export const PRODUCTIONS_KEY = 'studio.productions.v1'
export const MAX_PRODUCTIONS = 50
// Forme des données de chaque `kind` (la même liste que l'API) : une fonction pure qui normalise.
const SHAPES = { podcast: normalizePodcast, drama: normalizeDrama, faceless: normalizeFaceless, conte: normalizeConte }
export const PRODUCTION_KINDS = Object.keys(SHAPES)
export const isProductionKind = (kind) => typeof kind === 'string' && Object.hasOwn(SHAPES, kind)
/** Données normalisées d'un `kind` (état initial : `normalizeProductionData(kind)`) ; null si le `kind` est inconnu. */
export const normalizeProductionData = (kind, data) => (isProductionKind(kind) ? SHAPES[kind](data) : null)
export { normalizeTitle }

/* Avec l'API ---------------------------------------------------------------------------------------------------------------- */

export const listProductions = (kind) => (apiEnabled ? api.productions(kind).then((r) => r.productions ?? []) : local().list(kind))
export const createProduction = (kind, init = {}, { keepalive = false } = {}) => (apiEnabled ? api.createProduction({ kind, ...pick(init) }, { keepalive }).then((r) => r.production) : local().create(kind, init))
export const getProduction = (id) => (apiEnabled ? api.production(id).then((r) => r.production) : local().get(id))
/** `keepalive` (création, enregistrement) : dernier envoi à la fermeture de la page (l'envoi survit à la page). */
export const saveProduction = (id, patch, { keepalive = false } = {}) => (apiEnabled ? api.saveProduction(id, { rev: patch?.rev, ...pick(patch) }, { keepalive }).then((r) => r.production) : local().save(id, patch))
export const deleteProduction = (id) => (apiEnabled ? api.deleteProduction(id).then(() => true) : local().remove(id))
/**
 * Saison écrite par l'IA (voir lib/seasonWriter.js), non enregistrée : la demande lance l'écriture côté serveur et rend { write }, que
 * `followWrite` (lib/aiWrites.js) suit jusqu'à la saison. Sans API (moteur simulé), pas de fausse saison : refus `unavailable`
 * (l'écriture demande un compte connecté au studio).
 */
export const writeSeason = (id) => (apiEnabled ? api.writeSeason(id) : Promise.reject(new ApiError(0, { error: 'unavailable' })))
/**
 * Épisodes générés (lib/episodeRun.js) : état, script, génération payante. Sans API (moteur simulé), rien n'est simulé ni facturé :
 * refus `unavailable`, comme l'écriture de la saison.
 */
const withApi = (fn) => (...a) => (apiEnabled ? fn(...a) : Promise.reject(new ApiError(0, { error: 'unavailable' })))
export const listEpisodes = withApi((id) => api.episodes(id))
export const saveEpisodeScript = withApi((id, ep, script) => api.saveEpisodeScript(id, ep, script))
export const writeEpisodeScript = withApi((id, ep, opts) => api.writeEpisodeScript(id, ep, opts))
export const generateEpisode = withApi((id, ep, spec) => api.generateEpisode(id, ep, spec))
/** Idée d'un conte ou d'une vidéo proposée par l'IA (lib/tales.js) : { idea: { title, summary }, remaining } ; sans API, refus `unavailable`. */
export const proposeIdea = withApi((id) => api.proposeIdea(id))
/**
 * Écritures de l'IA (saison, script) d'une production, suivies par lib/aiWrites.js : `productionWrite(id, wid, { signal })` → { write }
 * (son état, puis son résultat ou son erreur ; `signal` annule une relecture restée sans réponse), `seenProductionWrite(id, wid)` :
 * accusé de réception d'une écriture terminée.
 */
export const productionWrite = withApi((id, wid, opts) => api.productionWrite(id, wid, opts))
export const seenProductionWrite = withApi((id, wid) => api.seenProductionWrite(id, wid))
export const episodesAvailable = () => apiEnabled

// Champs envoyés : `title` et `data` s'ils sont donnés (absents : inchangés côté API).
const pick = (o = {}) => ({ ...(o.title != null ? { title: o.title } : {}), ...(o.data != null ? { data: o.data } : {}) })

/* Repli local (moteur simulé) ---------------------------------------------------------------------------------------------- */

let shared = null
const local = () => (shared ??= localProductions())

function browserStorage() {
  try { return globalThis.localStorage ?? null } catch { return null } // stockage refusé (navigation privée, réglages)
}

function randomId() {
  const c = globalThis.crypto
  if (c?.randomUUID) return `prod-${c.randomUUID()}`
  // randomUUID n'existe que sur une page sûre (https, localhost) : sur une adresse du réseau local en http, 16 octets au hasard.
  const b = new Uint8Array(16)
  if (c?.getRandomValues) c.getRandomValues(b)
  else for (let i = 0; i < b.length; i++) b[i] = Math.floor(Math.random() * 256)
  return `prod-${[...b].map((x) => x.toString(16).padStart(2, '0')).join('')}`
}

const fail = (status, error, extra = {}) => { throw new ApiError(status, { error, ...extra }) }
const summary = ({ id, kind, title, rev, created_at, updated_at }) => ({ id, kind, title, rev, created_at, updated_at })
// Une ligne telle que l'application la reçoit : données relues à travers la normalisation (comme l'API), copie détachée du stockage.
const view = (p) => ({ ...summary(p), data: SHAPES[p.kind](structuredClone(p.data)) })
const valid = (p) => p && typeof p.id === 'string' && isProductionKind(p.kind) && Number.isSafeInteger(p.rev) && Number.isFinite(p.created_at) && Number.isFinite(p.updated_at)

/**
 * Productions de ce navigateur, avec les règles de l'API. `storage` : un objet { getItem, setItem } (par défaut localStorage,
 * relu à chaque opération : un autre onglet peut l'avoir changé), null pour la mémoire seule ; `now` : horloge (ms) ; `newId` : identifiants.
 */
export function localProductions({ storage = browserStorage(), now = Date.now, newId = randomId, max = MAX_PRODUCTIONS } = {}) {
  // `ahead` : la mémoire a une écriture que le stockage a refusée (plein) ; elle fait foi, l'ancienne valeur du stockage n'est
  // plus relue jusqu'à la prochaine écriture réussie (qui y remet tout).
  let mem = []
  let ahead = false
  const read = () => {
    if (ahead) return mem
    try {
      const raw = storage?.getItem(PRODUCTIONS_KEY)
      if (raw != null) { const v = JSON.parse(raw); mem = Array.isArray(v?.productions) ? v.productions.filter(valid) : [] }
    } catch { /* illisible ou refusé : la copie en mémoire */ }
    return mem
  }
  const write = (list) => {
    mem = list
    try { storage?.setItem(PRODUCTIONS_KEY, JSON.stringify({ productions: list })); ahead = false } catch { ahead = true } // plein ou refusé : en mémoire seulement
  }
  const find = (id) => read().find((p) => p.id === id) ?? fail(404, 'not_found')
  return {
    async list(kind) {
      if (kind != null && !isProductionKind(kind)) fail(400, 'bad_kind')
      return read().filter((p) => kind == null || p.kind === kind).sort((a, b) => b.updated_at - a.updated_at).slice(0, max).map(summary)
    },
    async create(kind, { title, data } = {}) {
      if (!isProductionKind(kind)) fail(400, 'bad_kind')
      const norm = { title: normalizeTitle(title), data: SHAPES[kind](data) }
      if (dataBytes(norm.data) > MAX_DATA_BYTES) fail(413, 'too_large')
      const list = read()
      if (list.length >= max) fail(409, 'too_many')
      const t = now()
      const p = { id: newId(), kind, title: norm.title, data: norm.data, rev: 1, created_at: t, updated_at: t }
      write([...list, p])
      return view(p)
    },
    async get(id) {
      return view(find(id))
    },
    async save(id, { rev, title, data } = {}) {
      if (!Number.isSafeInteger(rev)) fail(400, 'bad_request')
      const cur = find(id)
      if (cur.rev !== rev) fail(409, 'conflict', { production: view(cur) })
      const next = { ...cur, rev: cur.rev + 1, updated_at: Math.max(now(), cur.updated_at) }
      if (title != null) next.title = normalizeTitle(title)
      if (data != null) {
        next.data = SHAPES[cur.kind](data)
        if (dataBytes(next.data) > MAX_DATA_BYTES) fail(413, 'too_large')
      }
      write(read().map((p) => (p.id === id ? next : p)))
      return view(next)
    },
    async remove(id) {
      find(id)
      write(read().filter((p) => p.id !== id))
      return true
    },
  }
}
