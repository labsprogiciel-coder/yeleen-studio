import { useId } from 'react'
import ModelLogo from '../ModelLogo.jsx'
import '../../styles/chrome.css' // .sr-only
import '../../styles/menu.css' // .ml (ModelLogo)
import '../../styles/project-kit.css'

/**
 * Section du panneau projet : titre en petites capitales (h3), puis à droite un logo de fournisseur (son nom `logo.brand` est
 * écrit pour les lecteurs d'écran), une méta
 * (« 1 prêt sur 6 ») ou une action (bouton Copier). Sans titre, `label` nomme la section pour les lecteurs d'écran.
 *
 * <Section title="Rôles et voix" logo={logoFor('eleven')} meta="2 animateurs">…</Section>
 */
export default function Section({ title, meta, action, logo, label, tight = false, className = '', children }) {
  const id = useId()
  const head = title || meta || action || logo
  return (
    <section className={`pk-sec${tight ? ' tight' : ''}${className ? ` ${className}` : ''}`} aria-labelledby={title ? id : undefined} aria-label={title ? undefined : label}>
      {head && (
        <div className="pk-sec-head">
          {title && <h3 id={id}>{title}</h3>}
          {logo && <><ModelLogo logo={logo} size={18} />{logo.brand && <span className="sr-only">{logo.brand}</span>}</>}
          {meta != null && meta !== false && <span className="pk-meta">{meta}</span>}
          {action}
        </div>
      )}
      {children}
    </section>
  )
}
