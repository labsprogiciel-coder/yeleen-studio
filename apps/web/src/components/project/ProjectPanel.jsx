import { useEffect, useId, useRef } from 'react'
import Icon from '../../lib/icons.jsx'
import StepTabs from './StepTabs.jsx'
import PriceButton from './PriceButton.jsx'
import YouTubeBadge from './YouTubeBadge.jsx'
import '../../styles/project-kit.css'

/** Icône de l'outil à gauche du titre : `{ brand: 'youtube' }`, `{ name, bg, ink }` (carré coloré, couleurs de marque de l'outil) ou un nœud React. */
export function ToolIcon({ icon }) {
  if (!icon) return null
  if (icon.brand === 'youtube') {
    return (
      <span className="pk-ticon brand">
        <YouTubeBadge />
      </span>
    )
  }
  if (icon.name) return <span className="pk-ticon" style={{ background: icon.bg, color: icon.ink }} aria-hidden="true"><Icon name={icon.name} size={16} /></span>
  return <span className="pk-ticon brand" aria-hidden="true">{icon}</span>
}

/**
 * Coque du panneau de création d'un projet : en-tête (retour « ‹ Vidéo », icône, titre), un emplacement facultatif `top`
 * (bascule de format), les onglets d'étapes, le corps défilant (contenu de l'étape, `children`) et le pied avec l'action
 * tangerine et son prix en cauris. `tone="accent"` teinte l'en-tête (Série), `neutral` sinon.
 * `status` : message court au-dessus de l'action (« La génération arrive bientôt. »), dans une zone `role="status"` toujours présente
 * dès que la prop est passée (chaîne vide : rien d'affiché), pour que les lecteurs d'écran l'annoncent quand il change.
 * `id` et `tabIndex` passent à l'élément racine (cible d'un lien d'évitement, focus du panneau à l'ouverture).
 * `aside` : petit élément facultatif en haut à droite de l'en-tête, sur la ligne du retour (état de l'enregistrement).
 * `subtitle` : ligne sous le titre, sur téléphone seulement (le nom du projet, « Feu Ami », que la barre du haut et la scène montrent
 * au bureau). `label` : nom accessible du panneau quand le titre affiché est plus court (« Vidéo faceless » pour « Faceless »).
 * `phoneTitle`, `phoneTag` (série, comme la maquette SerieMobile) : sur téléphone, le titre devient le nom du projet (« Feu Ami »,
 * 18 px) et le format s'écrit à droite sur deux lignes (`phoneTag` : ['Épisodes', '16:9']) ; au bureau, rien ne change. Sans
 * `phoneTitle` (projet sans nom), le titre de l'outil reste.
 * `backName` : nom accessible du bouton retour (par défaut « Retour aux outils Vidéo » : il contient le libellé visible et dit que
 * l'on quitte le projet, à la différence de l'entrée « Vidéo » de la barre latérale).
 * `compactHead` (formats racontés sur téléphone, NarratedEditor.jsx) : le retour, l'icône et le titre sont montrés par la page, sur
 * la ligne de « Créer / Créations » (Cinema.jsx, `onHead`) ; l'en-tête du panneau ne garde que `aside` (l'état de l'enregistrement
 * et sa zone d'annonce) et ne prend de place qu'en cas de panne.
 * `tabsAside` (formats racontés) : un bouton posé à droite des onglets, après un fin séparateur et hors de la liste d'onglets
 * (« Réglages ») ; sans lui, les onglets sont rendus seuls, comme avant.
 *
 * <ProjectPanel title="Podcast YouTube" icon={{ brand: 'youtube' }} onBack={back}
 *   steps={steps} step={step} onStep={setStep} stepsLabel="Étapes du podcast"
 *   cta={{ label: 'Écrire la saison', price: 12, onClick: write }}>
 *   …sections de l'étape…
 * </ProjectPanel>
 */
