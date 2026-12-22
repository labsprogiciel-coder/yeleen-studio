import { useId } from 'react'
import Icon from '../../lib/icons.jsx'
import { jetons } from '../../lib/jobs.jsx'
import ModelLogo from '../ModelLogo.jsx'
import Sheet from './Sheet.jsx'
import '../../styles/chrome.css' // .sr-only
import '../../styles/menu.css' // .ml (ModelLogo)
import '../../styles/project-kit.css'

/**
 * Feuille « Choisir le modèle » (formats racontés sur téléphone, voir EpisodeSettings `sheet`) : elle monte du bas de l'écran,
 * par-dessus la page assombrie, au lieu d'allonger la page. Une ligne par modèle (logo, nom, détail court, prix aligné à droite dans
 * une colonne « Cauris »), en groupes titrés ; le modèle choisi est teinté et coché. Sa coque est celle des feuilles du panneau
 * (Sheet.jsx : fenêtre modale native, focus gardé, Échap, ×, toucher sur le fond, page figée) : le focus y entre sur le modèle choisi
 * et revient à la ligne qui l'a ouverte (`onClose` est rappelé une fois la fenêtre fermée, pour l'y remettre). Elle reste montée,
 * fermée : c'est `open` qui l'ouvre et la ferme.
 * `groups` : [{ id, title, items: [{ id, name, detail, logo, price (nombre, ou null : pas de prix), off (indisponible) }] }] ;
 * `value` : id du modèle choisi ; `onPick(id)` ; `onClose()` ; `note` : une ligne sous le titre (ce que couvrent les prix).
 *
 * <ModelSheet open={open} onClose={close} title="Choisir le modèle" groups={groups} value="stills" onPick={pick} />
 */
export default function ModelSheet({ open, onClose, title, note, groups = [], value, onPick }) {
  const id = useId()
  const shown = groups.filter((g) => g.items.length > 0)
  return (
    <Sheet open={open} onClose={onClose} title={title} note={note} focus='.pk-mopt[aria-pressed="true"]'>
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
    </Sheet>
  )
}
