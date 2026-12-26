import { useEffect, useId, useRef, useState } from 'react'
import { VOICES } from '@studio/catalog/voices'
import { RATIO_LABELS } from '../../lib/facelessData.js'
import { flagFor } from '../../lib/flags.js'
import { logoFor } from '../../lib/modelLogos.js'
import useListbox from '../../lib/useListbox.js'
import Icon from '../../lib/icons.jsx'
import { STILLS } from '../../lib/episodeRun.js'
import { ratioChoices } from '../../lib/settingsChoices.js'
import Sheet from './Sheet.jsx'
import Segmented from './Segmented.jsx'
import Field from './Field.jsx'
import OutlineEditor from './OutlineEditor.jsx'
import VoiceList from './VoiceList.jsx'
import SwatchPicker from './SwatchPicker.jsx'
import '../../styles/project-kit.css'

// « Voix masculine · accent américain · Grave, profond » : une voix de la liste.
const voiceDesc = (v) => `${v.gender === 'f' ? 'Voix féminine' : 'Voix masculine'}${flagFor(v.country) ? ` · accent ${flagFor(v.country).accent}` : ''} · ${v.trait}`
const ELEVEN = logoFor('eleven-v3')

/**
 * Voix off du narrateur : la tuile (logo ElevenLabs, « Voix George · chaleureux, posé ») et le choix parmi les voix
 * ElevenLabs prêtes à l'emploi : « Changer la voix » ouvre la liste (genre, accent et caractère de chacune, drapeau de l'accent en
 * pastille). `narrator` : celui de la production (`voiceId` vide : la voix par défaut du format, Brian ou George) ; `onChange(id)` ;
 * `open`/`onOpenChange` : liste ouverte. `ui`, `data` : libellés et briques du format. Clavier et fermeture : lib/useListbox.js.
 */
