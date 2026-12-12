/**
 * Séries Qreativ Originals montrées sur l'accueil (section et menu de l'en-tête). Médias servis depuis public/originals.
 * Un épisode avec `src` se regarde ; `soon: true` l'annonce seulement (pas de `src`). Sans React ni navigateur (testé par node --test).
 */
// « La Vague » et « Le Port » sont des titres provisoires.
export const SERIES = [
  {
    id: 'la-guerriere', title: 'La Guerrière', status: 'live', tag: 'Nouveau',
    pitch: "Un village peint au flanc d'une montagne, et une guerrière qui n'est pas celle qu'on croit.",
    poster: '/originals/guerriere-poster.webp', thumb: '/originals/guerriere-thumb.webp', trailer: '/originals/guerriere-trailer.mp4',
    episodes: [
      { n: 1, title: 'La Tempête', src: '/originals/guerriere-ep1.mp4', thumb: '/originals/guerriere-thumb.webp', duration: 49 },
      { n: 2, title: 'La Fuite', soon: true },
      { n: 3, title: 'La Colonne', soon: true },
    ],
  },
  {
    id: 'la-vague', title: 'La Vague', status: 'live', tag: 'Animation',
    pitch: "Une vague géante sur le port, un grand-père, sa petite-fille, et un seul escalier pour s'en sortir.",
    poster: '/originals/vague-poster.webp', thumb: '/originals/vague-thumb.webp', trailer: '/originals/vague-trailer.mp4',
    episodes: [
      { n: 1, title: 'Le Port', src: '/originals/vague-ep1.mp4', thumb: '/originals/vague-thumb.webp', duration: 49 },
    ],
  },
]

/** Épisodes que l'on peut regarder (avec une vidéo). */
export const playable = (serie) => (serie?.episodes ?? []).filter((e) => e.src && !e.soon)

/** Série par identifiant, ou null. */
export const serieById = (id) => SERIES.find((s) => s.id === id) ?? null

/** « 1 épisode », « 3 épisodes » : ceux que l'on peut regarder. */
export const episodesLabel = (serie) => { const n = playable(serie).length; return `${n} épisode${n > 1 ? 's' : ''}` }

/** Pastille d'une tuile : « Nouveau · 1 épisode » pour une série en ligne, sinon « Bientôt ». */
export const tagLabel = (serie) => (serie.status === 'live' && playable(serie).length ? `${serie.tag} · ${episodesLabel(serie)}` : 'Bientôt')

/**
 * Taille de chaque tuile de la mosaïque (4 colonnes) selon le nombre de séries : f pleine largeur, l grande (2 × 2),
 * w large (2 × 1), s petite (1 × 1). Deux séries : deux grandes ; quatre : une grande, une large, deux petites.
 */
export function tileSizes(n) {
  if (n <= 0) return []
  if (n === 1) return ['f']
  if (n === 2) return ['l', 'l']
  if (n === 3) return ['l', 'w', 'w']
  return ['l', 'w', 's', 's', ...Array(n - 4).fill('s')]
}
