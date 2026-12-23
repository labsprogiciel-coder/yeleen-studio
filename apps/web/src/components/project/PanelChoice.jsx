import { radioKeys } from '../../lib/radioKeys.js'
import '../../styles/project-kit.css'

/** Une ligne de réglage (bloc Modèle du panneau, feuilles « Ta série » et « Ton émission ») : l'intitulé à gauche, les choix à droite (radiogroup : ← → changent le choix). */
export default function PanelChoice({ label, items, value, onChange, disabled }) {
  const free = items.filter((x) => !x.off)
  const at = free.some((x) => x.id === value) ? value : free[0]?.id
  return (
    <div className="pk-fp-set">
      <b aria-hidden="true">{label}</b>
      <div className="pk-fp-opts" role="radiogroup" aria-label={label} onKeyDown={disabled ? undefined : (e) => radioKeys(e, free.map((x) => x.id), at, onChange)}>
        {items.map((x) => (
          <button key={x.id} data-id={x.id} type="button" role="radio" aria-checked={x.id === value} aria-label={x.aria} tabIndex={x.id === at ? 0 : -1}
            disabled={x.off || disabled || undefined} onClick={() => onChange(x.id)}>{x.label}</button>
        ))}
      </div>
    </div>
  )
}
