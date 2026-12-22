import { FacelessEditorPanel, FacelessEditorStage } from './FacelessEditor.jsx'
import { FACELESS } from './examples.js'
import NarratedProject from './NarratedProject.jsx'

/**
 * Vidéo faceless de Cinéma (« Faceless » : des vidéos en voix off, sans visage), en deux éléments frères comme l’animation
 * (ConteProject.jsx) : le panneau à trois onglets (Idée, Script, Résultat) puis la scène, à poser dans une mise en page à deux colonnes
 * (Cinéma : `.cx-body`). Ce sont les données du compte : la production faceless la plus récente (`kind: 'faceless'`), ou une chaîne
 * vide créée côté serveur à la première modification, enregistrée toute seule. Tout le parcours (vidéo d'ouverture, retour, fil
 * d'Ariane, titre proposé par l'IA) est celui des formats racontés : NarratedProject.jsx.
 *
 * <FacelessProject onBack={() => openTool(null)} onCrumb={setCrumb} panel={{ id: 'cx-outils' }} stage={{ as: 'main', id: 'main' }} />
 */
export default function FacelessProject(props) {
  return <NarratedProject {...props} kind="faceless" kit={FACELESS} Panel={FacelessEditorPanel} Stage={FacelessEditorStage} />
}
