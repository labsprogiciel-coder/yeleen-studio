import { Amount } from '../Cauri.jsx'
import '../../styles/chrome.css' // .cauri, .amt, .sr-only
import '../../styles/project-kit.css'

/**
 * Bouton d'action tangerine du pied de panneau : libellé à gauche, prix en cauris à droite (`price` nul ou absent : pas de prix ;
 * `note` à la place, mention courte comme « Gratuit »).
 * `busy` : action en cours (aria-busy, aria-disabled : clic ignoré mais le bouton garde le focus clavier). Une seule action
 * tangerine par écran.
 *
 * <PriceButton label="Écrire la saison" price={12} onClick={write} />
 */
export default function PriceButton({ label, price = null, note, onClick, disabled = false, busy = false, title }) {
  return (
    <button type="button" className="pk-cta" onClick={busy ? undefined : onClick} disabled={disabled} aria-disabled={busy && !disabled ? true : undefined} aria-busy={busy || undefined} title={title}>
      <span>{label}</span>
      {price != null ? <Amount n={price} size={18} /> : note && <small className="pk-cta-note">{note}</small>}
    </button>
  )
}
