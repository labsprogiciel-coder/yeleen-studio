/**
 * Ouverture du studio : la forme de l'écran (`#boot`, index.html et styles/skeleton.css) tient la place pendant que le JavaScript, la
 * connexion et l'écran Cinéma arrivent, sans page vide entre les trois. Le script de index.html la montre à une personne déjà connectée
 * dans ce navigateur (`BOOT_KEY`) ; un visiteur, lui, va vers l'accueil ou la connexion et ne la voit pas.
 * Chaque attente la retient (`holdBoot`, components/RouteFallback.jsx) ; quand la dernière finit, elle s'efface en fondu.
 */
export const BOOT_KEY = 'studio.boot' // effacée avec les autres clés « studio. » à la déconnexion (lib/auth.jsx)
export const BOOT_PATHS = /^\/(cinema|recharge)(\/|$)/
const FADE = 280 // comme skeleton.css
const NEXT = 60 // le temps qu'une attente en remplace une autre (connexion, renvoi de /recharge vers le studio, puis l'écran)

/** Retient si la personne est connectée ici : la prochaine ouverture montre la forme du studio. */
export function rememberBoot(signedIn) {
  try { signedIn ? localStorage.setItem(BOOT_KEY, '1') : localStorage.removeItem(BOOT_KEY) } catch { /* stockage indisponible : page simple */ }
}
const known = () => { try { return localStorage.getItem(BOOT_KEY) === '1' } catch { return false } }

let holds = 0
let timer = 0
const root = () => document.documentElement

function settle() {
  clearTimeout(timer)
  timer = setTimeout(() => {
    if (holds > 0 || !root().hasAttribute('data-boot')) return
    root().setAttribute('data-boot', 'out')
    timer = setTimeout(() => root().removeAttribute('data-boot'), FADE)
  }, NEXT)
}

/** Montre (ou garde) la forme du studio tant que l'attente dure ; rend de quoi la finir. `inside` : on sait déjà la personne connectée. */
export function holdBoot(inside = false) {
  holds += 1
  clearTimeout(timer)
  if (inside || known()) root().setAttribute('data-boot', 'on')
  let done = false
  return () => { if (!done) { done = true; holds -= 1; settle() } }
}

/** Premier affichage de React : sans attente en cours, la forme s'efface (un écran d'erreur ne reste pas dessous). */
export const settleBoot = () => settle()
