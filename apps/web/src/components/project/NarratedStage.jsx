import { useEffect, useRef, useState } from 'react'
import { shortTitle } from '../../lib/facelessData.js'
import { isReady, isRunning, progressText, stageMeta, unitTag, videoRatio } from '../../lib/episodeRun.js'
import { episodePercent, percentText } from '../../lib/progress.js'
import { fill } from '../../lib/projectKit.js'
import { NO_EPISODES } from '../../lib/useEpisodes.js'
import useNow from '../../lib/useNow.js'
import { currentTale, hasVideo, isShow, readyLabel, stageTales, statusPill, taleList, taleName, taleRunning, taleWords, talesMax, tileTale } from '../../lib/tales.js'
import PlayerFrame from './PlayerFrame.jsx'
import EpisodeGrid from './EpisodeGrid.jsx'
import { useEpisodeVideo } from './EpisodeStep.jsx'
import { StageSkeleton } from './ProjectSkeleton.jsx'
import { useArrival } from '../Skeleton.jsx'
import '../../styles/project-kit.css'

// Une saison entière : les dix premiers épisodes, puis une tuile « + 20 » qui montre le reste.
const SHOWN = 11

/** Lecteur vide : l'idée du conte si elle est écrite, sinon où l'écrire. `ui` : libellés du kit. */
function EmptyVideo({ ui, n, summary }) {
  if (summary) return <span className="pk-pl-wait"><span className="pk-pl-sum">{summary}</span></span>
  return <>{fill(ui.emptyTitle, { n })}{ui.emptyWrite && <><br />{ui.emptyWrite}</>}</>
}

/**
 * Scène d'un format raconté : lecteur (16:9 ou 9:16 selon le format) en attente, sur le décor du style visuel choisi, avec le nom du
 * recueil (de la chaîne) et le titre du conte ouvert (son idée au centre tant qu'il n'a pas de vidéo) ; grille des contes commencés
 * seulement, sous leur nom (« 3 · Kacou Ananzè », « Épisode 4 » sans titre) et leur état (« Idée », « Écrit », « En cours », « Prêt »,
 * « Échec », « À régénérer »). `ep`, `onEp` : conte ouvert. `as` :
 * élément racine. `episodes` (lib/useEpisodes.js) : une vidéo générée se lit dans le lecteur (Télécharger, Partager, badge du kit) ;
 * la vignette d'un conte prêt prend le décor du style visuel avec son titre court (les générations n'ont pas encore d'image d'aperçu).
 * Ce qui change d'un format à l'autre (aussi dans le panneau, NarratedPanel.jsx) vient de trois props :
 * - `kind` : 'faceless' ou 'conte', transmis tel quel au moteur des épisodes et aux textes (lib/episodeRun.js `episodeWords`,
 *   lib/tales.js `taleWords` : « la vidéo », « l’épisode ») ;
 * - `kit` : le kit d'exemple (examples.js, FACELESS ou CONTE) : styles, musiques, récits, et ses libellés `ui` ;
 * - `data` : les briques d'affichage du format (lib/facelessData.js, lib/conteData.js), sous des noms communs : `format`, `limits`,
 *   `name` (nom affiché), `style`, `voice` (voix ElevenLabs du narrateur), `tile` (sa tuile), `recit` (animation).
 * `onNew` : la grille finit par une tuile « + » qui ouvre une vidéo neuve ; elle montre aussi la vidéo ouverte encore vide. Une vidéo
 * sans script n'a pas de ligne d'état (« Idée » n'apprend rien) ; une vidéo en création a une bordure animée au lieu de « En cours ».
 * Podcast et série (`season` : useSeasonWriter.js) : le décor vient de `data.stage` (podcast : la photo du plateau, `data.picture`, tant
 * que l'épisode n'est pas prêt, et `data.thumb` pour ses vignettes) ; à côté du compte des épisodes prêts, le lien « Écrire
 * la saison » (« Modifier la saison » une fois écrite) ouvre sa feuille (`onSeason`) ; une longue saison se replie sur `SHOWN` tuiles.
 */
