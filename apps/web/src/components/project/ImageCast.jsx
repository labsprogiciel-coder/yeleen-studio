import { useEffect, useRef, useState } from 'react'
import Icon from '../../lib/icons.jsx'
import { nameFromFile } from '../../lib/dramaData.js'
import { fileId } from '../../lib/narratedPanel.js'
import AssetThumb from '../AssetThumb.jsx'
import AssetModal from '../cinema/AssetModal.jsx'

/**
 * Les images d'un podcast ou d'une série sous la description : « Personnages et décors », « Animateurs » (facultatifs). Une vignette par
 * élément, son nom (tiré du fichier) en bas et sa croix en haut, puis les cases « + Personnage », qui ouvrent la bibliothèque.
 * `tiles` : [{ id, list, name, initials, color, ink }] ; `nouns` : le nom d'un élément de chaque liste (« Personnage ») ; `adds` :
 * [{ list, room (places libres), label (nom accessible) }], une case chacun ; `onAdd(liste, [{ image, name }])`, `onRemove(tuile)` ;
 * `duo` : deux grandes vignettes par ligne ; le reste vient de NarratedPanel.jsx.
 */
export default function ImageCast({ title, tiles, nouns, adds, onAdd, onRemove, duo = false, locked, files, used, ownFiles, say }) {
  const [adding, setAdding] = useState('') // liste à compléter ; '' : bibliothèque fermée
  const box = useRef(null)
  // Le bouton touché (croix, case) a pu disparaître avec sa vignette : le focus va à la première case, sinon à la dernière croix.
  const moved = useRef(false)
  useEffect(() => {
    if (!moved.current || adding) return
    moved.current = false
    if (document.activeElement === document.body) (box.current?.querySelector('.is-add') ?? [...box.current?.querySelectorAll('button') ?? []].at(-1))?.focus()
  }, [tiles.length, adding])
  const add = async (picked) => {
    const list = adding
    try {
      const own = await ownFiles(picked)
      moved.current = true
      onAdd(list, own.map((a) => ({ image: fileId(a), name: nameFromFile(a) })))
    } catch {
      say('Cette image n’a pas pu être ajoutée. Réessaie.')
    }
  }
  const remove = (t) => {
    moved.current = true
    onRemove(t)
  }
  return (
    <>
      <section ref={box} className={`pk-fp-cast${duo ? ' is-duo' : ''}`} aria-label={title}>
        <div className="pk-fp-filesh"><b>{title}</b><small>Facultatif</small></div>
        <ul className={tiles.length ? undefined : 'is-empty'}>
          {tiles.map((t) => {
            const file = files.find((f) => f.ref === `${t.list}:${t.id}`)
            const off = Boolean(file) && !used.includes(file)
            return (
              <li key={`${t.list}-${t.id}`} className={off ? 'off' : undefined} title={t.name}>
                <span className="pk-fp-tile" role="img" aria-label={`${nouns[t.list]}\u00a0: ${t.name}${off ? ', l’image ne servira pas' : ''}`} style={file ? undefined : { background: t.color, color: t.ink }}>
                  {file?.asset ? <AssetThumb asset={file.asset} /> : file ? <Icon name="alert" size={18} /> : <i>{t.initials}</i>}
                </span>
                <b aria-hidden="true">@{t.name}</b>
                <button type="button" aria-label={`Retirer ${t.name}`} disabled={locked} onClick={() => remove(t)}><span aria-hidden="true"><Icon name="close" size={12} /></span></button>
              </li>
            )
          })}
          {adds.map(({ list, label }, i) => (
            <li key={`${list}-${i}`}><button type="button" className="is-add" aria-haspopup="dialog" aria-label={label} disabled={locked} onClick={() => setAdding(list)}>+ {nouns[list]}</button></li>
          ))}
        </ul>
      </section>
      {/* Hors de la section : ses styles de vignettes ne doivent pas toucher la fenêtre. */}
      <AssetModal open={Boolean(adding)} onClose={() => setAdding('')} onAdd={add} accept="image/*" max={adds.find((a) => a.list === adding)?.room ?? 0}
        taken={files.filter((f) => f.asset && f.ref.startsWith(`${adding}:`)).map((f) => f.asset.id)} />
    </>
  )
}
