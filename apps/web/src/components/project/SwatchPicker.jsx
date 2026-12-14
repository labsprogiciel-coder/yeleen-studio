import Icon from '../../lib/icons.jsx'
import useListbox from '../../lib/useListbox.js'
import Section from './Section.jsx'
import DashedButton from './DashedButton.jsx'
import '../../styles/project-kit.css'

/** Aperçu d'une option : `swatch` (valeur CSS `background`, dégradé ou couleur du contenu) ou `image` (adresse). Décoratif. */
const swatchStyle = (o) => (o.image ? { backgroundImage: `url("${o.image}")` } : o.swatch ? { background: o.swatch } : undefined)

/**
 * Choix d'un style (style visuel, musique, lieu, plateau) : bouton avec pastille, nom et description tronquée sur une ligne ;
 * liste déroulante (listbox) des options ; en pied, une action facultative `custom` (« Décrire mon propre plateau »).
 * `prefix` s'ajoute devant le nom dans le bouton (« @Studio · »). Clavier et fermeture : lib/useListbox.js.
 *
 * <SwatchPicker title="Style visuel" options={[{ id, name, desc, swatch }]} value={style} onChange={setStyle} />
 */
export default function SwatchPicker({ title, options = [], value, onChange, prefix = '', custom, listLabel, open, onOpenChange }) {
  const lb = useListbox({ open, onOpenChange })
  const cur = options.find((o) => o.id === value) ?? options[0]
  const name = listLabel ?? (title ? `Choisir : ${title.toLowerCase()}` : 'Choisir un style')
  if (!cur) return null
  return (
    <Section title={title}>
      <div className="pk-pick">
        <button ref={lb.btn} type="button" className="pk-trig sw" aria-haspopup="listbox" aria-expanded={lb.open} aria-label={`${title ? `${title} : ` : ''}${prefix}${cur.name}. ${name}`} onClick={lb.toggle} onKeyDown={lb.onButtonKey}>
          <span className="pk-sw" style={swatchStyle(cur)} aria-hidden="true" />
          <span className="pk-tx"><b>{prefix}{cur.name}</b>{cur.desc && <small>{cur.desc}</small>}</span>
          <Icon name="chevD" size={14} />
        </button>
        {lb.open && (
          <div ref={lb.list} className="pk-pop" onKeyDown={lb.onListKey}>
            <div role="listbox" aria-label={name}>
              {options.map((o) => (
                <button key={o.id} type="button" role="option" aria-selected={o.id === cur.id} className="pk-opt sw" title={o.desc ? `${o.name} : ${o.desc}` : o.name} onClick={() => { onChange?.(o.id); lb.close(true) }}>
                  <span className="pk-sw" style={swatchStyle(o)} aria-hidden="true" />
                  <span className="pk-tx"><b>{o.name}</b>{o.desc && <small>{o.desc}</small>}</span>
                </button>
              ))}
            </div>
            {/* Atteinte aux flèches (data-listbox-action) ; au clic, le focus revient au bouton avant l'action (qui peut ouvrir un dialogue). */}
            {custom && <DashedButton size="menu" data-listbox-action="" onClick={() => { lb.close(true); custom.onClick?.() }}>{custom.label}</DashedButton>}
          </div>
        )}
      </div>
    </Section>
  )
}
