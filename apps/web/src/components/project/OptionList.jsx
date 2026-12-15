import ProBadge from './ProBadge.jsx'
import ProNote from './ProNote.jsx'
import Section from './Section.jsx'
import '../../styles/project-kit.css'

/**
 * Cases à cocher (« Habillage », « Ouverture et fin ») : une option peut être désactivée et grisée, ou PRO (payante :
 * badge, décochée par défaut tant que `checked` n'est pas donné). `hint` : précision courte à droite, dans le libellé (pourquoi
 * l'option est désactivée : « Dès l’épisode 2 »). Composant contrôlé : `onToggle(id, coché)`.
 * `proPrice` : affiche la note de prix des options PRO sous la liste.
 *
 * <OptionList title="Habillage" items={[{ id: 'gen', label: 'Générique (5 s)', checked: true }, { id: 'logo', label: 'Retirer le Filigrane', pro: true }]} onToggle={toggle} />
 */
export default function OptionList({ title, items = [], onToggle, proPrice }) {
  return (
    <Section title={title} tight>
      <ul className="pk-checks">
        {items.map((it) => {
          const checked = it.checked ?? !it.pro
          return (
            <li key={it.id}>
              <label className={`pk-check${it.disabled ? ' off' : ''}`}>
                <input type="checkbox" checked={checked} disabled={it.disabled} onChange={(e) => onToggle?.(it.id, e.target.checked)} />
                <span>{it.label}</span>
                {it.hint && <small className="pk-check-hint">{it.hint}</small>}
                {it.pro && <ProBadge />}
              </label>
            </li>
          )
        })}
      </ul>
      {proPrice != null && items.some((it) => it.pro) && <ProNote price={proPrice} />}
    </Section>
  )
}
