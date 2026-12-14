import { useEffect, useRef, useState } from 'react'
import { SERIES, playable, serieById, shortLabel, tagLabel, wrapIndex } from './series.js'
import { ChevronIcon, PauseIcon, PlayIcon, typo, useTrailerOk } from './shared.jsx'
import useEdgeFade from '../../lib/useEdgeFade.js'

// Onglet d'une série, et sa place dans la liste qui défile à l'horizontale (téléphone) sans faire défiler la page. La marge
// dépasse le bord estompé (28 px, cf. originals.css) : l'onglet choisi reste net même s'il reste des séries derrière.
const tabId = (id) => `os-tab-${id}`
function reveal(list, el) {
  if (!list || !el) return
  const l = list.getBoundingClientRect()
  const r = el.getBoundingClientRect()
  if (r.left < l.left + 32) list.scrollLeft -= l.left + 32 - r.left
  else if (r.right > l.right - 32) list.scrollLeft += r.right - l.right + 32
}

/**
 * Vitrine des Originals : une série à la fois. Les onglets (motif ARIA « tabs » : flèches gauche et droite, Début, Fin) et les
 * flèches précédente / suivante changent de série, sans rotation automatique ; la scène montre l'affiche, et par-dessus la
 * bande-annonce muette en boucle quand c'est permis (useTrailerOk) et que la scène est à l'écran. À côté, les épisodes.
 * `id` : série montrée (tenue par la section) ; `onPick(id)` en change ; `onOpen(n, el, via)` ouvre la fenêtre de lecture ;
 * `busy` : fenêtre ouverte, la bande-annonce se tait ; `mainRef` : le bouton « Regarder », qui reprend le focus à la fermeture.
 */
