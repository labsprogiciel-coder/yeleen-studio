import { useEffect } from 'react'
import useEdgeFade from '../../lib/useEdgeFade.js'
import { radioKeys } from '../../lib/radioKeys.js'
import Icon from '../../lib/icons.jsx'
import Section from './Section.jsx'
import '../../styles/project-kit.css'

/**
 * Style visuel : des vignettes sur leur dégradé, nom dessous, en choix unique (radiogroup : ← → changent le choix). La rangée défile
 * de côté, au téléphone comme au bureau (le panneau y a la même largeur), et le bord où il en reste s'estompe. Le style choisi est
 * bordé, teinté et coché ; il est amené au milieu de la rangée, ce qui découvre ses voisins : à la souris, sans molette de côté, un
 * clic sur la vignette à demi visible suffit pour atteindre les suivantes. `grid` : toutes les vignettes d'un coup, trois par rangée.
 */
export default function StylePicker({ title, options, value, onChange, grid = false }) {
  const [row, onScroll] = useEdgeFade([options.length])
  const current = options.some((o) => o.id === value) ? value : options[0]?.id
  // À l'ouverture et à chaque choix : le style choisi au milieu de la rangée (sans faire défiler la page).
  useEffect(() => {
    const el = row.current
    const on = el?.querySelector('[aria-checked="true"]')
    if (on && el.scrollWidth > el.clientWidth) el.scrollLeft = Math.max(0, on.offsetLeft - el.offsetLeft - (el.clientWidth - on.offsetWidth) / 2)
    onScroll()
  }, [current]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Section title={title} className="pk-stylesec">
      <div ref={row} className={`pk-styles${grid ? ' grid' : ''}`} role="radiogroup" aria-label={title} onScroll={onScroll}
        onKeyDown={(e) => radioKeys(e, options.map((o) => o.id), current, onChange)}>
        {options.map((o) => {
          const on = o.id === current
          return (
            <button key={o.id} data-id={o.id} type="button" role="radio" className="pk-style" aria-checked={on} tabIndex={on ? 0 : -1}
              title={o.desc ? `${o.name}\u00a0: ${o.desc}` : o.name} onClick={() => onChange?.(o.id)}>
              <span className="pk-style-tile" style={{ background: o.swatch }} aria-hidden="true">
                {on && <span className="pk-style-on"><Icon name="check" size={13} /></span>}
              </span>
              <span className="pk-style-n">{o.name}</span>
            </button>
          )
        })}
      </div>
    </Section>
  )
}
