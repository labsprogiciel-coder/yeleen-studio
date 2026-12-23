import { FACELESS_FORMAT, FACELESS_LIMITS, facelessChapters, facelessStyle, narratorTile, narratorVoice, seriesName } from '../../lib/facelessData.js'
import { FACELESS } from './examples.js'
import FacelessPanel from './FacelessPanel.jsx'
import { NarratedEditorStage } from './NarratedEditor.jsx'

/*
 * Vidéo faceless d'une production (`kind: 'faceless'`, lib/useProduction.js, données de lib/facelessData.js) : des vidéos racontées
 * en voix off, sans visage à l'écran. Son panneau est un seul écran, sans onglets (FacelessPanel.jsx) ; sa scène est celle de l'éditeur
 * partagé des formats racontés (NarratedEditor.jsx, aussi celui de l’animation).
 * La chaîne d'exemple « Empires d’Afrique » (examples.js, FACELESS) fournit les libellés (`ui`), les styles et les musiques.
 * Les vidéos se génèrent avec le moteur des épisodes (EpisodeStep.jsx), en « Images + voix off » par défaut (images fixes Nano Banana 2
 * et voix off ElevenLabs du narrateur, `narrator.voiceId`, Brian par défaut, assemblées), ou en clips d'un modèle vidéo à son natif
 * (voix off d'après la description), assemblés automatiquement et payés en cauris. L'unité s'appelle « la vidéo » à l'écran (`season`
 * dans les données).
 */

// Briques d'affichage de la faceless, sous les noms de l'éditeur partagé (voir NarratedEditor.jsx).
const DATA = {
  format: FACELESS_FORMAT, limits: FACELESS_LIMITS, name: seriesName, style: facelessStyle, chapters: facelessChapters, voice: narratorVoice, tile: narratorTile,
}

/** Panneau d'une vidéo faceless : modèle, description, fichiers, « Générer la vidéo » (voir FacelessPanel). */
export const FacelessEditorPanel = (props) => <FacelessPanel {...props} kit={FACELESS} data={DATA} />

/** Scène d'une vidéo faceless : lecteur, grille des vidéos (et sa tuile « + ») et chapitres YouTube (voir NarratedEditorStage). */
export const FacelessEditorStage = (props) => <NarratedEditorStage {...props} kind="faceless" kit={FACELESS} data={DATA} />
