import { CONTE_FORMAT, CONTE_LIMITS, collectionName, conteChapters, conteNarratorTile, conteNarratorVoice, conteStyle, withRecit } from '../../lib/conteData.js'
import { CONTE } from './examples.js'
import NarratedPanel from './NarratedPanel.jsx'
import NarratedStage from './NarratedStage.jsx'

/*
 * Animation d'une production (`kind: 'conte'`, « Animation » à l'écran, lib/useProduction.js, données de lib/conteData.js) : une série
 * d'épisodes animés racontés en voix off par un narrateur, sur des illustrations. Son panneau (un seul écran : modèle, durée, qualité,
 * récit, description, fichiers, « Générer l’épisode », NarratedPanel.jsx) et sa scène (NarratedStage.jsx) sont ceux de la vidéo
 * faceless) ; ce fichier n'y branche que l'animation. La série d'exemple « Contes de la savane » (examples.js, CONTE) fournit les
 * libellés (`ui`), les styles des illustrations, les musiques et les styles de récit (`recits` : « Conte » ou « Libre »).
 * Les épisodes se génèrent comme les vidéos faceless (EpisodeStep.jsx) : en « Images + voix off » par défaut (illustrations fixes et
 * voix ElevenLabs du narrateur, George par défaut), ou en clips animés ; 3 ou 5 min. L'unité s'appelle « l’épisode » à l'écran
 * (`season` dans les données).
 */

// Briques d'affichage de l'animation, sous les noms de l'éditeur partagé (voir NarratedStage.jsx) ; `recit(data, récit)` : les
// données avec ce style de récit (le déroulé par défaut suit, voir lib/conteData.js `withRecit`).
const DATA = {
  format: CONTE_FORMAT, limits: CONTE_LIMITS, name: collectionName, style: conteStyle, chapters: conteChapters, voice: conteNarratorVoice, tile: conteNarratorTile,
  recit: withRecit,
}

/** Panneau d'une animation : modèle, durée, qualité, récit, description, fichiers, « Générer l’épisode » (voir NarratedPanel). */
export const ConteEditorPanel = (props) => <NarratedPanel {...props} kind="conte" kit={CONTE} data={DATA} />

/** Scène d'une animation : lecteur, grille des épisodes (et sa tuile « + ») et chapitres YouTube (voir NarratedStage). */
export const ConteEditorStage = (props) => <NarratedStage {...props} kind="conte" kit={CONTE} data={DATA} />
