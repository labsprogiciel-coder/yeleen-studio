import { forwardRef } from 'react'
import Icon from '../../lib/icons.jsx'
import { episodeWords } from '../../lib/episodeRun.js'
import { listSummary, readyLabel, startedTales, statusPill, taleName, taleSub, taleWords } from '../../lib/tales.js'
import Section from './Section.jsx'
import Sheet from './Sheet.jsx'
import StatusPill from './StatusPill.jsx'
import '../../styles/project-kit.css'

/**
 * Ligne « Épisode » (« Vidéo ») des formats racontés : le conte ouvert (son rang dans une tuile, son nom sur une ligne, son état en
 * pastille) ; un toucher ouvre la liste des contes (TaleSheet). À côté du titre, le compte des contes prêts (« 2 prêts »).
 * `tale` : le conte ouvert (lib/tales.js `currentTale`) ; `tales` : tous ceux de la saison ; `onOpen()`. La référence va au bouton.
 */
export const TalePicker = forwardRef(function TalePicker({ kind, tale, tales, onOpen }, ref) {
  const w = episodeWords(kind)
  const tw = taleWords(kind)
  const pill = statusPill(tale.status, kind)
  const name = taleName(kind, tale.title, tale.n)
  return (
    <Section title={w.Cap} meta={readyLabel(tales, kind)} className="pk-talesec">
      <button ref={ref} type="button" className="pk-tale" aria-haspopup="dialog" onClick={onOpen}
        aria-label={`${w.Cap} ${tale.n}${tale.title ? `\u00a0: ${tale.title}` : ''}, ${pill.statusLabel}. ${tw.pick}`}>
        <span className="pk-tale-n" aria-hidden="true">{tale.n}</span>
        <b className="pk-ell" title={name}>{name}</b>
        <StatusPill status={pill.status} tone={pill.tone} label={pill.statusLabel} />
        <Icon name="chevD" size={16} />
      </button>
    </Section>
  )
})

/**
 * Feuille « Épisodes de la série » (« Vidéos de la chaîne ») : une ligne par conte commencé (rang, nom sur une ligne, sous-ligne d'une
 * ligne : durée de la vidéo prête, « Script à écrire », « Modifié depuis la vidéo », en rouge « … à relancer » après un échec ; état
 * en pastille ; le conte ouvert teinté et coché), puis la ligne en pointillé « Nouvel épisode » avec le rang qu'il prendra. Choisir
 * une ligne change de conte et ferme la feuille (au parent de le faire : `onPick(id)`, `onNew()`). `fresh` : le conte neuf
 * ({ n }, lib/tales.js `newTale`) ou null quand la saison est pleine (la ligne est éteinte et le dit). Coque : Sheet.jsx.
 * `fallback()` : où rendre le focus si le sélecteur qui a ouvert la feuille a disparu entre-temps (voir Sheet.jsx).
 */
export default function TaleSheet({ open, onClose, kind, tales, value, fresh, onPick, onNew, fallback }) {
  const tw = taleWords(kind)
  const w = episodeWords(kind)
  const started = startedTales(tales)
  return (
    <Sheet open={open} onClose={onClose} title={tw.listTitle} note={listSummary(tales, kind)} className="pk-tsheet" focus='.pk-trow[aria-current="true"]' fallback={fallback}>
      {started.length > 0 && (
        <ul className="pk-tsheet-list">
          {started.map((t) => {
            const on = t.id === value
            const pill = statusPill(t.status, kind)
            const sub = taleSub(t, kind)
            const name = taleName(kind, t.title, t.n)
            return (
              <li key={t.id}>
                <button type="button" className="pk-trow" aria-current={on ? 'true' : undefined} onClick={() => onPick(t.id)}>
                  <span className="pk-tale-n" aria-hidden="true">{t.n}</span>
                  <span className="pk-tx">
                    <b title={name}><span className="sr-only">{t.title ? `${w.Cap} ${t.n}\u00a0: ` : ''}</span>{name}</b>
                    <small className={sub.tone === 'failed' ? 'failed' : undefined}>{sub.text}</small>
                  </span>
                  <StatusPill status={pill.status} tone={pill.tone} label={pill.statusLabel} />
                  <span className="pk-mopt-on" aria-hidden="true">{on && <Icon name="check" size={20} />}</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
      <button type="button" className="pk-dash pk-tnew" data-row="" disabled={!fresh} onClick={onNew}>
        <Icon name="plus" size={16} />
        <span className="pk-ell">{tw.fresh}</span>
        <small>{fresh ? `${w.Cap} ${fresh.n}` : tw.full}</small>
      </button>
    </Sheet>
  )
}
