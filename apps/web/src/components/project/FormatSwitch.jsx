import { radioKeys } from '../../lib/radioKeys.js'
import '../../styles/project-kit.css'

/**
 * Bascule de format en haut du panneau (emplacement `top` de ProjectPanel) : deux ou trois pilules dans une piste, une seule choisie
 * (« Épisodes · 16:9 » / « Short drama · 9:16 »). Choix unique (radiogroup) : ← → ↑ ↓ changent le choix, comme ChipRow.
 * `options` : `{ id, label }` ; `disabled` : rien ne se choisit (production en cours de chargement).
 *
 * <FormatSwitch label="Format" options={[{ id: '16:9', label: 'Épisodes · 16:9' }, { id: '9:16', label: 'Short drama · 9:16' }]} value={ratio} onChange={setRatio} />
 */
export default function FormatSwitch({ label = 'Format', options = [], value, onChange, disabled = false }) {
  const current = options.some((o) => o.id === value) ? value : options[0]?.id
  const onKeyDown = (e) => { if (!disabled) radioKeys(e, options.map((o) => o.id), current, onChange) }
  return (
    <div className="pk-seg" style={{ '--n': Math.max(options.length, 1) }} role="radiogroup" aria-label={label} onKeyDown={onKeyDown}>
      {options.map((o) => (
        <button key={o.id} data-id={o.id} type="button" role="radio" className="pk-seg-opt" aria-checked={o.id === value} tabIndex={o.id === current ? 0 : -1}
          disabled={disabled} onClick={() => onChange?.(o.id)}>
          <span>{o.label}</span>
        </button>
      ))}
    </div>
  )
}
