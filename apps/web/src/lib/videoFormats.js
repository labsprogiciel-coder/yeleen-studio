/**
 * Catalogue des formats de l'onglet Vidéo de Cinéma (panneau gauche) : ce que la personne veut faire (une série, un podcast…), dans
 * l'ordre de la maquette. Un format « vivant » porte `project`, l'identifiant de son panneau à étapes (PROJECT_VIEWS de
 * pages/Cinema.jsx, PROJECTS de lib/cinemaTools.js), qui s'ouvre au clic comme un outil des onglets Image et Audio ; les autres
 * sont grisés « Bientôt disponible ».
 * JS pur, sans React ni asset : testé par `node --test` (test/videoFormats.test.js).
 */

/** Libellé d'un format qui n'ouvre encore rien (sa ligne reste visible, grisée). */
export const SOON_TEXT = 'Bientôt disponible'

/**
 * Les formats, dans l'ordre de la liste. `icon` : icône de la tuile (lib/icons.jsx) ; `yt` : la tuile montre le logo YouTube à la
 * place. `project` (formats vivants) : le panneau ouvert au clic.
 */
export const VIDEO_FORMATS = [
  { id: 'drama', project: 'drama', icon: 'film', title: 'Série et short drama', desc: 'Épisodes en 16:9 ou en vertical' },
  { id: 'pub', icon: 'cube', title: 'Pub produit', desc: 'Ton produit mis en scène' },
  { id: 'clip', icon: 'music', title: 'Clip musical', desc: 'Un clip à partir de ton son' },
  { id: 'faceless', project: 'faceless', icon: 'speak', yt: true, title: 'Vidéo faceless', desc: 'Voix off, sans montrer de visage' },
  { id: 'podcast', project: 'podcast', icon: 'mic', yt: true, title: 'Podcast YouTube', desc: 'Une émission à deux voix' },
  { id: 'conte', project: 'conte', icon: 'book', title: 'Conte animé', desc: 'Contes d’Afrique en voix off' },
  { id: 'explic', icon: 'bulb', title: 'Vidéo explicative', desc: 'Tutoriel, formation, prévention' },
  { id: 'mocku', icon: 'video', title: 'Mockumentaire', desc: 'Un faux documentaire' },
  { id: 'fairepart', icon: 'mail', title: 'Faire-part et vœux', desc: 'Mariage, baptême, anniversaire…' },
]

/** Le format `id` (undefined s'il n'existe pas). */
export const formatById = (id) => VIDEO_FORMATS.find((f) => f.id === id)

/** Vrai pour un format qui ouvre un panneau de projet (les autres sont « Bientôt disponible »). */
export const isLive = (f) => Boolean(f?.project)

/** Les lignes de la liste : un format grisé (`disabled`) dit « Bientôt disponible » à la place de sa description. */
export const formatRows = (formats = VIDEO_FORMATS) => formats.map((f) => ({
  id: f.id, title: f.title, desc: isLive(f) ? f.desc : SOON_TEXT, icon: f.icon, yt: Boolean(f.yt), disabled: !isLive(f),
}))
