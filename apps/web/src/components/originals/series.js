/**
 * Séries Qreativ Originals montrées sur l'accueil (section et menu de l'en-tête). Médias servis depuis public/originals.
 * Un épisode avec `src` se regarde ; `soon: true` l'annonce seulement (pas de `src`). Sans React ni navigateur (testé par node --test).
 */
export const SERIES = [
  {
    id: 'la-guerriere', title: 'La Guerrière', status: 'live', tag: 'Nouveau',
    pitch: "Un village peint au flanc d'une montagne, et une guerrière qui n'est pas celle qu'on croit.",
    poster: '/originals/guerriere-poster.webp', thumb: '/originals/guerriere-thumb.webp', trailer: '/originals/guerriere-trailer.mp4',
    episodes: [
      { n: 1, title: 'La Tempête', src: '/originals/guerriere-ep1.mp4', thumb: '/originals/guerriere-thumb.webp', duration: 49 },
      { n: 2, title: 'La Fuite', src: '/originals/guerriere-ep2.mp4', thumb: '/originals/guerriere-ep2-thumb.webp', duration: 49 },
      { n: 3, title: 'La Colonne', src: '/originals/guerriere-ep3.mp4', thumb: '/originals/guerriere-ep3-thumb.webp', duration: 49 },
    ],
  },
  {
    id: 'la-vague', title: 'La Vague', status: 'live', tag: 'Animation',
    pitch: "Une vague géante sur le port, un grand-père, sa petite-fille, et un seul escalier pour s'en sortir.",
    poster: '/originals/vague-poster.webp', thumb: '/originals/vague-thumb.webp', trailer: '/originals/vague-trailer.mp4',
    episodes: [
      { n: 1, title: 'Le Port', src: '/originals/vague-ep1.mp4', thumb: '/originals/vague-thumb.webp', duration: 49 },
      { n: 2, title: 'La Deuxième Vague', src: '/originals/vague-ep2.mp4', thumb: '/originals/vague-ep2-thumb.webp', duration: 49 },
    ],
  },
  {
    id: 'reporter-bagni', title: 'Reporter Bagni', status: 'live', tag: 'Comédie',
    pitch: "Un reporter malchanceux, un micro, et des directs où tout ce qui peut mal tourner tourne mal.",
    poster: '/originals/bagni-poster.webp', thumb: '/originals/bagni-thumb.webp', trailer: '/originals/bagni-trailer.mp4',
    episodes: [
      { n: 1, title: 'Le Direct', src: '/originals/bagni-ep1.mp4', thumb: '/originals/bagni-thumb.webp', duration: 15 },
      { n: 2, title: 'Le Raz-de-marée', src: '/originals/bagni-ep2.mp4', thumb: '/originals/bagni-ep2-thumb.webp', duration: 15 },
      { n: 3, title: 'Le Portail', src: '/originals/bagni-ep3.mp4', thumb: '/originals/bagni-ep3-thumb.webp', duration: 15 },
    ],
  },
]

/** Épisodes que l'on peut regarder (avec une vidéo). */
export const playable = (serie) => (serie?.episodes ?? []).filter((e) => e.src && !e.soon)

/** Série par identifiant, ou null. */
export const serieById = (id) => SERIES.find((s) => s.id === id) ?? null

/** « 1 épisode », « 3 épisodes » : ceux que l'on peut regarder. */
export const episodesLabel = (serie) => { const n = playable(serie).length; return `${n} épisode${n > 1 ? 's' : ''}` }

/** Libellé court (carrousel, menu de l'en-tête) : « 3 épisodes » pour une série en ligne, sinon « Bientôt ». */
export const shortLabel = (serie) => (serie.status === 'live' && playable(serie).length ? episodesLabel(serie) : 'Bientôt')

/** Indice voisin dans une liste de n éléments, en boucle : après la dernière série, la première (et inversement). */
export const wrapIndex = (i, n) => (n > 0 ? ((i % n) + n) % n : 0)

/** Place d'une série dans le carrousel quand `cur` est au centre : 0 au centre, -1 à gauche, 1 à droite, au-delà hors de l'écran. */
export const offsetOf = (k, cur, n) => { const d = wrapIndex(k - cur, n); return d > n / 2 ? d - n : d }
