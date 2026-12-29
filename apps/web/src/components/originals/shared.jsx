/** Petites pièces communes à la section Originals : carrousel et lecteur. */

// Début d'idée envoyé au studio par « Remix » (mode vidéo).
export const STARTER = 'Une série animée de 45 s : '

/** Apostrophes typographiques pour l'affichage (les données gardent l'apostrophe droite). */
export const typo = (s) => String(s ?? '').replace(/'/g, '’')

const svg = { viewBox: '0 0 24 24', 'aria-hidden': true, focusable: false }
const line = { ...svg, fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' }
export const PlayIcon = ({ size = 20 }) => (
  <svg {...svg} width={size} height={size} fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" /></svg>
)
export const PauseIcon = () => (
  <svg {...svg} width="20" height="20" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1.2" /><rect x="14" y="5" width="4" height="14" rx="1.2" /></svg>
)
export const ChevronIcon = ({ back = false }) => (
  <svg {...line} width="20" height="20" strokeWidth="2"><path d={back ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'} /></svg>
)
export const RemixIcon = () => (
  <svg {...line} width="16" height="16" strokeWidth="2"><path d="M4 7h10a5 5 0 0 1 5 5M16 4l3 3-3 3M20 17H10a5 5 0 0 1-5-5M8 20l-3-3 3-3" /></svg>
)
export const SoundIcon = ({ off = false }) => (
  <svg {...line} width="20" height="20"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" />{off ? <path d="m16 9.5 5 5M21 9.5l-5 5" /> : <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />}</svg>
)
export const FullIcon = ({ out = false }) => (
  <svg {...line} width="20" height="20"><path d={out ? 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5' : 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5'} /></svg>
)
