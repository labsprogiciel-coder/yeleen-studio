import { useEffect, useMemo, useRef, useState } from 'react'
import Icon from '../../lib/icons.jsx'
import icon from '../../assets/brand/qreativ-icon-tangerine.svg'
import GenerationTray from '../GenerationTray.jsx'
import { Amount } from '../Cauri.jsx'
import { useJobs } from '../../lib/jobs.jsx'
import { useLibrary } from '../../lib/libraryDialog.jsx'
import useTabKeys from '../../lib/useTabKeys.js'
import { inProject, useProjects } from '../../lib/projects.js'
import { RECIPES, recipeById, recipeCost } from '@studio/catalog/recipes'
import { THUMBS, TOURS, toolById } from './tools.js'
import { GROUPS, allModels, fromTemplate } from '../../lib/modelGroups.js'
import { IMAGE_GROUPS, IMAGE_STARTS } from '../../lib/imageModels.js'
import { AUDIO_GROUPS, AUDIO_STARTS } from '../../lib/audioModels.js'
import { useToast } from '../../lib/toasts.jsx'
import { HAS_SAMPLES, useSamples } from './samples.js'
import ModelLibrary, { ModelTile, PickedTemplate, TemplatesSkeleton, TemplatesBanner } from './VideoTemplates.jsx'
import { SkImg } from '../Skeleton.jsx'

const VIEWS = [{ id: 'creations', icon: 'sparkle', label: 'Créations' }, { id: 'templates', icon: 'layers', label: 'Modèles' }]
const KINDS = ['video', 'image', 'audio'] // ordre d'affichage des créations en cours
/** Images et sons à refaire : la section de l'aperçu, ses thèmes et ses tuiles. */
const STARTS = { image: { title: 'Images à refaire', groups: IMAGE_GROUPS, models: IMAGE_STARTS }, audio: { title: 'Sons à refaire', groups: AUDIO_GROUPS, models: AUDIO_STARTS } }

/** Carte d'un workflow : le titre à gauche, la vignette à droite. */
function TemplateCard({ r, onPick }) {
  return (
    <li>
      <button type="button" className="cx-card" onClick={() => onPick(r.id)}>
        <span className="cx-card-t"><b>{r.name}</b><small><Amount n={recipeCost(r.id)} word /></small></span>
        <span className="cx-card-img">
          <SkImg src={THUMBS[r.id]} loading="lazy" />
          <span className="cx-by"><img src={icon} alt="" width="18" height="18" />Par Qreativ</span>
        </span>
      </button>
    </li>
  )
}

/** Visite guidée de l'outil ouvert : une étape à la fois, avec ses flèches. */
function Tour({ tool }) {
  const t = toolById(tool)
  const r = tool?.startsWith('wf-') ? recipeById(tool) : null
  // Un modèle (workflow) : sa vignette, ce qu'il produit et ce qu'il faut fournir ; un outil : sa visite guidée en étapes.
  const steps = r
    ? [{ img: THUMBS[r.id], title: 'Ce qu’il faut fournir', text: null, need: [...r.photos.map((p) => p.label), ...r.texts.map((x) => x.label + (x.min ? '' : ' (facultatif)'))] }]
    : TOURS[tool]
  const [i, setI] = useState(0)
  useEffect(() => setI(0), [tool])
  if (!t || !steps) return null
  const step = steps[i]
  return (
    <section className="cx-intro" aria-labelledby="cx-intro-h">
      <div className="cx-intro-h">
        <span className={`cx-intro-ic ${t.icon === 'img' ? 'image' : ''}`}>{t.thumb ? <img src={t.thumb} alt="" /> : <Icon name={t.icon} size={20} />}</span>
        <h2 id="cx-intro-h">{t.title}</h2>
      </div>
      <p className="cx-intro-p">{t.desc}</p>
      <div className="cx-deck">
      {steps[i - 1] && <img className="cx-peek prev" src={steps[i - 1].img} alt="" aria-hidden="true" />}
      {steps[i + 1] && <img className="cx-peek next" src={steps[i + 1].img} alt="" aria-hidden="true" />}
      <figure className="cx-step" aria-live="polite">
        <img src={step.img} alt="" />
        <figcaption>
          <b>{step.title}</b>
          {step.text && <span>{step.text}</span>}
          {step.need && <span className="cx-need">{step.need.map((n) => <i key={n}>{n}</i>)}</span>}
        </figcaption>
      </figure>
      </div>
      {steps.length > 1 && <div className="cx-pager">
        <button type="button" onClick={() => setI((n) => n - 1)} disabled={i === 0} aria-label="Étape précédente"><Icon name="chevL" size={16} /></button>
        <span>{i + 1} / {steps.length}</span>
        <button type="button" onClick={() => setI((n) => n + 1)} disabled={i === steps.length - 1} aria-label="Étape suivante"><Icon name="chevR" size={16} /></button>
      </div>}
    </section>
  )
}

