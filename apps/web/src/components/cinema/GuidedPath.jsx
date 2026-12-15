import Icon from '../../lib/icons.jsx'
import YouTubeBadge from '../project/YouTubeBadge.jsx'

/** Les étapes du projet, numérotées : le numéro dessiné est décoratif, la liste ordonnée l'annonce déjà. */
function Steps({ steps }) {
  return (
    <ol className="cx-guide-steps">
      {steps.map((s, i) => (
        <li key={s.key}>
          <span className="cx-guide-n" aria-hidden="true">{i + 1}</span>
          <span><b>{s.name}</b><small>{s.desc}</small></span>
        </li>
      ))}
    </ol>
  )
}

/**
 * Parcours guidé d'un format vivant de l'onglet Vidéo (lib/videoFormats.js) : son titre, une phrase, les étapes du projet et l'action
 * « Commencer… » (`onStart(format)`, qui ouvre le panneau du projet). Sur grand écran, en tête des Créations de la zone principale
 * (Showcase, `guide`), à la place de la visite guidée et des cartes « Commencer à créer ». `compact` (téléphone) : dans le panneau, à
 * la place de la liste, avec le retour « ‹ Vidéo » (`onBack`) et l'action collée en bas. Le titre (`#cx-guide-h`) et l'action
 * (`data-start`) servent de cibles au focus (pages/Cinema.jsx).
 */
export default function GuidedPath({ format: f, compact = false, onStart, onBack }) {
  const go = <button type="button" className="cx-guide-go" data-start={f.id} onClick={() => onStart(f)}>{f.cta}</button>
  if (compact) {
    return (
      <div className="cx-guide compact">
        <div className="cx-head cx-head-recipe">
          <div>
            <button type="button" className="cx-back" aria-label="Retour aux projets vidéo" onClick={onBack}><Icon name="chevL" size={14} />Vidéo</button>
            <h2 id="cx-guide-h" tabIndex={-1}>{f.title}</h2>
            <p>{f.intro}</p>
          </div>
        </div>
        <Steps steps={f.steps} />
        <div className="cx-guide-foot">{go}</div>
      </div>
    )
  }
  return (
    <section className="cx-guide" aria-labelledby="cx-guide-h">
      <p className="cx-guide-eyebrow">Parcours guidé</p>
      <h2 id="cx-guide-h" tabIndex={-1}>{f.yt && <YouTubeBadge width={30} height={22} />}{f.title}</h2>
      <p className="cx-guide-intro">{f.intro}</p>
      <Steps steps={f.steps} />
      <div className="cx-guide-act">
        {go}
        <p className="cx-guide-note">Le coût en cauris s’affiche avant chaque génération.</p>
      </div>
    </section>
  )
}
