import { FACELESS_FORMAT, FACELESS_LIMITS, facelessChapters, facelessStyle, narratorTile, narratorVoice, seriesName } from '../../lib/facelessData.js'
import { FACELESS } from './examples.js'
import NarratedPanel from './NarratedPanel.jsx'
import NarratedStage from './NarratedStage.jsx'

/*
 * Vidéo faceless d'une production (`kind: 'faceless'`, lib/useProduction.js, données de lib/facelessData.js) : des vidéos racontées
 * en voix off, sans visage à l'écran. Son panneau (un seul écran, sans onglets, NarratedPanel.jsx) et sa scène (NarratedStage.jsx) sont
 * ceux de tous les formats racontés, animation comprise.
 * La chaîne d'exemple « Empires d’Afrique » (examples.js, FACELESS) fournit les libellés (`ui`), les styles et les musiques.
 * Les vidéos se génèrent avec le moteur des épisodes (EpisodeStep.jsx), en « Images + voix off » par défaut (images fixes Nano Banana 2
 * et voix off ElevenLabs du narrateur, `narrator.voiceId`, Brian par défaut, assemblées), ou en clips d'un modèle vidéo à son natif
 * (voix off d'après la description), assemblés automatiquement et payés en cauris. L'unité s'appelle « la vidéo » à l'écran (`season`
 * dans les données).
 */

// Briques d'affichage de la faceless, sous les noms de l'éditeur partagé (voir NarratedStage.jsx).
const DATA = {
  format: FACELESS_FORMAT, limits: FACELESS_LIMITS, name: seriesName, style: facelessStyle, chapters: facelessChapters, voice: narratorVoice, tile: narratorTile,
}

/** Panneau d'une vidéo faceless : modèle, description, fichiers, « Générer la vidéo » (voir NarratedPanel). */
export const FacelessEditorPanel = (props) => <NarratedPanel {...props} kind="faceless" kit={FACELESS} data={DATA} />

/** Scène d'une vidéo faceless : lecteur, grille des vidéos (et sa tuile « + ») et chapitres YouTube (voir NarratedStage). */
export const FacelessEditorStage = (props) => <NarratedStage {...props} kind="faceless" kit={FACELESS} data={DATA} />
