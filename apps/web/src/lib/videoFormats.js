/**
 * Catalogue des formats de l'onglet Vidéo de Cinéma (panneau gauche) : ce que la personne veut faire (une série, un podcast…), dans
 * l'ordre de la maquette ; la liste les range par groupe (`formatGroups`). Un format « vivant » porte `project`, l'identifiant de son panneau à étapes (PROJECT_VIEWS de
 * pages/Cinema.jsx, PROJECTS de lib/cinemaTools.js), qui s'ouvre au clic comme un outil des onglets Image et Audio ; les autres
 * sont résumés en bas de liste, en simples étiquettes.
 * JS pur, sans React ni asset : testé par `node --test` (test/videoFormats.test.js).
 */

/** Titre du groupe des formats qui n'ouvrent encore rien. */
export const SOON_TEXT = 'Bientôt disponible'

/**
 * Les formats, dans l'ordre de la liste. `icon` : icône de la tuile (lib/icons.jsx) ; `yt` : la tuile montre le logo YouTube à la
 * place ; `thumb` : elle montre cette image (public/formats, 192 px pour une tuile de 48). `project` (formats vivants) : le panneau ouvert au clic ; `group` : son groupe dans la liste (FORMAT_GROUPS).
 */
export const VIDEO_FORMATS = [
  { id: 'drama', project: 'drama', group: 'series', icon: 'film', thumb: '/formats/serie.webp', title: 'Série et short drama', desc: 'Épisodes en 16:9 ou en vertical' },
  { id: 'pub', project: 'pub', group: 'single', icon: 'cube', thumb: '/formats/pub.webp', title: 'Pub produit', desc: 'Ton produit mis en scène' },
  { id: 'clip', icon: 'music', title: 'Clip musical', desc: 'Un clip à partir de ton son' },
  { id: 'faceless', project: 'faceless', group: 'single', icon: 'speak', yt: true, title: 'Vidéo faceless', desc: 'Voix off, sans montrer de visage' },
  { id: 'podcast', project: 'podcast', group: 'series', icon: 'mic', yt: true, title: 'Podcast YouTube', desc: 'Une émission à deux voix' },
  { id: 'conte', project: 'conte', group: 'single', icon: 'book', thumb: '/formats/animation.webp', title: 'Animation', desc: 'Histoires animées en voix off' },
  { id: 'explic', icon: 'bulb', title: 'Vidéo explicative', desc: 'Tutoriel, formation, prévention' },
  { id: 'mocku', icon: 'video', title: 'Mockumentaire', desc: 'Un faux documentaire' },
  { id: 'fairepart', icon: 'mail', title: 'Faire-part et vœux', desc: 'Mariage, baptême, anniversaire…' },
]

/** Le format `id` (undefined s'il n'existe pas). */
export const formatById = (id) => VIDEO_FORMATS.find((f) => f.id === id)

/** Vrai pour un format qui ouvre un panneau de projet (les autres sont « Bientôt disponible »). */
export const isLive = (f) => Boolean(f?.project)

/** Les groupes de la liste, dans l'ordre : ce qui se fait en une vidéo, puis ce qui se prépare en saison. */
export const FORMAT_GROUPS = [{ id: 'single', title: 'Une vidéo' }, { id: 'series', title: 'Une série d’épisodes' }]

/** La liste rangée : `groups` ([{ id, title, items }], formats vivants seulement, sans groupe vide) et `soon` (les autres). */
export const formatGroups = (formats = VIDEO_FORMATS) => ({
  groups: FORMAT_GROUPS.map((g) => ({ ...g, items: formats.filter((f) => isLive(f) && f.group === g.id) })).filter((g) => g.items.length),
  soon: formats.filter((f) => !isLive(f)),
})
