import { PODCAST_FORMAT, PODCAST_LIMITS, hostTiles, podcastStudio, showName, studioThumb } from '../../lib/podcastData.js'
import Icon from '../../lib/icons.jsx'
import useListbox from '../../lib/useListbox.js'
import { PODCAST } from './examples.js'
import NarratedPanel from './NarratedPanel.jsx'
import NarratedStage from './NarratedStage.jsx'
import { ItemSheet, SeasonSheet } from './ShowSheets.jsx'
import '../../styles/project-kit.css'

/*
 * Podcast d'une production (`kind: 'podcast'`, lib/useProduction.js, données de lib/podcastData.js) : ce qui lui est propre dans le
 * panneau commun (NarratedPanel.jsx : modèle, durée, « Décris ton épisode », « Générer l’épisode 2 ») et la scène (NarratedStage.jsx).
 * Ses deux animateurs et son plateau se posent sous la description. « Ton émission » porte le nom, le sujet, le cadre, le déroulé et
 * l'écriture de la saison (ShowSheets.jsx). Feuilles ouvertes (`open`) : 'settings', 'host:<id>'.
 */

const L = PODCAST_LIMITS
const TEXT = {
  title: 'Ton émission', name: 'Nom de l’émission', namePlaceholder: 'Ex. Le Grin', about: 'De quoi parle ton émission\u00a0?', aboutPlaceholder: 'Le sujet, pour qui, sur quel ton.',
}
const ROWS = [
  { key: 'episodes', label: 'Épisodes', items: PODCAST_FORMAT.episodes.map((n) => ({ id: n, label: n, aria: `${n} épisodes` })) },
  { key: 'ratio', label: 'Cadre', items: PODCAST_FORMAT.ratio.map((r) => ({ id: r, label: r })) },
]
const HOST_FIELDS = [
  { key: 'name', label: 'Nom', placeholder: 'Ex. Aminata', max: L.hostName }, { key: 'voice', label: 'Voix', placeholder: 'Ex. posée, rire facile', max: L.hostVoice },
]

/** Le plateau : une ligne (sa photo, son nom), dont la liste s'ouvre vers le haut (le bloc est en bas du panneau). */
function Studio({ value, onChange, locked }) {
  const lb = useListbox()
  const cur = podcastStudio(value)
  const photo = (s) => <img src={s.mini} alt="" width="320" height="180" decoding="async" style={{ background: s.swatch }} />
  return (
    <div className="pk-fp-studio">
      <button ref={lb.btn} type="button" aria-haspopup="listbox" aria-expanded={lb.open} aria-label={`Plateau\u00a0: ${cur.name}`} disabled={locked} onClick={lb.toggle} onKeyDown={lb.onButtonKey}>
        <b>Plateau</b>{photo(cur)}<span>{cur.name}</span><Icon name="chevD" size={14} />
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

/** « Animateurs » (deux cartes : nom et voix) et « Plateau ». */
function Hosts({ d, setData, onOpen, locked }) {
  return (
    <>
      <section className="pk-fp-hosts" aria-label="Animateurs">
        <div className="pk-fp-filesh"><b>Animateurs</b></div>
        <ul>
          {hostTiles(d.hosts).map((h) => (
            <li key={h.id}>
              <button type="button" aria-haspopup="dialog" aria-label={`Animateur\u00a0: ${h.name}, voix ${h.voice}`} disabled={locked} onClick={() => onOpen?.(`host:${h.id}`)}>
                <i style={{ background: h.color, color: h.ink }} aria-hidden="true">{h.initials}</i>
                <span><b>{h.name}</b><small>{h.voice}</small></span>
              </button>
            </li>
          ))}
        </ul>
      </section>
      <Studio value={d.studio} locked={locked} onChange={(v) => setData((x) => ({ ...x, studio: v }))} />
    </>
  )
}

function Sheets({ prod, d, setData, open, onOpen, season }) {
  const close = () => onOpen?.('')
  const host = open.startsWith('host:') ? d.hosts.find((h) => h.id === open.slice(5)) : null
  return (
    <>
      <SeasonSheet open={open === 'settings'} onClose={close} text={TEXT} rows={ROWS} limits={L} prod={prod} d={d} setData={setData} season={season} />
      <ItemSheet item={host} onClose={close} title="Animateur" fields={HOST_FIELDS}
        onChange={(patch) => setData((x) => ({ ...x, hosts: x.hosts.map((h) => (h.id === host.id ? { ...h, ...patch } : h)) }))} />
    </>
  )
}

const DATA = {
  format: PODCAST_FORMAT, limits: L, name: showName, stage: (d) => podcastStudio(d.studio).stage,
  picture: (d) => podcastStudio(d.studio).image, thumb: (d) => studioThumb(d.studio),
  show: { label: TEXT.title, Blocks: Hosts, Sheets },
}

/** Panneau d'un épisode de podcast (voir NarratedPanel). */
export const PodcastEditorPanel = (props) => <NarratedPanel {...props} kind="podcast" kit={PODCAST} data={DATA} />

/** Scène d'un podcast : lecteur et grille des épisodes (voir NarratedStage). */
export const PodcastEditorStage = (props) => <NarratedStage {...props} kind="podcast" kit={PODCAST} data={DATA} />
