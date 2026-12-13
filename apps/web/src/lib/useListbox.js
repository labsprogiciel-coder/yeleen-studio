import { useEffect, useRef, useState } from 'react'

const ITEMS = '[role="option"], [data-listbox-action]'

/**
 * Liste déroulante ancrée sous son bouton (modèle ARIA listbox), pour les sélecteurs du kit projet (components/project/).
 * Ouverture contrôlée (`open` + `onOpenChange`, pour qu'une seule liste du panneau soit ouverte à la fois) ou locale.
 * Clavier : ↓ ↑ sur le bouton ouvrent la liste ; dans la liste ↑ ↓ Début Fin, Échap (ferme et rend le focus au bouton), Tab (ferme
 * et rend le focus au bouton : la tabulation continue depuis lui, le focus n'est jamais perdu sur une liste démontée).
 * Une action en pied de liste (« Décrire mon propre plateau ») marquée `data-listbox-action` fait partie du parcours des flèches.
 * À l'ouverture, la liste entière est amenée à l'écran dans le panneau défilant, puis le focus va sur l'option choisie.
 * Un clic hors du bouton et de la liste la ferme.
 *
 * const lb = useListbox({ open, onOpenChange })
 * <button ref={lb.btn} onClick={lb.toggle} onKeyDown={lb.onButtonKey} aria-expanded={lb.open}>…</button>
 * {lb.open && <div ref={lb.list} role="listbox" onKeyDown={lb.onListKey}>…</div>}
 */
export default function useListbox({ open: openProp, onOpenChange } = {}) {
  const [own, setOwn] = useState(false)
  const controlled = openProp !== undefined
  const open = controlled ? Boolean(openProp) : own
  const btn = useRef(null)
  const list = useRef(null)
  const first = useRef('selected') // option à focaliser à l'ouverture : 'selected' | 'first' | 'last'
  // Éléments parcourus aux flèches : les options, puis les actions de pied de liste.
  const items = () => [...(list.current?.querySelectorAll(ITEMS) ?? [])]

  const setOpen = (v) => {
    if (!controlled) setOwn(v)
    onOpenChange?.(v)
  }
  const close = (refocus = false) => {
    setOpen(false)
    if (refocus) btn.current?.focus()
  }
  const toggle = () => { first.current = 'selected'; setOpen(!open) }

  useEffect(() => {
    if (!open) return
    const opts = [...(list.current?.querySelectorAll('[role="option"]') ?? [])]
    const target = first.current === 'last' ? opts[opts.length - 1] : first.current === 'first' ? opts[0] : opts.find((o) => o.getAttribute('aria-selected') === 'true') ?? opts[0]
    // Liste en bas d'un corps défilant (.pk-body) : la faire défiler en entier à l'écran, pied de liste compris.
    list.current?.scrollIntoView?.({ block: 'nearest' })
    target?.focus({ preventScroll: true })
    target?.scrollIntoView?.({ block: 'nearest' })
    const onDown = (e) => { if (!list.current?.contains(e.target) && !btn.current?.contains(e.target)) setOpen(false) }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [open])

  const onButtonKey = (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    first.current = e.key === 'ArrowUp' ? 'last' : 'selected'
    if (!open) setOpen(true)
  }

  const onListKey = (e) => {
    const opts = items()
    const i = opts.indexOf(document.activeElement)
    const go = (n) => { e.preventDefault(); opts[(n + opts.length) % opts.length]?.focus() }
    if (e.key === 'ArrowDown') go(i + 1)
    else if (e.key === 'ArrowUp') go(i < 0 ? opts.length - 1 : i - 1)
    else if (e.key === 'Home') go(0)
    else if (e.key === 'End') go(opts.length - 1)
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true) }
    else if (e.key === 'Tab') close(true)
  }

  return { open, setOpen, close, toggle, btn, list, onButtonKey, onListKey }
}
