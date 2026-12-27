import { PODCAST_FORMAT, PODCAST_LIMITS, hostCites, hostImages, hostTiles, podcastStudio, showName, studioThumb, swapHostImages, withHostImages, withoutHost } from '../../lib/podcastData.js'
import Icon from '../../lib/icons.jsx'
import useListbox from '../../lib/useListbox.js'
import { PODCAST } from './examples.js'
import ImageCast from './ImageCast.jsx'
import NarratedPanel from './NarratedPanel.jsx'
import NarratedStage from './NarratedStage.jsx'
import { SeasonSheet } from './ShowSheets.jsx'
import '../../styles/project-kit.css'

/*
 * Podcast d'une production (`kind: 'podcast'`, lib/useProduction.js, données de lib/podcastData.js) : ce qui lui est propre dans le
 * panneau commun (NarratedPanel.jsx : modèle, durée, « Décris ton épisode », « Générer l’épisode 2 ») et la scène (NarratedStage.jsx).
 * Ses deux animateurs (facultatifs : des images de la bibliothèque, leur nom vient du fichier) et son plateau se posent sous la description.
 * « Ton émission » porte le nom, le sujet, le cadre, le déroulé et l'écriture de la saison (ShowSheets.jsx). Feuille ouverte (`open`) : 'settings'.
 */

const L = PODCAST_LIMITS
const TEXT = {
  title: 'Ton émission', name: 'Nom de l’émission', namePlaceholder: 'Ex. Le Grin', about: 'De quoi parle ton émission\u00a0?', aboutPlaceholder: 'Le sujet, pour qui, sur quel ton.',
}
const ROWS = [
  { key: 'episodes', label: 'Épisodes', items: PODCAST_FORMAT.episodes.map((n) => ({ id: n, label: n, aria: `${n} épisodes` })) },
  { key: 'ratio', label: 'Cadre', items: PODCAST_FORMAT.ratio.map((r) => ({ id: r, label: r })) },
]

/** Le plateau : une ligne (son nom à gauche, sa photo à droite), dont la liste s'ouvre vers le haut (le bloc est en bas du panneau). */
function Studio({ value, onChange, locked }) {
  const lb = useListbox()
  const cur = podcastStudio(value)
  const photo = (s) => <img src={s.mini} alt="" width="320" height="180" decoding="async" style={{ background: s.swatch }} />
  return (
    <div className="pk-fp-studio">
      <button ref={lb.btn} type="button" aria-haspopup="listbox" aria-expanded={lb.open} aria-label={`Plateau\u00a0: ${cur.name}`} disabled={locked} onClick={lb.toggle} onKeyDown={lb.onButtonKey}>
        <b>{cur.name}</b>{photo(cur)}<Icon name="chevD" size={14} />
      </button>
      {lb.open && (
        <div ref={lb.list} className="pk-fp-studios" role="listbox" aria-label="Plateau" onKeyDown={lb.onListKey}>
          {PODCAST.studios.map((s) => (
            <button key={s.id} type="button" role="option" aria-selected={s.id === cur.id} title={s.desc} onClick={() => { onChange(s.id); lb.close(true) }}>{photo(s)}{s.name}</button>
          ))}
        </div>
      )}
    </div>
  )
}

/** « Animateurs » (deux images, ou les places encore libres : ImageCast.jsx) et le plateau. */
function Hosts({ d, setData, onOpen: _, ...panel }) {
  const tiles = hostTiles(d.hosts).map((t) => ({ ...t, list: 'hosts' }))
  const room = d.hosts.length - tiles.length
  const adds = Array.from({ length: room }, () => ({ list: 'hosts', room, label: 'Ajouter un animateur' }))
  return (
    <>
      <ImageCast {...panel} duo title="Animateurs" tiles={tiles} nouns={{ hosts: 'Animateur' }} adds={adds}
        onAdd={(_, images) => setData((x) => withHostImages(x, images))} onRemove={(t) => setData((x) => withoutHost(x, t.id))} />
      <Studio value={d.studio} locked={panel.locked} onChange={(v) => setData((x) => ({ ...x, studio: v }))} />
    </>
  )
}

function Sheets({ prod, d, setData, open, onOpen, season }) {
  return <SeasonSheet open={open === 'settings'} onClose={() => onOpen?.('')} text={TEXT} rows={ROWS} limits={L} prod={prod} d={d} setData={setData} season={season} />
}

const DATA = {
  format: PODCAST_FORMAT, limits: L, name: showName, stage: (d) => podcastStudio(d.studio).stage,
  picture: (d) => podcastStudio(d.studio).image, thumb: (d) => studioThumb(d.studio),
  show: { label: TEXT.title, images: hostImages, cites: hostCites, citeHint: 'Ajoute une image dans Animateurs, plus bas\u00a0: tu pourras la citer ici.', swapImages: swapHostImages, Blocks: Hosts, Sheets },
}

/** Panneau d'un épisode de podcast (voir NarratedPanel). */
export const PodcastEditorPanel = (props) => <NarratedPanel {...props} kind="podcast" kit={PODCAST} data={DATA} />

/** Scène d'un podcast : lecteur et grille des épisodes (voir NarratedStage). */
export const PodcastEditorStage = (props) => <NarratedStage {...props} kind="podcast" kit={PODCAST} data={DATA} />
