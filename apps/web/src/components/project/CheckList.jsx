import Section from './Section.jsx'
import '../../styles/project-kit.css'

/**
 * Liste d'information à coches vertes (« Règles du short drama ») : rien à cocher, chaque ligne est une règle suivie.
 * `items` : chaînes.
 *
 * <CheckList title="Règles du short drama" items={['Accroche dans les 3 premières secondes', …]} />
 */
export default function CheckList({ title, meta, items = [] }) {
  return (
    <Section title={title} meta={meta} tight>
      <ul className="pk-ticks">
        {items.map((t) => (
          <li key={t}>
            <span className="pk-tick" aria-hidden="true">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12l5 5 9-10" /></svg>
            </span>
            <span>{t}</span>
          </li>
        ))}
      </ul>
    </Section>
  )
}
