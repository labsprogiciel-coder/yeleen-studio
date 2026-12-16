/**
 * Pixel Meta côté site (mesure des publicités Facebook et Instagram) : actif seulement si VITE_META_PIXEL_ID est donnée à la
 * construction (identifiant public du pixel). Sans identifiant, rien n'est chargé ni montré. Deux niveaux, selon le bandeau
 * (consent.js) :
 * - sans choix, ou après « Accepter » : les pages vues (`PageView`) partent ; le pixel est donc chargé dès la première page ;
 * - après « Accepter » seulement : la saisie de l'e-mail à l'inscription (`Lead`), l'inscription (`CompleteRegistration`) et les
 *   recharges (`InitiateCheckout`, `Purchase`), ici comme depuis le serveur ;
 * - après « Refuser » : plus rien, pas même une page vue, et le pixel n'est pas chargé.
 * Le script de Meta (fbevents.js, connect.facebook.net) est ajouté à la page après le premier affichage (première interaction, ou
 * navigateur inactif, au plus tard 5 s), jamais quand le navigateur demande d'économiser les données (`navigator.connection.saveData`).
 *
 * Ce qui part :
 * - les pages vues, envoyées ici à chaque changement de page de l'application, jamais sur l'administration, la connexion,
 *   l'inscription ni le retour de paiement (`/admin`, `/sign-in`, `/sign-up`, `/recharge`) ;
 * - avec l'accord : l'e-mail saisi pour recevoir le lien de connexion d'un nouveau compte (`Lead`, sans l'e-mail : seul l'identifiant
 *   de la tentative d'inscription de Clerk, voir SignupSignals dans auth.jsx) ;
 * - avec l'accord : le début d'une recharge (`InitiateCheckout`) et une recharge réussie vue par la fenêtre de recharge (`Purchase`) :
 *   montant en FCFA (XOF) et pack, avec la référence de la recharge comme identifiant d'événement ;
 * - avec l'accord : l'inscription (`CompleteRegistration`), une fois, quand l'API confirme que le compte vient d'être créé
 *   (POST /me/registration), avec l'identifiant d'événement qu'elle rend (l'identifiant du compte Clerk haché) ;
 * - ce que le script de Meta relève lui-même : l'adresse complète de la page (il la lit dans le navigateur, sans qu'on puisse la
 *   lui retirer) et la page d'origine, le navigateur, et ses cookies `_fbp` / `_fbc` sur notre domaine. Aussi aucun événement ne part
 *   tant que l'adresse porte autre chose que `fbclid` et `utm_*` (`pixelUrlOk` : ni code de parrainage `ref`, ni retour de
 *   connexion, ni référence de recharge, ni modèle `tpl`, ni fragment) ; l'API envoie quand même l'événement de son côté.
 * Ce qui ne part pas : ni e-mail ni numéro de notre part (pas de correspondance avancée manuelle), ni texte de la page ni boutons
 * cliqués (`autoConfig` éteint), ni consigne. Les pages vues automatiques du pixel sont éteintes (`disablePushState`) : seules les
 * nôtres partent. La « correspondance avancée automatique » (le pixel lit lui-même les champs e-mail et téléphone de la page) ne se
 * règle pas ici mais dans le Gestionnaire d'événements de Meta, réglages du pixel : elle DOIT y rester désactivée.
 * Le même événement part aussi du serveur (API Conversions, apps/api/src/meta.js) avec le même identifiant : Meta n'en compte qu'un.
 * Pour cela, `metaFields()` donne à l'API l'accord et les identifiants du navigateur (`_fbp`, `_fbc`), dans le corps de la demande ;
 * `signupMetadata()` les range dans la tentative d'inscription de Clerk (`unsafeMetadata.meta`), que le webhook `user.created` relit :
 * l'inscription est ainsi signalée même quand le lien de connexion s'ouvre dans un autre navigateur ou dans l'application de messagerie.
 *
 * « Refuser » : le pixel est révoqué (`consent revoke`), dans chaque onglet ouvert du site (consent.js), ses cookies et le dernier clic
 * publicitaire sont effacés, et plus rien ne part, ni d'ici ni de l'API ; connecté, l'API efface aussi le contexte gardé avec les recharges en cours (`withdrawConsent`,
 * POST /me/ads-consent), qui ne seront pas signalées.
 * Les règles (clic publicitaire, `_fbc`, cookies, chargement, niveaux d'accord) sont sans DOM : testées sous Node (test/meta.test.js).
 */
