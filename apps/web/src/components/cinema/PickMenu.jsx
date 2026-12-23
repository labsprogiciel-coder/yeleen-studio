import { Fragment, useState } from 'react'
import { flushSync } from 'react-dom'
import Icon from '../../lib/icons.jsx'
import { PHONE_MAX } from '../../lib/accountMenu.js'
import useMedia from '../../lib/useMedia.js'
import { Amount } from '../Cauri.jsx'
import Menu from '../Menu.jsx'
import ModelLogo from '../ModelLogo.jsx'
import Sheet from '../project/Sheet.jsx'
import '../../styles/menu.css'

/**
 * Choix dans une liste (modèle, format, durée) d'un écran d'outil : la liste déroulante du studio (Menu.jsx) sur grand écran ; sur
 * téléphone et tablette, une feuille qui monte du bas (project/Sheet.jsx), où chaque ligne se touche sans viser. `title` : le titre de la
 * feuille. Mêmes `items` que Menu.jsx (`logo`, `title`, `desc`, `cauris` ou `price`, `disabled`, `group`).
 */
export default function PickMenu({ items, value, onChange, label, title = label, menuWidth, className = '', search = null, children }) {
  const phone = useMedia(`(max-width:${PHONE_MAX}px)`)
  const [open, setOpen] = useState(false)
  if (!phone) {
    return <Menu items={items} value={value} onChange={onChange} label={label} menuWidth={menuWidth} className={className} listClass="ot-list" search={search}>{children}</Menu>
  }
  // La feuille se ferme (et rend le focus au bouton) avant le changement.
  const pick = (id) => { flushSync(() => setOpen(false)); onChange(id) }
  const keys = (e) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (!step) return
    e.preventDefault()
    const opts = [...e.currentTarget.querySelectorAll('[role="option"]:not(:disabled)')]
    opts[(opts.indexOf(document.activeElement) + step + opts.length) % opts.length]?.focus()
  }
  return (
    <>
      <button type="button" className={`mn-btn ${className}`} aria-haspopup="dialog" aria-expanded={open} aria-label={label} onClick={() => setOpen(true)}>
        {children}<Icon name="chevD" size={16} />
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={title} className="ot-sheet" focus='[aria-selected="true"]'>
        <div className="ot-list" role="listbox" aria-label={title} onKeyDown={keys}>
          {open && items.map((it, i) => (
            <Fragment key={it.id}>
              {it.group && it.group !== items[i - 1]?.group && <div className="mn-group">{it.group}</div>}
              <button type="button" role="option" aria-selected={it.id === value} disabled={it.disabled || undefined} className={`mn-opt${it.id === value ? ' on' : ''}`} onClick={() => pick(it.id)}>
                {it.logo ? <span className="mn-ic logo"><ModelLogo logo={it.logo} size={22} /></span> : it.icon && <span className="mn-ic"><Icon name={it.icon} size={20} /></span>}
                <span className="mn-tx"><b>{it.title}</b>{it.desc && <small>{it.desc}</small>}</span>
                {it.cauris != null && <span className="mn-price"><b><Amount n={it.cauris} size={15} /></b></span>}
                {it.cauris == null && it.price && <span className="mn-price"><b>{it.price.from ? 'dès ' : ''}<Amount n={it.price.n} size={15} /></b>{it.price.unit && <small>/ {it.price.unit}</small>}</span>}
              </button>
            </Fragment>
          ))}
        </div>
      </Sheet>
    </>
  )
}
