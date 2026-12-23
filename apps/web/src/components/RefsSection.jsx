import { useRef, useState } from 'react'
import { AddMedia, LoadingTile, RefTile } from './GenPanel.jsx'
import { lostText, overLimit, overText } from '../lib/attachments.js'

const FOLD = 8 // au-delà, la bande se replie : 7 vignettes et une case « + 43 »

/**
 * Le contenu de la section « Références » d'un panneau vidéo à pièces jointes (« Références et montage », et « Générateur de vidéos »
 * avec un modèle à références) : les vignettes « Image 1 » (toucher en cite une, × la retire), la note
 * d'alerte seulement quand le modèle en prend moins, le bouton « Ajouter des références », puis `children` (« Créer les références
 * avec l’IA », voir components/RefsAI.jsx).
 *
 * - `attached` : les pièces libellées (voir lib/useAttachments.js) ; `roles` : { « Image 1 »: rôle }, « unused » grise la vignette ;
 * - `caps` / `files` / `modelName` : la note suit les plafonds du modèle (Seedance : moins les cases remplies) ;
 * - `onAdd(assets)` : sans lui, pas de bouton (Cinéma, vidéo à refaire suivie) ; `accept`, `taken` : ce que la bibliothèque
 *   propose et ce qu'elle grise (déjà joint) ; `style` / `onStyle` : l'onglet Styles de la fenêtre ;
 * - `onCite(token)`, `onRemove(id)` : après un retrait, le focus passe au × de la vignette suivante (ou précédente, ou au bouton
 *   d'ajout) ; `lost` : numéros des pièces dont l'asset a disparu (['Image 1']), que `onPurge` retire ; `notes` : d'autres lignes
 *   (Seedance), annoncées dans la même zone `status` que l'alerte ; `extra` : ce qui se place entre la bande et le bouton (Cinéma :
 *   la vidéo à refaire, ses entrées, le style choisi) ;
 * - `addTile` (Cinéma) : dès qu'une référence est jointe, « Ajouter des références » prend place dans la grille, à sa droite ;
 *   `loading` : le nom d'une pièce qui arrive (« Dernière image »), montrée en attente après les autres.
 */
export default function RefsSection({ attached, roles = {}, caps, files = {}, modelName, onAdd, onCite, onRemove, accept, taken, style, onStyle, lost = [], onPurge, notes = null, extra = null, addLabel = 'Ajouter des références', addTile = false, loading = null, children }) {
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
  const over = overLimit(caps, attached, files)
  const warn = over.length ? overText(over, modelName) : ''
  const filled = attached.length > 0 || Boolean(loading)
  // Avec `addTile`, le bouton garde sa place dans l'arbre quand la première référence arrive : sa fenêtre et le focus ne se perdent pas.
  const add = onAdd && <AddMedia label={addLabel} onAdd={onAdd} accept={accept} taken={taken} style={style} onStyle={onStyle} tile={addTile && filled} />
  return (
    <div className="ep-refs" ref={box}>
      {(filled || (addTile && onAdd)) && (
        <div className={`ep-tiles${filled ? '' : ' one'}`} id="ep-reftiles">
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
          {loading && <LoadingTile label={loading} />}
          {addTile && add}
        </div>
      )}
      {(warn || lost.length > 0 || notes) && (
        <div className="ep-refstat" role="status">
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
      {!addTile && add}
      {children}
    </div>
  )
}
