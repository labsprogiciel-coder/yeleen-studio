import Icon from '../lib/icons.jsx'
import '../styles/edit-panel.css'

/**
 * Ligne d'ajout pleine largeur, en pointillé : des pastilles d'icônes (`icons`) puis le libellé. Celle des références (« Ajouter des
 * références », voir GenPanel `AddMedia`), et celle d'une grille de casting (« Personnage », « Décor », voir project/DramaEditor).
 * `stack` : le libellé passe sous les pastilles, centré (grille de casting). Les autres attributs (`onClick`, `aria-haspopup`…)
 * passent au bouton.
 */
export default function AddRow({ icons = ['plus'], stack = false, children, ...rest }) {
  return (
    <button type="button" className={`ep-add${stack ? ' stack' : ''}`} {...rest}>
      <span className="ep-chips" aria-hidden="true">{icons.map((n) => <i key={n}><Icon name={n} size={14} /></i>)}</span>
      <span>{children}</span>
    </button>
  )
}
