/** Petites pièces communes à la section Originals et à sa fenêtre de lecture. */
import { useEffect, useState } from 'react'

// Début d'idée envoyé au studio par « Créez votre propre épisode » (mode vidéo).
export const STARTER = 'Une série animée de 45 s : '

/** Apostrophes typographiques pour l'affichage (les données gardent l'apostrophe droite). */
export const typo = (s) => String(s ?? '').replace(/'/g, '’')

// Bande-annonce lue d'elle-même sur la scène de la vitrine : souris seulement (au toucher, l'affiche suffit et économise les
// données), jamais en mouvement réduit ni quand le navigateur demande d'économiser les données. Suit les changements de réglage.
const TRAILER_QUERIES = ['(hover:hover) and (pointer:fine)', '(prefers-reduced-motion: reduce)']
const trailerOk = () => {
  if (typeof window === 'undefined' || !window.matchMedia) return false
  const [fine, still] = TRAILER_QUERIES.map((q) => window.matchMedia(q).matches)
  return fine && !still && navigator.connection?.saveData !== true
}
export function useTrailerOk() {
  const [ok, setOk] = useState(trailerOk)
  useEffect(() => {
    if (!window.matchMedia) return undefined
    const lists = TRAILER_QUERIES.map((q) => window.matchMedia(q))
    const sync = () => setOk(trailerOk())
    lists.forEach((l) => l.addEventListener?.('change', sync))
    return () => lists.forEach((l) => l.removeEventListener?.('change', sync))
  }, [])
  return ok
}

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
export const ChevronIcon = ({ back = false }) => (
  <svg {...svg} width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d={back ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'} /></svg>
)
export const PauseIcon = () => (
  <svg {...svg} width="18" height="18" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1.2" /><rect x="14" y="5" width="4" height="14" rx="1.2" /></svg>
)
