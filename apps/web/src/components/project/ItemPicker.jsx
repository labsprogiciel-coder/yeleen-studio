import Icon from '../../lib/icons.jsx'
import useListbox from '../../lib/useListbox.js'
import { itemLabel, readySummary, statusLabel } from '../../lib/projectKit.js'
import Section from './Section.jsx'
import StatusPill from './StatusPill.jsx'
import '../../styles/project-kit.css'

/**
 * Sélecteur de l'unité courante (épisode, vidéo, scène, version) : bouton avec repère (numéro, ou lettre pour la Pub),
 * titre tronqué et pastille d'état ; liste déroulante (listbox) avec, en pied, une note facultative
 * (« Épisodes 7 à 12 : à écrire dans l'onglet Émission »). Clavier et fermeture : lib/useListbox.js.
 * `unit` ({ noun, feminine, todo }) accorde les états et le résumé « 1 prêt sur 6 » placé à droite du titre (`meta` le remplace,
 * `meta={false}` le retire). `open`/`onOpenChange` facultatifs : à fournir pour qu'une seule liste du panneau soit ouverte.
 *
 * <ItemPicker title="Épisode" unit={{ noun: 'épisode' }} items={[{ id, title, status: 'ready' }]} value={ep} onChange={setEp} />
 */
export default function ItemPicker({ title, items = [], value, onChange, scheme = 'number', unit = {}, meta, footnote, listLabel, open, onOpenChange }) {
  const lb = useListbox({ open, onOpenChange })
  const rows = items.map((it, i) => ({ ...it, badge: it.badge ?? itemLabel(i, scheme), label: it.statusLabel ?? statusLabel(it.status, unit) }))
  const cur = rows.find((r) => r.id === value) ?? rows[0]
  const name = listLabel ?? (title ? `Choisir : ${title.toLowerCase()}` : 'Choisir')
  const pick = (id) => { onChange?.(id); lb.close(true) }
  if (!cur) return null
  return (
    <Section title={title} meta={meta === undefined ? readySummary(items, unit) : meta}>
      <div className="pk-pick">
        <button ref={lb.btn} type="button" className="pk-trig" aria-haspopup="listbox" aria-expanded={lb.open} aria-label={`${title ? `${title} ` : ''}${cur.badge} · ${cur.title}, ${cur.label}. ${name}`} onClick={lb.toggle} onKeyDown={lb.onButtonKey}>
          <span className={`pk-num${cur.status === 'ready' ? ' on' : ''}`}>{cur.badge}</span>
          <b>{cur.title}</b>
          <StatusPill status={cur.status} tone={cur.tone} label={cur.label} />
          <Icon name="chevD" size={14} />
        </button>
        {lb.open && (
          <div ref={lb.list} className="pk-pop" onKeyDown={lb.onListKey}>
            <div role="listbox" aria-label={name}>
              {rows.map((r) => (
                <button key={r.id} type="button" role="option" aria-selected={r.id === cur.id} className="pk-opt" onClick={() => pick(r.id)}>
                  <span className={`pk-num${r.status === 'ready' ? ' on' : ''}`}>{r.badge}</span>
                  <span>{r.title}</span>
                  <StatusPill status={r.status} tone={r.tone} label={r.label} plain />
                </button>
              ))}
            </div>
            {footnote && <p className="pk-note">{footnote}</p>}
          </div>
        )}
      </div>
    </Section>
  )
}
