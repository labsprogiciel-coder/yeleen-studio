import { useMemo, useRef, useState } from 'react'
import Icon from '../../lib/icons.jsx'
import { Amount } from '../Cauri.jsx'
import { categoryLabel, templateCost } from '../../lib/templates.js'
import { needsShort, todoText } from '../../lib/templateRun.js'

const PAGE = 12 // cartes montrées avant « Voir plus »
/** Proportions de la vidéo (« 9:16 » → [9, 16]) ; 16:9 si le format est « auto » ou inconnu. */
const dims = (ratio) => (/^\d+:\d+$/.test(ratio ?? '') ? ratio.split(':').map(Number) : [16, 9])
const aspect = (ratio) => dims(ratio).join(' / ')
const ROW = 4 // cartes d'une rangée de catégorie (une ligne sur grand écran), avant « Voir tout »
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
 * Tuile d'une vidéo à refaire, dans les rangées et une catégorie ouverte (planche Modèles) : la vidéo dans un cadre de hauteur fixe
 * (première image au repos, lue sans le son au survol ou au focus), puis le nom, le prix et ce qu'il faut fournir. Toute la vidéo est le
 * bouton « Utiliser ce modèle » : au survol (et sur la tuile choisie), un voile le dit avec ce qu'il faut fournir.
 */
export function TemplateTile({ t, onPick, selected = false }) {
  const v = useRef(null)
  const play = () => { const el = v.current; if (el && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) el.play().catch(() => {}) }
  const stop = () => { const el = v.current; if (el) { el.pause(); el.currentTime = 0.1 } }
  const needs = needsShort(t)
  const needText = needs.length ? needs.join(' · ') : 'Rien à fournir'
  const id = `cx-tt-${t.id}`
  return (
    <li className={`cx-tt${selected ? ' on' : ''}`}>
      <button type="button" className="cx-tt-v" onClick={() => onPick(t)} onMouseEnter={play} onMouseLeave={stop} onFocus={play} onBlur={stop}
        aria-pressed={selected} aria-describedby={id} aria-label={`${selected ? 'Sélectionnée' : 'Utiliser ce modèle'} : ${t.name}`}>
        <video ref={v} src={`${t.video}#t=0.1`} muted loop playsInline preload="metadata" aria-hidden="true" tabIndex={-1} />
        <span className="cx-tt-over" aria-hidden="true">
          <span>Il vous faut : <b>{needText}</b></span>
          <span className="cx-tt-cta">{selected ? 'Sélectionnée' : 'Utiliser ce modèle'}</span>
        </span>
      </button>
      <div className="cx-tt-t"><b title={t.name}>{t.name}</b><span className="cx-tt-price"><Amount n={templateCost(t)} /></span></div>
      <small id={id} className="cx-tt-need">{needText}</small>
    </li>
  )
}

/** Une rangée d'une catégorie : son nom, « Voir tout » et ses premières tuiles, sur une ligne. */
function CategoryRow({ cat, items, onAll, onPick, selectedId }) {
  const h = `cx-tr-${cat || 'autres'}`
  return (
    <section className="cx-sec cx-trow" aria-labelledby={h}>
      <div className="cx-sec-h">
        <h2 id={h}>{categoryLabel(cat)}</h2>
        {items.length > ROW && <button type="button" className="cx-all" onClick={onAll}>Voir tout<Icon name="chevR" size={14} /></button>}
      </div>
      <ul className="cx-tts">{items.slice(0, ROW).map((t) => <TemplateTile key={t.id} t={t} onPick={onPick} selected={t.id === selectedId} />)}</ul>
    </section>
  )
}

/**
 * Onglet Modèles (planche Modèles) : une rangée par catégorie (les plus fournies d'abord). « Voir tout »
 * ouvre la catégorie en grille de tuiles, par pages, avec un retour aux rangées.
 */
export default function VideoTemplates({ templates, onPick, selectedId = null }) {
  const groups = useMemo(() => {
    const by = new Map()
    for (const t of templates) by.set(t.category, [...(by.get(t.category) ?? []), t])
    return [...by].sort((a, b) => b[1].length - a[1].length)
  }, [templates])
  const [cat, setCat] = useState(null)
  const [shown, setShown] = useState(PAGE)
  const open = (c) => { setCat(c); setShown(PAGE) }
  const list = cat == null ? [] : templates.filter((t) => t.category === cat)
  if (cat != null && list.length) {
    return (
      <section className="cx-sec" aria-labelledby="cx-vt-h">
        <div className="cx-sec-h cx-tcat">
          <button type="button" className="cx-all" onClick={() => setCat(null)}><Icon name="chevL" size={14} />Tous les modèles</button>
          <h2 id="cx-vt-h">{categoryLabel(cat)} <small>{list.length}</small></h2>
        </div>
        <ul className="cx-tts">{list.slice(0, shown).map((t) => <TemplateTile key={t.id} t={t} onPick={onPick} selected={t.id === selectedId} />)}</ul>
        {list.length > shown && <button type="button" className="cx-more" onClick={() => setShown((n) => n + PAGE)}>Voir plus</button>}
      </section>
    )
  }
  return (
    <>
      {groups.map(([c, items]) => <CategoryRow key={c ?? ''} cat={c} items={items} onAll={() => open(c)} onPick={onPick} selectedId={selectedId} />)}
    </>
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
