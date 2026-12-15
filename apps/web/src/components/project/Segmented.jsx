import Icon from '../../lib/icons.jsx'
import { radioKeys } from '../../lib/radioKeys.js'
import '../../styles/project-kit.css'

/**
 * Réglage compact sur une ligne : l'intitulé à gauche, un choix segmenté à droite (32 px de haut ; cible de 40 px sur téléphone).
 * Quand la place manque, le choix passe sous l'intitulé, sur toute la largeur : rien n'est jamais coupé.
 * Choix unique (radiogroup nommé par l'intitulé visible ; ← → ↑ ↓ changent le choix, comme ChipRow).
 * `items` : `{ id, label, icon?, sub?, soon?, title?, aria? }` — `icon` : nom d'icône (lib/icons.jsx) avant le libellé ; `sub` : précision
 * discrète à côté (« 1K Standard », « 16:9 YouTube ») ; `soon` : marque écrite sous le libellé (« bientôt ») d'un choix qui ne se génère
 * pas encore, qui reste choisissable (il change le format) — le groupe est alors plus haut, pour ses deux lignes ; `title` : l'infobulle ;
 * `aria` : le nom lu (« 30 secondes »). Voir lib/settingsChoices.js pour les choix du cadre.
 * Les grandes puces (ChipRow) restent pour les choix aux libellés longs (sous-titres incrustés).
 *
 * <Segmented label="Durée d’un épisode" items={[{ id: 30, label: '30 s', aria: '30 secondes' }]} value={s} onChange={setS} />
 */
export default function Segmented({ label, items = [], value, onChange }) {
  const current = items.some((it) => it.id === value) ? value : items[0]?.id
  const tall = items.some((it) => it.soon)
  return (
    <div className="pk-setting">
      <span className="pk-setting-l" aria-hidden="true">{label}</span>
      <div className={`pk-segc${tall ? ' tall' : ''}`} role="radiogroup" aria-label={label}
        onKeyDown={(e) => radioKeys(e, items.map((it) => it.id), current, onChange)}>
        {items.map((it) => {
          const text = typeof it.label === 'string' ? it.label : String(it.id)
          const name = it.aria ?? (it.sub ? `${text}, ${it.sub}` : null)
          return (
            <button key={it.id} data-id={it.id} type="button" role="radio" className={`pk-segc-opt${it.soon ? ' soon' : ''}`} aria-checked={it.id === value}
              tabIndex={it.id === current ? 0 : -1} onClick={() => onChange?.(it.id)}
              title={it.title ?? [text, it.sub, it.soon].filter(Boolean).join(' · ')}
              aria-label={it.soon ? `${name ?? text}, ${it.soon}` : name ?? undefined}>
              <span className="pk-segc-t">
                {it.icon && <Icon name={it.icon} size={14} />}
                {it.label}
                {it.sub && <small className="pk-segc-sub">{it.sub}</small>}
              </span>
              {it.soon && <small className="pk-segc-soon">{it.soon}</small>}
            </button>
          )
        })}
      </div>
    </div>
  )
}

