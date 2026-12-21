import { Amount } from '../Cauri.jsx'
import { useRecharge } from '../../lib/rechargeDialog.jsx'
import { fcfa } from '../../lib/topups.js'
import '../../styles/chrome.css' // .cauri, .amt, .sr-only
import '../../styles/project-kit.css'

/**
 * Bouton d'action tangerine du pied de panneau : libellé à gauche, prix en cauris à droite (`price` nul ou absent : pas de prix ;
 * `note` à la place, mention courte comme « Gratuit »).
 * `busy` : action en cours (aria-busy, aria-disabled : clic ignoré mais le bouton garde le focus clavier). Une seule action
 * tangerine par écran. `held` : une autre action en cours l'éteint pour un moment (aria-disabled, clic ignoré, sans aria-busy).
 * `why` : pourquoi l'action est éteinte (« Écris le script… »), écrit au-dessus du bouton (l'infobulle n'existe pas au doigt) ;
 * `whyId` : l'identifiant de cette ligne, pour qu'un champ éteint ailleurs la cite (aria-describedby).
 * `short` : solde trop court (lib/topups.js `shortfall`) : le lien « Recharger · dès X FCFA » ouvre la recharge sur le pack conseillé,
 * comme ailleurs dans le studio.
 *
 * <PriceButton label="Écrire la saison" price={12} onClick={write} />
 */
export default function PriceButton({ label, price = null, note, onClick, disabled = false, busy = false, held = false, title, why, whyId, short }) {
  const { openRecharge } = useRecharge()
  const button = (
    <button type="button" className="pk-cta" onClick={busy || held ? undefined : onClick} disabled={disabled} aria-disabled={(busy || held) && !disabled ? true : undefined} aria-busy={busy || undefined} title={title ?? why}>
      <span>{label}</span>
      {price != null ? <Amount n={price} size={18} /> : note && <small className="pk-cta-note">{note}</small>}
    </button>
  )
  if (!why && !short) return button
  return (
    <>
      <p className="pk-why" id={whyId}>
        {why}
        {short && (
          <>
            {' '}
            <button type="button" className="pk-link" aria-haspopup="dialog" onClick={() => openRecharge({ pack: short.pack.id })}>Recharger · dès {fcfa(short.pack.fcfa)}</button>
          </>
        )}
      </p>
      {button}
    </>
  )
}
