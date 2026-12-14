import Section from './Section.jsx'
import '../../styles/project-kit.css'

/**
 * Déroulé numéroté (« Déroulé de chaque épisode », « Découpage en scènes ») : numéro, libellé, durée ou plage à droite.
 * `items` : `{ id?, n?, title, meta }` ; `dense` : lignes plus basses (découpage d'un clip).
 *
 * <OutlineList title="Déroulé de chaque épisode" items={[{ title: 'Le thé', meta: '0:40' }, …]} />
 */
export default function OutlineList({ title, meta, items = [], dense = false }) {
  return (
    <Section title={title} meta={meta} tight>
      <ol className={`pk-outline${dense ? ' dense' : ''}`}>
        {items.map((it, i) => (
          <li key={it.id ?? i}>
            <span className="pk-num" aria-hidden="true">{it.n ?? i + 1}</span>
            <b title={it.title}>{it.title}</b>
            {it.meta && <span className="pk-meta">{it.meta}</span>}
          </li>
        ))}
      </ol>
    </Section>
  )
}
