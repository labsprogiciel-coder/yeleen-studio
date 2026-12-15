/**
 * Catalogue des formats de l'onglet Vidéo de Cinéma (panneau gauche) : ce que la personne veut faire (une série, un podcast…), dans
 * l'ordre de la maquette. Un format « vivant » porte `project`, l'identifiant de son panneau à étapes (PROJECT_VIEWS de
 * pages/Cinema.jsx, PROJECTS de lib/cinemaTools.js) ; les autres sont grisés « Bientôt disponible », sans parcours guidé.
 * JS pur, sans React ni asset : testé par `node --test` (test/videoFormats.test.js).
 */
import { DRAMA, FACELESS, PODCAST } from '../components/project/examples.js'

/** Libellé d'un format qui n'ouvre encore rien (sa ligne reste visible, grisée). */
export const SOON_TEXT = 'Bientôt disponible'

/**
 * Étapes du parcours guidé : les libellés des onglets d'étapes du projet (examples.js), ceux que la personne trouve en arrivant,
 * chacun avec une phrase sur ce qui s'y fait aujourd'hui (rien de ce que le panneau marque « bientôt »).
 */
const guide = (kit, descs) => kit.steps.map((s, i) => ({ key: s.key, name: s.label, desc: descs[i] }))

/**
 * Les formats, dans l'ordre de la liste. `icon` : icône de la tuile (lib/icons.jsx) ; `yt` : la tuile montre le logo YouTube à la
 * place. Formats vivants seulement : `intro`, `cta` et `steps` (le parcours guidé de la zone principale, ou du panneau sur téléphone).
 */
export const VIDEO_FORMATS = [
  {
    id: 'drama', project: 'drama', icon: 'film', title: 'Série et short drama', desc: 'Épisodes en 16:9 ou en vertical',
    intro: 'Tes personnages restent les mêmes d’un épisode à l’autre.',
    cta: 'Commencer la série',
    steps: guide(DRAMA, [
      'Le pitch, le format et l’histoire de ta saison, écrite avec l’IA.',
      'Les fiches de tes personnages et de tes décors.',
      'Chaque épisode, écrit puis généré en vidéo.',
      'Chaque épisode assemblé, à télécharger et partager.',
    ]),
  },
  { id: 'pub', icon: 'cube', title: 'Pub produit', desc: 'Ton produit mis en scène' },
  { id: 'clip', icon: 'music', title: 'Clip musical', desc: 'Un clip à partir de ton son' },
  {
    id: 'faceless', project: 'faceless', icon: 'speak', yt: true, title: 'Vidéo faceless', desc: 'Voix off, sans montrer de visage',
    intro: 'Une chaîne sans jamais montrer ton visage.',
    cta: 'Commencer la vidéo',
    steps: guide(FACELESS, [
      'Le sujet de ta chaîne, le format et le déroulé de chaque vidéo.',
      'La voix du narrateur, le style visuel de tes images et la musique de fond.',
      'Chaque vidéo, écrite puis générée.',
      'La vidéo assemblée, à télécharger et partager, avec ses chapitres YouTube.',
    ]),
  },
  {
    id: 'podcast', project: 'podcast', icon: 'mic', yt: true, title: 'Podcast YouTube', desc: 'Une émission à deux voix',
    intro: 'Deux animateurs, un sujet, un épisode prêt pour ta chaîne.',
    cta: 'Commencer le podcast',
    steps: guide(PODCAST, [
      'Le concept, le format et le déroulé de chaque épisode.',
      'Les deux animateurs, leurs voix et leur plateau.',
      'Chaque épisode, écrit puis généré en vidéo.',
      'L’épisode assemblé, à télécharger et partager, avec ses chapitres YouTube.',
    ]),
  },
  { id: 'conte', icon: 'book', title: 'Conte animé', desc: 'Des histoires pour enfants' },
  { id: 'explic', icon: 'bulb', title: 'Vidéo explicative', desc: 'Tutoriel, formation, prévention' },
  { id: 'mocku', icon: 'video', title: 'Mockumentaire', desc: 'Un faux documentaire' },
  { id: 'fairepart', icon: 'mail', title: 'Faire-part et vœux', desc: 'Mariage, baptême, anniversaire…' },
]

/** Le format choisi à l'arrivée sur grand écran (sa ligne est marquée, son parcours affiché). */
export const DEFAULT_FORMAT = 'drama'

/** Le format `id` (undefined s'il n'existe pas). */
export const formatById = (id) => VIDEO_FORMATS.find((f) => f.id === id)

/** Vrai pour un format qui ouvre un panneau de projet (les autres sont « Bientôt disponible »). */
export const isLive = (f) => Boolean(f?.project)

/** Les lignes de la liste : un format grisé (`disabled`) dit « Bientôt disponible » à la place de sa description. */
export const formatRows = (formats = VIDEO_FORMATS) => formats.map((f) => ({
  id: f.id, title: f.title, desc: isLive(f) ? f.desc : SOON_TEXT, icon: f.icon, yt: Boolean(f.yt), disabled: !isLive(f),
}))
