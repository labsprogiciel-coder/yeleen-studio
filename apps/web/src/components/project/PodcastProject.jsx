import { PodcastEditorPanel, PodcastEditorStage } from './PodcastEditor.jsx'
import { PODCAST } from './examples.js'
import NarratedProject from './NarratedProject.jsx'

/**
 * Podcast de Cinéma (« Podcast YouTube »), en deux éléments frères comme la vidéo faceless (FacelessProject.jsx) : le panneau (un seul
 * écran) puis la scène, à poser dans une mise en page à deux colonnes (Cinéma : `.cx-body`). Ce sont les données du compte : la
 * production podcast la plus récente (`kind: 'podcast'`), ou une émission vide créée côté serveur à la première modification. Tout le
 * parcours est dans NarratedProject.jsx.
 *
 * <PodcastProject onBack={() => openTool(null)} onCrumb={setCrumb} panel={{ id: 'cx-outils' }} stage={{ as: 'main', id: 'main' }} />
 */
export default function PodcastProject(props) {
  return <NarratedProject {...props} kind="podcast" kit={PODCAST} Panel={PodcastEditorPanel} Stage={PodcastEditorStage} />
}
