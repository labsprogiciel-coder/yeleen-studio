/**
 * Catalogue de l'onglet Vidéo de Cinéma (panneau gauche) : ce que la personne veut faire (une pub, une série, un podcast…), rangé par
 * groupe (`formatGroups`). Un format porte `project`, l'identifiant de son panneau à étapes (PROJECT_VIEWS de pages/Cinema.jsx,
 * PROJECTS de lib/cinemaTools.js) ; « Générer une vidéo » porte `tool`, l'outil vidéo qu'il ouvre (components/cinema/tools.js) : le
 * générateur sans préréglage, tous les modèles vidéo au choix. Les deux s'ouvrent au clic, comme un outil des onglets Image et Audio.
 * JS pur, sans React ni asset : testé par `node --test` (test/videoFormats.test.js).
 */

/**
 * Les entrées, dans l'ordre de la liste. `icon` : icône de la tuile (lib/icons.jsx) ; `yt` : la tuile montre le logo YouTube à la
 * place ; `thumb` : elle montre cette image (public/formats, 192 px pour une tuile de 48) ; `group` : son groupe dans la liste
 * (FORMAT_GROUPS).
 */
export const VIDEO_FORMATS = [
  // Toujours la première de la liste.
  { id: 'libre', tool: 'video-refs', group: 'single', icon: 'video', title: 'Générer une vidéo', desc: 'Sans préréglage' },
  { id: 'drama', project: 'drama', group: 'series', icon: 'film', thumb: '/formats/serie.webp', title: 'Série et short drama', desc: 'Épisodes en 16:9 ou en vertical' },
  { id: 'pub', project: 'pub', group: 'single', icon: 'cube', thumb: '/formats/pub.webp', title: 'Pub produit', desc: 'Ton produit mis en scène' },
  { id: 'faceless', project: 'faceless', group: 'single', icon: 'speak', yt: true, title: 'Vidéo faceless', desc: 'Voix off, sans montrer de visage' },
  { id: 'podcast', project: 'podcast', group: 'series', icon: 'mic', yt: true, title: 'Podcast YouTube', desc: 'Une émission à deux voix' },
  { id: 'conte', project: 'conte', group: 'single', icon: 'book', thumb: '/formats/animation.webp', title: 'Animation', desc: 'Histoires animées en voix off' },
]

/** Le format `id` (undefined s'il n'existe pas). */
export const formatById = (id) => VIDEO_FORMATS.find((f) => f.id === id)

/** Les outils vidéo ouverts depuis cette liste : ils appartiennent à l'onglet Vidéo, pas à l'onglet Outils (lib/cinemaTools.js). */
export const FORMAT_TOOLS = VIDEO_FORMATS.filter((f) => f.tool).map((f) => f.tool)

/** Les groupes de la liste, dans l'ordre : ce qui se fait en une vidéo, puis ce qui se prépare en saison. */
export const FORMAT_GROUPS = [{ id: 'single', title: 'Une vidéo' }, { id: 'series', title: 'Une série d’épisodes' }]

/** La liste rangée : [{ id, title, items }], sans groupe vide. */
export const formatGroups = (formats = VIDEO_FORMATS) => FORMAT_GROUPS
  .map((g) => ({ ...g, items: formats.filter((f) => f.group === g.id) })).filter((g) => g.items.length)
