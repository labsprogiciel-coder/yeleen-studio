import { Fragment } from 'react'
import { readySummary, statusLabel, timelineSegments, timelineTail } from '../../lib/projectKit.js'
import Section from './Section.jsx'
import '../../styles/project-kit.css'

/**
 * Frise proportionnelle des scènes (clip) : chaque scène prend une largeur proportionnelle à sa durée (lib/projectKit.js
 * `timelineSegments`), avec son titre et sa plage « 0:44–1:08 » tronqués ; boutons `aria-pressed`, synchronisés avec
 * ItemPicker. `items` : `{ id, title, status, start?, end?, duration? }` ; `total` : durée de la chanson (s) : les passages
 * pas encore découpés (trous, fin) restent visibles en vide. Scènes pas encore minutées : largeurs égales. Une scène très
 * courte garde une largeur minimale de cible (40 px). `waveform` : hauteurs de 0 à 1 d'une onde décorative au-dessus.
 *
 * <SceneTimeline title="Scènes du clip" unit={{ noun: 'scène', feminine: true }} items={scenes} total={200} value={sc} onChange={setSc} />
 */
export default function SceneTimeline({ title, meta, items = [], total, value, onChange, unit = { noun: 'scène', feminine: true }, waveform }) {
  const segs = timelineSegments(items, total)
  const tail = timelineTail(segs, total)
  return (
    <Section title={title} meta={meta === undefined ? readySummary(items, unit) : meta}>
      {waveform?.length > 0 && (
        <div className="pk-wave" aria-hidden="true">
          {waveform.map((h, i) => <i key={i} style={{ height: `${Math.round(Math.min(1, Math.max(0.08, Number(h) || 0)) * 100)}%` }} />)}
        </div>
      )}
      <div className="pk-tl">
        {segs.map((s) => {
          const st = s.statusLabel ?? statusLabel(s.status, unit)
          return (
            <Fragment key={s.id}>
              {s.gap > 0 && <span className="pk-tl-gap" style={{ flexGrow: s.gap }} aria-hidden="true" />}
              <button type="button" className={`pk-scene${s.status === 'ready' ? ' ready' : ''}`} style={{ flexGrow: s.flex }} aria-pressed={s.id === value} aria-label={s.label ? `${s.label}, ${st}` : st} title={s.label || undefined} onClick={() => onChange?.(s.id)}>
                <b>{s.title}</b>
                {s.range && <small>{s.range}</small>}
              </button>
            </Fragment>
          )
        })}
        {tail > 0 && <span className="pk-tl-gap" style={{ flexGrow: tail }} aria-hidden="true" />}
      </div>
    </Section>
  )
}
