import '../../styles/project-kit.css'

const norm = (it) => (typeof it === 'string' ? { id: it, label: it } : it)

/**
 * Rangée de puces de même largeur. Sans `onChange` : puces d'information (« 12 épisodes · ≈ 5 min · 16:9 », « 720p »).
 * Avec `onChange` : choix unique (radiogroup ; ← → ↑ ↓ changent le choix), par ex. les sous-titres incrustés.
 * `items` : chaînes ou `{ id, label, title?, aria? }` (`label` peut être un élément : `title`, l'infobulle, et `aria`, le nom lu, le
 * complètent, par ex. « 3 » visible sur un petit écran, « 3 minutes » lu) ; `columns` : nombre de colonnes (par défaut, autant que de puces).
 *
 * <ChipRow items={['720p', '≈ 5 min', '16:9']} />
 * <ChipRow label="Sous-titres incrustés" items={subs} value={sub} onChange={setSub} />
 */
export default function ChipRow({ items = [], columns, value, onChange, label }) {
  const list = items.map(norm)
  const style = { '--n': columns ?? Math.max(list.length, 1) }
  if (!onChange) {
    return (
      <div className="pk-chips" style={style} aria-label={label} role={label ? 'group' : undefined}>
        {list.map((it) => <span key={it.id} className="pk-chip" title={it.title ?? it.label} aria-label={it.aria}><span>{it.label}</span></span>)}
      </div>
    )
  }
  const current = list.some((it) => it.id === value) ? value : list[0]?.id
  const onKeyDown = (e) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
    if (!step) return
    e.preventDefault()
    const i = list.findIndex((it) => it.id === current)
    const next = list[(i + step + list.length) % list.length]
    onChange(next.id)
    e.currentTarget.querySelector(`[data-id="${CSS.escape(String(next.id))}"]`)?.focus()
  }
  return (
    <div className="pk-chips" style={style} role="radiogroup" aria-label={label} onKeyDown={onKeyDown}>
      {list.map((it) => (
        <button key={it.id} data-id={it.id} type="button" role="radio" className="pk-chip" aria-checked={it.id === value} tabIndex={it.id === current ? 0 : -1} title={it.title ?? it.label} aria-label={it.aria} onClick={() => onChange(it.id)}>
          <span>{it.label}</span>
        </button>
      ))}
    </div>
  )
}
