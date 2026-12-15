import Icon from '../../lib/icons.jsx'
import { formatRows } from '../../lib/videoFormats.js'
import YouTubeBadge from '../project/YouTubeBadge.jsx'

const ROWS = formatRows()

/**
 * Liste de l'onglet Vidéo : les formats (lib/videoFormats.js). Sur grand écran, la ligne du format choisi (`goal`) est marquée
 * (`aria-current`) et son parcours guidé s'affiche dans la zone principale ; sur téléphone (`phone`), une flèche dit qu'un toucher
 * ouvre le détail du format dans ce panneau. Un format « Bientôt disponible » reste dans l'ordre et reçoit le focus, mais ne fait rien
 * (`aria-disabled`). `onPick(id)` : un format vivant est choisi. Chaque bouton porte `data-tool` (focus au retour d'un projet).
 */
export default function FormatList({ goal, phone = false, onPick }) {
  return (
    <ul className="cx-list cx-formats" aria-label={phone ? 'Projets vidéo' : 'Liste : Vidéo'}>
      {ROWS.map((f) => (
        <li key={f.id}>
          <button type="button" data-tool={f.id} aria-current={!phone && f.id === goal ? 'true' : undefined} aria-disabled={f.disabled ? 'true' : undefined}
            onClick={f.disabled ? undefined : () => onPick(f.id)}>
            <span className={`cx-li-ic ${f.disabled ? 'soon' : f.yt ? 'yt' : 'format'}`}>{f.yt && !f.disabled ? <YouTubeBadge width={28} height={20} /> : <Icon name={f.icon} size={20} />}</span>
            <span><b>{f.title}</b><small>{f.desc}</small></span>
            {phone && !f.disabled && <span className="cx-li-go"><Icon name="chevR" size={16} /></span>}
          </button>
        </li>
      ))}
    </ul>
  )
}
