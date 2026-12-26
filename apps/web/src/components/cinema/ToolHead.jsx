import Icon from '../../lib/icons.jsx'
import '../../styles/tool-screen.css'

/**
 * En-tête d'un écran d'outil : le retour, le nom de l'outil et, sur téléphone quand la demande est affichée, le lien vers ce qui est
 * prêt ou en cours (`badge` ; `badgeLabel` : son nom complet quand il ne dit qu'un pourcentage). Le titre reçoit le focus quand la vue change.
 * Sur téléphone, chaque vue (demande, résultat) porte le sien, dans sa carte.
 */
export default function ToolHead({ title, backLabel, onBack, badge = '', badgeLabel, onBadge }) {
  return (
    <div className="ot-head">
      <button type="button" className="ot-back" aria-label={backLabel} onClick={onBack}><Icon name="chevL" size={20} /></button>
      <h2 tabIndex={-1}>{title}</h2>
      {badge && <button type="button" className="ot-badge" aria-label={badgeLabel} title={badgeLabel} onClick={onBadge}>{badge}</button>}
    </div>
  )
}
