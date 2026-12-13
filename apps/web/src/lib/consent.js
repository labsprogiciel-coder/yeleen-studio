/**
 * Accord pour la mesure publicitaire (Meta) : le choix de ce navigateur, « Accepter » ou « Refuser » (bandeau AdsConsent.jsx).
 * Gardé dans le stockage du navigateur sous `qv.consent.ads` (préfixe `qv.` : il survit à la déconnexion, comme la première source,
 * car c'est le choix de la personne devant l'écran, pas celui d'un compte), avec sa date : au bout d'environ 13 mois, il est redemandé.
 * Sans choix, choix périmé ou stockage illisible : refusé. Rien ne part chez Meta avant « Accepter » (voir metaPixel.js) ; PostHog et
 * Sentry n'en dépendent pas. Sans DOM (testé sous Node, test/meta.test.js) : chaque lecture et écriture du stockage est protégée.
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

/** Vrai seulement après « Accepter » : c'est la seule condition pour que quelque chose parte chez Meta. */
export const adsGranted = () => adsConsent() === 'granted'

/** Enregistre « Accepter » ('granted') ou « Refuser » ('denied'), puis prévient les abonnés (pixel, pages vues, inscription). */
export function setAdsConsent(choice, now = Date.now()) {
  if (!CHOICES.includes(choice)) return
  memory = choice
  write(JSON.stringify({ choice, at: now }))
  emit({ type: 'change', choice })
}

/** Rouvre le bandeau pour changer d'avis (pied de page, menu du compte). */
export const openAdsConsent = () => emit({ type: 'open' })

/** Abonnement : `fn({ type: 'change', choice })` à chaque choix, `fn({ type: 'open' })` pour rouvrir le bandeau. Rend le désabonnement. */
export function onAdsConsent(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
