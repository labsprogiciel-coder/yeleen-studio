import { PUB_FORMAT, PUB_LIMITS, pubName, pubStyle } from '../../lib/pubData.js'
import { PUB } from './examples.js'
import NarratedPanel from './NarratedPanel.jsx'
import NarratedProject from './NarratedProject.jsx'
import NarratedStage from './NarratedStage.jsx'

/*
 * Pub produit (`kind: 'pub'`, données de lib/pubData.js) : le parcours de la vidéo faceless (NarratedProject.jsx), en clip vidéo seulement,
 * avec les modèles qui prennent des photos. L'utilisateur décrit sa pub, choisit un style, joint les photos de son produit ; la demande part
 * telle quelle au modèle. Chaque vidéo est une version (A, B, C…) : une nouvelle version garde les photos et le style.
 */
const DATA = { format: PUB_FORMAT, limits: PUB_LIMITS, name: pubName, style: pubStyle }

/** Panneau d'une pub : modèle, format, style, description, photos du produit, « Générer la pub » (voir NarratedPanel). */
export const PubPanel = (props) => <NarratedPanel {...props} kind="pub" kit={PUB} data={DATA} />
/** Scène d'une pub : un grand aperçu et la grille des versions (voir NarratedStage). */
export const PubStage = (props) => <NarratedStage {...props} kind="pub" kit={PUB} data={DATA} />

/** <PubProject onBack={() => openTool(null)} onCrumb={setCrumb} panel={{ id: 'cx-outils' }} stage={{ as: 'main', id: 'main' }} /> */
export default function PubProject(props) {
  return <NarratedProject {...props} kind="pub" kit={PUB} Panel={PubPanel} Stage={PubStage} />
}
