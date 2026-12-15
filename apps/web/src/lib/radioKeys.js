/**
 * Clavier d'un choix unique (`role="radiogroup"`, modèle ARIA, focus itinérant) : ← → ↑ ↓ choisissent l'option voisine, en boucle,
 * et lui donnent le focus. À appeler depuis le `onKeyDown` du groupe ; chaque option porte `data-id` (son id) et `tabIndex` (0 si
 * choisie, -1 sinon). Partagé par ChipRow, FormatSwitch et Segmented. Rend l'id choisi, ou `undefined` pour une autre touche.
 *
 * <div role="radiogroup" onKeyDown={(e) => radioKeys(e, items.map((it) => it.id), current, onChange)}>
 */
export function radioKeys(e, ids, current, onChange) {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
  if (!step || !ids.length) return undefined
  e.preventDefault()
  const next = ids[(ids.indexOf(current) + step + ids.length) % ids.length]
  onChange?.(next)
  e.currentTarget?.querySelector(`[data-id="${CSS.escape(String(next))}"]`)?.focus()
  return next
}
