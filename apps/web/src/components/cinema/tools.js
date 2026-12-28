import { RECIPES } from '@studio/catalog/recipes'
import { features } from '../../lib/features.js'
import { listedTools, tabIn, toolIn, visibleTools } from '../../lib/cinemaTools.js'
import { PREVIEW } from '../../lib/templatePreviews.js'
import montage from '../../assets/hero/montage.jpg'
import portrait from '../../assets/hero/influenceur.jpg'
import scene from '../../assets/hero/image.jpg'
import pubs from '../../assets/hero/pubs.jpg'

/** Vignette de chaque workflow fal (Modèles). */
export const THUMBS = Object.fromEntries(Object.entries(PREVIEW).map(([id, p]) => [id, p.poster]))

/**
 * Les outils proposés tant que le drapeau `tools` est éteint : cinq par onglet (six en Image), pour tester avant d'ouvrir les autres.
 * Pour en ajouter un, ajoutez son id ici ; `VITE_FEATURES=tools` les montre tous. Les outils vidéo d'ici s'ouvrent tous par leur
 * identifiant, mais la liste de l'onglet Outils n'en montre que deux (OUTILS_LIST).
 */
export const SHOWN = new Set([
  'image', 'editor', 'product-photo', 'remove-background', 'upscaler', 'photo-restore',
  'video-gen', 'video-refs', 'modify-video', 'speak', 'video-extend', 'video-reframe', 'motion-transfer', 'object-swap',
  'voice-generator', 'music-generator', 'sound-effect-generator', 'audio-isolation', 'voice-changer',
])

/**
 * Tous les outils, par type : l'outil ouvre son formulaire dans le panneau, et la zone principale présente sa visite guidée tant qu'il
 * n'y a pas de création. Seuls des outils qui fonctionnent figurent ici. Les outils `video` s'affichent dans l'onglet Outils (l'onglet
 * Vidéo porte les formats de projet et `video-refs`, voir visibleTools) ; `brief` : description courte, sur une ligne, dans les listes.
 */
