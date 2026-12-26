import { useEffect } from 'react'
import useEdgeFade from '../../lib/useEdgeFade.js'
import { radioKeys } from '../../lib/radioKeys.js'
import Icon from '../../lib/icons.jsx'
import Section from './Section.jsx'
import '../../styles/project-kit.css'

/**
 * Vignettes de style en choix unique (radiogroup nommé `label` : ← → changent le choix) : l'aperçu `image` du style sur son dégradé
 * `swatch` (le dégradé seul sans image), son nom dessous. Le style choisi est bordé, teinté et coché. En rangée, elle défile de côté, au
 * téléphone comme au bureau (le panneau y a la même largeur), et le bord où il en reste s'estompe ; le style choisi est amené au
 * milieu, ce qui découvre ses voisins : à la souris, sans molette de côté, un clic sur la vignette à demi visible suffit pour atteindre
 * les suivantes. `grid` : toutes les vignettes d'un coup (StyleSheet.jsx) ; le style choisi peut alors ne pas être parmi elles.
 */
export function StyleTiles({ label, options, value, onChange, disabled = false, grid = false, className = '' }) {
  const [row, onScroll] = useEdgeFade([options.length])
  const known = options.some((o) => o.id === value)
  const current = known || grid ? value : options[0]?.id
  const entry = known ? value : options[0]?.id // celle que Tab atteint
  // À l'ouverture et à chaque choix : le style choisi au milieu de la rangée (sans faire défiler la page).
  useEffect(() => {
    if (grid) return
    const el = row.current
    const on = el?.querySelector('[aria-checked="true"]')
    if (on && el.scrollWidth > el.clientWidth) el.scrollLeft = Math.max(0, on.offsetLeft - el.offsetLeft - (el.clientWidth - on.offsetWidth) / 2)
    onScroll()
  }, [current, grid]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div ref={row} className={`pk-styles${grid ? ' grid' : ''}${className ? ` ${className}` : ''}`} role="radiogroup" aria-label={label} aria-disabled={disabled || undefined}
      onScroll={grid ? undefined : onScroll} onKeyDown={(e) => !disabled && radioKeys(e, options.map((o) => o.id), entry, onChange)}>
      {options.map((o) => {
        const on = o.id === current
        return (
          <button key={o.id} data-id={o.id} type="button" role="radio" className="pk-style" aria-checked={on} tabIndex={o.id === entry ? 0 : -1} disabled={disabled}
            title={o.desc ? `${o.name}\u00a0: ${o.desc}` : o.name} onClick={() => onChange?.(o.id)}>
            <span className="pk-style-tile" style={{ background: o.swatch }} aria-hidden="true">
              {o.image && <img src={o.image} alt="" width="480" height="360" decoding="async" />}
              {on && <span className="pk-style-on"><Icon name="check" size={13} /></span>}
            </span>
            <span className="pk-style-n">{o.name}</span>
          </button>
        )
      })}
    </div>
  )
}

/** Style visuel : le titre, une `action` à sa droite (« Tout voir »), puis la rangée de vignettes. `className` : sur la section. */
export default function StylePicker({ title, action, className = '', ...tiles }) {
  return (
    <Section title={title} action={action} className={`pk-stylesec${className ? ` ${className}` : ''}`}>
      <StyleTiles label={title} {...tiles} />
    </Section>
  )
}
