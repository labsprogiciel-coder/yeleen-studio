import { minutesLabel, shortTitle } from '../../lib/facelessData.js'
import { chaptersWithin, isReady, progressText, runModelId, stageMeta, videoRatio } from '../../lib/episodeRun.js'
import { withRun, withRunRecit } from '../../lib/narratedPanel.js'
import { fill } from '../../lib/projectKit.js'
import { NO_EPISODES } from '../../lib/useEpisodes.js'
import { currentTale, hasVideo, readyLabel, stageTales, statusPill, taleList, taleName, taleWords, tileTale } from '../../lib/tales.js'
import PlayerFrame from './PlayerFrame.jsx'
import EpisodeGrid from './EpisodeGrid.jsx'
import ChapterList from './ChapterList.jsx'
import { useEpisodeVideo } from './EpisodeStep.jsx'
import '../../styles/project-kit.css'

/** Lecteur vide : l'idée du conte si elle est écrite, sinon où l'écrire. `ui` : libellés du kit. */
function EmptyVideo({ ui, n, summary }) {
  if (summary) return <span className="pk-pl-wait"><span className="pk-pl-sum">{summary}</span></span>
  return <>{fill(ui.emptyTitle, { n })}<br />{ui.emptyWrite}</>
}

/**
 * Scène d'un format raconté : lecteur (16:9 ou 9:16 selon le format) en attente, sur le décor du style visuel choisi, avec le nom du
 * recueil (de la chaîne) et le titre du conte ouvert (son idée au centre tant qu'il n'a pas de vidéo) ; grille des contes commencés
 * seulement, sous leur nom (« 3 · Kacou Ananzè », « Épisode 4 » sans titre) et leur état (« Idée », « Écrit », « En cours », « Prêt »,
 * « Échec », « À régénérer ») ; chapitres YouTube déduits du déroulé, une fois la vidéo prête. `ep`, `onEp` : conte ouvert. `as` :
 * élément racine. `episodes` (lib/useEpisodes.js) : une vidéo générée se lit dans le lecteur (Télécharger, Partager, badge du kit) ;
 * la vignette d'un conte prêt prend le décor du style visuel avec son titre court (les générations n'ont pas encore d'image d'aperçu).
 * Ce qui change d'un format à l'autre (aussi dans le panneau, NarratedPanel.jsx) vient de trois props :
 * - `kind` : 'faceless' ou 'conte', transmis tel quel au moteur des épisodes et aux textes (lib/episodeRun.js `episodeWords`,
 *   lib/tales.js `taleWords` : « la vidéo », « l’épisode ») ;
 * - `kit` : le kit d'exemple (examples.js, FACELESS ou CONTE) : styles, musiques, récits, et ses libellés `ui` ;
 * - `data` : les briques d'affichage du format (lib/facelessData.js, lib/conteData.js), sous des noms communs : `format`, `limits`,
 *   `name` (nom affiché), `style`, `chapters`, `voice` (voix ElevenLabs du narrateur), `tile` (sa tuile), `recit` (animation).
 * `onNew` : la grille finit par une tuile « + » qui ouvre une vidéo neuve ; elle montre aussi la vidéo ouverte encore vide. Une vidéo
 * sans script n'a pas de ligne d'état (« Idée » n'apprend rien) ; une vidéo en création a une bordure animée au lieu de « En cours ».
 */
export default function NarratedStage({ kind, kit, data, prod, episodes = NO_EPISODES, ep, onEp, onNew, as: Tag = 'div', className = '', ...rest }) {
  const { doc } = prod
  const d = doc.data
  const ui = kit.ui
  const name = data.name(doc.title)
  const style = data.style(d.style)
  const tales = taleList(d.season, episodes.byId, episodes.scripts)
  const cur = currentTale(tales, ep)
  const e = cur.e
  // Vignette d'un conte prêt : le décor du style visuel (pas d'image d'aperçu dans la génération), son titre court par-dessus.
  const add = prod.load === 'ready' && ep != null
    ? { label: taleWords(kind).fresh, onClick: onNew, full: tileTale(tales, cur, 0) ? '' : taleWords(kind).full } : undefined
  // Bordure animée dès l'écriture du script.
  const running = (t) => t.status === 'busy' || episodes.writing === t.id || episodes.launching === t.id
  const stateOf = (t) => (running(t) ? { ...statusPill('busy', kind), running: true } : { ...statusPill(t.status, kind), ...(t.status === 'idea' ? { statusLabel: '' } : {}) })
  const tiles = stageTales(tales, cur).map((t) => ({
    id: t.id, badge: String(t.n), title: taleName(kind, t.title, t.n), caption: t.title ? `${t.n} · ${t.title}` : taleName(kind, t.title, t.n),
    ...stateOf(t), thumb: hasVideo(t) ? style.stage : undefined,
  }))
  // Cadre du lecteur : celui de la vidéo prête (le format a pu changer depuis), sinon celui choisi.
  const aspect = videoRatio(e, d.format.ratio)
  const tall = aspect === '9:16'
  const at = { name, n: cur.n }
  const video = useEpisodeVideo(e, fill(ui.file, at))
  const progress = progressText(e)
  // Script en cours d'écriture : pas encore de génération à décrire, mais la vidéo est bien en création.
  const todo = running(cur) ? 'En création' : cur.script.trim() ? `${minutesLabel(d.format.minutes)} · ${ui.writtenMeta}` : ui.todoMeta
  const ready = isReady(e)
  // Chapitres : seulement une vidéo prête, et ceux qui commencent avant sa fin (le déroulé peut être plus long que la vidéo).
  // Le récit d'une animation est commun à la série : une vidéo prête garde les chapitres du sien.
  const made = ready ? withRunRecit({ kind, data: withRun(kind, d, e.run), recits: kit.recits, withRecit: data.recit, known: episodes.view?.briefs?.[cur.id], script: cur.script, summary: cur.summary, modelId: runModelId(e.run?.model) }) : d
  const chapters = ready ? chaptersWithin(data.chapters(made.outline), e.run?.seconds) : []
  return (
    <Tag className={`pk-stage pk-narrated pk-${kind}${className ? ` ${className}` : ''}`} {...rest}>
      <PlayerFrame aspect={aspect} width={tall ? 300 : undefined} background={style.stage} ready={ready} noun={kit.player.noun} badge={kit.player.badge}
        video={video ? e.video.url : undefined} onDownload={video?.download} onShare={video?.share}
        label={fill(ui.playerLabel, at)} eyebrow={fill(ui.eyebrow, at)} title={cur.title || undefined}
        meta={stageMeta(e, todo, kind)}
        emptyText={progress || <EmptyVideo ui={ui} n={cur.n} summary={cur.summary.trim()} />} />
      {add && (
        <EpisodeGrid title={ui.gridTitle} unit={kit.unit} items={tiles} value={cur.id} onChange={onEp} meta={readyLabel(tales, kind)} add={add}
          renderThumb={(it) => <span className="pk-thumb-t">{shortTitle(it.title)}</span>} />
      )}
      {chapters.length > 0 && <ChapterList title={ui.chaptersTitle} items={chapters} />}
    </Tag>
  )
}
