import Icon from '../../lib/icons.jsx'
import Menu from '../Menu.jsx'
import '../../styles/project-kit.css'

/**
 * Barre de réglages du bloc Modèle : une case par réglage, une icône et sa valeur. `sets` : [{ label, icon, items: [{ id, label, off }],
 * value, onChange }], dont la case ouvre les choix ; ou [{ label, icon, text, on, onToggle, fixed }] (le son), qu'un toucher bascule (`fixed` :
 * il ne change pas, `onToggle` dit pourquoi). `off` : un choix que ce modèle ne fait pas ; `note` : un mot à droite de chaque choix, qui dit aussi
 * pourquoi il est éteint. `wide` : une valeur plus longue, donc une case et une liste plus larges.
 */
export default function SettingsBar({ sets, disabled }) {
  return (
    <div className={`pk-fp-sets${sets.at(-1)?.wide ? ' wide' : ''}`} role="group" aria-label="Réglages">
      {sets.map((s) => (s.onToggle ? (
        <button key={s.label} type="button" className="mn-btn pk-fp-set1" aria-label={s.label} aria-pressed={s.on} aria-disabled={s.fixed || undefined} title={s.label} disabled={disabled || undefined} onClick={s.onToggle}>
          <Icon name={s.icon} size={16} /><span>{s.text}</span>
        </button>
      ) : (
        <Menu key={s.label} className="pk-fp-set1" listClass="pk-fp-setl" heading={s.label} menuWidth={s.wide ? 216 : 148} disabled={disabled} value={s.value} onChange={s.onChange}
          label={`${s.label}\u00a0: ${s.items.find((x) => x.id === s.value)?.label ?? ''}`}
          items={s.items.map((x) => ({ id: x.id, title: x.label, disabled: x.off, desc: x.off && !x.note ? 'Pas avec ce modèle' : undefined, aside: x.note }))}>
          <Icon name={s.icon} size={16} /><span>{s.items.find((x) => x.id === s.value)?.label}</span>
        </Menu>
      )))}
    </div>
  )
}
