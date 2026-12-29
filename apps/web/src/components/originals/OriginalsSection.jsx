import { useEffect, useRef, useState } from 'react'
import { useAuthState } from '../../lib/auth.jsx'
import { startLink } from '../../lib/promptLink.js'
import SectionHead from '../landing/SectionHead.jsx'
import { SERIES, offsetOf, playable, serieById, shortLabel, wrapIndex } from './series.js'
import EpisodePlayer from './EpisodePlayer.jsx'
import { ChevronIcon, STARTER, typo } from './shared.jsx'
import '../../styles/originals.css'

const dotId = (id) => `oc-dot-${id}`

/**
 * Qreativ Originals : les séries faites avec le studio, dans un carrousel en boucle. La série du centre est un lecteur, ses voisines
 * dépassent de chaque côté. On change de série par les flèches, les points (motif ARIA « tabs » : flèches du clavier, Début, Fin),
 * un clic sur une voisine ou un balayage du doigt ; jamais tout seul. L'événement `qreativ:open-serie` (detail.id, envoyé par
 * l'en-tête) amène une série au centre et la lance ; avec detail.play à false (lien du haut de page), elle est seulement montrée.
 */
export default function OriginalsSection() {
  const { signedIn } = useAuthState()
  const create = startLink(STARTER, 'video', signedIn) // le studio avec l'idée en mode vidéo, ou l'inscription qui y ramène
  const n = SERIES.length
  const [view, setView] = useState({ cur: 0, from: 0 })
  const [auto, setAuto] = useState(null) // { id, at } : série demandée par l'en-tête
  const [say, setSay] = useState('') // annonce des flèches et du balayage (les points s'annoncent seuls)
  const touch = useRef(null)
  const { cur, from } = view

  const show = (k) => { setAuto(null); setView((v) => (v.cur === k ? v : { cur: k, from: v.cur })) }
  const go = (i, focus) => {
    const k = wrapIndex(i, n)
    show(k)
    if (focus) { setSay(''); document.getElementById(dotId(SERIES[k].id))?.focus({ preventScroll: true }) } else setSay(`${SERIES[k].title}, série ${k + 1} sur ${n}`)
  }

  useEffect(() => {
    const onEvent = (e) => {
      const s = serieById(e.detail?.id)
      if (!s) return
      go(SERIES.indexOf(s))
      if (e.detail.play !== false && playable(s).length) setAuto({ id: s.id, at: Date.now() })
    }
    window.addEventListener('qreativ:open-serie', onEvent)
    return () => window.removeEventListener('qreativ:open-serie', onEvent)
  }, [])

  const onKey = (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return // Alt+flèche : page précédente du navigateur, pas une autre série
    const k = { ArrowRight: cur + 1, ArrowLeft: cur - 1, Home: 0, End: n - 1 }[e.key]
    if (k === undefined) return
    e.preventDefault()
    go(k, true)
  }
  // Balayage du doigt : à l'horizontale seulement, et pas depuis la barre de progression.
  const onTouchStart = (e) => { touch.current = e.touches.length === 1 && e.target.tagName !== 'INPUT' ? [e.touches[0].clientX, e.touches[0].clientY] : null }
  const onTouchEnd = (e) => {
    const t = touch.current
    touch.current = null
    if (!t || n < 2 || document.fullscreenElement) return
    const dx = e.changedTouches[0].clientX - t[0]
    if (Math.abs(dx) > 48 && Math.abs(dx) > 1.5 * Math.abs(e.changedTouches[0].clientY - t[1])) go(cur + (dx < 0 ? 1 : -1))
  }

  return (
    <section id="originals" className="sec" aria-labelledby="og-title">
      <div className="wrap">
        <SectionHead id="og-title" title="Fait avec Qreativ" sub="Des séries originales, réalisées de bout en bout dans le studio." />
      </div>
      <div className="oc-trk" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd} onTouchCancel={() => { touch.current = null }}>
        {SERIES.map((s, k) => {
          const off = offsetOf(k, cur, n)
          const on = k === cur
          // Passée d'un bord à l'autre (boucle) : elle réapparaît en fondu au lieu de traverser l'écran.
          const jump = Math.abs(off - offsetOf(k, from, n)) > 1
          return (
            <article key={s.id} className={`oc${on ? ' on' : ''}${jump ? ' jump' : ''}${Math.abs(off) > 1 ? ' out' : ''}`} style={{ '--off': off }}
              id={on ? 'oc-panel' : undefined} role={on && n > 1 ? 'tabpanel' : undefined} aria-labelledby={on && n > 1 ? dotId(s.id) : undefined}
              aria-hidden={on ? undefined : true} onClick={on ? undefined : () => go(k)}>
              <img src={s.poster} alt="" width="1280" height="720" loading="lazy" decoding="async" />
              {on && playable(s).length > 0
                ? <EpisodePlayer serie={s} create={create} auto={auto?.id === s.id ? auto.at : 0} />
                : (
                  <div className="pl-x">
                    <span className="ol">Qreativ <i>Originals</i></span>
                    <h3 className="disp">{s.title}</h3>
                    <p>{on ? typo(s.pitch) : shortLabel(s)}</p>
                  </div>
                )}
            </article>
          )
        })}
      </div>
      {n > 1 && (
        <div className="oc-ctl">
          <button type="button" className="oc-arr" aria-label={`Série précédente : ${SERIES[wrapIndex(cur - 1, n)].title}`} aria-controls="oc-panel" onClick={() => go(cur - 1)}><ChevronIcon back /></button>
          <div className="oc-dots" role="tablist" aria-label="Séries Originals" onKeyDown={onKey}>
            {SERIES.map((s, k) => (
              <button key={s.id} id={dotId(s.id)} type="button" role="tab" aria-label={s.title} title={s.title} aria-selected={k === cur} aria-controls="oc-panel"
                tabIndex={k === cur ? 0 : -1} onClick={() => { setSay(''); show(k) }} />
            ))}
          </div>
          <button type="button" className="oc-arr" aria-label={`Série suivante : ${SERIES[wrapIndex(cur + 1, n)].title}`} aria-controls="oc-panel" onClick={() => go(cur + 1)}><ChevronIcon /></button>
          <p className="sr-only" aria-live="polite">{say}</p>
        </div>
      )}
    </section>
  )
}
