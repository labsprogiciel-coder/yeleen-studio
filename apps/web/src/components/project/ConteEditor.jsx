import { CONTE_FORMAT, CONTE_LIMITS, collectionName, conteChapters, conteNarratorTile, conteNarratorVoice, conteStyle, withRecit } from '../../lib/conteData.js'
import { CONTE } from './examples.js'
import { NarratedEditorPanel, NarratedEditorStage } from './NarratedEditor.jsx'

/*
 * Animation d'une production (`kind: 'conte'`, « Animation » à l'écran, lib/useProduction.js, données de lib/conteData.js) : une série
 * d'épisodes animés racontés en voix off par un narrateur, sur des illustrations. Le panneau à trois onglets (Idée, Script, Résultat :
 * un épisode à la fois) et sa scène sont ceux de l'éditeur partagé des formats racontés (NarratedEditor.jsx, aussi celui de la
 * faceless) ; ce fichier n'y branche que l'animation. La série d'exemple « Contes de la savane » (examples.js, CONTE) fournit les
 * libellés (`ui`), les styles des illustrations, les musiques et les styles de récit (`recits` : « Conte » ou « Libre »).
 * Les épisodes se génèrent comme les vidéos faceless (EpisodeStep.jsx) : en « Images + voix off » par défaut (illustrations fixes et
 * voix ElevenLabs du narrateur, George par défaut), ou en clips animés ; 3 ou 5 min. L'unité s'appelle « l’épisode » à l'écran
 * (`season` dans les données).
 */

// Briques d'affichage de l'animation, sous les noms de l'éditeur partagé (voir NarratedEditor.jsx) ; `recit(data, récit)` : les
// données avec ce style de récit (le déroulé par défaut suit, voir lib/conteData.js `withRecit`).
const DATA = {
  format: CONTE_FORMAT, limits: CONTE_LIMITS, name: collectionName, style: conteStyle, chapters: conteChapters, voice: conteNarratorVoice, tile: conteNarratorTile,
  recit: withRecit,
}

/** Panneau à trois onglets (Idée, Script, Résultat) d'une animation : mêmes props que PodcastEditorPanel (voir NarratedEditorPanel). */
export const ConteEditorPanel = (props) => <NarratedEditorPanel {...props} kind="conte" kit={CONTE} data={DATA} />

/** Scène d'une animation : lecteur, grille des épisodes commencés et chapitres YouTube (voir NarratedEditorStage). */
export const ConteEditorStage = ({ onNew: _, ...props }) => <NarratedEditorStage {...props} kind="conte" kit={CONTE} data={DATA} />
