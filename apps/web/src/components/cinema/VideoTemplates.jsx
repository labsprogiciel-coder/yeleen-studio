import { useEffect, useMemo, useRef, useState } from 'react'
import icon from '../../assets/brand/qreativ-icon-tangerine.svg'
import Icon from '../../lib/icons.jsx'
import { Amount } from '../Cauri.jsx'
import { categoryLabel, templateCost } from '../../lib/templates.js'
import { needsShort, todoText } from '../../lib/templateRun.js'

const PAGE = 12 // cartes montrées avant « Voir plus »
/** Proportions de la vidéo (« 9:16 » → [9, 16]) ; 16:9 si le format est « auto » ou inconnu. */
const dims = (ratio) => (/^\d+:\d+$/.test(ratio ?? '') ? ratio.split(':').map(Number) : [16, 9])
const aspect = (ratio) => dims(ratio).join(' / ')
const COL = 250 // largeur minimale d'une colonne (sur une carte basse, la description cède la place : voir studio.css)
const GAP = 12
const ROW = 8 // cartes d'une rangée de catégorie, avant « Voir tout »
const BANNER_KEY = 'qv.tpl-banner' // bandeau d'accueil fermé (pour ce navigateur)

/**
 * Grille des cartes, chacune au format de sa vidéo : les cartes vont, dans l'ordre, dans la colonne la moins haute (autant de
 * colonnes que la largeur en permet), pour que les verticales et les horizontales se mêlent sans trous.
 */
export function VideoGrid({ templates, onPick, selectedId = null }) {
  const box = useRef(null)
  const [cols, setCols] = useState(2)
  useEffect(() => {
    const el = box.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(([e]) => setCols(Math.max(1, Math.floor((e.contentRect.width + GAP) / (COL + GAP)))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const columns = useMemo(() => {
    const out = Array.from({ length: cols }, () => ({ h: 0, items: [] }))
    for (const t of templates) {
      const c = out.reduce((a, b) => (b.h < a.h ? b : a))
      const [w, h] = dims(t.ratio)
      c.items.push(t); c.h += h / w
    }
    return out
  }, [templates, cols])
  return (
    <div className="cx-vts" ref={box} style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
      {columns.map((c, i) => <ul key={i} className="cx-vcol">{c.items.map((t) => <TemplateVideoCard key={t.id} t={t} onPick={onPick} selected={t.id === selectedId} />)}</ul>)}
    </div>
  )
}
/**
 * Carte d'une vidéo à refaire, au format de sa vidéo (9:16 pour une verticale) : la vidéo seule, qui remplit la carte (sa première
 * image au repos). Au survol ou au focus, elle se lit sans le son et laisse paraître le titre, la description, ce qu'il faut fournir et
 * « Utiliser ce modèle » (avec le prix). Sur écran tactile, ces textes restent visibles.
 */
export function TemplateVideoCard({ t, onPick, selected = false }) {
  const v = useRef(null)
  const play = () => { const el = v.current; if (el && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) el.play().catch(() => {}) }
  const stop = (e) => { if (e?.currentTarget.contains(e.relatedTarget)) return; const el = v.current; if (el) { el.pause(); el.currentTime = 0.1 } } // revient à la première image
  const id = `cx-vt-${t.id}`
  const needs = needsShort(t)
  return (
    <li className={`cx-vt${selected ? ' on' : ''}`} style={{ aspectRatio: aspect(t.ratio) }} onMouseEnter={play} onMouseLeave={stop} onFocus={play} onBlur={stop} aria-labelledby={id}>
      <video ref={v} src={`${t.video}#t=0.1`} muted loop playsInline preload="metadata" aria-hidden="true" tabIndex={-1} />
      <span className="cx-by"><img src={icon} alt="" width="18" height="18" />Par Qreativ</span>
      {selected && <span className="cx-vt-sel">Sélectionnée</span>}
      <div className="cx-vt-over">
        <h3 id={id}>{t.name}</h3>
        {t.blurb && <p>{t.blurb}</p>}
        <small className="cx-vt-need">{needs.length ? <>Il vous faut : <b>{needs.join(' · ')}</b></> : 'Rien à fournir : vous générez directement'}</small>
        <button type="button" onClick={() => onPick(t)} aria-describedby={id} aria-pressed={selected}>
          {selected ? 'Sélectionnée' : 'Utiliser ce modèle'}<span className="cx-vt-price"><Amount n={templateCost(t)} word /></span>
        </button>
      </div>
    </li>
  )
}

/** Lecture et écriture prudentes du stockage du navigateur (navigation privée, données bloquées : on fait sans). */
const readFlag = (k) => { try { return window.localStorage.getItem(k) === '1' } catch { return false } }
const writeFlag = (k) => { try { window.localStorage.setItem(k, '1') } catch { /* sans stockage, le bandeau reviendra */ } }

/** Bandeau d'accueil de l'onglet Modèles : ce qu'est un modèle, en une phrase ; se ferme (et reste fermé sur ce navigateur). */
function Banner() {
  const [closed, setClosed] = useState(() => readFlag(BANNER_KEY))
  if (closed) return null
  return (
    <section className="cx-tban" aria-labelledby="cx-tban-h">
      <div>
        <h2 id="cx-tban-h">Refaites une vidéo qui marche</h2>
        <p>Choisissez une vidéo, ajoutez votre photo ou quelques mots : le modèle, la consigne et les réglages sont déjà prêts. Le prix est affiché avant de générer.</p>
      </div>
      <button type="button" className="cx-tban-x" aria-label="Fermer le bandeau" onClick={() => { writeFlag(BANNER_KEY); setClosed(true) }}><Icon name="close" size={16} /></button>
    </section>
  )
}

/** Une rangée d'une catégorie : son nom, le nombre de vidéos, « Voir tout », et les premières cartes qui défilent de côté. */
function CategoryRow({ cat, items, onAll, onPick, selectedId }) {
  const h = `cx-tr-${cat || 'autres'}`
  return (
    <section className="cx-sec cx-trow" aria-labelledby={h}>
      <div className="cx-sec-h">
        <h2 id={h}>{categoryLabel(cat)} <small>{items.length}</small></h2>
        {items.length > ROW && <button type="button" className="cx-all" onClick={onAll}>Voir tout<Icon name="chevR" size={14} /></button>}
      </div>
      <ul className="cx-vrow">{items.slice(0, ROW).map((t) => <TemplateVideoCard key={t.id} t={t} onPick={onPick} selected={t.id === selectedId} />)}</ul>
    </section>
  )
}

/**
 * Onglet Modèles : le bandeau d'accueil, puis une rangée par catégorie (les plus fournies d'abord). « Voir tout » ouvre la catégorie en
 * grille, par pages, avec un retour aux rangées.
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
        <VideoGrid templates={list.slice(0, shown)} onPick={onPick} selectedId={selectedId} />
        {list.length > shown && <button type="button" className="cx-more" onClick={() => setShown((n) => n + PAGE)}>Voir plus</button>}
      </section>
    )
  }
  return (
    <>
      <Banner />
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