import { api, apiEnabled } from './api.js'
import { bareUrl, isAdminUrl } from './telemetry.js'
import { adsConsent, adsGranted, onAdsConsent, pageViewsAllowed } from './consent.js'

export const PIXEL_SRC = 'https://connect.facebook.net/en_US/fbevents.js'
const PIXEL_ID = /^\d{6,20}$/
/** Identifiant de pixel valable (chiffres seulement), sinon null : une valeur mal recopiée n'allume rien. */
export const pixelId = (v) => (typeof v === 'string' && PIXEL_ID.test(v.trim()) ? v.trim() : null)
const ID = pixelId(import.meta.env?.VITE_META_PIXEL_ID)
/** Le pixel est configuré pour ce site (le bandeau ne se montre qu'alors). */
export const metaEnabled = Boolean(ID)

// ── Clic publicitaire (`fbclid`) ────────────────────────────────────────────────
// Meta ajoute `fbclid` aux liens de ses publicités. On garde le dernier (avec sa date) dans ce navigateur, à part de la première
// source (share.js, qui ne garde que la première et met tout en minuscules) : `_fbc` doit suivre le clic le plus récent, et `fbclid`
// distingue les majuscules. Il ne part nulle part sans accord.
const FBCLID = /^[\w-]{10,500}$/
const CLICK_KEY = 'qv.fbclid'
const CLICK_TTL = 90 * 24 * 3600_000 // durée du cookie `_fbc` de Meta
export const FBP = /^fb\.[0-2]\.\d{10,16}\.\d{1,20}$/
export const FBC = /^fb\.[0-2]\.\d{10,16}\.[\w-]{10,500}$/

/** `fbclid` d'une adresse (`?fbclid=…`), tel quel (casse gardée) : { fbclid, at } ou null. */
export function clickOf(search, now = Date.now()) {
  let q
  try { q = new URLSearchParams(search) } catch { return null }
  const v = (q.get('fbclid') ?? '').trim()
  return FBCLID.test(v) ? { fbclid: v, at: now } : null
}

/** Valeur `_fbc` d'un clic (`fb.1.<millisecondes>.<fbclid>`), ou null s'il est invalide ou a plus de 90 jours. */
export function fbcOf(click, now = Date.now()) {
  if (!click || typeof click.fbclid !== 'string' || !FBCLID.test(click.fbclid) || !Number.isFinite(click.at)) return null
  if (click.at > now + 60_000 || now - click.at > CLICK_TTL) return null
  return `fb.1.${Math.round(click.at)}.${click.fbclid}`
}

/** Valeur d'un cookie dans `document.cookie`, ou null. */
export function cookieOf(cookie, name) {
  for (const part of String(cookie ?? '').split(';')) {
    const i = part.indexOf('=')
    if (i > 0 && part.slice(0, i).trim() === name) {
      try { return decodeURIComponent(part.slice(i + 1).trim()) } catch { return null }
    }
  }
  return null
}

/** Identifiants Meta du navigateur : `_fbp` (posé par le pixel) et `_fbc` (cookie du pixel, sinon tiré du dernier clic gardé). */
export function browserIds({ cookie, click, now = Date.now() }) {
  const fbp = cookieOf(cookie, '_fbp')
  const fbc = cookieOf(cookie, '_fbc')
  return { fbp: FBP.test(fbp ?? '') ? fbp : null, fbc: FBC.test(fbc ?? '') ? fbc : fbcOf(click, now) }
}

