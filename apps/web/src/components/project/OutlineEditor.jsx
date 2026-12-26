import { useId } from 'react'
import Section from './Section.jsx'
import '../../styles/chrome.css' // .sr-only
import '../../styles/project-kit.css'

/**
 * Déroulé modifiable (« Déroulé de chaque épisode ») : pour chaque partie, son numéro, son titre et sa durée écrite à la main
 * (« 25 s », « ≈ 3 min »), chacun dans un champ avec son <label> (lu par les lecteurs d'écran : « Titre de la partie 2 »).
 * Ni ajout ni suppression : les parties viennent des données. `onChange(id, { title?, duration? })`. `limits` : { title, duration }. `timed` faux :
 * sans les durées (un clip animé fait 45 s au plus).
 *
 * <OutlineEditor title="Déroulé de chaque épisode" items={[{ id, title, duration }]} onChange={edit} limits={{ title: 60, duration: 12 }} />
 */
export default function OutlineEditor({ title, meta, items = [], onChange, limits = {}, timed = true }) {
  const base = useId()
  return (
    <Section title={title} meta={meta} tight>
      <ol className="pk-outline pk-outline-edit">
        {items.map((it, i) => {
          const t = `${base}-${i}-t`
          const d = `${base}-${i}-d`
          return (
            <li key={it.id}>
              <span className="pk-num" aria-hidden="true">{i + 1}</span>
              <label className="sr-only" htmlFor={t}>Titre de la partie {i + 1}</label>
              <input id={t} type="text" className="pk-input" value={it.title} maxLength={limits.title} placeholder={`Partie ${i + 1}`}
                onChange={(e) => onChange?.(it.id, { title: e.target.value })} />
              {timed && <label className="sr-only" htmlFor={d}>Durée de la partie {i + 1}</label>}
              {timed && (
                <input id={d} type="text" className="pk-input pk-dur" value={it.duration} maxLength={limits.duration} placeholder="10 s"
                  onChange={(e) => onChange?.(it.id, { duration: e.target.value })} />
              )}
            </li>
          )
        })}
      </ol>
    </Section>
  )
}
