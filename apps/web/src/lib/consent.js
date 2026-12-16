/**
 * Mesure publicitaire (Meta) : le choix de ce navigateur, « Accepter » ou « Refuser » (bandeau AdsConsent.jsx).
 * Gardé dans le stockage du navigateur sous `qv.consent.ads` (préfixe `qv.` : il survit à la déconnexion, comme la première source,
 * car c'est le choix de la personne devant l'écran, pas celui d'un compte), avec sa date : au bout d'environ 13 mois, il est redemandé.
 * Deux niveaux (voir metaPixel.js) :
 * - les pages vues partent tant que la personne n'a pas refusé (`pageViewsAllowed`) : sans choix, le pixel est chargé et les compte ;
 * - le reste (saisie de l'e-mail, inscription, recharges, côté navigateur comme côté serveur) ne part qu'après « Accepter »
 *   (`adsGranted`). Sans choix, choix périmé ou stockage illisible : pas d'accord.
 * « Refuser » arrête tout, pages vues comprises. PostHog et Sentry n'en dépendent pas. Sans DOM (testé sous Node,
 * test/meta.test.js) : chaque lecture et écriture du stockage est protégée.
 */
const KEY = 'qv.consent.ads'
const MAX_AGE = 395 * 24 * 3600_000 // environ 13 mois
const CHOICES = ['granted', 'denied']

/** Choix lu dans le stockage (`{ choice, at }` en JSON) : 'granted', 'denied', ou null (aucun, illisible ou périmé). */
export function parseConsent(raw, now = Date.now()) {
  let v
  try { v = JSON.parse(raw ?? 'null') } catch { return null }
  if (!v || !CHOICES.includes(v.choice) || !Number.isFinite(v.at)) return null
  if (v.at > now + 60_000 || now - v.at > MAX_AGE) return null // date venue du futur, ou choix trop ancien : on redemande
  return v.choice
}

const read = () => { try { return window.localStorage.getItem(KEY) } catch { return null } }
const write = (v) => { try { window.localStorage.setItem(KEY, v); return true } catch { return false } }

// Stockage refusé (navigation privée stricte, données du site bloquées) : le choix vaut pour cette page seulement, le bandeau reviendra.
let memory = null
const listeners = new Set()
const emit = (e) => listeners.forEach((fn) => { try { fn(e) } catch { /* un abonné en panne n'empêche pas les autres */ } })

/** Choix de ce navigateur : 'granted', 'denied', ou null tant que la personne n'a rien choisi (vaut refus). */
export const adsConsent = () => parseConsent(read()) ?? memory

/** Vrai seulement après « Accepter » : condition de tout ce qui part chez Meta, sauf les pages vues. */
export const adsGranted = () => adsConsent() === 'granted'

/** Pages vues permises : vrai tant que la personne n'a pas choisi « Refuser » (sans choix, ou après « Accepter »). */
export const pageViewsAllowed = () => adsConsent() !== 'denied'

/** Enregistre « Accepter » ('granted') ou « Refuser » ('denied'), puis prévient les abonnés (pixel, pages vues, inscription). */
export function setAdsConsent(choice, now = Date.now()) {
  if (!CHOICES.includes(choice)) return
  memory = choice
  lastSeen = choice
  write(JSON.stringify({ choice, at: now }))
  emit({ type: 'change', choice })
}

/**
 * Choix fait dans un autre onglet du site (événement `storage`, qui ne part que vers les autres onglets) : les abonnés de cette page
 * l'apprennent aussi, avec `remote: true`. Le pixel de cet onglet s'arrête donc dès « Refuser », même s'il était en train d'arriver ;
 * ce qui ne concerne qu'une fois le navigateur (tentative d'inscription de Clerk, API) reste à l'onglet où la personne a choisi.
 */
let lastSeen = adsConsent()
/** Événement `storage` venu d'un autre onglet : prévient les abonnés si le choix a changé. */
export function storageChanged(e) {
  if (e?.key !== KEY && e?.key !== null) return
  const choice = parseConsent(e.newValue ?? read())
  if (!choice || choice === lastSeen) return
  memory = choice
  lastSeen = choice
  emit({ type: 'change', choice, remote: true })
}
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') window.addEventListener('storage', storageChanged)

/** Rouvre le bandeau pour changer d'avis (pied de page, menu du compte). */
export const openAdsConsent = () => emit({ type: 'open' })

/** Abonnement : `fn({ type: 'change', choice, remote? })` à chaque choix (`remote` : fait dans un autre onglet), `fn({ type: 'open' })` pour rouvrir le bandeau. Rend le désabonnement. */
export function onAdsConsent(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
