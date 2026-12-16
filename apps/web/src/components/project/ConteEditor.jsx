import {
  CONTE_FORMAT, CONTE_LIMITS, collectionName, conteChapters, conteEpisodes, conteExports, conteFinishes, conteNarratorTile, conteNarratorVoice,
  conteStyle, conteTodoText,
} from '../../lib/conteData.js'
import { CONTE } from './examples.js'
import { NarratedEditorPanel, NarratedEditorStage } from './NarratedEditor.jsx'

/*
 * Conte animé d'une production (`kind: 'conte'`, lib/useProduction.js, données de lib/conteData.js) : un recueil de contes d'Afrique
 * de l'Ouest racontés par la voix d'un conteur, sur des illustrations, pour les enfants et les familles. Le panneau à quatre étapes
 * (Recueil, Style, Contes, Montage) et sa scène sont ceux de l'éditeur partagé des formats racontés (NarratedEditor.jsx, aussi celui de
 * la faceless) ; ce fichier n'y branche que le conte. Le recueil d'exemple « Contes de la savane » (examples.js, CONTE) fournit les
 * libellés (`ui`), les styles des illustrations, les musiques et les exports.
 * Les contes se génèrent comme les vidéos faceless (EpisodeStep.jsx) : en « Images + voix off » par défaut (illustrations fixes et voix
 * ElevenLabs du conteur, George par défaut), ou en clips animés ; 3 ou 5 min. L'unité s'appelle « le conte » à l'écran
 * (`format.episodes`, `season` dans les données).
 */

// Briques d'affichage du conte, sous les noms de l'éditeur partagé (voir NarratedEditor.jsx).
const DATA = {
  format: CONTE_FORMAT, limits: CONTE_LIMITS, name: collectionName, style: conteStyle, episodes: conteEpisodes, todoText: conteTodoText,
  chapters: conteChapters, finishes: conteFinishes, exports: conteExports, voice: conteNarratorVoice, tile: conteNarratorTile,
}

/** Panneau à quatre étapes (Recueil, Style, Contes, Montage) d'un conte animé : mêmes props que PodcastEditorPanel (voir NarratedEditorPanel). */
export const ConteEditorPanel = (props) => <NarratedEditorPanel {...props} kind="conte" kit={CONTE} data={DATA} />

/** Scène d'un conte animé : lecteur, grille des contes et chapitres YouTube (voir NarratedEditorStage). */
export const ConteEditorStage = (props) => <NarratedEditorStage {...props} kind="conte" kit={CONTE} data={DATA} />
