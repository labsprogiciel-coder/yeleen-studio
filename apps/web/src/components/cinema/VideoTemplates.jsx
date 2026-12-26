import { useEffect, useMemo, useRef, useState } from 'react'
import Icon from '../../lib/icons.jsx'
import { Amount } from '../Cauri.jsx'
import { categoryLabel, templateCost } from '../../lib/templates.js'
import { needsShort, todoText } from '../../lib/templateRun.js'
import { Sk, useSkVideo } from '../Skeleton.jsx'

const PAGE = 12 // cartes montrées avant « Voir plus »
/** Proportions de la vidéo (« 9:16 » → [9, 16]) ; 16:9 si le format est « auto » ou inconnu. */
const dims = (ratio) => (/^\d+:\d+$/.test(ratio ?? '') ? ratio.split(':').map(Number) : [16, 9])
const aspect = (ratio) => dims(ratio).join(' / ')
const BANNER_KEY = 'qv.tpl-banner' // bandeau d'accueil fermé (pour ce navigateur)

/** Lecture et écriture prudentes du stockage du navigateur (navigation privée, données bloquées : on fait sans). */
const readFlag = (k) => { try { return window.localStorage.getItem(k) === '1' } catch { return false } }
const writeFlag = (k) => { try { window.localStorage.setItem(k, '1') } catch { /* sans stockage, le bandeau reviendra */ } }

const STEPS = [
  { icon: 'layers', title: '1. Choisissez un modèle', text: 'Le prix est affiché' },
  { icon: 'upload', title: '2. Ajoutez votre photo', text: 'Le reste est déjà réglé' },
  { icon: 'sparkle', title: '3. Générez', text: 'Payez en cauris' },
]

/**
 * Bandeau d'accueil de l'onglet Modèles (planche Modèles), au-dessus des onglets Créations / Modèles (voir Showcase) : la promesse et les
 * trois étapes ; se ferme (et reste fermé sur ce navigateur).
 */
export function TemplatesBanner() {
  const [closed, setClosed] = useState(() => readFlag(BANNER_KEY))
  if (closed) return null
  return (
    <section className="cx-tban" aria-labelledby="cx-tban-h">
      <small className="cx-tban-k">Modèles</small>
      <h2 id="cx-tban-h">Une vidéo qui marche. Votre visage dedans.</h2>
      <p>Choisissez une vidéo déjà réussie, ajoutez votre photo : plan, modèle et réglages sont repris tels quels.</p>
      <ol className="cx-tban-steps">
        {STEPS.map((st) => <li key={st.title}><span aria-hidden="true"><Icon name={st.icon} size={18} /></span><b>{st.title}</b><small>{st.text}</small></li>)}
      </ol>
      <button type="button" className="cx-tban-x" aria-label="Fermer le bandeau" onClick={() => { writeFlag(BANNER_KEY); setClosed(true) }}><Icon name="close" size={16} /></button>
    </section>
  )
}

/**
 * Tuile d'une vidéo à refaire, dans la grille de l'onglet Modèles et l'aperçu de Créations (planche Modèles) : la vidéo dans un cadre de hauteur fixe
 * (première image au repos, lue sans le son au survol ou au focus) et son prix en pastille ; avec `natural` (grille de l'onglet Modèles, en mosaïque), le cadre garde le format de la vidéo au lieu
 * d'une hauteur fixe ; ni titre ni description
 * sous la vidéo (le nom reste lu par les lecteurs d'écran). Toute la vidéo est le
 * bouton « Utiliser ce modèle » : au survol (et sur la tuile choisie), un voile le dit avec ce qu'il faut fournir.
 */
export function TemplateTile({ t, onPick, selected = false, natural = false, onRatio }) {
  const v = useRef(null)
  const [sk, onVideo] = useSkVideo()
  const [real, setReal] = useState(null) // proportions lues sur la vidéo (format « auto » ou mal renseigné)
  const meta = (e) => { const { videoWidth: w, videoHeight: h } = e.currentTarget; if (natural && w && h) { setReal(`${w} / ${h}`); onRatio?.(t.id, h / w) } }
  const play = () => { const el = v.current; if (el && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) el.play().catch(() => {}) }
  const stop = () => { const el = v.current; if (el) { el.pause(); el.currentTime = 0.1 } }
  const needs = needsShort(t)
  const needText = needs.length ? needs.join(' · ') : 'Rien à fournir'
  const id = `cx-tt-${t.id}`
  return (
    <li className={`cx-tt${selected ? ' on' : ''}`}>
      <button type="button" className="cx-tt-v" style={natural ? { aspectRatio: real ?? aspect(t.ratio) } : undefined} onClick={() => onPick(t)} onMouseEnter={play} onMouseLeave={stop} onFocus={play} onBlur={stop}
        aria-pressed={selected} aria-describedby={id} aria-label={`${selected ? 'Sélectionnée' : 'Utiliser ce modèle'} : ${t.name}`}>
        {sk}
        <video ref={v} src={`${t.video}#t=0.1`} muted loop playsInline preload="metadata" aria-hidden="true" tabIndex={-1} onLoadedMetadata={meta} {...onVideo} />
        <span className="cx-tt-price"><Amount n={templateCost(t)} /></span>
        <span className="cx-tt-over" aria-hidden="true">
          <span>Il vous faut : <b>{needText}</b></span>
          <span className="cx-tt-cta">{selected ? 'Sélectionnée' : 'Utiliser ce modèle'}</span>
        </span>
      </button>
      <span id={id} className="sr-only">{needText}</span>
    </li>
  )
}

