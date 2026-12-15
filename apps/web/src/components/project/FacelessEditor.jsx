import {
  FACELESS_FORMAT, FACELESS_LIMITS, facelessChapters, facelessEpisodes, facelessExports, facelessFinishes, facelessStyle, facelessTodoText,
  narratorTile, narratorVoice, seriesName,
} from '../../lib/facelessData.js'
import { FACELESS } from './examples.js'
import { NarratedEditorPanel, NarratedEditorStage } from './NarratedEditor.jsx'

/*
 * Série faceless d'une production (`kind: 'faceless'`, lib/useProduction.js, données de lib/facelessData.js) : des vidéos racontées
 * en voix off, sans visage à l'écran. Le panneau à quatre étapes (Chaîne, Style, Vidéos, Montage) et sa scène sont ceux de l'éditeur
 * partagé des formats racontés (NarratedEditor.jsx, aussi celui du conte animé) ; ce fichier n'y branche que la faceless.
 * La série d'exemple « Empires d’Afrique » (examples.js, FACELESS) fournit les libellés (`ui`), les styles, les musiques et les exports.
 * Les vidéos se génèrent avec le moteur des épisodes (EpisodeStep.jsx), en « Images + voix off » par défaut (images fixes Nano Banana 2
 * et voix off ElevenLabs du narrateur, `narrator.voiceId`, Brian par défaut, assemblées), ou en clips d'un modèle vidéo à son natif
 * (voix off d'après la description), assemblés automatiquement et payés en cauris. L'unité s'appelle « la vidéo » à l'écran
 * (`format.episodes`, `season` dans les données).
 */

/**
 * Ce qui n'existe pas encore : la création du style par l'IA. La voix ElevenLabs du narrateur et les images (« Images + voix off »),
 * l'écriture des vidéos (gratuite, lib/seasonWriter.js) et leur génération (EpisodeStep.jsx, lib/useEpisodes.js) existent.
 */
export const FACELESS_SOON = FACELESS.ui.soon
/** Écoute d'une voix : pas encore d'extrait ; la voix choisie sert bien aux vidéos « Images + voix off ». */
export const FACELESS_VOICE_SOON = FACELESS.ui.voiceSoon
/** Le même quand la vidéo se génère en clips animés : la voix off y vient du modèle vidéo, d'après la description. */
export const FACELESS_VOICE_SOON_CLIPS = FACELESS.ui.voiceSoonClips

// Briques d'affichage de la faceless, sous les noms de l'éditeur partagé (voir NarratedEditor.jsx).
const DATA = {
  format: FACELESS_FORMAT, limits: FACELESS_LIMITS, name: seriesName, style: facelessStyle, episodes: facelessEpisodes, todoText: facelessTodoText,
  chapters: facelessChapters, finishes: facelessFinishes, exports: facelessExports, voice: narratorVoice, tile: narratorTile,
}

/** Panneau à quatre étapes (Chaîne, Style, Vidéos, Montage) d'une série faceless : mêmes props que PodcastEditorPanel (voir NarratedEditorPanel). */
export const FacelessEditorPanel = (props) => <NarratedEditorPanel {...props} kind="faceless" kit={FACELESS} data={DATA} />

/** Scène d'une série faceless : lecteur, grille des vidéos et chapitres YouTube (voir NarratedEditorStage). */
export const FacelessEditorStage = (props) => <NarratedEditorStage {...props} kind="faceless" kit={FACELESS} data={DATA} />