/** Efface les cookies du pixel sur ce domaine et ses domaines parents (le pixel les pose sur le domaine principal). */
export function clearMetaCookies(doc, host) {
  if (!doc) return
  const parts = String(host ?? '').split('.').filter(Boolean)
  const domains = [null]
  for (let i = 0; i < parts.length - 1; i++) domains.push(`.${parts.slice(i).join('.')}`)
  for (const name of ['_fbp', '_fbc']) {
    for (const d of domains) {
      try { doc.cookie = `${name}=; Max-Age=0; path=/${d ? `; domain=${d}` : ''}` } catch { /* cookies bloqués : rien à effacer */ }
    }
  }
}

// ── Adresses ────────────────────────────────────────────────────────────────────
// Le script de Meta joint l'adresse complète de la page (`dl`) à chaque événement : on n'envoie rien tant qu'elle porte un paramètre
// autre que ceux d'une publicité (`fbclid`, `utm_*`) ou un fragment. Le reste (code de parrainage `ref`, `redirect_url` et
// paramètres de Clerk, `tpl`, référence de recharge) peut désigner une personne, un lien de paiement ou un jeton.
const AD_PARAM = /^(?:fbclid|utm_[a-z_]{1,30})$/
// Retour de Clerk vers une simple page de l'application (`?redirect_url=/cinema`, posé par Protected) : rien de personnel. Une idée
// (`/cinema?p=…`, promptLink.js) ou une adresse complète ne passent pas.
const APP_PATH = /^\/[a-z][a-z0-9-]{0,30}(?:\/[a-z0-9-]{1,30}){0,2}$/
/**
 * L'adresse peut accompagner un événement du pixel : http(s), sans fragment, sans autre paramètre que `fbclid`, `utm_*` et un
 * `redirect_url` vers une simple page de l'application.
 */
