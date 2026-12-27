import { useEffect, useState } from 'react'
import Icon from '../../lib/icons.jsx'
import '../../styles/project-kit.css'

const BADGE_ICON = { wave: 'wave', music: 'music', rec: null }

/**
 * Lecteur d'une unité : cadre 16:9 (largeur pleine) ou 9:16 (`aspect="9:16"`, largeur `width` ; carré : `aspect="1:1"`, `frame="phone"` pour le cadre
 * de téléphone). Fond : `background` (valeur CSS, ex. le décor du style choisi) ou `image` en couverture ; `children` se pose
 * en surimpression (composition propre à l'outil). En haut : badge facultatif (`{ icon: 'wave' | 'music' | 'rec', label }`, ou
 * `{ wave: [6, 12, …], label }` : une onde en barres, hauteurs en px, comme le « Voix off » de la série faceless) et outils Télécharger / Partager (`onDownload`, `onShare` ; `noun` complète leur nom : « Télécharger l'épisode »).
 * En bas, la légende : surtitre, titre, méta. Pas prête (`ready={false}`) : `emptyText` au centre, sans outils
 * (sur une `image` : en haut à gauche, sur fond sombre, pour rester lisible et laisser voir l'image).
 * `percent` : l'avancement (« 64 % »), en grand au-dessus de `emptyText`.
 * `video` : adresse d'une vidéo prête, lue dans le cadre avec les commandes du navigateur (la légende passe alors en haut, pour ne
 * pas couvrir les commandes, et s'efface pendant la lecture : elle revient en pause et au survol).
 * `pill` : petite pastille en bas à gauche d'une vidéo prête (« Épisode 1 · 48 s », lecteur compact du panneau sur téléphone), à la
 * place de la légende ; en haut quand la vidéo se lit dans le cadre (les commandes sont en bas), effacée pendant la lecture.
 * Tout ce qui est posé sur l'image reste blanc sur voile sombre, quel que soit le thème.
 *
 * <PlayerFrame background={style.stage} eyebrow="Le Grin · Épisode 1 sur 12" title="Mobile Money" meta="5 min 12 · prêt · 2 voix" noun="l’épisode" onDownload={dl} onShare={share} />
 */
export default function PlayerFrame({ aspect = '16:9', frame, width, background, image, imageAlt = '', ready = true, emptyText, percent, eyebrow, title, meta, badge, noun = 'la vidéo', onDownload, onShare, onPlay, subtitle, toolsColumn = false, label, video, pill, children }) {
  const tall = aspect === '9:16'
  const square = aspect === '1:1'
  const style = { background: background || undefined, width: tall ? width ?? 338 : square ? width ?? 420 : undefined }
  const playing = ready && Boolean(video)
  const badged = ready && Boolean(badge)
  const [running, setRunning] = useState(false) // la vidéo joue : légende et outils effacés (CSS `.is-playing`)
  useEffect(() => { setRunning(false) }, [video])
  return (
    <figure className={`pk-player${tall ? ' tall' : ''}${square ? ' square' : ''}${frame === 'phone' ? ' phone' : ''}${playing ? ' has-video' : ''}${playing && running ? ' is-playing' : ''}${badged ? ' has-badge' : ''}${image && !ready ? ' pic' : ''}`} style={style} aria-label={label ?? title}>
      {image && <img className="pk-pl-img" src={image} alt={imageAlt} />}
      {/* Vidéo prête (épisode assemblé) : sans piste de sous-titres pour l'instant, le son vient du modèle vidéo. */}
      {playing && (
        <video key={video} className="pk-pl-video" src={video} controls playsInline preload="metadata" aria-label={`Lire ${noun}`}
          onPlay={() => setRunning(true)} onPause={() => setRunning(false)} onEnded={() => setRunning(false)} />
      )}
      {ready && children && <div className="pk-pl-layer">{children}</div>}
      {!ready && emptyText && <p className="pk-pl-empty"><span>{percent && <b className="pk-pl-pct">{percent}</b>}{emptyText}</span></p>}
      {badged && (
        // Onde « Voix off » : décorative (aria-hidden, comme la maquette).
        <span className={`pk-pl-badge${badge.wave ? ' wave' : ''}`} aria-hidden={badge.wave ? 'true' : undefined}>
          {badge.wave
            ? <span className="pk-pl-bars" aria-hidden="true">{badge.wave.map((h, i) => <i key={i} style={{ height: h }} />)}</span>
            : badge.icon === 'rec' ? <i className="rec" aria-hidden="true" /> : BADGE_ICON[badge.icon] && <Icon name={BADGE_ICON[badge.icon]} size={14} />}
          <span>{badge.label}</span>
        </span>
      )}
      {ready && (onDownload || onShare) && (
        <div className={`pk-pl-tools${toolsColumn ? ' col' : ''}`}>
          {onDownload && <button type="button" className="pk-pl-tool" aria-label={`Télécharger ${noun}`} title={`Télécharger ${noun}`} onClick={onDownload}><Icon name="download" size={18} /></button>}
          {onShare && <button type="button" className="pk-pl-tool" aria-label={`Partager ${noun}`} title={`Partager ${noun}`} onClick={onShare}><Icon name="share" size={18} /></button>}
        </div>
      )}
      {ready && onPlay && <button type="button" className="pk-pl-play" aria-label={`Lire ${noun}`} onClick={onPlay}><Icon name="play" size={26} fill="currentColor" /></button>}
      {ready && subtitle && <p className="pk-pl-sub">{subtitle}</p>}
      {ready && pill && <span className="pk-pl-pill">{pill}</span>}
      {(eyebrow || title || meta) && (
        <figcaption className="pk-pl-cap">
          {eyebrow && <small>{eyebrow}</small>}
          {title && <b>{title}</b>}
          {meta && <span>{meta}</span>}
        </figcaption>
      )}
    </figure>
  )
}
