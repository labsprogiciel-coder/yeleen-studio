import { useEffect, useId, useRef } from 'react'
import Icon from '../../lib/icons.jsx'
import '../../styles/project-kit.css'

/**
 * Feuille du panneau projet : une fenêtre modale native (<dialog>, comme RailDrawer.jsx) qui monte du bas de l'écran sur téléphone et
 * se pose en carte centrée au bureau (plus de 900 px), par-dessus la page assombrie. Sa coque : la poignée, le titre et une ligne
 * `note` facultative, le bouton ×, puis `children`. Le focus y entre (sur `focus`, un sélecteur CSS cherché dans la feuille, sinon sur
 * le premier élément) et y reste ; Échap, × ou un toucher sur le fond la ferment, et le focus revient à l'élément qui l'a ouverte
 * (`onClose` est rappelé une fois la fenêtre fermée : s'il ne replace pas le focus lui-même, la feuille le rend à son ouvreur ; si
 * l'ouvreur a disparu entre-temps, un onglet changé par exemple, à l'élément que rend `fallback()`, jamais à la page).
 * Le toucher sur le fond doit commencer ET finir hors de la feuille : un geste commencé sur une ligne qui se déplace sous le doigt
 * (une liste ouverte qui se referme, la feuille qui rétrécit) ou posé sur la marge intérieure ne ferme rien.
 * La page ne défile pas tant qu'elle est ouverte. Elle reste montée, fermée : c'est `open` qui l'ouvre et la ferme.
 * Une liste déroulante ouverte dans la feuille (lib/useListbox.js) garde Échap pour elle : la feuille ne se ferme qu'au suivant.
 * Sert à la liste des modèles (ModelSheet.jsx), à celle des contes (TaleSheet.jsx) et aux réglages (NarratedSettings.jsx).
 *
 * <Sheet open={open} onClose={close} title="Réglages">…</Sheet>
 */
export default function Sheet({ open, onClose, title, note, className = '', focus, fallback, children }) {
  const ref = useRef(null)
  const opener = useRef(null)
  const id = useId()
  useEffect(() => {
    const d = ref.current
    if (open && !d.open) {
      opener.current = document.activeElement
      d.showModal()
      // L'élément choisi d'abord, plutôt que le bouton × ; amené à l'écran si la feuille défile (téléphone couché), sans bouger la page.
      const on = focus ? d.querySelector(focus) : null
      on?.focus({ preventScroll: true })
      on?.scrollIntoView({ block: 'nearest' })
      d.scrollTop = on ? d.scrollTop : 0
    }
    if (!open && d.open) d.close()
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return undefined
    const root = document.documentElement
    const before = root.style.overflow
    root.style.overflow = 'hidden'
    return () => { root.style.overflow = before }
  }, [open])
  // Hors de la feuille : le fond assombri (les marges intérieures de la feuille, elles, sont dedans).
  const outside = (e) => {
    const r = ref.current.getBoundingClientRect()
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom
  }
  const downOut = useRef(false)
  // Fermée : `onClose` d'abord (il peut remettre le focus où il veut), puis, si le focus s'est perdu (sur la page, ou resté dans la
  // feuille fermée), retour à l'ouvreur, ou à `fallback()` s'il n'est plus dans la page.
  const closed = () => {
    onClose?.()
    const from = opener.current
    opener.current = null
    const at = document.activeElement
    if (at && at !== document.body && !ref.current?.contains(at)) return
    const to = from?.isConnected ? from : fallback?.()
    to?.focus({ preventScroll: true })
  }
  return (
    <dialog ref={ref} className={`pk-msheet${className ? ` ${className}` : ''}`} aria-labelledby={`${id}-t`} onClose={closed}
      onCancel={(e) => { if (ref.current?.querySelector('.pk-pop')) e.preventDefault() }}
      onPointerDown={(e) => { downOut.current = e.target === ref.current && outside(e) }}
      onClick={(e) => { if (downOut.current && e.target === ref.current && outside(e)) onClose?.(); downOut.current = false }}>
      <span className="pk-msheet-grip" aria-hidden="true" />
      <div className="pk-msheet-head">
        <div className="pk-msheet-tt">
          <h2 id={`${id}-t`}>{title}</h2>
          {note && <p>{note}</p>}
        </div>
        <button type="button" className="pk-msheet-x" aria-label="Fermer" onClick={() => onClose?.()}><Icon name="close" size={18} /></button>
      </div>
      {children}
    </dialog>
  )
}
