import Icon from '../../lib/icons.jsx'
import '../../styles/chrome.css' // .sr-only
import '../../styles/project-kit.css'

/**
 * Petites pastilles d'information avec une icône (cadre « 9:16 », « Son ON ») : rien à choisir, ce ne sont pas des boutons.
 * `items` : `{ id, icon, label, aria }` — `label` est écrit, `aria` est lu à sa place (« Cadre 9:16 », « Son activé ») ; voir
 * lib/settingsChoices.js `specPill`.
 *
 * <SpecPills label="Cadre et son" items={[{ id: '9:16', icon: 'frame916', label: '9:16', aria: 'Cadre 9:16' }]} />
 */
export default function SpecPills({ label, items = [] }) {
  if (!items.length) return null
  return (
    <ul className="pk-specs" aria-label={label}>
      {items.map((it) => (
        <li key={it.id} className="pk-spec" title={it.aria ?? it.label}>
          {it.icon && <Icon name={it.icon} size={14} />}
          <span aria-hidden={it.aria ? 'true' : undefined}>{it.label}</span>
          {it.aria && <span className="sr-only">{it.aria}</span>}
        </li>
      ))}
    </ul>
  )
}

