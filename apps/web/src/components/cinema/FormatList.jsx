import Icon from '../../lib/icons.jsx'
import { formatRows } from '../../lib/videoFormats.js'
import YouTubeBadge from '../project/YouTubeBadge.jsx'

const ROWS = formatRows()

/**
 * Liste de l'onglet Vidéo : les formats (lib/videoFormats.js), comme la liste des outils des onglets Image et Audio : un format
 * vivant ouvre son panneau de projet (`onPick(id)`). Un format « Bientôt disponible » reste dans l'ordre et reçoit le focus, mais ne
 * fait rien (`aria-disabled`). Chaque bouton porte `data-tool` (focus au retour d'un projet). `phone` : nom de liste du téléphone.
 */
export default function FormatList({ phone = false, onPick }) {
  return (
    <ul className="cx-list cx-formats" aria-label={phone ? 'Projets vidéo' : 'Liste : Vidéo'}>
      {ROWS.map((f) => (
        <li key={f.id}>
          <button type="button" data-tool={f.id} aria-disabled={f.disabled ? 'true' : undefined}
            onClick={f.disabled ? undefined : () => onPick(f.id)}>
            <span className={`cx-li-ic ${f.disabled ? 'soon' : f.yt ? 'yt' : 'format'}`}>{f.yt && !f.disabled ? <YouTubeBadge width={28} height={20} /> : <Icon name={f.icon} size={20} />}</span>
            <span><b>{f.title}</b><small>{f.desc}</small></span>
          </button>
        </li>
      ))}
    </ul>
  )
}
