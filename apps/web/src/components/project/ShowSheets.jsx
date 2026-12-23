import { useEffect, useId, useState } from 'react'
import Icon from '../../lib/icons.jsx'
import { REWRITE_CONFIRM_TEXT, SEASON_MIN_CONCEPT, seasonBlocker } from '../../lib/seasonWriter.js'
import Sheet from './Sheet.jsx'
import Field from './Field.jsx'
import OutlineEditor from './OutlineEditor.jsx'
import PanelChoice from './PanelChoice.jsx'
import PriceButton from './PriceButton.jsx'
import '../../styles/project-kit.css'

/*
 * Feuilles d'un podcast ou d'une série (coque : Sheet.jsx), ouvertes depuis le panneau (NarratedPanel.jsx) ou la scène. Tout s'y
 * enregistre seul, comme le reste du panneau.
 */

// Le bouton qui a ouvert la feuille a pu disparaître (élément retiré, lien de la saison) : le focus va au début du panneau.
const panelAnchor = () => document.querySelector('.pk-fp-anchor')

/**
 * « Ta série », « Ton émission » : le nom, l'histoire, le nombre d'épisodes, et « Écrire la saison » (gratuit, useSeasonWriter.js : le
 * titre et la description de chaque épisode). Une saison déjà là n'est remplacée qu'au second clic. La feuille se ferme dès que
 * l'écriture commence. `text` : ses libellés { title, name, namePlaceholder, about, aboutPlaceholder } ; `rows` : ses lignes de choix
 * [{ key, label, items }] (`key` : le champ du format) ; `limits` : les bornes des données ; le déroulé se déplie s'il y en a un.
 */
export function SeasonSheet({ open, onClose, text, rows, limits, prod, d, setData, season }) {
  const [parts, setParts] = useState(false)
  const partsId = useId()
  const writing = Boolean(season?.writing)
  useEffect(() => { if (!open) setParts(false) }, [open])
  useEffect(() => { if (open && writing) onClose() }, [writing]) // eslint-disable-line react-hooks/exhaustive-deps
  const verb = season?.written ? 'réécrire la saison' : 'écrire la saison'
  const confirming = Boolean(season?.confirming)
  const blocked = Boolean(seasonBlocker(d))
  const waiting = Boolean(season?.waiting) // épisodes pas encore lus : on ne sait pas lesquels garder
  return (
    <Sheet open={open} onClose={onClose} title={text.title} className="pk-show" focus=".pk-input" fallback={panelAnchor}>
      <Field label={text.name} value={prod.doc.title} maxLength={limits.title} placeholder={text.namePlaceholder} autoComplete="off"
        onChange={(v) => prod.update((x) => ({ ...x, title: v }))} />
      <Field label={text.about} multiline rows={4} counter value={d.concept} maxLength={limits.concept} placeholder={text.aboutPlaceholder}
        onChange={(v) => setData((x) => ({ ...x, concept: v }))} />
      <div className="pk-show-rows">
        {rows.map((r) => (
          <PanelChoice key={r.key} label={r.label} items={r.items} value={d.format[r.key]} onChange={(v) => setData((x) => ({ ...x, format: { ...x.format, [r.key]: v } }))} />
        ))}
        {d.outline?.length > 0 && (
          <div className="pk-show-more">
            <button type="button" className="pk-show-row" aria-expanded={parts} aria-controls={partsId} onClick={() => setParts(!parts)}>
              <b>Déroulé de chaque épisode</b>
              <small>{d.outline.length} partie{d.outline.length > 1 ? 's' : ''}</small>
              <Icon name="chevD" size={16} />
            </button>
            <div id={partsId} hidden={!parts}>
              {parts && (
                <OutlineEditor items={d.outline} limits={{ title: limits.segmentTitle, duration: limits.segmentDuration }}
                  onChange={(oid, patch) => setData((x) => ({ ...x, outline: x.outline.map((o) => (o.id === oid ? { ...o, ...patch } : o)) }))} />
              )}
            </div>
          </div>
        )}
      </div>
      <p className={`pk-show-note${confirming ? ' is-warn' : ''}`} role="status">
        {confirming ? REWRITE_CONFIRM_TEXT
          : blocked ? `Écris au moins ${SEASON_MIN_CONCEPT} caractères pour lancer la saison.`
            : waiting ? 'Chargement de tes épisodes…'
              : 'Qreativ écrit le titre et la description de chaque épisode. Tu peux tout changer ensuite.'}
      </p>
      <PriceButton label={writing ? 'Écriture de la saison…' : confirming ? `Confirmer\u00a0: ${verb}` : verb[0].toUpperCase() + verb.slice(1)} note="Gratuit"
        disabled={blocked || waiting} busy={writing} onClick={() => season?.write()} />
    </Sheet>
  )
}

/**
 * Fiche d'un personnage, d'un décor ou d'un animateur : son nom et son détail (`fields` : [{ key, label, placeholder, max }]).
 * `item` : l'élément ouvert (absent : feuille fermée) ; `remove` : { label, onClick }, absent pour un animateur.
 */
export function ItemSheet({ item, onClose, title, fields, onChange, remove }) {
  return (
    <Sheet open={Boolean(item)} onClose={onClose} title={title} className="pk-show" focus=".pk-input" fallback={panelAnchor}>
      {item && fields.map((f) => (
        <Field key={`${item.id}-${f.key}`} label={f.label} value={item[f.key]} maxLength={f.max} placeholder={f.placeholder} autoComplete="off" onChange={(v) => onChange({ [f.key]: v })} />
      ))}
      {remove && <button type="button" className="pk-show-del" onClick={remove.onClick}>{remove.label}</button>}
    </Sheet>
  )
}

/** « Ajouter » : un personnage ou un décor (`types` : [{ id, label, fields, full }]), créé au clic sur « Ajouter », une fois nommé. */
export function AddSheet({ open, onClose, types, onAdd }) {
  const [type, setType] = useState(types[0].id)
  const [draft, setDraft] = useState({})
  useEffect(() => {
    if (!open) return
    setDraft({})
    setType((types.find((t) => !t.full) ?? types[0]).id)
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  const at = types.find((t) => t.id === type) ?? types[0]
  const named = Boolean((draft.name ?? '').trim())
  const add = (e) => {
    e.preventDefault()
    if (!named || at.full) return
    onAdd(at.id, Object.fromEntries(at.fields.map((f) => [f.key, (draft[f.key] ?? '').trim()])))
  }
  return (
    <Sheet open={open} onClose={onClose} title="Ajouter" className="pk-show" focus=".pk-input">
      <form className="pk-show-form" onSubmit={add}>
        <div className="pk-show-tabs" role="group" aria-label="Quoi ajouter">
          {types.map((t) => (
            <button key={t.id} type="button" aria-pressed={t.id === at.id} disabled={t.full} title={t.full || undefined} onClick={() => setType(t.id)}>{t.label}</button>
          ))}
        </div>
        {at.fields.map((f) => (
          <Field key={f.key} label={f.label} value={draft[f.key] ?? ''} maxLength={f.max} placeholder={f.placeholder} autoComplete="off" onChange={(v) => setDraft((x) => ({ ...x, [f.key]: v }))} />
        ))}
        <button type="submit" className="pk-cta" disabled={!named || Boolean(at.full)}><span>Ajouter</span></button>
      </form>
    </Sheet>
  )
}
