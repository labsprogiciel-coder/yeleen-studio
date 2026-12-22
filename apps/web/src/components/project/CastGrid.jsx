import { initials as initialsOf } from '../../lib/projectKit.js'
import Section from './Section.jsx'
import AddRow from '../AddRow.jsx'
import '../../styles/chrome.css' // .sr-only
import '../../styles/project-kit.css'

/**
 * Grille de tuiles : personnages, décors, photos d'un produit. Chaque tuile montre une image (couverture) ou des initiales
 * sur la couleur du personnage (`color`, `ink` : couleurs du contenu), et « @nom » en bas à gauche (`mention`).
 * Sous la grille, une ligne d'ajout pleine largeur, comme celle des références (libellé sous les pastilles) (`addLabel` : « Personnage », « Invité », « Photo »… ;
 * nommée « Ajouter : Invité » ; `addIcon` : sa pastille, une silhouette par défaut).
 * `label` sur un élément remplace « @nom » (élément sans nom : « Personnage 3 ») ; chaque tuile porte `data-id` (rendre le focus à la tuile).
 * `shape="square"` : carrés sans libellé @ ni initiales calculées (photos du produit, 4 colonnes par défaut). Avec `onOpen`, les tuiles sont des boutons.
 *
 * <CastGrid title="Personnages" meta="2 animateurs" items={[{ id, name: 'Awa', initials: 'A', color, ink }]} addLabel="Invité" onAdd={add} />
 */
export default function CastGrid({ title, meta, items = [], columns, shape = 'tile', mention = shape !== 'square', addLabel, addIcon = 'user', onAdd, onOpen }) {
  const n = columns ?? (shape === 'square' ? 4 : 3)
  return (
    <Section title={title} meta={meta}>
      {items.length > 0 && <div className={`pk-cast${shape === 'square' ? ' square' : ''}`} style={{ '--n': n }}>
        {items.map((it) => {
          const pic = Boolean(it.image)
          const name = it.name ?? ''
          // Photos (carrés) : un aplat sans lettres, sauf initiales données explicitement.
          const ini = shape === 'square' ? it.initials : it.initials ?? initialsOf(name)
          const body = (
            <>
              {pic ? <img src={it.image} alt={onOpen || mention ? '' : it.alt ?? name} loading="lazy" /> : ini && <i aria-hidden="true">{ini}</i>}
              {mention && (it.label ?? (name && `@${name}`)) && <b>{it.label ?? `@${name}`}</b>}
              {!mention && !pic && name && <span className="sr-only">{name}</span>}
            </>
          )
          const style = pic ? undefined : { background: it.color, color: it.ink }
          const cls = `pk-tile${pic ? ' pic' : ''}`
          return onOpen
            ? <button key={it.id} data-id={it.id} type="button" className={cls} style={style} aria-label={`Ouvrir la fiche de ${name}`} onClick={() => onOpen(it.id)}>{body}</button>
            : <div key={it.id} data-id={it.id} className={cls} style={style}>{body}</div>
        })}
      </div>}
      {addLabel && <AddRow icons={[addIcon, 'plus']} stack onClick={onAdd}><span className="sr-only">Ajouter : </span>{addLabel}</AddRow>}
    </Section>
  )
}
