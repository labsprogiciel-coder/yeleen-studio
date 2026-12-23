import Icon from '../../lib/icons.jsx'
import { DRAMA_FORMAT, DRAMA_LIMITS, castTiles, freeId, seriesName, setTiles } from '../../lib/dramaData.js'
import { DRAMA } from './examples.js'
import NarratedPanel from './NarratedPanel.jsx'
import NarratedStage from './NarratedStage.jsx'
import { AddSheet, ItemSheet, SeasonSheet } from './ShowSheets.jsx'
import '../../styles/project-kit.css'

/*
 * Série courte d'une production (`kind: 'drama'`, lib/useProduction.js, données de lib/dramaData.js) : ce qui lui est propre dans le
 * panneau commun (NarratedPanel.jsx : modèle, durée, « Décris ton épisode », « Générer l’épisode 2 ») et la scène (NarratedStage.jsx).
 * Ses personnages et ses décors (facultatifs) se posent sous la description ; une tuile ouvre la fiche, « + » en ajoute. « Ta série »
 * porte le nom, l'histoire et l'écriture de la saison (ShowSheets.jsx). Feuilles ouvertes (`open`) : 'settings', 'add', 'cast:<id>',
 * 'sets:<id>'.
 */

const L = DRAMA_LIMITS
const LISTS = {
  cast: {
    label: 'Personnage', prefix: 'perso', max: L.cast, remove: 'Retirer ce personnage', full: `${L.cast} personnages au plus`,
    fields: [{ key: 'name', label: 'Nom', placeholder: 'Ex. Karim', max: L.name }, { key: 'role', label: 'Rôle', placeholder: 'Ex. Le chef', max: L.role }],
  },
  sets: {
    label: 'Décor', prefix: 'decor', max: L.sets, remove: 'Retirer ce décor', full: `${L.sets} décors au plus`,
    fields: [{ key: 'name', label: 'Nom', placeholder: 'Ex. Tente', max: L.name }, { key: 'desc', label: 'Description', placeholder: 'Ex. La tente de briefing, la nuit', max: L.setDesc }],
  },
}
const TEXT = {
  title: 'Ta série', name: 'Nom de la série', namePlaceholder: 'Ex. Feu Ami', about: 'Raconte ta série', aboutPlaceholder: 'Qui, quel danger, quel secret\u00a0?',
}
const ROWS = [{ key: 'episodes', label: 'Épisodes', items: DRAMA_FORMAT.episodes.map((n) => ({ id: n, label: n, aria: `${n} épisodes` })) }]

/** « Personnages et décors » : cinq tuiles par ligne, puis « + ». */
function Cast({ d, onOpen, locked }) {
  const tiles = [
    ...castTiles(d.cast).map((t) => ({ ...t, list: 'cast' })),
    ...setTiles(d.sets).map((t) => ({ ...t, list: 'sets', initials: [...t.name][0]?.toUpperCase() })),
  ]
  const full = d.cast.length >= L.cast && d.sets.length >= L.sets
  return (
    <section className="pk-fp-cast" aria-label="Personnages et décors">
      <div className="pk-fp-filesh"><b>Personnages et décors</b><small>Facultatif</small></div>
      <ul>
        {tiles.map((t) => (
          <li key={`${t.list}-${t.id}`}>
            <button type="button" aria-haspopup="dialog" aria-label={`${LISTS[t.list].label}\u00a0: ${t.name}`} title={t.name} disabled={locked} onClick={() => onOpen?.(`${t.list}:${t.id}`)}>
              <i className={t.list} style={{ background: t.color, color: t.ink }} aria-hidden="true">{t.initials}</i>
              <span aria-hidden="true">{t.name}</span>
            </button>
          </li>
        ))}
        {!full && (
          <li>
            <button type="button" className="is-add" aria-haspopup="dialog" aria-label="Ajouter un personnage ou un décor" title="Ajouter un personnage ou un décor" disabled={locked} onClick={() => onOpen?.('add')}>
              <i aria-hidden="true"><Icon name="plus" size={20} /></i>
              <span aria-hidden="true" />
            </button>
          </li>
        )}
      </ul>
    </section>
  )
}

function Sheets({ prod, d, setData, open, onOpen, season }) {
  const close = () => onOpen?.('')
  const [list, itemId] = open.split(':')
  const edit = (key, id, patch) => setData((x) => ({ ...x, [key]: x[key].map((it) => (it.id === id ? { ...it, ...patch } : it)) }))
  return (
    <>
      <SeasonSheet open={open === 'settings'} onClose={close} text={TEXT} rows={ROWS} limits={L} prod={prod} d={d} setData={setData} season={season} />
      <AddSheet open={open === 'add'} onClose={close} types={Object.entries(LISTS).map(([id, x]) => ({ id, label: x.label, fields: x.fields, full: d[id].length >= x.max ? x.full : '' }))}
        onAdd={(key, item) => {
          setData((x) => (x[key].length >= LISTS[key].max ? x : { ...x, [key]: [...x[key], { id: freeId(LISTS[key].prefix, x[key]), ...item }] }))
          close()
        }} />
      {Object.entries(LISTS).map(([key, x]) => (
        <ItemSheet key={key} item={list === key ? d[key].find((it) => it.id === itemId) : null} onClose={close} title={x.label} fields={x.fields}
          onChange={(patch) => edit(key, itemId, patch)}
          remove={{ label: x.remove, onClick: () => { setData((v) => ({ ...v, [key]: v[key].filter((it) => it.id !== itemId) })); close() } }} />
      ))}
    </>
  )
}

const DATA = {
  format: DRAMA_FORMAT, limits: L, name: seriesName, stage: () => DRAMA.stage,
  show: { label: TEXT.title, ratios: DRAMA_FORMAT.ratio.map((r) => ({ id: r, label: r })), Blocks: Cast, Sheets },
}

/** Panneau d'un épisode de série (voir NarratedPanel). */
export const DramaEditorPanel = (props) => <NarratedPanel {...props} kind="drama" kit={DRAMA} data={DATA} />

/** Scène d'une série : lecteur et grille des épisodes (voir NarratedStage). */
export const DramaEditorStage = (props) => <NarratedStage {...props} kind="drama" kit={DRAMA} data={DATA} />