function NarratorVoice({ ui, data, narrator, onChange, open, onOpenChange }) {
  const lb = useListbox({ open, onOpenChange })
  const cur = data.voice(narrator.voiceId)
  return (
    <div className="pk-pick">
      <VoiceList meta="voix ElevenLabs" logo={ELEVEN} solo items={[data.tile(narrator)]}
        onChange={lb.toggle} changeRef={lb.btn} changeProps={{ 'aria-haspopup': 'listbox', 'aria-expanded': lb.open, onKeyDown: lb.onButtonKey }} />
      {lb.open && (
        <div ref={lb.list} className="pk-pop" onKeyDown={lb.onListKey}>
          <div role="listbox" aria-label={ui.voiceListLabel}>
            {VOICES.map((v) => {
              const flag = flagFor(v.country)
              return (
                <button key={v.id} type="button" role="option" aria-selected={v.id === cur.id} className="pk-opt sw" title={`${v.label} : ${voiceDesc(v)}`}
                  onClick={() => { onChange(v.id); lb.close(true) }}>
                  <span className="pk-sw" style={flag ? { backgroundImage: `url("${flag.src}")` } : undefined} aria-hidden="true" />
                  <span className="pk-tx"><b>{v.label}</b><small>{voiceDesc(v)}</small></span>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * Une ligne des réglages qui se déplie sur place : l'intitulé, la valeur actuelle sur une ligne, un chevron ; dessous, une fois
 * dépliée, son éditeur (`children`, monté seulement ouvert). `open`, `onToggle()`.
 */
function Row({ label, value, open, onToggle, children }) {
  const id = useId()
  return (
    <li className={`pk-set${open ? ' is-open' : ''}`}>
      <button type="button" className="pk-set-row" aria-expanded={open} aria-controls={id} onClick={onToggle}>
        <b>{label}</b>
        <small title={value}>{value}</small>
        <Icon name="chevR" size={16} />
      </button>
      <div id={id} className="pk-set-body" hidden={!open}>{open && children}</div>
    </li>
  )
}

/**
 * Feuille « Style et voix » (« Série et voix » pour une animation, dont le style est dans le panneau) d'un format raconté : ce qui vaut pour toute la série (toute la chaîne), dans une
 * seule liste bordée de lignes d'une ligne : le nom, le concept, le cadre (choix segmenté sur la ligne), la voix du narrateur, le
 * déroulé ; avec un modèle de clips animés, aussi la voix décrite et la musique (seuls ces modèles s'en servent). Les lignes à
 * chevron se déplient sur place sur leur éditeur, une à la fois. Rien à valider : tout s'enregistre seul, comme le reste du panneau.
 * `prod` (useProduction), `kit` et `data` (voir NarratedStage.jsx), `engine` : moteur du modèle choisi. `children` :
 * le style visuel, au-dessus de la liste. Coque : Sheet.jsx.
 */
export default function NarratedSettings({ open, onClose, kit, data, prod, engine, children }) {
  const { doc, update } = prod
  const d = doc.data
  const ui = kit.ui
  const L = data.limits
  const [at, setAt] = useState('') // ligne dépliée : 'name' | 'concept' | 'voice' | 'outline' | 'described' | 'music' | ''
  const [pop, setPop] = useState('') // liste déroulante ouverte : 'voice' | 'music' | ''
  const list = useRef(null)
  const setData = (fn) => update((x) => ({ ...x, data: fn(x.data) }))
  const setNarrator = (k, v) => setData((x) => ({ ...x, narrator: { ...x.narrator, [k]: v } }))
  const toggle = (k) => () => { setPop(''); setAt((v) => (v === k ? '' : k)) }
  // Feuille refermée : la prochaine ouverture repart de la liste, tout replié.
  useEffect(() => { if (!open) { setAt(''); setPop('') } }, [open])
  // Nom, concept, voix décrite : le champ déplié prend le focus (le clavier du téléphone s'ouvre dessus).
  useEffect(() => {
    if (['name', 'concept', 'described'].includes(at)) list.current?.querySelector('.pk-set.is-open .pk-input')?.focus()
  }, [at])
  const clips = engine !== STILLS
  const music = kit.music.find((m) => m.id === d.music) ?? kit.music[0]
  const parts = d.outline.length
  return (
    <Sheet open={open} onClose={onClose} title={ui.settingsTitle} className="pk-ssheet">
      {children}
      <ul className="pk-sets" ref={list}>
        <Row label={ui.nameLabel} value={doc.title.trim() || ui.nameEmpty} open={at === 'name'} onToggle={toggle('name')}>
          <Field label={ui.nameLabel} hideLabel value={doc.title} maxLength={L.title} placeholder={ui.namePlaceholder} autoComplete="off"
            onChange={(v) => update((x) => ({ ...x, title: v }))} />
        </Row>
        <Row label={kit.concept.title} value={d.concept.trim() || ui.conceptEmpty} open={at === 'concept'} onToggle={toggle('concept')}>
          <Field label={kit.concept.title} hideLabel multiline rows={4} counter value={d.concept} maxLength={L.concept} placeholder={ui.conceptPlaceholder}
            onChange={(v) => setData((x) => ({ ...x, concept: v }))} />
        </Row>
        <li className="pk-set">
          <div className="pk-set-row is-static">
            <Segmented label="Cadre" items={ratioChoices(data.format.ratio, RATIO_LABELS).map((x) => ({ id: x.id, label: x.label, title: x.title, aria: x.aria }))} value={d.format.ratio}
              onChange={(v) => setData((x) => ({ ...x, format: { ...x.format, ratio: v } }))} />
          </div>
        </li>
        <Row label={ui.voiceTitle} value={data.voice(d.narrator.voiceId).label} open={at === 'voice'} onToggle={toggle('voice')}>
          <NarratorVoice ui={ui} data={data} narrator={d.narrator} onChange={(v) => setNarrator('voiceId', v)} open={pop === 'voice'} onOpenChange={(v) => setPop(v ? 'voice' : '')} />
        </Row>
        {/* Le déroulé guide l'écriture du script : un clip n'en a pas. */}
        {!clips && (
          <Row label={ui.outlineTitle} value={`${parts} partie${parts > 1 ? 's' : ''}`} open={at === 'outline'} onToggle={toggle('outline')}>
            <OutlineEditor items={d.outline} limits={{ title: L.segmentTitle, duration: L.segmentDuration }}
              onChange={(oid, patch) => setData((x) => ({ ...x, outline: x.outline.map((o) => (o.id === oid ? { ...o, ...patch } : o)) }))} />
          </Row>
        )}
        {clips && (
          <Row label={ui.narratorVoiceLabel} value={d.narrator.voice.trim() || 'À décrire'} open={at === 'described'} onToggle={toggle('described')}>
            <Field label={ui.narratorVoiceLabel} hideLabel value={d.narrator.voice} maxLength={L.narratorVoice} placeholder={ui.narratorVoicePlaceholder} autoComplete="off"
              hint={ui.narratorVoiceHint} onChange={(v) => setNarrator('voice', v)} />
          </Row>
        )}
        {clips && (
          <Row label={ui.musicTitle} value={music?.name ?? ''} open={at === 'music'} onToggle={toggle('music')}>
            <SwatchPicker options={kit.music} value={d.music} onChange={(v) => setData((x) => ({ ...x, music: v }))}
              listLabel={ui.musicListLabel} open={pop === 'music'} onOpenChange={(v) => setPop(v ? 'music' : '')} />
          </Row>
        )}
      </ul>
    </Sheet>
  )
}
