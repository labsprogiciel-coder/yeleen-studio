import { FACELESS_FORMAT, FACELESS_LIMITS, facelessChapters, facelessStyle, narratorTile, narratorVoice, seriesName } from '../../lib/facelessData.js'
import { FACELESS } from './examples.js'
import { NarratedEditorPanel, NarratedEditorStage } from './NarratedEditor.jsx'

/*
 * Vidéo faceless d'une production (`kind: 'faceless'`, lib/useProduction.js, données de lib/facelessData.js) : des vidéos racontées
 * en voix off, sans visage à l'écran. Le panneau à trois onglets (Idée, Script, Résultat : une vidéo à la fois) et sa scène sont ceux
 * de l'éditeur partagé des formats racontés (NarratedEditor.jsx, aussi celui de l’animation) ; ce fichier n'y branche que la faceless.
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

/** Panneau à trois onglets (Idée, Script, Résultat) d'une vidéo faceless : mêmes props que PodcastEditorPanel (voir NarratedEditorPanel). */
export const FacelessEditorPanel = (props) => <NarratedEditorPanel {...props} kind="faceless" kit={FACELESS} data={DATA} />

/** Scène d'une vidéo faceless : lecteur, grille des vidéos commencées et chapitres YouTube (voir NarratedEditorStage). */
export const FacelessEditorStage = (props) => <NarratedEditorStage {...props} kind="faceless" kit={FACELESS} data={DATA} />