export const ALL_TOOLS = {
  image: [
    { id: 'image', icon: 'img', title: 'Générateur d’images', desc: 'Créez des images à partir d’un texte' },
    { id: 'editor', icon: 'edit', title: 'Éditeur d’images', desc: 'Éditez et modifiez des images existantes' },
    { id: 'upscaler', icon: 'upscale', title: 'Améliorateur d’images', desc: 'Améliorez la résolution et les détails' },
    { id: 'cinematic', icon: 'film', title: 'Plan cinématographique', desc: 'Générez des compositions cinématographiques' },
    { id: 'variations', icon: 'layers', title: 'Variations', desc: 'Créez des variations d’une image' },
    { id: 'skin-enhancer', icon: 'sparkles', title: 'Améliorateur de peau', desc: 'Retouchez et améliorez les détails de la peau' },
    { id: 'change-camera', icon: 'camera', title: 'Changer de caméra', desc: 'Ajustez l’angle de la caméra et l’objectif' },
    { id: 'mockup-generator', icon: 'mockup', title: 'Générateur de maquettes', desc: 'Placez des designs sur des maquettes de produits' },
    { id: 'remove-background', icon: 'scissors', title: 'Supprimer l’arrière-plan', desc: 'Isolez les sujets des arrière-plans' },
    { id: 'relight', icon: 'sun', title: 'Rééclairage', desc: 'Modifiez l’éclairage et l’atmosphère' },
    { id: 'product-photo', icon: 'cube', title: 'Photo produit pro', desc: 'Votre produit détouré, sur un nouveau décor, net et prêt à vendre', brief: 'Votre produit sur un nouveau décor' },
    { id: 'image-extend', icon: 'expand', title: 'Étendre l’image', desc: 'Passez une image en story, en carré ou en paysage' },
    { id: 'photo-restore', icon: 'wand', title: 'Restaurer une photo', desc: 'Rayures, flou et couleurs passées : une vieille photo comme neuve', brief: 'Une vieille photo comme neuve' },
  ],
  video: [
    { id: 'video-refs', icon: 'layers', title: 'Générer une vidéo', desc: 'Citez images, vidéos et sons ; prolongez ou modifiez une vidéo', brief: 'Citez images, vidéos et sons' },
    { id: 'video-gen', icon: 'video', title: 'Générateur de vidéos', desc: 'Créez des vidéos à partir de descriptions textuelles', brief: 'Une vidéo à partir d’un texte' },
    { id: 'clip-editor', icon: 'edit', title: 'Éditeur de clips', desc: 'Réglez, coupez et éditez des clips vidéo' },
    { id: 'video-upscaler', icon: 'upscale', title: 'Améliorateur de vidéos', desc: 'Améliorez la résolution vidéo' },
    { id: 'modify-video', icon: 'sparkles', title: 'Modifier la vidéo', desc: 'Modifiez votre vidéo avec l’IA', brief: 'Décrivez le changement à faire' },
    { id: 'video-project-editor', icon: 'project', title: 'Éditeur de projet vidéo', desc: 'Éditez des projets vidéo multi-clips' },
    { id: 'speak', icon: 'speak', title: 'Parler', desc: 'Générez des vidéos de discussion réalistes', brief: 'Des personnages qui parlent' },
    { id: 'video-relight', icon: 'sun', title: 'Rééclairage vidéo', desc: 'Modifiez l’éclairage et l’atmosphère' },
    { id: 'video-extend', icon: 'extend', title: 'Prolonger la vidéo', desc: 'Ajoutez quelques secondes avant ou après le clip', brief: 'Quelques secondes avant ou après' },
    { id: 'video-reframe', icon: 'crop', title: 'Recadrer la vidéo', desc: 'Passez une vidéo en story, en carré ou en paysage', brief: 'Story, carré ou paysage' },
    { id: 'video-reframe-2-5', icon: 'crop', title: 'Recadrer la vidéo · LTX 2.5', desc: 'Le recadrage avec LTX 2.5, au même prix' },
    { id: 'motion-transfer', icon: 'user', title: 'Remplacer un personnage', desc: 'Votre personnage prend la place de celui de la vidéo, avec exactement ses gestes', brief: 'Votre personnage à sa place' },
    { id: 'object-swap', icon: 'shapes', title: 'Remplacer un objet', desc: 'Remplacez un objet de la vidéo par votre produit', brief: 'Mettez votre produit dans la vidéo' },
    { id: 'video-remove-bg', icon: 'cutout', title: 'Supprimer l’arrière-plan vidéo', desc: 'Isolez la personne ou l’objet de la vidéo' },
    { id: 'video-fps', icon: 'gauge', title: 'Fluidifier la vidéo', desc: 'Passez à 60 ou 120 images par seconde' },
    { id: 'video-hdr', icon: 'hdr', title: 'SDR vers HDR', desc: 'Plus de contraste et de couleurs, en HDR' },
    { id: 'video-depth', icon: 'shapes', title: 'Carte de profondeur', desc: 'La profondeur de chaque image, pour le montage et les effets' },
  ],
  audio: [
    { id: 'voice-generator', icon: 'mic', title: 'Générateur de voix', desc: 'Générez des voix off réalistes' },
    { id: 'music-generator', icon: 'music', title: 'Générateur de musique', desc: 'Créez de la musique à partir de descriptions textuelles', brief: 'Un morceau à partir d’un texte' },
    { id: 'audio-generator', icon: 'audio', title: 'Générateur audio', desc: 'Créez de l’audio à partir de descriptions textuelles' },
    { id: 'sound-effect-generator', icon: 'effect', title: 'Générateur d’effets sonores', desc: 'Créez des effets sonores personnalisés' },
    { id: 'voice-changer', icon: 'changer', title: 'Changeur de voix', desc: 'Transformez les caractéristiques de la voix' },
    { id: 'audio-isolation', icon: 'isolation', title: 'Isolation audio', desc: 'Supprimez le bruit de fond de l’audio' },
  ],
  recipe: RECIPES.map((r) => ({ id: r.id, thumb: THUMBS[r.id], title: r.name, desc: r.blurb })),
}
/**
 * Les entrées affichées de chaque onglet (lib/cinemaTools.js) : outils filtrés par SHOWN sans le drapeau `tools` (les modèles restent
 * tous) ; l'onglet Vidéo porte les formats de projet (`kind: 'project'`, lib/videoFormats.js) et le générateur, l'onglet Outils les autres outils vidéo.
 */
