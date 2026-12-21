import { useEffect, useId, useRef } from 'react'
import Icon from '../../lib/icons.jsx'
import { jetons } from '../../lib/jobs.jsx'
import ModelLogo from '../ModelLogo.jsx'
import '../../styles/chrome.css' // .sr-only
import '../../styles/menu.css' // .ml (ModelLogo)
import '../../styles/project-kit.css'

/**
 * Feuille « Choisir le modèle » (formats racontés sur téléphone, voir EpisodeSettings `sheet`) : elle monte du bas de l'écran,
 * par-dessus la page assombrie, au lieu d'allonger la page. Une ligne par modèle (logo, nom, détail court, prix aligné à droite dans
 * une colonne « Cauris »), en groupes titrés ; le modèle choisi est teinté et coché. Fenêtre modale native (<dialog>, comme
 * RailDrawer.jsx) : le focus y entre (sur le modèle choisi) et y reste, Échap, le bouton × ou un toucher sur le fond la ferment, et
 * le focus revient à la ligne qui l'a ouverte (`onClose` est rappelé une fois la fenêtre fermée, pour l'y remettre) ; la page ne défile pas tant qu'elle est ouverte. Elle reste montée, fermée : c'est
 * `open` qui l'ouvre et la ferme.
 * `groups` : [{ id, title, items: [{ id, name, detail, logo, price (nombre, ou null : pas de prix), off (indisponible) }] }] ;
 * `value` : id du modèle choisi ; `onPick(id)` ; `onClose()` ; `note` : une ligne sous le titre (ce que couvrent les prix).
 *
 * <ModelSheet open={open} onClose={close} title="Choisir le modèle" groups={groups} value="stills" onPick={pick} />
 */
export default function ModelSheet({ open, onClose, title, note, groups = [], value, onPick }) {
  const ref = useRef(null)
  const id = useId()
  useEffect(() => {
    const d = ref.current
    if (open && !d.open) {
      d.showModal()
      // Le modèle choisi d'abord, plutôt que le bouton × ; amené à l'écran si la feuille défile (téléphone couché), sans bouger la page.
      const on = d.querySelector('.pk-mopt[aria-pressed="true"]')
      on?.focus({ preventScroll: true })
      on?.scrollIntoView({ block: 'nearest' })
    }
    if (!open && d.open) d.close()
  }, [open])
  useEffect(() => {
    if (!open) return undefined
    const root = document.documentElement
    const before = root.style.overflow
    root.style.overflow = 'hidden'
    return () => { root.style.overflow = before }
  }, [open])
  const shown = groups.filter((g) => g.items.length > 0)
  return (
    <dialog ref={ref} className="pk-msheet" aria-labelledby={`${id}-t`} onClose={onClose} onClick={(e) => e.target === ref.current && onClose()}>
      <span className="pk-msheet-grip" aria-hidden="true" />
      <div className="pk-msheet-head">
        <div className="pk-msheet-tt">
          <h2 id={`${id}-t`}>{title}</h2>
          {note && <p>{note}</p>}
        </div>
        <button type="button" className="pk-msheet-x" aria-label="Fermer" onClick={onClose}><Icon name="close" size={18} /></button>
      </div>
      {shown.map((g, gi) => (
        <section key={g.id} aria-labelledby={`${id}-g-${g.id}`}>
          <div className="pk-msheet-gh">
            <h3 id={`${id}-g-${g.id}`}>{g.title}</h3>
            {gi === 0 && <span className="pk-msheet-unit" aria-hidden="true">Cauris</span>}
          </div>
          <ul className="pk-msheet-list">
            {g.items.map((x) => {
              const on = x.id === value
              return (
                <li key={x.id}>
                  <button type="button" className="pk-mopt" aria-pressed={on} disabled={x.off} onClick={() => onPick(x.id)}>
                    <span className="pk-mlogo" aria-hidden="true"><ModelLogo logo={x.logo} size={22} /></span>
                    <span className="pk-mopt-tx"><b>{x.name}</b>{x.detail && <small>{x.detail}</small>}</span>
                    <span className="pk-mopt-price">{x.price != null && <>{jetons(x.price)}<span className="sr-only"> cauri{x.price >= 2 ? 's' : ''}</span></>}</span>
                    <span className="pk-mopt-on" aria-hidden="true">{on && <Icon name="check" size={20} />}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </dialog>
  )
}
