import { forwardRef } from 'react'
import Icon from '../../lib/icons.jsx'
import ModelLogo from '../ModelLogo.jsx'
import '../../styles/menu.css' // .ml (ModelLogo)
import '../../styles/project-kit.css'

/**
 * Ligne de réglage : logo et nom du modèle à gauche, détail à droite (« références · son natif »), tronqué sur une ligne.
 * Avec `onClick`, c'est un bouton (chevron affiché) ; sinon une ligne d'information. Sert aussi pour « Épisode 1 · L'Ordre / 48 s »
 * à l'étape Montage (sans logo). `logo` vient de `logoFor(id)` (lib/modelLogos.js).
 *
 * `expanded` (avec `onClick`) : la ligne ouvre une liste (aria-expanded), comme le choix du modèle d'un épisode. La référence et les
 * autres attributs (`onKeyDown`…) vont au bouton : la liste refermée y rend le focus.
 *
 * <ModelSetting logo={logoFor('happy-wan')} name="Happy Wan" detail="vidéo" onClick={openModels} />
 */
const ModelSetting = forwardRef(function ModelSetting({ logo, name, detail, onClick, chevron = Boolean(onClick), label, expanded, ...rest }, ref) {
  const body = (
    <>
      {logo && <ModelLogo logo={logo} size={22} />}
      <b>{name}</b>
      {detail && <small>{detail}</small>}
      {chevron && <Icon name="chevD" size={14} />}
    </>
  )
  return onClick
    ? <button ref={ref} type="button" className="pk-row" onClick={onClick} aria-label={label} aria-expanded={expanded} {...rest}>{body}</button>
    : <div ref={ref} className="pk-row">{body}</div>
})
export default ModelSetting
