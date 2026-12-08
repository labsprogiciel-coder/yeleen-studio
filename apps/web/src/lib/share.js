/**
 * Partage : lien suivi, légende et première source d'un visiteur. Fonctions sans DOM (testées sous Node, test/share.test.js),
 * sauf `shareInfo` (API) et les lectures du stockage (protégées).
 *
 * - Lien suivi : `<site>/?ref=<code>&utm_source=share&utm_medium=<canal>`. Le code est celui du compte (GET /share) ; sans lui
 *   (API absente ou en panne), le lien garde ses paramètres utm.
 * - Légende : courte, en français, avec le lien ; jamais la consigne de la génération.
 * - Première source : utm_* et `ref` du premier lien suivi, gardés dans le navigateur (le retour de la connexion Clerk et les visites
 *   suivantes ne les effacent pas), envoyés une fois à l'API après l'inscription (POST /me/source).
 */
import { api, apiEnabled } from './api.js'

/** Exporte-t-on cet asset avec le filigrane ? Une image générée seulement (ni un fichier importé, ni la bibliothèque Qreativ). */
export const markable = (asset) => asset?.kind === 'image' && asset.source !== 'upload' && asset.source !== 'yeleen'
const FIELD = /^[\w.+-]{1,100}$/
const REF = /^[a-z0-9][a-z0-9-]{2,23}$/
const TOUCH_KEY = 'qv.first-touch'
const SENT_KEY = 'qv.first-touch.sent'

/** Lien suivi vers le site, pour un canal (`whatsapp`, `copy`…). */
export function shareUrl(origin, code, medium) {
  const q = new URLSearchParams()
  if (code) q.set('ref', code)
  q.set('utm_source', 'share')
  if (medium) q.set('utm_medium', medium)
  return `${String(origin).replace(/\/$/, '')}/?${q}`
}

/** Légende d'un partage : jamais la consigne. */
export const caption = (url) => `Fait avec Qreativ ✨ ${url}`

/** WhatsApp (texte et lien) et Facebook (le lien seul) : liens de partage web. */
export const whatsappHref = (text) => `https://wa.me/?text=${encodeURIComponent(text)}`
export const facebookHref = (url) => `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`

/** Paramètres de source d'une adresse (`?utm_source=…&ref=…`) ; null s'il n'y en a aucun de valable. */
export function touchOf(search, now = Date.now()) {
  let q
  try { q = new URLSearchParams(search) } catch { return null }
  const pick = (k) => { const v = (q.get(k) ?? '').trim().toLowerCase(); return FIELD.test(v) ? v : null }
  const ref = (q.get('ref') ?? '').trim().toLowerCase()
  const t = { source: pick('utm_source'), medium: pick('utm_medium'), campaign: pick('utm_campaign'), content: pick('utm_content'), ref: REF.test(ref) ? ref : null }
  return Object.values(t).some(Boolean) ? { ...t, landedAt: now } : null
}

const read = (k) => { try { return window.localStorage.getItem(k) } catch { return null } }
const write = (k, v) => { try { window.localStorage.setItem(k, v) } catch { /* sans stockage : la source se perd, rien d'autre */ } }

/** Première source gardée par ce navigateur, ou null. */
export function firstTouch() {
  try { return JSON.parse(read(TOUCH_KEY) ?? 'null') } catch { return null }
}

/** À l'ouverture du site : garde la source de l'adresse si aucune n'est encore connue. Rend la première source. */
export function captureTouch(search = typeof location === 'undefined' ? '' : location.search) {
  const known = firstTouch()
  if (known) return known
  const t = touchOf(search)
  if (t) write(TOUCH_KEY, JSON.stringify(t))
  return t
}

/** Après la connexion : envoie la première source à l'API, une fois par navigateur (l'API n'en garde qu'une par compte). */
export async function sendTouch() {
  const t = firstTouch()
  if (!t || !apiEnabled || read(SENT_KEY) === '1') return
  try { await api.recordSource(t); write(SENT_KEY, '1') } catch { /* nouvel essai à la prochaine ouverture */ }
}

// Code de partage et filigrane du compte : demandés une fois, gardés une minute (une recharge aboutie retire le filigrane ensuite).
const TTL = 60_000
let cached = null
export function shareInfo({ fresh = false } = {}) {
  if (!apiEnabled) return Promise.resolve({ code: null, watermark: false })
  if (!fresh && cached && Date.now() - cached.at < TTL) return cached.p
  const p = api.share().then((r) => ({ code: typeof r.code === 'string' ? r.code : null, watermark: r.watermark === true }))
    .catch(() => { cached = null; return { code: null, watermark: false } }) // API en panne : on n'empêche ni le partage ni l'export
  cached = { at: Date.now(), p }
  return p
}
export const resetShareInfo = () => { cached = null }
