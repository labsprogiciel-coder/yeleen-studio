import '../../styles/chrome.css' // .sr-only
import '../../styles/project-kit.css'

/** Badge « PRO » d'une option payante. `hint` ajoute « option payante » pour les lecteurs d'écran (inutile dans une phrase qui le dit déjà). */
export default function ProBadge({ label = 'PRO', hint = true }) {
  return <span className="pk-pro">{label}{hint && <span className="sr-only"> : option payante</span>}</span>
}