/** Quatre tuiles grises, à la place des vidéos à refaire pas encore lues. */
export function TemplatesSkeleton() {
  return (
    <ul className="cx-tts">
      <li className="sr-only" role="status">Chargement des vidéos à refaire…</li>
      {[0, 1, 2, 3].map((i) => <li key={i} className="cx-tt" aria-hidden="true"><Sk className="cx-tt-v" /></li>)}
    </ul>
  )
}

/** Nombre de colonnes de la mosaïque d'après la largeur de son conteneur (4, ou 2 sous 720 px). */
function useCols(ref) {
  const [n, setN] = useState(4)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(([e]) => setN(e.contentRect.width < 720 ? 2 : 4))
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])
  return n
}

/**
 * Répartit les tuiles en `n` colonnes, chacune dans la plus courte, dans l'ordre de la liste. Hauteur relative d'une tuile : celle lue
 * sur sa vidéo (`seen`, par id) ou, en attendant, celle du format annoncé.
 */
export function splitCols(list, n, seen = {}) {
  const cols = Array.from({ length: n }, () => ({ h: 0, items: [] }))
  for (const t of list) {
    const [w, h] = dims(t.ratio)
    const c = cols.reduce((a, b) => (b.h < a.h ? b : a))
    c.items.push(t); c.h += seen[t.id] ?? h / w
  }
  return cols.map((c) => c.items)
}

/**
 * Onglet Modèles (planche Modèles) : une seule grille de tuiles en mosaïque (chaque vidéo à son format), sans titre de catégorie. Au-dessus, des filtres en onglets
 * (« Tous », puis les catégories, les plus fournies d'abord) ; « Voir plus » montre la page suivante.
 */
export default function VideoTemplates({ templates, onPick, selectedId = null }) {
  const cats = useMemo(() => {
    const n = new Map()
    for (const t of templates) n.set(t.category ?? null, (n.get(t.category ?? null) ?? 0) + 1)
    return [...n].sort((a, b) => b[1] - a[1]).map(([c]) => c)
  }, [templates])
  const [cat, setCat] = useState(undefined) // undefined : tous
  const [shown, setShown] = useState(PAGE)
  const pick = (c) => { setCat(c); setShown(PAGE) }
  const active = cat === undefined || cats.includes(cat) ? cat : undefined
  const list = active === undefined ? templates : templates.filter((t) => (t.category ?? null) === active)
  const box = useRef(null)
  const [seen, setSeen] = useState({}) // hauteurs relatives lues sur les vidéos
  const onRatio = (id, r) => setSeen((m) => (m[id] === r ? m : { ...m, [id]: r }))
  const cols = splitCols(list.slice(0, shown), useCols(box), seen)
  const tabs = [[undefined, 'Tous'], ...cats.map((c) => [c, categoryLabel(c)])]
  return (
    <section className="cx-sec cx-tlib" aria-label="Modèles" ref={box}>
      {cats.length > 1 && (
        <div className="cx-tfil" role="group" aria-label="Filtrer par catégorie">
          {tabs.map(([c, label]) => (
            <button key={c ?? (c === null ? 'autres' : 'tous')} type="button" aria-pressed={active === c} onClick={() => pick(c)}>{label}</button>
          ))}
        </div>
      )}
      <div className="cx-mas">
        {cols.map((col, i) => (
          <ul key={i} className="cx-mas-c">{col.map((t) => <TemplateTile key={t.id} t={t} onPick={onPick} selected={t.id === selectedId} natural onRatio={onRatio} />)}</ul>
        ))}
      </div>
      {list.length > shown && <button type="button" className="cx-more" onClick={() => setShown((n) => n + PAGE)}>Voir plus</button>}
    </section>
  )
}

/**
 * La vidéo à refaire choisie, en tête de Créations : lisible (commandes, en boucle, sans le son au départ), au format de la vidéo,
 * avec son nom, sa description et ce qu'il reste à faire dans le panneau. `onClear` : ne plus la suivre. `t.preview` : modèle non publié
 * ouvert par l'administration (« Essayer sur mon compte »).
 */
export function PickedTemplate({ t, onClear }) {
  const genjutsu = Boolean(t.genjutsu)
  const vertical = dims(t.ratio)[1] > dims(t.ratio)[0]
  const todo = todoText(t) // d'après les rôles (Genjutsu) ou les entrées à fournir
  return (
    <section className={`cx-picked${vertical ? ' tall' : ''}`} aria-labelledby="cx-picked-h">
      <div className="cx-picked-v" style={{ aspectRatio: aspect(t.ratio) }}>
        <video key={t.id} src={t.video} controls autoPlay muted loop playsInline preload="auto" aria-label={`Vidéo d’exemple : ${t.name}`} />
      </div>
      <div className="cx-picked-t">
        <small>Vidéo à refaire{genjutsu ? (t.genjutsu.tool === 'object-swap' ? ' · votre produit dans la vidéo' : ' · vous dans la vidéo') : ''}</small>
        <h2 id="cx-picked-h">{t.name}</h2>
        {t.preview && <p className="cx-picked-prev" role="note">Aperçu : modèle non publié</p>}
        {t.blurb && <p>{t.blurb}</p>}
        <p className="cx-picked-todo">{todo}</p>
        {onClear && <button type="button" className="cx-picked-x" onClick={onClear}>Choisir une autre vidéo</button>}
      </div>
    </section>
  )
}
