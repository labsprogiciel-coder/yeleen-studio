import { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { SERIES, episodesLabel, playable } from './series.js'
import { CloseIcon, PlayIcon, typo } from './shared.jsx'

/**
 * Fenêtre de lecture d'une série (<dialog> modale) : l'épisode choisi avec le son, la liste des épisodes, le lien vers le studio
 * et les autres séries. Échap, le bouton Fermer ou un clic hors de la fenêtre la ferment ; la page ne défile pas derrière.
 * Le focus revient à l'élément qui l'a ouverte (géré par la section, au démontage).
 */
export default function OriginalsViewer({ serie, n, create, onEpisode, onSerie, onClose, onClosed }) {
  const dlg = useRef(null)
  const vid = useRef(null)
  const title = useRef(null)
  const live = useRef(false) // monté : le nettoyage rejoué par React en développement (StrictMode) n'est pas une fermeture
  const down = useRef(false) // appui commencé sur le fond (hors de la fenêtre)
  const ep = playable(serie).find((e) => e.n === n) ?? playable(serie)[0]
  const others = SERIES.filter((s) => s.id !== serie.id)

  useEffect(() => {
    live.current = true
    const d = dlg.current
    const html = document.documentElement
    const prev = { overflow: html.style.overflow, pad: html.style.paddingRight }
    const gap = window.innerWidth - html.clientWidth // la barre de défilement qui disparaît : pas de saut de mise en page
    html.style.overflow = 'hidden'
    if (gap > 0) html.style.paddingRight = `${gap}px`
    if (!d.open) d.showModal()
    d.querySelector('.ov-x')?.focus() // sinon, sur téléphone, le focus irait au conteneur qui défile
    return () => {
      live.current = false
      vid.current?.pause()
      if (d.open) d.close()
      html.style.overflow = prev.overflow
      html.style.paddingRight = prev.pad
      // Effet relancé aussitôt (StrictMode) : rien n'est fermé, le focus reste dans la fenêtre.
      queueMicrotask(() => { if (!live.current) onClosed() })
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Autre série : le bouton cliqué disparaît de « Autres séries », le focus va au titre (annoncé par les lecteurs d'écran).
  const pickSerie = (id) => { onSerie(id); requestAnimationFrame(() => title.current?.focus()) }
  const label = `${serie.title}, épisode ${ep.n} : ${ep.title}`

  return (
    // `close` arrive après coup : ignoré si la fenêtre a été rouverte entre-temps (effet rejoué en développement).
    // Fond : fermée seulement si l'appui et le relâchement y sont (une sélection de texte tirée hors de la fenêtre ne la ferme pas).
    <dialog ref={dlg} className="ov" aria-labelledby="ov-title" onCancel={(e) => { e.preventDefault(); onClose() }}
      onClose={(e) => { if (!e.currentTarget.open) onClose() }}
      onPointerDown={(e) => { down.current = e.target === dlg.current }}
      onPointerUp={(e) => { if (e.target !== dlg.current) down.current = false }}
      onClick={(e) => { if (down.current && e.target === dlg.current) onClose(); down.current = false }}>
      <div className="ov-m">
        <button type="button" className="ov-x" aria-label="Fermer" onClick={onClose}><CloseIcon /></button>
        <div className="ov-pl">
          {/* Une vidéo par épisode (key) : changer d'épisode relance la lecture du nouveau. */}
          <video ref={vid} key={ep.src} src={ep.src} poster={serie.poster} controls autoPlay playsInline preload="auto" aria-label={label} width="1280" height="720" />
        </div>
        <div className="ov-side">
          <div className="ov-head">
            <span className="og-k">Qreativ Originals · {episodesLabel(serie)}</span>
            <h2 id="ov-title" ref={title} tabIndex={-1} className="disp">{serie.title}</h2>
            <p>{typo(serie.pitch)}</p>
          </div>
          <ul className="ov-eps" aria-label="Épisodes">
            {serie.episodes.map((e) => {
              const ok = e.src && !e.soon
              const cur = ok && e.n === ep.n
              const inner = (
                <>
                  {ok ? <img src={e.thumb} alt="" width="480" height="270" /> : <span className="ov-ph" aria-hidden="true" />}
                  <span className="ov-ep-t">
                    <small>Épisode {e.n}{ok ? (cur ? ' · en lecture' : '') : ' · Bientôt'}</small>
                    <b>{e.title}</b>
                  </span>
                  {ok && <em><span aria-hidden="true">{e.duration} s</span><span className="sr-only">{e.duration} secondes</span></em>}
                </>
              )
              return (
                <li key={e.n}>
                  {ok
                    ? <button type="button" className={`ov-ep${cur ? ' on' : ''}`} aria-current={cur ? 'true' : undefined} onClick={() => onEpisode(e.n)}>{inner}</button>
                    : <div className="ov-ep soon">{inner}</div>}
                </li>
              )
            })}
          </ul>
          <Link className="cta ov-cta" to={create}>Créez votre propre épisode</Link>
        </div>
        {others.length > 0 && (
          <div className="ov-nx">
            <h3>Autres séries</h3>
            <ul>
              {others.map((s) => {
                const ok = playable(s).length > 0
                const inner = (
                  <>
                    <img src={s.thumb} alt="" width="480" height="270" loading="lazy" />
                    <small>{ok ? s.tag : 'Bientôt'}</small>
                    <b>{s.title}</b>
                    {ok && <span className="ov-nx-p" aria-hidden="true"><PlayIcon size={16} /></span>}
                  </>
                )
                return (
                  <li key={s.id}>
                    {ok
                      ? <button type="button" className="ov-nx-i" aria-label={`Regarder ${s.title}`} onClick={() => pickSerie(s.id)}>{inner}</button>
                      : <div className="ov-nx-i off">{inner}</div>}
                  </li>
                )
              })}
            </ul>
          </div>
        )}
      </div>
    </dialog>
  )
}
