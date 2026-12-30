import { useEffect, useRef, useState } from 'react'
import Icon from '../../lib/icons.jsx'
import { jetons } from '../../lib/jobs.jsx'
import { Amount } from '../Cauri.jsx'
import { GROUPS, ROW, searchModels } from '../../lib/modelGroups.js'
import { todoText } from '../../lib/templateRun.js'
import { THUMBS } from './tools.js'
import { Sk, SkImg, useSkVideo } from '../Skeleton.jsx'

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
 * trois étapes (sur téléphone, une phrase courte sans les étapes) ; se ferme (et reste fermé sur ce navigateur).
 */
export function TemplatesBanner() {
  const [closed, setClosed] = useState(() => readFlag(BANNER_KEY))
  if (closed) return null
  return (
    <section className="cx-tban" aria-labelledby="cx-tban-h">
      <h2 id="cx-tban-h">Une vidéo qui marche. Votre visage dedans.</h2>
      <p className="cx-tban-l">Choisissez une vidéo déjà réussie, ajoutez votre photo : plan, modèle et réglages sont repris tels quels.</p>
      <p className="cx-tban-s">Choisissez un modèle, ajoutez votre photo, générez.</p>
      <ol className="cx-tban-steps">
        {STEPS.map((st) => <li key={st.title}><span aria-hidden="true"><Icon name={st.icon} size={18} /></span><b>{st.title}</b><small>{st.text}</small></li>)}
      </ol>
      <button type="button" className="cx-tban-x" aria-label="Fermer le bandeau" onClick={() => { writeFlag(BANNER_KEY); setClosed(true) }}><Icon name="close" size={16} /></button>
    </section>
  )
}

/** Vrai dès que l'élément approche de l'écran : une vidéo hors champ ne se télécharge pas. */
function useNear(ref) {
  const [near, setNear] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || near) return undefined
    if (typeof IntersectionObserver === 'undefined') { setNear(true); return undefined }
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) setNear(true) }, { rootMargin: '200px', scrollMargin: '200px' })
    io.observe(el)
    return () => io.disconnect()
  }, [ref, near])
  return near
}

