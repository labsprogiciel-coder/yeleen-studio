import { ConteEditorPanel, ConteEditorStage } from './ConteEditor.jsx'
import { CONTE } from './examples.js'
import NarratedProject from './NarratedProject.jsx'

/**
 * Animation de Cinéma (« Animation » : des histoires racontées en voix off sur des illustrations, au récit « Conte » ou « Libre »), en deux éléments frères
 * comme la vidéo faceless (FacelessProject.jsx) : le panneau à trois onglets (Idée, Script, Résultat) puis la scène, à poser dans une
 * mise en page à deux colonnes (Cinéma : `.cx-body`). Ce sont les données du compte : la production de contes la plus récente
 * (`kind: 'conte'`), ou une série vide créée côté serveur à la première modification, enregistré tout seul. Tout le parcours (conte
 * d'ouverture, retour, fil d'Ariane, titre proposé par l'IA) est celui des formats racontés : NarratedProject.jsx.
 *
 * <ConteProject onBack={() => openTool(null)} onCrumb={setCrumb} panel={{ id: 'cx-outils' }} stage={{ as: 'main', id: 'main' }} />
 */
export default function ConteProject(props) {
  return <NarratedProject {...props} kind="conte" kit={CONTE} Panel={ConteEditorPanel} Stage={ConteEditorStage} />
}