export default function Showcase({ id, onPick, onOpen, busy, mainRef }) {
  const serie = serieById(id) ?? SERIES[0]
  const n = SERIES.length
  const i = SERIES.indexOf(serie)
  const first = playable(serie)[0]
  const live = serie.status === 'live' && Boolean(first)
  const ok = useTrailerOk()
  const [list, fade] = useEdgeFade([n], 5) // onglets : bord estompé du côté où il reste des séries (5 px : marge de l'anneau de focus)
  const stage = useRef(null)
  const vid = useRef(null)
  const [seen, setSeen] = useState(false) // scène assez visible à l'écran
  const [awake, setAwake] = useState(true) // onglet du navigateur au premier plan
  const [stopped, setStopped] = useState(false) // mise en pause par la personne : le reste, même d'une série à l'autre
  const [playing, setPlaying] = useState(null) // série dont la bande-annonce a démarré (elle passe alors devant l'affiche)
  const [say, setSay] = useState('') // annonce des flèches pour les lecteurs d'écran (les onglets s'annoncent seuls)
  // Fondu : l'affiche de la série d'avant reste dessous pendant que la nouvelle apparaît (état ajusté au rendu, sans effet).
  // La nouvelle bande-annonce repart cachée : elle n'apparaît, en fondu, qu'une fois lancée.
  const [view, setView] = useState({ id: serie.id, from: null })
  if (view.id !== serie.id) { setView({ id: serie.id, from: view.id }); setPlaying(null) }
  const from = view.from && serieById(view.from)
  const trailer = ok && live && Boolean(serie.trailer)

  useEffect(() => {
    const el = stage.current
    if (!el || typeof IntersectionObserver === 'undefined') return undefined
    const io = new IntersectionObserver(([e]) => setSeen(e.isIntersecting && e.intersectionRatio >= 0.4), { threshold: [0, 0.4] })
    io.observe(el)
    const vis = () => setAwake(document.visibilityState !== 'hidden')
    document.addEventListener('visibilitychange', vis)
    return () => { io.disconnect(); document.removeEventListener('visibilitychange', vis) }
  }, [])

  // Lecture seulement quand tout le permet ; sinon en pause. Rien n'est téléchargé avant (preload="none"), et le départ attend
  // un instant : passer vite d'une série à l'autre ne charge pas leurs bandes-annonces.
  const want = trailer && seen && awake && !stopped && !busy
  useEffect(() => {
    const v = vid.current
    if (!v) return undefined
    if (!want) { v.pause(); return undefined }
    let alive = true
    const t = setTimeout(() => {
      v.muted = true
      v.play().then(() => { if (alive) setPlaying(serie.id) }).catch(() => {})
    }, 400)
    return () => { alive = false; clearTimeout(t) }
  }, [want, serie.id])

  // Série changée d'ailleurs (en-tête, fenêtre de lecture, flèches) : son onglet reste visible dans la liste.
  useEffect(() => { reveal(list.current, document.getElementById(tabId(serie.id))) }, [serie.id])
  // Police du site chargée après coup : la largeur des onglets change, les bords estompés sont remesurés.
  useEffect(() => { document.fonts?.ready.then(fade) }, [fade])

  const go = (k, focus) => {
    const t = SERIES[wrapIndex(k, n)]
    onPick(t.id)
    if (focus) { setSay(''); document.getElementById(tabId(t.id))?.focus({ preventScroll: true }) } else setSay(`${t.title}, série ${wrapIndex(k, n) + 1} sur ${n}`)
  }
  const onKey = (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return // Alt+flèche : page précédente du navigateur, pas une autre série
    const k = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: n - 1 }[e.key]
    if (k === undefined) return
    e.preventDefault()
    go(k, true)
  }
  const prev = SERIES[wrapIndex(i - 1, n)]
  const next = SERIES[wrapIndex(i + 1, n)]

  return (
    <div className="os">
      {n > 1 && (
        <div className="os-bar">
          <div ref={list} className="os-tabs" role="tablist" aria-label="Séries Originals" onKeyDown={onKey} onScroll={fade}>
            {SERIES.map((s) => {
              const sel = s.id === serie.id
              return (
                <button key={s.id} id={tabId(s.id)} type="button" role="tab" className="os-tab" aria-selected={sel} aria-controls="os-panel"
                  tabIndex={sel ? 0 : -1} onClick={() => { setSay(''); onPick(s.id) }}>
                  <img src={s.thumb} alt="" width="480" height="270" loading="lazy" decoding="async" />
                  <span><b>{s.title}</b><small>{shortLabel(s)}</small></span>
                </button>
              )
            })}
          </div>
          <div className="os-nav">
            <button type="button" className="os-arr" aria-label={`Série précédente : ${prev.title}`} aria-controls="os-panel" onClick={() => go(i - 1)}>
              <ChevronIcon back />
            </button>
            <span className="os-count" aria-hidden="true"><b>{i + 1}</b> / {n}</span>
            <button type="button" className="os-arr" aria-label={`Série suivante : ${next.title}`} aria-controls="os-panel" onClick={() => go(i + 1)}>
              <ChevronIcon />
            </button>
          </div>
          <p className="sr-only" aria-live="polite">{say}</p>
        </div>
      )}

      <div id="os-panel" className="os-panel" role={n > 1 ? 'tabpanel' : undefined} aria-labelledby={n > 1 ? tabId(serie.id) : undefined}>
        <div ref={stage} className="os-stage">
          <div className="os-media">
            {from && <img className="os-under" src={from.poster} alt="" width="1280" height="720" decoding="async" />}
            {/* Une couche par série (key) : elle apparaît en fondu sur la précédente ; sa bande-annonce n'est jamais réutilisée. */}
            <div key={serie.id} className="os-layer">
              <img src={serie.poster} alt="" width="1280" height="720" loading="lazy" decoding="async" />
              {trailer && (
                <video ref={vid} className={playing === serie.id ? 'on' : ''} src={serie.trailer} muted loop playsInline preload="none"
                  aria-hidden="true" tabIndex={-1} width="1280" height="720" />
              )}
            </div>
          </div>
          <div key={serie.id} className="os-copy">
            <span className={`os-tag${live ? ' new' : ''}`}>{tagLabel(serie)}</span>
            <h3 className="disp">{serie.title}</h3>
            <p>{typo(serie.pitch)}</p>
            {live && (
              <button ref={mainRef} type="button" className="cta os-go" aria-haspopup="dialog" onClick={(e) => onOpen(first.n, e.currentTarget, 'showcase')}>
                <PlayIcon size={20} />
                <span>Regarder l’épisode {first.n}<span className="sr-only"> de {serie.title}</span></span>
              </button>
            )}
          </div>
          {trailer && (
            <button type="button" className="os-pause" onClick={() => setStopped((v) => !v)}
              aria-label={stopped ? 'Relancer la bande-annonce' : 'Mettre en pause la bande-annonce'}>
              {stopped ? <PlayIcon size={18} /> : <PauseIcon />}
            </button>
          )}
        </div>

        <div className="os-eps">
          <h4 id="os-eps-h">Épisodes <span>{serie.episodes.length}</span></h4>
          <ul key={serie.id} className="os-list" role="list" aria-labelledby="os-eps-h">
            {serie.episodes.map((e) => {
              const can = live && e.src && !e.soon
              const inner = (
                <>
                  <span className="os-th">
                    {can ? <img src={e.thumb} alt="" width="480" height="270" loading="lazy" decoding="async" /> : <span className="os-ph" />}
                    {can && <span className="os-th-p"><PlayIcon size={16} /></span>}
                  </span>
                  <span className="os-ep-t">
                    <small>Épisode {e.n}{can ? '' : ' · Bientôt'}</small>
                    <b>{e.title}</b>
                  </span>
                  {can && <em><span aria-hidden="true">{e.duration} s</span><span className="sr-only">{e.duration} secondes</span></em>}
                </>
              )
              return (
                <li key={e.n}>
                  {can
                    ? <button type="button" className="os-ep" aria-haspopup="dialog" onClick={(ev) => onOpen(e.n, ev.currentTarget, 'episode')}>{inner}</button>
                    : <div className="os-ep soon">{inner}</div>}
                </li>
              )
            })}
          </ul>
        </div>
      </div>
    </div>
  )
}
