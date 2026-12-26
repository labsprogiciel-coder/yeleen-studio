import { useRef, useState } from 'react'
import Icon from '../../lib/icons.jsx'
import { DRAMA_FORMAT, DRAMA_LIMITS, castTiles, dramaImages, nameFromFile, seriesName, setTiles, swapImages, withImages } from '../../lib/dramaData.js'
import { fileId } from '../../lib/narratedPanel.js'
import AssetThumb from '../AssetThumb.jsx'
import AssetModal from '../cinema/AssetModal.jsx'
import { DRAMA } from './examples.js'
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

/** « Personnages et décors » : une image par élément, trois par ligne, puis « + Personnage » et « + Décor », qui ouvrent la bibliothèque. */
function Cast({ d, setData, locked, files, used, ownFiles, say }) {
  const [adding, setAdding] = useState('') // liste à compléter : 'cast', 'sets' ou '' (bibliothèque fermée)
  const box = useRef(null)
  const tiles = [...castTiles(d.cast).map((t) => ({ ...t, list: 'cast' })), ...setTiles(d.sets).map((t) => ({ ...t, list: 'sets', initials: [...t.name][0]?.toUpperCase() }))]
  const add = async (picked) => {
    const list = adding
    try {
      const own = await ownFiles(picked)
      setData((x) => withImages(x, list, own.map((a) => ({ image: fileId(a), name: nameFromFile(a) }))))
    } catch {
      say('Cette image n’a pas pu être ajoutée. Réessaie.')
    }
  }
  const remove = (t) => {
    setData((x) => ({ ...x, [t.list]: x[t.list].filter((it) => it.id !== t.id) }))
    setTimeout(() => { if (document.activeElement === document.body) box.current?.querySelector('.is-add')?.focus() })
  }
  return (
    <>
      <section ref={box} className="pk-fp-cast" aria-label="Personnages et décors">
        <div className="pk-fp-filesh"><b>Personnages et décors</b><small>Facultatif</small></div>
        <ul className={tiles.length ? undefined : 'is-empty'}>
          {tiles.map((t) => {
            const file = files.find((f) => f.ref === `${t.list}:${t.id}`)
            const off = Boolean(file) && !used.includes(file)
            return (
              <li key={`${t.list}-${t.id}`} className={off ? 'off' : undefined} title={t.name}>
                <span className="pk-fp-tile" role="img" aria-label={`${LISTS[t.list]}\u00a0: ${t.name}${off ? ', l’image ne servira pas' : ''}`} style={file ? undefined : { background: t.color, color: t.ink }}>
                  {file?.asset ? <AssetThumb asset={file.asset} /> : file ? <Icon name="alert" size={18} /> : <i>{t.initials}</i>}
                </span>
                <b aria-hidden="true">@{t.name}</b>
                <button type="button" aria-label={`Retirer ${t.name}`} disabled={locked} onClick={() => remove(t)}><span aria-hidden="true"><Icon name="close" size={12} /></span></button>
              </li>
            )
          })}
          {Object.entries(LISTS).map(([list, label]) => d[list].length < L[list] && (
            <li key={list}><button type="button" className="is-add" aria-haspopup="dialog" aria-label={`Ajouter un ${label.toLowerCase()}`} disabled={locked} onClick={() => setAdding(list)}>+ {label}</button></li>
          ))}
        </ul>
      </section>
      {/* Hors de la section : ses styles de vignettes ne doivent pas toucher la fenêtre. */}
      <AssetModal open={Boolean(adding)} onClose={() => setAdding('')} onAdd={add} accept="image/*" max={adding ? L[adding] - d[adding].length : 0}
        taken={files.filter((f) => f.asset && f.ref.startsWith(`${adding}:`)).map((f) => f.asset.id)} />
    </>
  )
}

function Sheets({ prod, d, setData, open, onOpen, season }) {
  return <SeasonSheet open={open === 'settings'} onClose={() => onOpen?.('')} text={TEXT} rows={ROWS} limits={L} prod={prod} d={d} setData={setData} season={season} />
}

const DATA = {
  format: DRAMA_FORMAT, limits: L, name: seriesName, stage: () => DRAMA.stage,
  show: { label: TEXT.title, ratios: DRAMA_FORMAT.ratio.map((r) => ({ id: r, label: r })), sound: true, images: dramaImages, swapImages, Blocks: Cast, Sheets },
}

/** Panneau d'un épisode de série (voir NarratedPanel). */
export const DramaEditorPanel = (props) => <NarratedPanel {...props} kind="drama" kit={DRAMA} data={DATA} />

/** Scène d'une série : lecteur et grille des épisodes (voir NarratedStage). */
export const DramaEditorStage = (props) => <NarratedStage {...props} kind="drama" kit={DRAMA} data={DATA} />
