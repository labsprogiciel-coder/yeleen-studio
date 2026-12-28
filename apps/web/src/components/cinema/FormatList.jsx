import Icon from '../../lib/icons.jsx'
import { formatGroups } from '../../lib/videoFormats.js'
import YouTubeBadge from '../project/YouTubeBadge.jsx'
import ListGroup from './ListGroup.jsx'

const groups = formatGroups()

/**
 * Liste de l'onglet Vidéo : les formats et « Générer une vidéo » (lib/videoFormats.js) rangés par groupe, comme les outils des onglets
 * Image et Audio. Une entrée ouvre son panneau (`onPick(id)`) ; son bouton porte `data-tool` (focus au retour d'un projet).
 */
export default function FormatList({ onPick }) {
  return (
    <>
      {groups.map((g) => (
        <ListGroup key={g.id} title={g.title} className="cx-formats">
          {g.items.map((f) => (
            <li key={f.id}>
              <button type="button" data-tool={f.id} onClick={() => onPick(f.id)}>
                {f.thumb ? <img className="cx-li-ic img" src={f.thumb} alt="" /> : <span className={`cx-li-ic ${f.yt ? 'yt' : 'format'}`}>{f.yt ? <YouTubeBadge width={28} height={20} /> : <Icon name={f.icon} size={20} />}</span>}
                <span><b>{f.title}</b><small>{f.desc}</small></span>
              </button>
            </li>
          ))}
        </ListGroup>
      ))}
    </>
  )
}