/** Vidéo d'une tuile : une image fixe au repos, lue sans le son tant que `playing`. */
function TileVideo({ m, box, playing }) {
  const v = useRef(null)
  const near = useNear(box)
  const [sk, onVideo] = useSkVideo()
  useEffect(() => {
    const el = v.current
    if (!el || !near || !playing || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined
    el.play().catch(() => {})
    return () => { el.pause(); el.currentTime = m.still }
  }, [near, playing, m.still])
  return <>{sk}<video ref={v} src={near ? `${m.video}#t=${m.still}` : undefined} muted loop playsInline preload="metadata" aria-hidden="true" tabIndex={-1} {...onVideo} /></>
}

/**
 * Tuile d'un modèle (voir lib/modelGroups.js), dans l'onglet Modèles et l'aperçu de Créations : la vidéo (lue au survol ou au focus) ou la vignette,
 * et son prix en pastille ; ni titre ni description dessous (le nom reste lu par les lecteurs d'écran). Toute l'image est le bouton
 * « Utiliser ce modèle » : au survol (et sur la tuile choisie), un voile le dit avec ce qu'il faut fournir.
 */
export function ModelTile({ m, onPick, selected = false }) {
  const box = useRef(null)
  const [playing, setPlaying] = useState(false)
  const on = () => setPlaying(true)
  const off = () => setPlaying(false)
  const id = `cx-tt-${m.id}`
  const price = m.cost == null ? '' : `, ${jetons(m.cost)} cauri${m.cost >= 2 ? 's' : ''}`
  return (
    <li className={`cx-tt${selected ? ' on' : ''}`}>
      <button ref={box} type="button" className="cx-tt-v" onClick={() => onPick(m)} onMouseEnter={on} onMouseLeave={off} onFocus={on} onBlur={off}
        aria-pressed={selected} aria-describedby={id} aria-label={`${selected ? 'Modèle choisi' : 'Utiliser ce modèle'} : ${m.name}${price}`}>
        {m.video ? <TileVideo m={m} box={box} playing={playing} /> : <SkImg src={THUMBS[m.id]} loading="lazy" />}
        {m.cost != null && <span className="cx-tt-price"><Amount n={m.cost} /></span>}
        <span className="cx-tt-over" aria-hidden="true">
          <span>Il vous faut : <b>{m.need}</b></span>
          <span className="cx-tt-cta">{selected ? 'Modèle choisi' : 'Utiliser ce modèle'}</span>
        </span>
      </button>
      <span id={id} className="sr-only">{m.need}</span>
    </li>
  )
}

const GREY = [0, 1, 2, 3].map((i) => <li key={i} className="cx-tt" aria-hidden="true"><Sk className="cx-tt-v" /></li>)

/** Quatre tuiles grises, à la place des vidéos à refaire pas encore lues (aperçu de Créations). */
export function TemplatesSkeleton() {
  return (
    <ul className="cx-tts">
      <li className="sr-only" role="status">Chargement des vidéos à refaire…</li>
      {GREY}
    </ul>
  )
}

/**
 * Onglet Modèles : une rangée par thème (les moins chers d'abord ; sur téléphone elle défile de côté) avec « Voir tout », qui ouvre le thème
 * entier (`group`, `onGroup`) ; une recherche (`query`) montre ce qu'elle trouve dans tous les thèmes. `loading` : la même page en gris.
 */
export default function ModelLibrary({ models, loading = false, group = null, onGroup, query = '', selectedId = null, onPick }) {
  const box = useRef(null)
  const was = useRef(group)
  // Thème ouvert : on repart du haut, sur son bouton de retour ; refermé : retour à son « Voir tout ».
  useEffect(() => {
    const from = was.current
    was.current = group
    if (from === group || !box.current) return
    if (!group) { box.current.querySelector(`[data-group="${from}"]`)?.focus(); return }
    box.current.querySelector('.cx-mback')?.focus({ preventScroll: true })
    box.current.scrollIntoView({ block: 'start' })
  }, [group])
  const tiles = (list) => list.map((m) => <ModelTile key={m.id} m={m} onPick={onPick} selected={m.id === selectedId} />)
  const q = query.trim()
  // Recherche modifiée : ses résultats se lisent depuis le haut (sur téléphone, c'est la page qui défile et le champ est déjà en haut).
  useEffect(() => { if (q) box.current?.closest('.cx-view')?.scrollTo(0, 0) }, [q])
  // Vidéos pas encore lues : la recherche montre déjà les workflows trouvés, sans conclure trop tôt qu'il n'y a rien.
  const found = q ? searchModels(models, q) : []
  if (found.length || (!loading && (q || group))) {
    const list = q ? found : models.filter((m) => m.group === group)
    return (
      <section className="cx-mods" aria-label={q ? 'Modèles trouvés' : GROUPS.find((g) => g.id === group)?.name} ref={box}>
        {q
          ? <p className={list.length ? 'sr-only' : 'cx-none'} role="status">{list.length ? `${list.length} modèle${list.length > 1 ? 's' : ''}` : 'Aucun modèle à ce nom.'}</p>
          : <button type="button" className="cx-mback" aria-label={`${GROUPS.find((g) => g.id === group)?.name} : revenir à tous les modèles`} onClick={() => onGroup(null)}><Icon name="chevL" size={18} />{GROUPS.find((g) => g.id === group)?.name}</button>}
        <ul className="cx-mgrid">{tiles(list)}</ul>
      </section>
    )
  }
  return (
    <div className="cx-mods" ref={box}>
      {loading && <p className="sr-only" role="status">Chargement des modèles…</p>}
      {GROUPS.map((g) => {
        const list = loading ? [] : models.filter((m) => m.group === g.id)
        if (!loading && !list.length) return null
        return (
          <section key={g.id} className="cx-mrow" aria-labelledby={`cx-mg-${g.id}`}>
            <div className="cx-sec-h">
              <h2 id={`cx-mg-${g.id}`}>{g.name}</h2>
              {list.length > 3 && <button type="button" className="cx-all" data-group={g.id} aria-label={`Voir tout : ${g.name}`} onClick={() => onGroup(g.id)}>Voir tout<Icon name="chevR" size={14} /></button>}
            </div>
            <ul className="cx-mstrip">{loading ? GREY : tiles(list.slice(0, ROW))}</ul>
          </section>
        )
      })}
    </div>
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
