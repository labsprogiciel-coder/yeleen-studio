import { statusLabel } from '../../lib/projectKit.js'
import '../../styles/project-kit.css'

/**
 * État d'une unité en pastille (« Prêt » en vert, « À écrire » en gris, « En cours » en accent) ; `plain` : texte coloré seul,
 * pour les lignes de liste. `unit` accorde le libellé par défaut (voir lib/projectKit.js `statusLabel`).
 */
export default function StatusPill({ status = 'todo', label, unit, plain = false }) {
  const tone = status === 'ready' || status === 'busy' ? ` ${status}` : ''
  return <span className={`${plain ? 'pk-st' : 'pk-pill'}${tone}`}>{label ?? statusLabel(status, unit)}</span>
}