/**
 * Zone principale : Créations (les générations en cours et terminées, ou la visite guidée de l'outil tant qu'il n'y en a pas)
 * et Modèles (vidéos à refaire et workflows ensemble, par thème ; la loupe y cherche un modèle). `top` : bandeau au-dessus des créations (avancement d'un modèle
 * lancé). `templates` : les vidéos à refaire (`templatesLoading` : pas encore lues) ; `onRecreate` en ouvre une dans le générateur. `picked` : la vidéo à refaire choisie,
 * lue en tête de Créations ; tant qu'il y en a une, les cartes « Commencer à créer » s'effacent. `tab` : l'onglet du studio ; Image et Audio ont
 * leurs propres modèles, ouverts par `onStart` dans leur outil (`startId` : celui du formulaire ; `shown` : faux quand le téléphone montre le panneau) ; les autres onglets montrent les vidéos.
 * `hideModels` (téléphone, génération en file ou en cours) : la section « Modèles » de Créations laisse la place aux générations.
 */
export default function Showcase({ view, onView, tab, tool, onStart, startId = null, shown = true, hideModels = false, onPickTemplate, templates = [], templatesLoading = false, onRecreate, picked = null, onUnpick, top = null, head = null, result = null }) {
  const { jobs } = useJobs()
  const { openLibrary } = useLibrary()
  const onTabKeys = useTabKeys()
  const { current } = useProjects()
  const toast = useToast()
  const kind = tab === 'image' || (tab === 'audio' && HAS_SAMPLES) ? tab : 'video'
  const starts = STARTS[kind] // absent en vidéo
  const videos = useMemo(() => allModels(templates), [templates])
  const [group, setGroup] = useState(null) // thème ouvert par « Voir tout »
  const [query, setQuery] = useState(null) // recherche d'un modèle ; null : champ fermé
  const lens = useRef(null)
  const body = useRef(null)
  const [was, setWas] = useState(kind)
  if (was !== kind) { setWas(kind); setGroup(null); setQuery(null) } // autre onglet du studio : ses modèles, depuis leur début
  useEffect(() => { body.current?.scrollTo(0, 0) }, [kind])
  const player = useSamples(() => toast('Extrait indisponible pour le moment. Réessayez.'))
  useEffect(() => player.stop, [view, kind, group, query, shown]) // eslint-disable-line react-hooks/exhaustive-deps -- la tuile qui jouait n'est peut-être plus à l'écran
  useEffect(() => { if (view !== 'templates') setQuery(null) }, [view]) // onglet quitté : champ refermé (il prendrait le focus au retour)
  const closeSearch = () => { setQuery(null); lens.current?.focus() }
  const kinds = KINDS.filter((k) => jobs.some((j) => j.kind === k && inProject(j, current)))
  if (result && view === 'creations') {
    return (
      <main className="cx-main is-ot" id="main" tabIndex={-1}>
        {head}
        <div className="cx-view">
          {picked && <PickedTemplate t={picked} onClear={onUnpick} />}
          {result}
        </div>
      </main>
    )
  }
  return (
    <main className="cx-main" id="main" tabIndex={-1}>
      {view === 'templates' && !group && query === null && <div className="cx-mtop"><TemplatesBanner key={kind} kind={kind} /></div>}
      <div className="cx-mbar">
        <div className="cx-views" role="tablist" aria-label="Affichage" onKeyDown={onTabKeys}>
          {VIEWS.map((v) => (
            <button key={v.id} type="button" role="tab" id={`cx-view-${v.id}`} aria-selected={view === v.id} aria-controls="cx-view" tabIndex={view === v.id ? 0 : -1} onClick={() => onView(v.id)}>
              <Icon name={v.icon} size={16} />{v.label}
            </button>
          ))}
        </div>
        {view === 'templates' ? (
          <>
            {query !== null && <input type="search" id="cx-find" className="cx-find" value={query} autoFocus autoComplete="off" enterKeyHint="search" aria-label="Chercher un modèle" placeholder="Chercher un modèle" onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); closeSearch() } }} />}
            <div className="cx-tools">
              <button ref={lens} type="button" className="cx-ib" aria-expanded={query !== null} aria-controls={query !== null ? 'cx-find' : undefined} aria-label={query === null ? 'Chercher un modèle' : 'Fermer la recherche'} title={query === null ? 'Chercher un modèle' : 'Fermer la recherche'} onClick={() => (query === null ? setQuery('') : closeSearch())}><Icon name={query === null ? 'search' : 'close'} size={18} /></button>
            </div>
          </>
        ) : (
          <div className="cx-tools">
            <button type="button" className="cx-ib" aria-haspopup="dialog" aria-label="Mes favoris" title="Mes favoris" onClick={() => openLibrary({ tab: 'favs' })}><Icon name="star" size={18} /></button>
            <button type="button" className="cx-ib" aria-haspopup="dialog" aria-label="Chercher dans la bibliothèque" title="Chercher dans la bibliothèque" onClick={() => openLibrary()}><Icon name="search" size={18} /></button>
          </div>
        )}
      </div>

      <div className="cx-view" ref={body} id="cx-view" role="tabpanel" aria-labelledby={`cx-view-${view}`}>
        {view === 'creations' ? (
          <>
            {top}
            {picked && <PickedTemplate t={picked} onClear={onUnpick} />}
            {kinds.length > 0 ? kinds.map((k) => <GenerationTray key={k} kind={k} className="cx-tray" />) : !picked && <Tour tool={tool} />}
            {starts && !hideModels && (
              <section className="cx-sec" aria-labelledby="cx-st-h">
                <div className="cx-sec-h">
                  <h2 id="cx-st-h">{starts.title}</h2>
                  <button type="button" className="cx-all" onClick={() => onView('templates')}>Tout voir<Icon name="chevR" size={14} /></button>
                </div>
                <ul className="cx-tts">{starts.groups.map((g) => starts.models.find((m) => m.group === g.id)).map((m) => <ModelTile key={m.id} m={m} onPick={onStart} selected={m.id === startId} player={player} />)}</ul>
              </section>
            )}
            {!starts && !picked && !hideModels && <section className="cx-sec" aria-labelledby="cx-new-h">
              <div className="cx-sec-h">
                <h2 id="cx-new-h">{kinds.length ? 'Modèles' : 'Commencer à créer'}</h2>
                <button type="button" className="cx-all" onClick={() => onView('templates')}>Tout voir<Icon name="chevR" size={14} /></button>
              </div>
              {!kinds.length && <p className="cx-sub">Des modèles prêts à l’emploi : une photo ou quelques mots, et le reste se fait seul.</p>}
              <ul className="cx-cards">{RECIPES.slice(0, 3).map((r) => <TemplateCard key={r.id} r={r} onPick={onPickTemplate} />)}</ul>
            </section>}
            {!starts && (templates.length > 0 || templatesLoading) && (
              <section className="cx-sec" aria-labelledby="cx-vt-new-h">
                <div className="cx-sec-h">
                  <h2 id="cx-vt-new-h">Vidéos à refaire</h2>
                  <button type="button" className="cx-all" onClick={() => onView('templates')}>Tout voir<Icon name="chevR" size={14} /></button>
                </div>
                {templatesLoading ? <TemplatesSkeleton /> : <ul className="cx-tts">{templates.slice(0, 4).map((t) => <ModelTile key={t.id} m={fromTemplate(t)} onPick={() => onRecreate(t)} selected={t.id === picked?.id} />)}</ul>}
              </section>
            )}
          </>
        ) : (
          <ModelLibrary key={kind} models={starts?.models ?? videos} groups={starts?.groups ?? GROUPS} player={player} loading={!starts && templatesLoading} group={group} onGroup={setGroup} query={query ?? ''}
            selectedId={starts ? startId : picked?.id ?? (tool?.startsWith('wf-') ? tool : null)} onPick={(m) => (starts ? onStart(m) : m.recipe ? onPickTemplate(m.id) : onRecreate(m.src))} />
        )}
      </div>
    </main>
  )
}
