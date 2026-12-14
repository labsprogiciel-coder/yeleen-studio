import { statusLabel } from '../../lib/projectKit.js'
import '../../styles/project-kit.css'

/**
 * État d'une unité en pastille (« Prêt » en vert, « À écrire » en gris, « En cours » en accent, « Écrit » en encre : texte écrit,
 * pas encore généré, « Échec » en rouge : génération qui n'a pas abouti) ; `plain` : texte coloré seul, pour les lignes de liste. `unit` accorde le libellé par défaut (voir lib/projectKit.js `statusLabel`).
 * `tone` remplace la couleur de l'état : `stale` (« Ancienne version » : vidéo prête mais à refaire) est une mise en garde, pas le vert de « Prêt ».
 */
export default function StatusPill({ status = 'todo', label, unit, plain = false, tone: forced }) {
  const name = forced ?? status
  const tone = ['ready', 'busy', 'written', 'failed', 'stale'].includes(name) ? ` ${name}` : ''
  return <span className={`${plain ? 'pk-st' : 'pk-pill'}${tone}`}>{label ?? statusLabel(status, unit)}</span>
}
