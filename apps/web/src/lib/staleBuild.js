/**
 * Onglet ouvert avant un déploiement : ses fichiers JavaScript et CSS (noms à empreinte, /assets/…) n'existent plus sur le
 * serveur. Vite le signale par l'évènement `vite:preloadError` quand un import dynamique (écran, fenêtre, bibliothèque) échoue.
 *
 * - À chaque `vite:preloadError`, on vérifie qu'une nouvelle version est bien en ligne : on relit `/` (sans cache) et on compare
 *   son script d'entrée à celui de la page. Hors ligne, réseau coupé ou même version (vraie panne) : rien à recharger.
 * - Le rechargement n'a lieu que si un écran a déjà échoué (Crash.jsx, `recoverFromStaleBuild`) : l'écran est de toute façon
 *   perdu, on ne jette donc rien de ce que la personne était en train d'écrire. Un import en arrière-plan qui échoue (filigrane,
 *   mesure d'audience) garde son propre message, sans recharger.
 * - Garde contre les boucles : un seul rechargement automatique par minute et par onglet (sessionStorage) ; sans sessionStorage,
 *   pas de rechargement automatique. Au-delà, l'erreur suit son cours : écran « Recharger » et Sentry.
 * L'évènement n'est pas annulé (pas de preventDefault) : l'import échoue normalement pour celui qui l'attendait.
 */
export const RELOAD_KEY = 'qreativ:stale-reload'
export const RELOAD_WINDOW_MS = 60_000
const CHECK_TIMEOUT_MS = 4000

let failure = null // vérification lancée par le dernier `vite:preloadError` : Promise<boolean> (nouvelle version en ligne ?)

/** Vrai si l'on peut recharger maintenant (et le note), faux si un rechargement a eu lieu il y a moins d'une minute. */
export function claimReload(storage, now) {
  if (!storage) return false
  try {
    const last = Number(storage.getItem(RELOAD_KEY))
    if (last && now >= last && now - last < RELOAD_WINDOW_MS) return false
    storage.setItem(RELOAD_KEY, String(now))
    return true
  } catch {
    return false
  }
}

/** Chemin du script d'entrée (module) d'une page HTML, ou null. */
export function entryScript(html) {
  for (const [tag] of String(html).matchAll(/<script\b[^>]*>/gi)) {
    if (!/\btype=["']?module\b/i.test(tag)) continue
    const src = tag.match(/\bsrc=["']([^"']+)["']/i)?.[1]
    if (src) return new URL(src, 'https://x.invalid').pathname
  }
  return null
}

/** Vrai seulement si `/` annonce un autre script d'entrée que celui de la page ouverte. Toute erreur (hors ligne…) : faux. */
export async function isNewBuildDeployed(win = window, fetchImpl = (...a) => win.fetch(...a), timeoutMs = CHECK_TIMEOUT_MS) {
  // Délai maximum même sans AbortSignal.timeout (Safari 15) : réseau bloqué, on renonce et l'écran d'erreur s'affiche.
  const abort = typeof AbortController === 'function' ? new AbortController() : null
  let timer
  const late = new Promise((resolve) => { timer = setTimeout(() => { abort?.abort(); resolve(false) }, timeoutMs) })
  const check = (async () => {
    try {
      const current = entryScript(win.document.documentElement.outerHTML)
      if (!current) return false
      const res = await fetchImpl('/', { cache: 'no-store', headers: { accept: 'text/html' }, signal: abort?.signal })
      if (!res.ok) return false
      const next = entryScript(await res.text())
      return Boolean(next && next !== current)
    } catch {
      return false
    }
  })()
  try {
    return await Promise.race([check, late])
  } finally {
    clearTimeout(timer)
  }
}

function sessionStore(win) {
  try { return win.sessionStorage } catch { return null }
}

/** À appeler une fois au démarrage (main.jsx). */
export function watchStaleBuild(win = window, check = () => isNewBuildDeployed(win)) {
  let inFlight = null
  win.addEventListener('vite:preloadError', () => {
    // plusieurs fichiers manquants à la fois : une seule vérification
    inFlight ??= check().finally(() => { inFlight = null })
    failure = inFlight
  })
}

/** Un import dynamique a échoué dans cet onglet (à lire tout de suite après l'erreur, pour l'écran d'attente de Crash.jsx). */
export const preloadFailed = () => failure !== null

/**
 * Un écran a échoué : si un import a échoué parce qu'une nouvelle version est en ligne, recharge (une fois par minute au plus).
 * Résout vrai si le rechargement est lancé (rien à signaler à Sentry), faux sinon.
 */
export async function recoverFromStaleBuild(win = window, now = () => Date.now()) {
  if (!failure || !(await failure)) return false
  if (!claimReload(sessionStore(win), now())) return false
  win.location.reload()
  return true
}

/** Tests seulement. */
export function resetStaleBuild() { failure = null }
