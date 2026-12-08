/**
 * PostHog côté site (mesure d'audience et parcours) : actif seulement si VITE_POSTHOG_KEY est donnée à la construction
 * (`.env.production` pour le site publié). Le SDK (environ 120 Ko compressés) est chargé à part (import dynamique), et seulement
 * à la première interaction (toucher, clic, touche, défilement), au premier événement nommé, ou quand le navigateur est inactif
 * (au plus tard 5 s après l'affichage) : il ne retarde pas le premier affichage sur une connexion mobile. Jamais chargé quand
 * le navigateur demande d'économiser les données (`navigator.connection.saveData`). Les options sont dans telemetry.js (testées seules).
 *
 * Ce qui part :
 * - les pages vues (navigation de l'application comprise) et les départs de page, avec l'adresse sans paramètres ni fragment
 *   (`$current_url`, `$referrer`, `$initial_current_url`… : un lien de paiement ou un jeton peut s'y trouver) ;
 * - les clics (autocapture, clics répétés compris, et clics sans effet si le projet PostHog les allume) : type d'événement, balise
 *   de l'élément cliqué et de ses parents, rang parmi ses voisins, page, position. Ni texte (`mask_all_text`) ni attributs
 *   (`mask_all_element_attributes` : ni alt, aria-label, title, href, classes, identifiants), jamais la valeur d'un champ ni le texte
 *   copié. Seule exception du SDK : un attribut `data-ph-capture-attribute-<nom>` serait copié malgré le masque ; le site n'en a
 *   aucun, et `before_send` jette de toute façon toute propriété d'un clic qui n'est pas celle du SDK (`$…`) ;
 * - quelques événements nommés (`track`) : propriétés courtes, jamais une consigne ;
 * - la première source du visiteur (utm_* et `ref` du premier lien suivi, voir share.js) : `first_utm_*`, `first_ref`, sur ses
 *   événements et une fois sur son profil ;
 * - les propriétés ajoutées par le SDK : navigateur, système, appareil, taille d'écran, langue, identifiants de visite et de session.
 * Ce qui ne part pas : aucun clic relevé sur l'administration (/admin, où l'on voit e-mails et numéros des autres comptes : exclue
 * de l'autocapture et jetée par `before_send`), ni carte de chaleur ni mesures de performance (web vitals, temps réseau : éteintes
 * ici quel que soit le réglage du projet, car leurs adresses gardent leurs paramètres), les enregistrements de session (éteints),
 * les erreurs (Sentry), les adresses IP (anonymisées par le projet). Un compte n'est connu que par l'identifiant Clerk ; les
 * visiteurs non connectés n'ont pas de profil (`identified_only`). `optOut` / `optIn` arrêtent ou reprennent tout envoi depuis ce
 * navigateur (choix gardé par le SDK).
 */
import { posthogOptions } from './telemetry.js'
import { firstTouch } from './share.js'

const key = import.meta.env.VITE_POSTHOG_KEY
const host = import.meta.env.VITE_POSTHOG_HOST || 'https://eu.i.posthog.com'
let user // dernier compte connu, appliqué dès que le SDK est prêt
let known = false // un compte a été identifié : à la déconnexion, on repart d'un visiteur anonyme

// Mode « économie de données » du navigateur : aucune mesure d'audience, le SDK n'est pas téléchargé. Lu au moment de charger,
// car l'utilisateur peut l'allumer après l'ouverture de la page.
const saveData = () => typeof navigator !== 'undefined' && navigator.connection?.saveData === true
let sdk = null

/** Charge et initialise le SDK une seule fois ; null sans clé ou en économie de données. */
function load() {
  if (sdk || !key || saveData()) return sdk
  sdk = import('posthog-js').then(({ default: posthog }) => {
    posthog.init(key, posthogOptions(host))
    const touch = touchProps()
    if (touch) posthog.register_once(touch) // sur chaque événement de ce navigateur : la première source connue
    apply(posthog)
    return posthog
  }).catch(() => null)
  return sdk
}

// Chargement différé : première interaction, ou navigateur inactif (au plus tard 5 s).
if (key && !saveData() && typeof window !== 'undefined') {
  const EVENTS = ['pointerdown', 'keydown', 'scroll', 'touchstart']
  const opts = { passive: true, capture: true }
  const start = () => {
    EVENTS.forEach((e) => window.removeEventListener(e, start, opts))
    load()
  }
  EVENTS.forEach((e) => window.addEventListener(e, start, opts))
  if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(start, { timeout: 5000 })
  else setTimeout(start, 3000)
}

/** Première source du visiteur (lib/share.js), en propriétés PostHog : `first_utm_source`, …, `first_ref`. */
function touchProps() {
  const t = firstTouch()
  if (!t) return null
  const out = {}
  for (const k of ['source', 'medium', 'campaign', 'content']) if (t[k]) out[`first_utm_${k}`] = t[k]
  if (t.ref) out.first_ref = t.ref
  return Object.keys(out).length ? out : null
}

function apply(posthog) {
  if (user === undefined) return
  if (user) { posthog.identify(user, undefined, touchProps() ?? undefined); known = true } // `$set_once` : la source reste celle de l'inscription else if (known) { posthog.reset(); known = false }
}

/** Compte connecté (ou null) : seul son identifiant Clerk est envoyé. Gardé jusqu'au chargement du SDK, qui l'applique alors. */
export function setAnalyticsUser(id) {
  user = id ?? null
  sdk?.then((posthog) => posthog && apply(posthog))
}

/** Événement nommé (envoyé dès que le SDK est prêt). Propriétés courtes et sans texte saisi : jamais de consigne. */
export function track(event, props) {
  load()?.then((posthog) => posthog?.capture(event, props))
}

/** Plus aucun envoi depuis ce navigateur (le SDK garde ce choix). Prêt pour le réglage « mesure d'audience », pas encore branché. */
export function optOut() {
  load()?.then((posthog) => posthog?.opt_out_capturing())
}

/** Reprend les envois après `optOut`. */
export function optIn() {
  load()?.then((posthog) => posthog?.opt_in_capturing())
}