export const TOOLS = visibleTools(ALL_TOOLS, features, SHOWN)
/** L'onglet Outils se limite à ces deux outils, pour tous (même avec `tools`) : modifier une vidéo, remplacer un personnage. */
export const OUTILS_LIST = ['modify-video', 'motion-transfer']
/** Les outils du groupe « Créer » des onglets Image et Audio ; les autres sont sous « Retoucher ». */
export const MAKES = new Set([
  'image', 'cinematic', 'mockup-generator', 'product-photo',
  'voice-generator', 'music-generator', 'audio-generator', 'sound-effect-generator',
])
/** Les listes du panneau (ToolPanel) : TOOLS, l'onglet Outils réduit à OUTILS_LIST. La recherche par identifiant garde TOOLS. */
export const LISTED = listedTools(TOOLS, OUTILS_LIST)
export const TAB_LABEL = { image: 'Image', video: 'Vidéo', audio: 'Audio', outils: 'Outils', recipe: 'Modèles' }
export const toolById = (id) => toolIn(TOOLS, id)
export const tabOf = (id) => tabIn(TOOLS, id)

/** Visite guidée de l'outil (zone principale, quand il n'y a encore rien à montrer). */
export const TOURS = {
  'motion-transfer': [
    { img: montage, title: 'Joignez la vidéo du mouvement', text: 'Une danse, une démarche, un geste : de 4 à 20 s. Le prix suit sa durée.' },
    { img: portrait, title: 'Ajoutez votre personnage', text: 'Une photo par personne de la vidéo (jusqu’à huit) : chacune refait exactement ses gestes.' },
  ],
  'object-swap': [
    { img: pubs, title: 'Joignez la vidéo source', text: 'De 4 à 20 s, en 720p au moins de préférence : le cadre et le mouvement restent les mêmes.' },
    { img: scene, title: 'Ajoutez votre objet', text: 'Jusqu’à huit photos du produit ; précisez au besoin quel objet remplacer.' },
  ],
  'video-gen': [
    { img: scene, title: 'Partez d’une image', text: 'Ajoutez une image de départ (et de fin, si le modèle l’accepte), ou partez du texte seul.' },
    { img: montage, title: 'Décrivez le plan', text: 'Le mouvement, la lumière, ce qui se passe. Ajoutez des plans avec + pour une scène en plusieurs temps.' },
    { img: pubs, title: 'Réglez la durée, le format et le son', text: 'Le prix s’affiche sur le bouton Générer avant de lancer.' },
    { img: portrait, title: 'Retrouvez la vidéo ici', text: 'Elle apparaît dans Créations, puis dans votre bibliothèque.' },
  ],
  'video-refs': [
    { img: portrait, title: 'Joignez vos références', text: 'Images, vidéos et sons, avec + : chacun reçoit un nom, comme « Image 1 ».' },
    { img: montage, title: 'Citez-les dans le texte', text: 'Tapez @ pour placer une référence là où elle compte dans la scène.' },
    { img: pubs, title: 'Prolongez ou modifiez une vidéo', text: 'Avec Seedance 2.5, choisissez Suite ou Modifier la vidéo dans le mode de création.' },
    { img: scene, title: 'Retrouvez le résultat ici', text: 'Il apparaît dans Créations, puis dans votre bibliothèque.' },
  ],
  image: [
    { img: scene, title: 'Décrivez l’image', text: 'Le sujet, le décor, la lumière et le style.' },
    { img: portrait, title: 'Choisissez le modèle et le format', text: 'Nano Banana Pro pour le texte dans l’image, Flux 3 pour le photoréalisme.' },
    { img: pubs, title: 'Générez plusieurs versions', text: 'Jusqu’à quatre images d’un coup, puis gardez la meilleure.' },
    { img: montage, title: 'Animez-la ensuite', text: 'Depuis Créations, envoyez une image vers Vidéo comme image de départ.' },
  ],
}
