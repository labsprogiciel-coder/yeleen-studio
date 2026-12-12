import { useRef, useState } from 'react'
import { playable, tagLabel } from './series.js'
import { PlayIcon, canPlay, focusVisible, typo } from './shared.jsx'

/**
 * Tuile d'une série : l'affiche, et la bande-annonce muette lue par-dessus au survol ou au focus (souris seulement, jamais en
 * mouvement réduit). Un bouton qui ouvre le premier épisode ; une série sans épisode à regarder reste une simple vignette.
 */
export default function SerieTile({ serie, onOpen, tileRef }) {
  const vid = useRef(null)
  const [on, setOn] = useState(false)
  const first = playable(serie)[0]
  const live = Boolean(first) && serie.status === 'live'
  const d = `ob-${serie.id}`
  const play = () => {
    const v = vid.current
    if (!v || !canPlay()) return
    v.muted = true
    v.play().then(() => setOn(true)).catch(() => {})
  }
  const stop = () => {
    setOn(false)
    const v = vid.current
    if (!v) return
    v.pause()
    try { v.currentTime = 0 } catch { /* pas encore de données */ }
  }
  const body = (
    <>
      <img src={serie.poster} alt="" width="1280" height="720" loading="lazy" decoding="async" />
      {live && serie.trailer && (
        <video ref={vid} className={on ? 'on' : ''} src={serie.trailer} muted loop playsInline preload="none" aria-hidden="true" tabIndex={-1} />
      )}
      <span id={`${d}-tag`} className={`ob-tag${live ? ' new' : ''}`}>{live ? tagLabel(serie) : 'Bientôt'}</span>
      {live && <span className="ob-play" aria-hidden="true"><PlayIcon size={26} /></span>}
      <span className="ob-txt">
        <b className="disp">{serie.title}</b>
        <span id={`${d}-p`} className="ob-pitch">{typo(serie.pitch)}</span>
        <span className="ob-eps" aria-hidden="true">
          {serie.episodes.map((e) => <span key={e.n} className={e.soon ? 'soon' : ''}>Ép. {e.n} · {e.soon ? 'Bientôt' : e.title}</span>)}
        </span>
      </span>
    </>
  )
  if (!live) return <div className="ob-t">{body}</div>
  return (
    <button ref={tileRef} type="button" className="ob-t" aria-haspopup="dialog"
      aria-label={`Regarder ${serie.title}, épisode ${first.n} : ${first.title}`} aria-describedby={`${d}-tag ${d}-p`}
      onClick={(e) => onOpen(serie.id, first.n, e.currentTarget)}
      onPointerEnter={(e) => { if (e.pointerType === 'mouse') play() }} onPointerLeave={stop} onFocus={(e) => { if (focusVisible(e.currentTarget)) play() }} onBlur={stop}>
      {body}
    </button>
  )
}