export default function NarratedStage({ kind, kit, data, prod, episodes = NO_EPISODES, ep, onEp, onNew, season = null, onSeason, as: Tag = 'div', className = '', ...rest }) {
  const { doc } = prod
  const d = doc.data
  const ui = kit.ui
  const name = data.name(doc.title)
  const show = isShow(kind)
  const pub = kind === 'pub'
  const max = talesMax(kind)
  const [whole, setWhole] = useState(false)
  const root = useRef(null)
  // « + 20 » disparaît en montrant le reste : le focus passe au premier épisode découvert.
  useEffect(() => { if (whole) root.current?.querySelectorAll('.pk-ep')[SHOWN - 1]?.focus({ preventScroll: true }) }, [whole])
  const decor = (t) => (data.stage ? data.stage(d) : data.style(t?.style ?? d.style).stage) // pub : chaque version garde le style de sa vidéo
  const tales = taleList(d.season, episodes.byId, episodes.scripts, kind)
  const cur = currentTale(tales, ep)
  const background = decor(hasVideo(cur) ? cur : null)
  const now = useNow(tales.some((t) => isRunning(t.e)))
  const e = cur.e
  // Vignette d'un conte prêt : le décor du style visuel (pas d'image d'aperçu dans la génération), son titre court par-dessus.
  const loaded = prod.load === 'ready' && ep != null
  const loading = !loaded && prod.load !== 'failed'
  const arrive = useArrival(loading)
  const add = loaded
    ? { label: taleWords(kind).fresh, onClick: onNew, full: tileTale(tales, cur, 0, max) ? '' : taleWords(kind).full } : undefined
  // Bordure animée dès l'écriture du script.
  const running = (t) => taleRunning(t, episodes)
  const stateOf = (t) => (running(t) ? { ...statusPill('busy', kind), running: true, percent: percentText(episodePercent(t.e, now)) } : { ...statusPill(t.status, kind), ...(t.status === 'idea' ? { statusLabel: '' } : {}) })
  const tiles = stageTales(tales, cur, max).map((t) => ({
    id: t.id, badge: unitTag(kind, t.n), title: taleName(kind, t.title, t.n), caption: t.title && !pub ? `${t.n} · ${t.title}` : taleName(kind, t.title, t.n),
    ...stateOf(t), thumb: hasVideo(t) ? data.thumb?.(d) ?? decor(t) : undefined,
  }))
  // Repliée, sauf si l'épisode ouvert est plus loin.
  const cut = show && !whole && tiles.length > SHOWN && tiles.findIndex((t) => t.id === cur.id) < SHOWN - 1
  const seasonLink = show && !season?.writing && <button type="button" className="pk-tlink" aria-haspopup="dialog" onClick={onSeason}>{season?.written ? 'Modifier la saison' : 'Écrire la saison'}</button>
  // Cadre du lecteur : celui de la vidéo prête (le format a pu changer depuis), sinon celui choisi.
  const aspect = videoRatio(e, d.format.ratio)
  const tall = aspect === '9:16'
  const at = { name, n: unitTag(kind, cur.n) }
  const video = useEpisodeVideo(e, fill(ui.file, at))
  const progress = progressText(e)
  const percent = percentText(episodePercent(e, now))
  // Script en cours d'écriture : pas encore de génération à décrire, mais la vidéo est bien en création.
  const todo = pub ? '' : running(cur) ? 'En création' : show ? ui.todoMeta : cur.script.trim() ? ui.writtenMeta : ui.todoMeta
  const ready = isReady(e)
  return (
    <Tag ref={root} className={`pk-stage pk-narrated pk-${kind}${arrive ? ' pk-arrive' : ''}${className ? ` ${className}` : ''}`} aria-busy={loading || undefined} {...rest}>
      {loading ? <StageSkeleton kind={kind} ratio={aspect} /> : <PlayerFrame aspect={aspect} width={tall ? 300 : undefined} background={background} image={ready ? undefined : data.picture?.(d)} ready={ready} noun={kit.player.noun} badge={kit.player.badge}
        video={video ? e.video.url : undefined} onDownload={video?.download} onShare={video?.share}
        label={fill(ui.playerLabel, at)} eyebrow={fill(ui.eyebrow, at)} title={pub ? undefined : cur.title || (show ? taleName(kind, '', cur.n) : undefined)}
        meta={(show && ready) || percent ? undefined : stageMeta(e, todo, kind)} percent={percent}
        emptyText={percent ? `${taleWords(kind).preparing}.` : show ? (running(cur) ? fill(ui.busyTitle, { n: cur.n }) : progress || fill(ui.emptyTitle, { n: cur.n })) : progress || (pub && running(cur) ? `${taleWords(kind).preparing}.` : <EmptyVideo ui={ui} n={cur.n} summary={pub ? '' : cur.summary.trim()} />)} />}
      {add && (
        <EpisodeGrid title={ui.gridTitle} unit={kit.unit} items={cut ? tiles.slice(0, SHOWN - 1) : tiles} value={cur.id} onChange={onEp} add={add}
          meta={season?.writing ? 'Écriture de la saison…' : readyLabel(tales, kind)} action={seasonLink} rest={cut ? { n: tiles.length - SHOWN + 1, onClick: () => setWhole(true) } : undefined}
          renderThumb={(it) => <span className="pk-thumb-t">{pub ? it.badge : shortTitle(it.title)}</span>} />
      )}
    </Tag>
  )
}
