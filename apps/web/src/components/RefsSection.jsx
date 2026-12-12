import { useRef, useState } from 'react'
import { AddMedia, RefTile } from './GenPanel.jsx'
import { countLabel, lostText, overLimit, overText } from '../lib/attachments.js'

const FOLD = 8 // au-delà, la bande se replie : 7 vignettes et une case « + 43 »

/**
 * Le contenu de la section « Références » d'un panneau vidéo à pièces jointes (« Références et montage », et « Générateur de vidéos »
 * avec un modèle à références) : les vignettes « Image 1 » (toucher en cite une, × la retire), le compteur « 3 / 50 images · 1 / 10
 * audio », la note d'alerte si le modèle en prend moins, le bouton « Ajouter des références », puis `children` (« Créer les références
 * avec l’IA », voir components/RefsAI.jsx).
 *
 * - `attached` : les pièces libellées (voir lib/useAttachments.js) ; `roles` : { « Image 1 »: rôle }, « unused » grise la vignette ;
 * - `caps` / `files` / `modelName` : le compteur et la note suivent les plafonds du modèle (Seedance : moins les cases remplies) ;
 * - `onAdd(assets)` : sans lui, ni compteur ni bouton (Cinéma, vidéo à refaire suivie) ; `accept`, `taken` : ce que la bibliothèque
 *   propose et ce qu'elle grise (déjà joint) ; `style` / `onStyle` : l'onglet Styles de la fenêtre ;
 * - `onCite(token)`, `onRemove(id)` : après un retrait, le focus passe au × de la vignette suivante (ou précédente, ou au bouton
 *   d'ajout) ; `lost` : numéros des pièces dont l'asset a disparu (['Image 1']), que `onPurge` retire ; `notes` : d'autres lignes
 *   (Seedance), annoncées dans la même zone `status` que le compteur ; `extra` : ce qui se place entre la bande et le bouton (Cinéma :
 *   la vidéo à refaire, ses entrées, le style choisi).
 */
export default function RefsSection({ attached, roles = {}, caps, files = {}, modelName, onAdd, onCite, onRemove, accept, taken, style, onStyle, lost = [], onPurge, notes = null, extra = null, addLabel = 'Ajouter des références', children }) {
  const [open, setOpen] = useState(false)
  const box = useRef(null)
  // Le × retiré disparaît avec sa vignette : le focus irait sur la page. Il passe au × qui prend sa place, ou au bouton d'ajout.
  const remove = (id, i) => {
    onRemove(id)
    requestAnimationFrame(() => {
      const root = box.current
      const xs = root ? [...root.querySelectorAll('.ep-tiles .ep-x')] : []
      const to = xs[i] ?? xs[i - 1] ?? root?.querySelector('.ep-add')
      to?.focus()
    })
  }
  const folded = attached.length > FOLD && !open
  const shown = folded ? attached.slice(0, FOLD - 1) : attached
  const count = onAdd ? countLabel(caps, attached, files) : ''
  const over = overLimit(caps, attached, files)
  const warn = over.length ? overText(over, modelName) : ''
  return (
    <div className="ep-refs" ref={box}>
      {attached.length > 0 && (
        <div className="ep-tiles" id="ep-reftiles">
          {shown.map((x, i) => (
            <RefTile key={x.id} asset={x.asset} token={x.token} off={roles[x.token] === 'unused'} onCite={() => onCite(x.token)} onRemove={onRemove && (() => remove(x.id, i))} />
          ))}
          {attached.length > FOLD && (
            // Le nom reprend le texte visible (« + 53 ») : la commande vocale le trouve.
            <button type="button" className="ep-tile ep-more" aria-expanded={open} aria-controls="ep-reftiles" onClick={() => setOpen((v) => !v)}
              aria-label={open ? 'Replier les références' : `Voir les ${attached.length} références (+ ${attached.length - shown.length})`}>
              <b>{open ? 'Replier' : `+ ${attached.length - shown.length}`}</b>
            </button>
          )}
        </div>
      )}
      {(count || warn || lost.length > 0 || notes) && (
        <div className="ep-refstat" role="status">
          {/* En alerte quand des pièces d'un type compté dépassent ; une vidéo jointe pour Modifier (Happy Wan, Cinéma) n'y est pas comptée. */}
          {count && <p className={`ep-refcount${over.some((o) => o.max > 0) ? ' over' : ''}`}>{count}</p>}
          {warn && <p className="ep-refinfo ep-refwarn">{warn}</p>}
          {lost.length > 0 && (
            <p className="ep-refinfo ep-refwarn">
              {lostText(lost)}
              {onPurge && <> <button type="button" className="ep-reflink" onClick={onPurge} aria-label={`Retirer ${lost.join(', ')}`}>Retirer</button></>}
            </p>
          )}
          {notes}
        </div>
      )}
      {extra}
      {onAdd && <AddMedia label={addLabel} onAdd={onAdd} accept={accept} taken={taken} style={style} onStyle={onStyle} />}
      {children}
    </div>
  )
}
