import { dramaFormat } from '../../lib/dramaData.js'
import { DramaEditorPanel, DramaEditorStage } from './DramaEditor.jsx'
import { DRAMA } from './examples.js'
import NarratedProject from './NarratedProject.jsx'

/**
 * Série courte de Cinéma (« Série et short drama »), en deux éléments frères comme la vidéo faceless (FacelessProject.jsx) : le panneau
 * (un seul écran) puis la scène, à poser dans une mise en page à deux colonnes (Cinéma : `.cx-body`). Ce sont les données du compte : la
 * production série la plus récente (`kind: 'drama'`), ou une série vide créée côté serveur à la première modification. Tout le parcours
 * est dans NarratedProject.jsx ; le fil d'Ariane suit le cadre : « Feu Ami · Short drama » ou « Feu Ami · Épisodes 16:9 ».
 *
 * <DramaProject onBack={() => openTool(null)} panel={{ id: 'cx-outils' }} stage={{ as: 'main', id: 'main' }} />
 */
export default function DramaProject(props) {
  return <NarratedProject {...props} kind="drama" kit={DRAMA} crumbOf={(d) => dramaFormat(d?.format?.ratio).name} Panel={DramaEditorPanel} Stage={DramaEditorStage} />
}
