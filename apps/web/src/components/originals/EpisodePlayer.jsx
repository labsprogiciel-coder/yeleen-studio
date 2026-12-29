import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { track } from '../../lib/posthog.js'
import { playable } from './series.js'
import { FullIcon, PauseIcon, PlayIcon, RemixIcon, SoundIcon, typo } from './shared.jsx'

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/**
 * Lecteur d'une série, dans la carte du carrousel. Au repos : l'affiche, le titre et l'accroche ; rien n'est téléchargé avant la
 * lecture (preload="none"). Les épisodes s'enchaînent ; après le dernier, l'affiche revient. La lecture s'arrête quand la page
 * est masquée, et quand la carte quitte le centre (le lecteur est alors démonté).
 * `create` : lien du bouton Remix ; `auto` : nombre qui change quand l'en-tête demande cette série (la lecture part aussitôt).
 */
export default function EpisodePlayer({ serie, create, auto = 0 }) {
  const eps = playable(serie)
  const box = useRef(null)
  const vid = useRef(null)
  const toggleRef = useRef(null)
  const chain = useRef(false) // épisode suivant : à lire dès que sa vidéo est en place
  const counted = useRef(false) // ouverture déjà mesurée
  const [k, setK] = useState(0)
  const [started, setStarted] = useState(false) // lecture demandée : l'affiche et le titre laissent la place
  const [shown, setShown] = useState(false) // première image de la vidéo arrivée
  const [playing, setPlaying] = useState(false)
  const [wait, setWait] = useState(false)
  const [failed, setFailed] = useState(false)
  const [muted, setMuted] = useState(false)
  const [time, setTime] = useState(0)
  const [full, setFull] = useState(false)
  const ep = eps[k]
  const len = ep.duration

  const refused = (e) => {
    if (e?.name === 'AbortError') return // lecture interrompue par une pause ou l'épisode suivant
    setPlaying(false); setWait(false)
    if (e?.name !== 'NotAllowedError') setFailed(true) // NotAllowedError : le navigateur attend un geste, un nouveau clic suffit
    if (!vid.current?.currentTime) setStarted(false)
  }
  const play = (via) => {
    const v = vid.current
    setStarted(true); setFailed(false)
    if (v.paused) setWait(true) // déjà en lecture : aucun événement ne viendrait retirer le chargement
    if (v.error) v.load() // après un échec, la vidéo refuse de repartir sans être rechargée
    v.play().catch(refused)
    if (!counted.current) { counted.current = true; track('originals_open', { serie: serie.id, via }) }
  }
  const toggle = () => { if (vid.current.paused) play('showcase'); else vid.current.pause() }
  // Le grand bouton disparaît à la lecture : le focus passe à celui de la barre.
  const focusBar = () => toggleRef.current?.focus({ preventScroll: true })
  const start = () => { play('showcase'); focusBar() }

  useEffect(() => {
    if (!auto) return
    play('header')
    const t = setTimeout(focusBar, 60) // après le saut vers #originals, qui retire le focus
    return () => clearTimeout(t)
  }, [auto]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!chain.current) return
    chain.current = false
    if (document.visibilityState === 'hidden') { setWait(false); return } // page masquée entre deux épisodes : on attend un clic
    vid.current.play().catch(refused)
  }, [k])
  useEffect(() => {
    const v = vid.current
    const hide = () => { if (document.visibilityState === 'hidden') v.pause() }
    const fs = () => setFull(Boolean(document.fullscreenElement) && document.fullscreenElement === box.current)
    document.addEventListener('visibilitychange', hide)
    document.addEventListener('fullscreenchange', fs)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      document.removeEventListener('fullscreenchange', fs)
      v.pause()
    }
  }, [])

  const onEnded = () => {
    setTime(0)
    if (k + 1 < eps.length) { chain.current = true; setWait(true); setK(k + 1); return }
    if (full) document.exitFullscreen?.().catch(() => {})
    vid.current.currentTime = 0
    setK(0); setStarted(false); setShown(false); setPlaying(false)
  }
  const seek = (s) => { const t = Math.min(Math.max(s, 0), len); vid.current.currentTime = t; setTime(t) }
  const onSeekKey = (e) => {
    const d = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5 }[e.key]
    if (!d) return
    e.preventDefault()
    seek(vid.current.currentTime + d)
  }
  const onFull = () => {
    if (full) { document.exitFullscreen().catch(() => {}); return }
    if (!started) play('showcase') // l'affiche est hors du lecteur : sans lecture, l'écran resterait vide
    if (box.current.requestFullscreen) { box.current.requestFullscreen().catch(() => {}); return }
    // iPhone : seule la vidéo passe en plein écran, une fois lancée.
    try { vid.current.webkitEnterFullscreen?.() } catch { /* vidéo pas encore prête */ }
  }

  const label = `${serie.title}, épisode ${ep.n} : ${ep.title}`
  const active = playing || wait
  return (
    <div ref={box} className={`pl${shown ? ' shown' : ''}${active ? ' active' : ''}`}>
      <video ref={vid} src={ep.src} preload="none" playsInline muted={muted} aria-label={label} tabIndex={-1} onClick={toggle}
        onPlay={() => { setStarted(true); setPlaying(true) }} onPause={() => { setPlaying(false); setWait(false) }}
        onPlaying={() => { setShown(true); setWait(false) }} onWaiting={() => setWait(true)}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)} onEnded={onEnded}
        onError={() => { setFailed(true); setStarted(false); setShown(false); setPlaying(false); setWait(false) }} />
      <div className="pl-x">
        <span className="ol">Qreativ <i>Originals{started ? ` · Épisode ${ep.n}` : ''}</i></span>
        <h3 className="disp">{serie.title}</h3>
        <p>{typo(serie.pitch)}</p>
        {failed && <p role="alert">La vidéo n’a pas pu être chargée. Réessayez.</p>}
      </div>
      {wait && <span className="pl-wait" role="status"><span className="sr-only">Chargement de la vidéo</span></span>}
      {!active && (
        <button type="button" className="pl-play" aria-label={`Lire ${label}`} onClick={start}><PlayIcon size={30} /></button>
      )}
      <div className="pl-bar">
        <button ref={toggleRef} type="button" aria-label={active ? 'Pause' : 'Lire'} onClick={toggle}>{active ? <PauseIcon /> : <PlayIcon />}</button>
        <span>{clock(Math.min(time, len))} / {clock(len)}</span>
        <input type="range" min="0" max={len} step="0.1" value={Math.min(time, len)} disabled={!shown} style={{ '--p': `${Math.min(100, (time / len) * 100)}%` }}
          aria-label="Position dans l’épisode" aria-valuetext={`${clock(time)} sur ${clock(len)}`} onChange={(e) => seek(Number(e.target.value))} onKeyDown={onSeekKey} />
        <Link className="pl-rx" to={create} aria-label="Remix : créez votre propre épisode" title="Remix"><RemixIcon /></Link>
        <button type="button" aria-label="Couper le son" aria-pressed={muted} onClick={() => setMuted((m) => !m)}><SoundIcon off={muted} /></button>
        <button type="button" aria-label={full ? 'Quitter le plein écran' : 'Plein écran'} onClick={onFull}><FullIcon out={full} /></button>
      </div>
    </div>
  )
}
