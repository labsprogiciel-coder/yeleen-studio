import { itemLabel, readySummary, statusLabel } from '../../lib/projectKit.js'
import Icon from '../../lib/icons.jsx'
import Section from './Section.jsx'
import StatusPill from './StatusPill.jsx'
import '../../styles/chrome.css' // .sr-only
import '../../styles/project-kit.css'

/**
 * Liste des unités dans la zone principale, synchronisée avec le lecteur : boutons `aria-pressed`.
 * `layout="grid"` : vignettes 16:9 sur `columns` colonnes (6 par défaut), légende « n · titre » et état coloré ;
 * `layout="list"` : lignes à vignette 9:16 (repère sur la vignette, répété pour les lecteurs d'écran : « A · titre » ;
 * sous-ligne `sub`, pastille d'état) ; `layout="rows"` : lignes compactes de la série verticale, étroite vignette 9:16 à gauche,
 * légende « n · titre » et état coloré dessous (comme la grille).
 * Vignette : `thumb` (valeur CSS `background`) quand l'unité est prête, ou `renderThumb(item)` ; sinon le repère en gris.
 * `lockTodo` : une unité pas encore écrite (statut `todo`) montre son repère sur un cadenas, et sa légende garde le seul état
 * (« À écrire ») : pas de titre d'attente (« Suite à venir »). Sauf en `list`.
 * `more` : case finale « + 24 épisodes à écrire ». `meta` remplace le résumé « 1 prêt sur 12 ». `caption` (par unité, facultatif) :
 * la légende entière, à la place de « n · titre » (un épisode sans titre s'appelle « Épisode 3 », pas « 3 · Épisode 3 »).
 * `percent` : l'avancement (« 64 % ») d'une unité en création, à la place du repère sur la vignette.
 * `statusLabel` vide : pas de ligne d'état. `running` (grille) : une bordure animée à la place de l'état, qui reste dit aux lecteurs
 * d'écran. Unité prête et à jour (grille, lignes compactes) : une pastille verte cochée sur la vignette, à la place du mot « Prêt », lui
 * aussi dit aux lecteurs d'écran ; une vidéo à refaire (`tone` « stale ») garde son texte. `add` (grille) : une tuile grise « + » après les autres, { label, onClick, full } ; `full` (texte, « 20 vidéos au plus »)
 * l'éteint et dit pourquoi. `rest` (grille) : une tuile « + 20 » avant elle, { n, onClick }, pour montrer le reste. `action` : un lien en tête.
 *
 * <EpisodeGrid title="Épisodes" unit={{ noun: 'épisode' }} items={eps} value={ep} onChange={setEp} />
 */
export default function EpisodeGrid({ title, meta, items = [], value, onChange, scheme = 'number', unit = {}, layout = 'grid', columns = 6, more, renderThumb, lockTodo = false, add, rest, action }) {
  const list = layout === 'list'
  const rows = layout === 'rows'
  return (
    <Section title={title} meta={meta === undefined ? readySummary(items, unit) : meta} action={action}>
      <ul className={`pk-eps${list ? ' list' : rows ? ' rows' : ''}`} style={list || rows ? undefined : { '--n': columns }}>
        {items.map((it, i) => {
          const badge = it.badge ?? itemLabel(i, scheme)
          const ready = it.status === 'ready'
          const custom = ready && renderThumb ? renderThumb(it) : null
          const st = it.statusLabel ?? statusLabel(it.status, unit)
          // Pas encore écrit (`lockTodo`) : le numéro et un cadenas l'un sur l'autre, sans titre d'attente (« Suite à venir »).
          const done = ready && it.tone !== 'stale' && !it.running && !list
          const locked = lockTodo && it.status === 'todo' && !list
          return (
            <li key={it.id}>
              <button type="button" className="pk-ep" aria-pressed={it.id === value} onClick={() => onChange?.(it.id)}>
                <span className={`pk-thumb${ready && it.thumb ? ' pic' : ''}`} style={ready && it.thumb ? { background: it.thumb } : undefined} aria-hidden="true">
                  {locked ? <span className="pk-thumb-lock">{badge}<Icon name="lock" size={14} /></span>  : it.percent ? it.percent : custom ?? ((!ready || !it.thumb || list) && badge)}
                  {done && <span className="pk-thumb-ok"><Icon name="check" size={12} /></span>}
                </span>
                <span className="pk-ep-cap">
                  {locked ? <span className="sr-only">{badge} · </span> : <b title={it.title}>{it.caption ?? (list ? <><span className="sr-only">{badge} · </span>{it.title}</> : `${badge} · ${it.title}`)}</b>}
                  {list && it.sub && <small>{it.sub}</small>}
                  {!list && st && (it.running || done ? <span className="sr-only">{st}</span> : <StatusPill status={it.status} tone={it.tone} label={st} plain />)}
                </span>
                {list && <StatusPill status={it.status} tone={it.tone} label={st} />}
                {!list && it.running && <span className="pk-ep-run" aria-hidden="true" />}
              </button>
            </li>
          )
        })}
        {rest && (
          <li>
            <button type="button" className="pk-ep pk-ep-add" aria-label={`Voir les ${rest.n} autres épisodes`} title="Voir tous les épisodes" onClick={rest.onClick}>
              <span className="pk-thumb" aria-hidden="true">+ {rest.n}</span>
              <span className="pk-ep-cap" aria-hidden="true"><i /></span>
            </button>
          </li>
        )}
        {add && (
          <li>
            <button type="button" className="pk-ep pk-ep-add" aria-label={add.full ? `${add.label}\u00a0: ${add.full}` : add.label} title={add.full || add.label} disabled={Boolean(add.full)} onClick={add.onClick}>
              <span className="pk-thumb" aria-hidden="true"><Icon name="plus" size={20} /></span>
              <span className="pk-ep-cap" aria-hidden="true">{add.full ? <small>{add.full}</small> : <i />}</span>
            </button>
          </li>
        )}
        {more && <li className="pk-more">{more}</li>}
      </ul>
    </Section>
  )
}
