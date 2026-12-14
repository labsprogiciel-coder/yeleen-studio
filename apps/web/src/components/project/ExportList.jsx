import { withProDefaults } from '../../lib/projectKit.js'
import ProBadge from './ProBadge.jsx'
import ProNote from './ProNote.jsx'
import Section from './Section.jsx'
import '../../styles/project-kit.css'

/**
 * Formats d'export (étape Montage) : lignes bordées avec case à cocher, nom, méta (« 1920 × 1080 ») et badge PRO.
 * Les `free` premiers formats sont gratuits et cochés, les suivants PRO et décochés (lib/projectKit.js `withProDefaults`) ;
 * `pro` ou `checked` posés sur un format l'emportent. Contrôlé : `onToggle(id, coché)`. `proPrice` : note de prix sous la liste.
 * `hint` : précision courte après la méta (« bientôt » : format pas encore produit).
 *
 * <ExportList items={[{ id: 'yt', label: 'YouTube', meta: '1920 × 1080' }, { id: 'shorts', label: '3 extraits Shorts', meta: '9:16' }]} proPrice={20} onToggle={toggle} />
 */
export default function ExportList({ title = 'Exporter', items = [], free = 1, onToggle, proPrice }) {
  const rows = withProDefaults(items, free)
  return (
    <Section title={title} tight>
      <ul className="pk-checks pk-exports">
        {rows.map((it) => (
          <li key={it.id}>
            <label className={`pk-check${it.disabled ? ' off' : ''}`}>
              <input type="checkbox" checked={it.checked} disabled={it.disabled} onChange={(e) => onToggle?.(it.id, e.target.checked)} />
              <span title={it.label}>{it.label}</span>
              {it.meta && <small>{it.meta}</small>}
              {it.hint && <small className="pk-check-hint">{it.hint}</small>}
              {it.pro && <ProBadge />}
            </label>
          </li>
        ))}
      </ul>
      {proPrice != null && rows.some((it) => it.pro) && <ProNote price={proPrice} />}
    </Section>
  )
}
