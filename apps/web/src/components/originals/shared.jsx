/** Petites pièces communes à la section Originals et à sa fenêtre de lecture. */

// Début d'idée envoyé au studio par « Créez votre propre épisode » (mode vidéo).
export const STARTER = 'Une série animée de 45 s : '

/** Apostrophes typographiques pour l'affichage (les données gardent l'apostrophe droite). */
export const typo = (s) => String(s ?? '').replace(/'/g, '’')

const media = (q) => typeof window !== 'undefined' && Boolean(window.matchMedia?.(q).matches)
/** Bande-annonce au survol ou au focus : souris seulement, jamais en mouvement réduit (lu au moment du geste). */
export const canPlay = () => media('(hover:hover) and (pointer:fine)') && !media('(prefers-reduced-motion: reduce)')

/** Focus venu du clavier (pas le focus rendu après un clic) ; vrai si le navigateur ne connaît pas :focus-visible. */
export const focusVisible = (el) => { try { return el.matches(':focus-visible') } catch { return true } }

const svg = { viewBox: '0 0 24 24', 'aria-hidden': true, focusable: false }
export const PlayIcon = ({ size = 24 }) => (
  <svg {...svg} width={size} height={size} fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" /></svg>
)
export const CloseIcon = () => (
  <svg {...svg} width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
)
export const ArrowIcon = () => (
  <svg {...svg} width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 12h15M13 6l6 6-6 6" /></svg>
)