export function pixelUrlOk(href) {
  let u
  try { u = new URL(href) } catch { return false }
  if ((u.protocol !== 'https:' && u.protocol !== 'http:') || u.username || u.password || u.hash) return false
  for (const [k, v] of u.searchParams) if (!AD_PARAM.test(k) && !(k === 'redirect_url' && APP_PATH.test(v))) return false
  return true
}
// Pas de page vue sur l'administration (e-mails et numéros des autres comptes), la connexion et l'inscription (champ e-mail, retours
// de Clerk) ni le retour de paiement.
const NO_PAGE_VIEW = /^\/(?:admin|sign-in|sign-up|recharge)(?:[/?#]|$)/
const pathOf = (u) => { try { return new URL(u, 'http://x').pathname } catch { return null } }
/** Page vue permise pour ce chemin de l'application. */
export const pageViewOk = (path) => !isAdminUrl(path) && !NO_PAGE_VIEW.test(pathOf(path) ?? '/admin')

// ── Chargement du pixel ─────────────────────────────────────────────────────────

/** File d'attente `fbq` de Meta (comme dans son extrait officiel) : les appels attendent l'arrivée du script. */
function stub(win) {
  const n = function fbq(...args) { if (n.callMethod) n.callMethod(...args); else n.queue.push(args) }
  n.push = n
  n.loaded = true
  n.version = '2.0'
  n.queue = []
  win.fbq = n
  if (!win._fbq) win._fbq = n
  return n
}

/**
 * Pixel pour une page : `win` et `doc` sont window et document (des imitations dans les tests). `allowed()` dit si les pages vues
 * peuvent partir (pas de refus), `granted()` si l'accord est donné (tous les autres événements) ; `saveData()` si le navigateur
 * économise les données, `defer(fn)` repousse l'ajout du script. Tant que `allowed()` est faux, rien n'est créé : ni `fbq`, ni script,
 * ni cookie. Sans `allowed`, il suit `granted` (tout attend l'accord).
 */
export function createPixel({ id, win, doc, granted, allowed = granted, saveData = () => false, defer = (fn) => fn() }) {
  let fbq = null
  let injected = false
  let scheduled = false
  let revoked = false

  const inject = () => {
    scheduled = false
    if (injected || !fbq || revoked || !allowed()) return
    injected = true
    const s = doc.createElement('script')
    s.async = true
    s.src = PIXEL_SRC
    s.onload = () => { if (revoked) clearMetaCookies(doc, win?.location?.hostname) } // refusé pendant le téléchargement
    ;(doc.head ?? doc.body).appendChild(s)
  }

  /** `fbq` prêt à recevoir des événements, ou null (pas d'identifiant, refus, économie de données). */
  const ready = () => {
    if (!id || !win || !doc || !allowed() || saveData()) return null
    if (!fbq) {
      fbq = typeof win.fbq === 'function' ? win.fbq : stub(win)
      fbq.disablePushState = true // pages vues de l'application envoyées par `pageView` (jamais sur l'administration), pas relevées seules
      fbq('set', 'autoConfig', false, id) // ni boutons cliqués ni métadonnées de la page relevés automatiquement
      fbq('init', id) // sans correspondance avancée : ni e-mail ni numéro
    }
    if (revoked) { revoked = false; fbq('consent', 'grant') }
    if (!injected && !scheduled) { scheduled = true; defer(inject) }
    return fbq
  }

  /** Le script n'a pas encore pris la file (pas ajouté, ou encore en téléchargement) : ce qui y attend peut encore être retiré. */
  const pending = () => fbq && !fbq.callMethod && Array.isArray(fbq.queue)
  /** Retire de la file les événements (`track`) qui ne vérifient pas `keep`, et les rend : [{ name, eventId }]. */
  const drop = (keep = () => false) => {
    if (!pending()) return []
    const out = []
    const left = fbq.queue.filter((a) => {
      if (a[0] !== 'track' || keep(a)) return true
      out.push({ name: a[1], eventId: a[3]?.eventID ?? null })
      return false
    })
    fbq.queue.splice(0, fbq.queue.length, ...left)
    return out
  }

  return {
    /**
     * Événement standard de Meta ; `eventId` : le même que celui envoyé par l'API (dédoublonnage). Rend vrai s'il est parti. Rien
     * tant que l'adresse de la page ne s'y prête pas (`pixelUrlOk`) : ni l'événement, ni le chargement du script. Une page vue suit
     * `allowed()` ; tout autre événement attend en plus l'accord (`granted()`).
     */
    track(name, data = {}, eventId) {
      if (!pixelUrlOk(win?.location?.href)) return false
      if (name !== 'PageView' && !granted()) return false
      const f = ready()
      if (!f) return false
      f('track', name, data, eventId ? { eventID: eventId } : {})
      return true
    },
    /** Page vue (adresse de l'application) ; jamais sur l'administration, la connexion, l'inscription ni le retour de paiement. */
    pageView(path) {
      if (!pageViewOk(path)) return false
      return this.track('PageView')
    },
    /**
     * L'adresse a changé : si elle ne peut pas accompagner un événement (`pixelUrlOk`) et que le script n'a pas encore pris la file, les
     * événements qui y attendent sont retirés (le script lirait la nouvelle adresse en les envoyant). Rend ceux retirés.
     */
    urlChanged() {
      return pixelUrlOk(win?.location?.href) ? [] : drop()
    },
    /**
     * « Refuser » : plus rien ne part ; ce qui attendait le script est jeté (et rendu : [{ name, eventId }], pour pouvoir le renvoyer
     * si l'accord revient), et ses cookies sont effacés.
     */
    revoke() {
      let dropped = []
      if (fbq && !revoked) {
        revoked = true
        // Script pas encore exécuté (pas ajouté, ou encore en téléchargement) : les événements en attente ne partiront jamais, et le
        // refus passe avant le réglage et `init`, pour que le script, s'il arrive, ne pose rien.
        if (pending()) {
          dropped = drop()
          fbq.queue.splice(0, fbq.queue.length, ['consent', 'revoke'], ...fbq.queue.filter((a) => a[0] === 'set' || a[0] === 'init'))
        } else fbq('consent', 'revoke')
      }
      clearMetaCookies(doc, win?.location?.hostname)
      return dropped
    },
  }
}

// Mode « économie de données » du navigateur : le pixel n'est pas téléchargé (lu au moment d'envoyer, il peut changer).
const saveData = () => typeof navigator !== 'undefined' && navigator.connection?.saveData === true

/** Après le premier affichage : première interaction, ou navigateur inactif (au plus tard 5 s), comme PostHog. */
function later(fn) {
  if (typeof window === 'undefined') return
  const EVENTS = ['pointerdown', 'keydown', 'scroll', 'touchstart']
  const opts = { passive: true, capture: true }
  let done = false
  const go = () => {
    if (done) return
    done = true
    EVENTS.forEach((e) => window.removeEventListener(e, go, opts))
    fn()
  }
  EVENTS.forEach((e) => window.addEventListener(e, go, opts))
  if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(go, { timeout: 5000 })
  else setTimeout(go, 3000)
}

const hasDom = typeof window !== 'undefined' && typeof document !== 'undefined'
const pixel = createPixel({ id: ID, win: hasDom ? window : undefined, doc: hasDom ? document : undefined, granted: adsGranted, allowed: pageViewsAllowed, saveData, defer: later })

const read = (k) => { try { return window.localStorage.getItem(k) } catch { return null } }
const write = (k, v) => { try { window.localStorage.setItem(k, v) } catch { /* sans stockage : on redemandera à la prochaine ouverture */ } }
const forget = (k) => { try { window.localStorage.removeItem(k) } catch { /* rien à effacer */ } }

/**
 * À l'ouverture du site : garde le `fbclid` de l'adresse (le plus récent l'emporte), sauf après « Refuser ». Il ne part chez Meta
 * de notre part (API, inscription) qu'avec l'accord ; le pixel, lui, le lit dans l'adresse dès qu'il envoie une page vue.
 */
export function captureClick(search = typeof location === 'undefined' ? '' : location.search) {
  if (!metaEnabled || !pageViewsAllowed()) return null
  const c = clickOf(search)
  if (c) write(CLICK_KEY, JSON.stringify(c))
  return c
}
const storedClick = () => { try { return JSON.parse(read(CLICK_KEY) ?? 'null') } catch { return null } }

/**
 * Champs `meta` des demandes à l'API qui peuvent produire un événement Meta (recharge, inscription) : l'accord, `_fbp` / `_fbc` et
 * l'adresse de la page sans paramètres. null sans pixel ou sans accord : l'API n'envoie alors rien à Meta.
 */
export function metaFields() {
  if (!metaEnabled || !hasDom || !adsGranted()) return null
  let cookie = ''
  try { cookie = document.cookie } catch { /* cookies bloqués */ }
  const { fbp, fbc } = browserIds({ cookie, click: storedClick() })
  return { consent: true, ...(fbp ? { fbp } : {}), ...(fbc ? { fbc } : {}), url: bareUrl(location.href) }
}

const sent = new Set() // un seul événement par recharge et par type dans cette page (Meta dédoublonne aussi par identifiant)
const leads = new Set() // une saisie d'e-mail signalée par tentative d'inscription dans cette page
/** Événements retirés de la file avant l'arrivée du script : ils n'ont pas eu lieu, ils pourront repartir (accord revenu, autre page). */
function forgetDropped(dropped) {
  for (const { name, eventId } of dropped ?? []) {
    if (typeof eventId !== 'string') continue
    if (name === 'Lead' && eventId.startsWith('lead_')) leads.delete(eventId.slice(5))
    else sent.delete(`${name}:${eventId}`)
  }
}

/**
 * Adresse changée (chemin, paramètres ou fragment ; AdsConsent.jsx) : si elle ne peut pas accompagner un événement, ce qui attend
 * l'arrivée du script est retiré, pour qu'il ne parte pas avec elle.
 */
export const urlChanged = () => forgetDropped(pixel.urlChanged())

let viewed = null // chemin dont la page vue est partie (pour ne pas la renvoyer quand l'accord arrive sur la même page)
/** Page vue de l'application (AdsConsent.jsx, à chaque changement d'adresse). */
export function pageView(path) {
  urlChanged()
  const ok = pixel.pageView(path)
  viewed = ok ? path : null
  return ok
}

const payData = (t) => ({ value: t.amountFcfa, currency: 'XOF', content_ids: [t.pack], content_type: 'product' })
function trackTopup(name, t) {
  if (!t?.reference || !Number.isInteger(t.amountFcfa) || sent.has(`${name}:${t.reference}`)) return
  if (pixel.track(name, payData(t), t.reference)) sent.add(`${name}:${t.reference}`)
}
/** Recharge lancée (nouvelle référence) : même identifiant que l'événement envoyé par l'API (`POST /topups`). */
export const trackCheckout = (topup) => trackTopup('InitiateCheckout', topup)
/** Recharge réussie vue par la fenêtre de recharge. L'API envoie la même (webhook de paygate), qui fait foi : Meta n'en garde qu'une. */
export const trackPurchase = (topup) => trackTopup('Purchase', topup)

const REG_KEY = 'qv.meta.registration' // dernier compte pour lequel l'API a répondu (une demande par compte et par navigateur)
let asking = null
/**
 * Après la connexion, avec l'accord : demande à l'API si ce compte vient d'être créé (POST /me/registration). L'API n'en garde qu'une
 * par compte, dans les 24 h qui suivent sa création, et l'envoie elle-même à Meta ; elle rend l'identifiant d'événement que le pixel
 * reprend. Sans accord, aucune demande.
 */
export function reportRegistration(uid) {
  const meta = metaFields()
  if (!meta || !apiEnabled || !uid || asking || read(REG_KEY) === uid) return asking
  asking = api.metaRegistration(meta)
    .then((r) => {
      write(REG_KEY, uid)
      if (r?.registered === true && typeof r.eventId === 'string') pixel.track('CompleteRegistration', {}, r.eventId)
    })
    .catch(() => { /* API absente ou en panne : nouvel essai à la prochaine connexion */ })
    .finally(() => { asking = null })
  return asking
}

/**
 * « Refuser », connecté : l'API efface le contexte gardé avec les recharges du compte (POST /me/ads-consent) ; une recharge lancée
 * avant ne sera pas signalée à Meta. En cas d'échec, l'API l'efface d'elle-même au plus tard 24 h après l'ouverture de la recharge.
 */
export function withdrawConsent() {
  if (!metaEnabled || !apiEnabled) return null
  return api.withdrawAdsConsent().catch(() => { /* API absente ou en panne : effacé au plus tard 24 h après */ })
}

const WITHDRAWN_KEY = 'qv.meta.withdrawn' // dernier compte pour lequel l'API a reçu le refus de ce navigateur à la connexion
const WITHDRAW_RETRY = [2000, 5000, 15_000, 30_000, 60_000, 120_000, 300_000] // bien avant les 15 min d'attente de l'API

/**
 * Envoie le refus (`send`) tant qu'il n'a pas abouti : nouvel essai après chaque échec (`retry`, en ms), et au retour du réseau
 * (`online` sur `win`). Rien si le choix n'est plus « Refuser » (`denied`) ou déjà transmis (`done`) ; `mark` après un envoi réussi.
 * Rend la fonction qui arrête tout.
 */
export function keepWithdrawing({ send, denied, done, mark, retry = WITHDRAW_RETRY, win }) {
  let stopped = false
  let busy = false
  let tries = 0
  let timer = null
  const attempt = async () => {
    clearTimeout(timer)
    timer = null
    if (stopped || busy || !denied() || done()) return
    busy = true
    try {
      await send()
      mark()
    } catch {
      if (!stopped && tries < retry.length) timer = setTimeout(attempt, retry[tries++])
    } finally {
      busy = false
    }
  }
  win?.addEventListener?.('online', attempt)
  attempt()
  return () => { stopped = true; clearTimeout(timer); win?.removeEventListener?.('online', attempt) }
}

/**
 * Connexion dans un navigateur qui a refusé : l'accord est retiré côté API (POST /me/ads-consent), une fois par compte et par
 * navigateur, avec de nouveaux essais tant que la page reste ouverte (voir keepWithdrawing). Le refus a pu ne pas atteindre Clerk avant
 * l'ouverture du lien dans un autre navigateur : le webhook `user.created` met alors l'inscription en attente 15 min, et ce retrait
 * l'annule (voir apps/api/src/clerk.js). Rend la fonction qui arrête les essais (déconnexion, autre compte).
 */
export function withdrawOnSignIn(uid) {
  if (!metaEnabled || !apiEnabled || !uid) return () => {}
  return keepWithdrawing({
    send: () => api.withdrawAdsConsent(),
    denied: () => adsConsent() === 'denied',
    done: () => read(WITHDRAWN_KEY) === uid,
    mark: () => write(WITHDRAWN_KEY, uid),
    win: typeof window === 'undefined' ? undefined : window,
  })
}

/**
 * E-mail saisi pour recevoir le lien de connexion d'un nouveau compte (`Lead`), avec l'accord seulement : identifiant d'événement
 * tiré de la tentative d'inscription de Clerk (`signUpId`), sans l'e-mail. Seulement depuis le navigateur : il montre combien
 * s'arrêtent avant d'ouvrir le lien.
 */
export function trackLead(signUpId) {
  if (!metaEnabled || typeof signUpId !== 'string' || !signUpId || leads.has(signUpId)) return false
  const ok = pixel.track('Lead', {}, `lead_${signUpId}`)
  if (ok) leads.add(signUpId)
  return ok
}

const UA_MAX = 512
/**
 * `unsafeMetadata` des formulaires de Clerk (auth.jsx) : `{ meta: { consent, fbp?, fbc?, url, ua } }` avec l'accord, sinon `{}`.
 * Clerk le garde avec le compte créé ; le webhook `user.created` de l'API le relit pour signaler l'inscription à Meta, même quand le
 * lien de connexion s'ouvre dans un autre navigateur (où l'accord n'a pas été donné). Le navigateur (`ua`) y est parce que Meta
 * l'exige pour un événement du site et que le webhook ne le voit pas.
 */
export function signupMetadata() {
  const meta = metaFields()
  if (!meta) return {}
  let ua = ''
  try { ua = String(navigator.userAgent ?? '').slice(0, UA_MAX) } catch { /* navigateur sans userAgent */ }
  return { meta: { ...meta, ...(ua ? { ua } : {}) } }
}

// Choix changé : « Accepter » envoie la page en cours si elle n'est pas déjà partie (refusée avant) ; « Refuser » arrête le pixel et
// efface ce qu'il a posé, aussi quand le choix est fait dans un autre onglet (`remote`, voir consent.js), où une page vue n'est pas
// renvoyée : cet onglet n'a pas changé de page.
onAdsConsent((e) => {
  if (e.type !== 'change' || !metaEnabled) return
  if (e.choice === 'granted') { if (!e.remote && hasDom && viewed !== location.pathname) pageView(location.pathname) } else { viewed = null; forgetDropped(pixel.revoke()); forget(CLICK_KEY) }
})
