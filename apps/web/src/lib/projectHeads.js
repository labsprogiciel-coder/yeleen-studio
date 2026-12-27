/**
 * Ce qu'on sait déjà d'un format de projet avant que son écran et ses données n'arrivent : de quoi dessiner sa forme pendant le
 * chargement (components/project/ProjectSkeleton.jsx) sans charger le kit entier. Le kit (examples.js) reprend `panelTitle`, `icon`,
 * `title` et `grid` d'ici ; `ask` est le libellé de lib/tales.js, `ratio` le cadre par défaut du format et `sets` le nombre de réglages
 * sous le modèle (vérifiés par test/skeletons.test.js). `blocks` : ce qui suit la description, 'duo' (animateurs et plateau), 'cast'
 * (personnages et décors), 'files' (« Ajouter tes fichiers ») ou 'photos' (celles du produit), avec son titre s'il en a un ;
 * `style` : la rangée des styles est dans le panneau, avant la description.
 */
const YOUTUBE = { brand: 'youtube' }

export const PROJECT_HEADS = {
  podcast: { title: 'Podcast YouTube', panelTitle: 'Podcast', icon: YOUTUBE, loading: 'Chargement de ton émission…', ask: 'Décris ton épisode', grid: 'Épisodes', ratio: '16:9', sets: 2, blocks: 'duo', cast: 'Animateurs' },
  drama: { title: 'Série et short drama', panelTitle: 'Série', icon: YOUTUBE, loading: 'Chargement de ta série…', ask: 'Décris ton épisode', grid: 'Épisodes', ratio: '9:16', sets: 4, blocks: 'cast', cast: 'Personnages et décors' },
  faceless: { title: 'Vidéo faceless', panelTitle: 'Faceless', icon: YOUTUBE, loading: 'Chargement de ta chaîne…', ask: 'Décris ta vidéo', grid: 'Vidéos', ratio: '16:9', sets: 2, blocks: 'files' },
  conte: { title: 'Animation', panelTitle: 'Animation', icon: { name: 'book', bg: '#ff5a1f', ink: '#ffffff' }, loading: 'Chargement de ta série…', ask: 'Décris ton épisode', grid: 'Épisodes', ratio: '16:9', sets: 3, style: true, blocks: 'files' },
  pub: { title: 'Pub produit', panelTitle: 'Pub produit', icon: { name: 'cube', bg: '#ff5a1f', ink: '#ffffff' }, loading: 'Chargement de ta pub…', ask: 'Décris ta pub', grid: 'Versions', ratio: '9:16', sets: 3, style: true, blocks: 'photos', cast: 'Ton produit' },
}
