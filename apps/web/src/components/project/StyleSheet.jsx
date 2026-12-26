import { useState } from 'react'
import Segmented from './Segmented.jsx'
import Sheet from './Sheet.jsx'
import { StyleTiles } from './StylePicker.jsx'
import '../../styles/project-kit.css'

/**
 * Feuille « Style » d'une animation : tous les styles du kit, une famille à la fois (`families` : { id, label } ; chaque style dit la
 * sienne, `family`), et sous la grille à quoi va bien le style choisi (`best`). Elle s'ouvre sur la famille du style choisi ; changer de
 * famille ne change pas le choix. Le choix vaut tout de suite, comme dans la rangée du panneau (StylePicker.jsx) ; « Utiliser ce style »
 * ferme. La grille garde la même hauteur d'une famille à l'autre : rien ne bouge sous le doigt.
 */
export default function StyleSheet({ open, onClose, title, families, options, value, onChange }) {
  const chosen = options.find((o) => o.id === value) ?? options[0]
  const [family, setFamily] = useState(chosen.family)
  // À l'ouverture, avant le rendu : la feuille met le focus sur le style choisi, qui doit déjà être dans la grille.
  const [was, setWas] = useState(open)
  if (was !== open) {
    setWas(open)
    if (open) setFamily(chosen.family)
  }
  const shown = options.filter((o) => o.family === family)
  return (
    <Sheet open={open} onClose={onClose} title={title} className="pk-stylesheet" focus='.pk-styles [aria-checked="true"]'>
      <Segmented label="Famille de styles" items={families} value={family} onChange={setFamily} />
      <StyleTiles key={family} grid className={shown.length < 3 ? 'is-few' : ''} label={families.find((f) => f.id === family)?.label} options={shown} value={chosen.id} onChange={onChange} />
      <p className="pk-stylebest" role="status"><b>{chosen.name}</b>{`Idéal pour ${chosen.best}.`}</p>
      <button type="button" className="pk-cta" onClick={() => onClose?.()}><span>Utiliser ce style</span></button>
    </Sheet>
  )
}
