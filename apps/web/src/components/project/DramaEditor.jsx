import { DRAMA_FORMAT, DRAMA_LIMITS, castTiles, dramaCites, dramaImages, seriesName, setTiles, swapImages, withImages } from '../../lib/dramaData.js'
import { DRAMA } from './examples.js'
import ImageCast from './ImageCast.jsx'
import NarratedPanel from './NarratedPanel.jsx'
import NarratedStage from './NarratedStage.jsx'
import { SeasonSheet } from './ShowSheets.jsx'
import '../../styles/project-kit.css'

/*
 * Série courte d'une production (`kind: 'drama'`, lib/useProduction.js, données de lib/dramaData.js) : ce qui lui est propre dans le
 * panneau commun (NarratedPanel.jsx : modèle, durée, « Décris ton épisode », « Générer l’épisode 2 ») et la scène (NarratedStage.jsx).
 * Ses personnages et ses décors (facultatifs) sont des images de la bibliothèque, posées sous la description ; leur nom vient du fichier.
 * « Ta série » porte le nom, l'histoire et l'écriture de la saison (ShowSheets.jsx). Feuille ouverte (`open`) : 'settings'.
 */

const L = DRAMA_LIMITS
const LISTS = { cast: 'Personnage', sets: 'Décor' }
const TEXT = {
  title: 'Ta série', name: 'Nom de la série', namePlaceholder: 'Ex. Feu Ami', about: 'Raconte ta série', aboutPlaceholder: 'Qui, quel danger, quel secret\u00a0?',
}
const ROWS = [{ key: 'episodes', label: 'Épisodes', items: DRAMA_FORMAT.episodes.map((n) => ({ id: n, label: n, aria: `${n} épisodes` })) }]

/** « Personnages et décors » : trois images par ligne, puis « + Personnage » et « + Décor » (ImageCast.jsx). */
function Cast({ d, setData, onOpen: _, ...panel }) {
  const tiles = [...castTiles(d.cast).map((t) => ({ ...t, list: 'cast' })), ...setTiles(d.sets).map((t) => ({ ...t, list: 'sets', initials: [...t.name][0]?.toUpperCase() }))]
  const adds = Object.entries(LISTS).map(([list, noun]) => ({ list, room: L[list] - d[list].length, label: `Ajouter un ${noun.toLowerCase()}` })).filter((a) => a.room > 0)
  return (
    <ImageCast {...panel} title="Personnages et décors" tiles={tiles} nouns={LISTS} adds={adds} onAdd={(list, images) => setData((x) => withImages(x, list, images))}
      onRemove={(t) => setData((x) => ({ ...x, [t.list]: x[t.list].filter((it) => it.id !== t.id) }))} />
  )
}

function Sheets({ prod, d, setData, open, onOpen, season }) {
  return <SeasonSheet open={open === 'settings'} onClose={() => onOpen?.('')} text={TEXT} rows={ROWS} limits={L} prod={prod} d={d} setData={setData} season={season} />
}

const DATA = {
  format: DRAMA_FORMAT, limits: L, name: seriesName, stage: () => DRAMA.stage,
  show: { label: TEXT.title, ratios: DRAMA_FORMAT.ratio.map((r) => ({ id: r, label: r })), sound: true, images: dramaImages, cites: dramaCites, citeHint: 'Ajoute une image dans Personnages et décors, plus bas\u00a0: tu pourras la citer ici.', swapImages, Blocks: Cast, Sheets },
}

/** Panneau d'un épisode de série (voir NarratedPanel). */
export const DramaEditorPanel = (props) => <NarratedPanel {...props} kind="drama" kit={DRAMA} data={DATA} />

/** Scène d'une série : lecteur et grille des épisodes (voir NarratedStage). */
export const DramaEditorStage = (props) => <NarratedStage {...props} kind="drama" kit={DRAMA} data={DATA} />