export default function ProjectPanel({ title, label, subtitle, phoneTitle, phoneTag, icon, tone = 'neutral', backLabel = 'Vidéo', backName, onBack, aside, compactHead = false, steps = [], step, onStep, stepsLabel, tabsAside, top, cta, footer, status, className = '', id: rootId, tabIndex, children }) {
  const id = useId()
  const hasTabs = steps.length > 0
  const footRef = useRef(null)
  // Message affiché ou changé : le pied grandit et peut couvrir ce qui a le focus dans le corps (souvent le bouton qui vient d'être
  // cliqué, par ex. « Réécrire la saison avec l’IA »). Le corps défile alors juste assez pour le garder visible au-dessus du pied ;
  // sur petit écran, où la page défile et le pied reste collé en bas, c'est la page.
  useEffect(() => {
    const foot = footRef.current
    const at = document.activeElement
    const body = at?.closest?.('.pk-body')
    if (!status || !foot || !body || at === body || !foot.parentElement?.contains(body)) return
    const inner = body.scrollHeight > body.clientHeight + 1 && getComputedStyle(body).overflowY !== 'visible' // le corps défile
    const edge = inner ? Math.min(body.getBoundingClientRect().bottom, foot.getBoundingClientRect().top) : foot.getBoundingClientRect().top
    const hidden = at.getBoundingClientRect().bottom + 8 - edge
    if (hidden <= 0) return
    if (inner) body.scrollTop += hidden
    else window.scrollBy(0, hidden)
  }, [status])
  const tabs = hasTabs && <StepTabs steps={steps} value={step} onChange={onStep} label={stepsLabel ?? `Étapes : ${title}`} idBase={id} />
  return (
    <aside className={`pk-panel${className ? ` ${className}` : ''}`} aria-label={label ?? title} id={rootId} tabIndex={tabIndex}>
      {compactHead ? (aside && <div className="pk-head is-compact"><div className="pk-aside">{aside}</div></div>) : (
      <header className={`pk-head${tone === 'accent' ? ' accent' : ''}${phoneTitle ? ' has-pt' : ''}${phoneTag?.length ? ' has-tag' : ''}`}>
        {onBack && (
          <button type="button" className="pk-back" aria-label={backName ?? `Retour aux outils ${backLabel}`} onClick={onBack}>
            <Icon name="chevL" size={14} />{backLabel}
          </button>
        )}
        {/* Un seul des deux titres est affiché (et lu) à la fois : celui de l'outil au bureau, le nom du projet sur téléphone. */}
        <h2><ToolIcon icon={icon} /><span className="pk-head-t">{title}</span>{phoneTitle && <span className="pk-head-pt" title={phoneTitle}>{phoneTitle}</span>}</h2>
        {subtitle && <p className="pk-head-sub" title={subtitle}>{subtitle}</p>}
        {phoneTag?.length > 0 && <p className="pk-head-tag">{phoneTag.map((t, i) => <span key={i}>{t}</span>)}</p>}
        {aside && <div className="pk-aside">{aside}</div>}
      </header>
      )}
      {top && <div className="pk-top">{top}</div>}
      {hasTabs && !tabsAside && tabs}
      {hasTabs && tabsAside && <div className="pk-tabsbar">{tabs}<span className="pk-tabsbar-sep" aria-hidden="true" />{tabsAside}</div>}
      <div className="pk-body" id={`${id}-panel`} role={hasTabs ? 'tabpanel' : undefined} aria-labelledby={hasTabs ? `${id}-tab-${step}` : undefined} tabIndex={hasTabs ? 0 : undefined}>
        {children}
      </div>
      {(cta || footer || status !== undefined) && (
        <div className="pk-foot" ref={footRef}>
          {status !== undefined && <p className="pk-status" role="status">{status}</p>}
          {footer ?? (cta && <PriceButton {...cta} />)}
        </div>
      )}
    </aside>
  )
}
