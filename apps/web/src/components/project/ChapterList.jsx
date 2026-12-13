import { mmss } from '../../lib/projectKit.js'
import Section from './Section.jsx'
import '../../styles/project-kit.css'

/**
 * Chapitres d'une unité prête (« Chapitres YouTube ») sur deux colonnes : temps en accent, puis libellé.
 * `items` : `{ t, label }`, `t` en secondes ou déjà écrit (« 1:20 »).
 */
export default function ChapterList({ title = 'Chapitres', items = [] }) {
  return (
    <Section title={title}>
      <ol className="pk-chapters">
        {items.map((c, i) => {
          const t = typeof c.t === 'number' ? mmss(c.t) : c.t
          return <li key={i}><time>{t}</time><span>{c.label}</span></li>
        })}
      </ol>
    </Section>
  )
}
