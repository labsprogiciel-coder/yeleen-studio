import Icon from '../../lib/icons.jsx'
import '../../styles/project-kit.css'

/**
 * Bouton en pointillé : action secondaire « Écrire les 12 épisodes avec l'IA » (`size="bar"`), pied de liste
 * « Décrire mon propre plateau » (`menu`), case d'ajout d'une grille (`tile`, avec un « + »). Les autres attributs
 * (`data-listbox-action`…) passent au bouton.
 */
export default function DashedButton({ size = 'bar', icon, onClick, disabled, label, children, ...rest }) {
  const ic = icon ?? (size === 'tile' ? 'plus' : null)
  return (
    <button type="button" className={`pk-dash${size !== 'bar' ? ` ${size}` : ''}`} onClick={onClick} disabled={disabled} aria-label={label} {...rest}>
      {ic && <Icon name={ic} size={16} />}
      {children}
    </button>
  )
}
