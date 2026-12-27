import { PROJECT_HEADS } from '../../lib/projectHeads.js'
import { Sk } from '../Skeleton.jsx'
import ProjectPanel from './ProjectPanel.jsx'
import Section from './Section.jsx'
import '../../styles/chrome.css' // .sr-only
import '../../styles/project-kit.css'

/**
 * Forme d'un format de projet (podcast, série, faceless, animation) pendant qu'il arrive : ce qu'on sait déjà est écrit (titre, « Modèle »,
 * « Décris ton épisode », « Épisodes »), le reste est gris, à la taille du vrai contenu. Deux moments, le même dessin :
 * - son code se télécharge : `ProjectSkeleton`, à la place de l'écran entier (Cinema.jsx) ;
 * - ses données se lisent : `PanelSkeleton`, `FootSkeleton` et `StageSkeleton`, dans son panneau et sa scène (NarratedPanel.jsx,
 *   NarratedStage.jsx).
 * `kind` : clé de lib/projectHeads.js. Le chargement est dit une fois, par le panneau.
 */
export default function ProjectSkeleton({ kind, compact = false, onBack }) {
  const head = PROJECT_HEADS[kind]
  return (
    <>
      <ProjectPanel id="cx-outils" tabIndex={-1} className={`pk-narrated pk-${kind} pk-fp${compact ? ' pk-compact' : ''} cx-project`} title={head.panelTitle} label={head.title} icon={head.icon}
        onBack={onBack} backName="Retour aux projets vidéo" compactHead={compact} status="" footer={<FootSkeleton />}>
        <PanelSkeleton kind={kind} />
      </ProjectPanel>
      <main id="main" tabIndex={-1} className={`pk-stage pk-narrated pk-${kind} cx-main`}><StageSkeleton kind={kind} /></main>
    </>
  )
}

const many = (n, of) => Array.from({ length: n }, (_, i) => of(i))

/** Corps du panneau : le modèle et ses réglages, le style d'une animation, la description, puis les images ou les fichiers. */
export function PanelSkeleton({ kind }) {
  const head = PROJECT_HEADS[kind]
  return (
    <>
      <p className="sr-only" role="status">{head.loading}</p>
      <div className="pk-fp-model pk-sk-model" aria-hidden="true">
        <div className="pk-fp-modelh"><b>Modèle</b></div>
        <Sk h={50} r={12} />
        <div className="pk-fp-sets">{many(head.sets, (i) => <Sk key={i} h={44} r={10} />)}</div>
      </div>
      {head.style && (
        <div className="pk-fp-style pk-sk-style" aria-hidden="true">
          <div className="pk-sec-head"><b>Style</b></div>
          <div>{many(4, (i) => <span key={i}><Sk h={72} r={10} /><Sk w={64} h={11} r={4} /></span>)}</div>
        </div>
      )}
      <div className="pk-fp-ask" aria-hidden="true"><b>{head.ask}</b><Sk className="pk-sk-box" r={12} /></div>
      {head.blocks === 'files' ? <Sk h={58} r={14} /> : head.blocks === 'photos' ? (
        <div className="pk-fp-photos" aria-hidden="true"><b>{head.cast}</b><div className="pk-fp-grid"><Sk h={60} r={10} style={{ gridColumn: '1/-1' }} /></div></div>
      ) : (
        <div className={`pk-fp-cast${head.blocks === 'duo' ? ' is-duo' : ''}`} aria-hidden="true">
          <div className="pk-fp-filesh"><b>{head.cast}</b></div>
          <ul className="is-empty">{many(2, (i) => <li key={i}><Sk h="100%" r={12} /></li>)}</ul>
        </div>
      )}
      {head.blocks === 'duo' && <Sk h={52} r={12} />}
    </>
  )
}

/** Pied du panneau : la place du bouton Générer. */
export const FootSkeleton = () => <Sk h={52} r={14} />

/** Scène : le lecteur (au cadre du projet, `ratio`) et trois tuiles sous le titre de la grille. */
export function StageSkeleton({ kind, ratio }) {
  const head = PROJECT_HEADS[kind]
  const shape = { '9:16': ' tall', '1:1': ' square' }[ratio ?? head.ratio] ?? ''
  return (
    <>
      <Sk className={`pk-sk-player${shape}`} />
      <div className={['files', 'photos'].includes(head.blocks) ? undefined : 'pk-sk-season'} aria-hidden="true">
        <Section title={head.grid}>
          <ul className="pk-eps" style={{ '--n': 6 }}>
            {many(3, (i) => <li key={i}><span className="pk-ep pk-sk-ep"><Sk className="pk-sk-thumb" /><span className="pk-ep-cap"><Sk w="70%" h={11} r={4} /></span></span></li>)}
          </ul>
        </Section>
      </div>
    </>
  )
}
