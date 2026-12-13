import { useState } from 'react'
import { logoFor } from '../../lib/modelLogos.js'
import { durationLabel, itemLabel } from '../../lib/projectKit.js'
import { PODCAST, ctaFor } from './examples.js'
import ProjectPanel from './ProjectPanel.jsx'
import Section from './Section.jsx'
import ChipRow from './ChipRow.jsx'
import OutlineList from './OutlineList.jsx'
import DashedButton from './DashedButton.jsx'
import CastGrid from './CastGrid.jsx'
import VoiceList from './VoiceList.jsx'
import SwatchPicker from './SwatchPicker.jsx'
import ItemPicker from './ItemPicker.jsx'
import ModelSetting from './ModelSetting.jsx'
import PromptBox from './PromptBox.jsx'
import OptionList from './OptionList.jsx'
import ExportList from './ExportList.jsx'
import PlayerFrame from './PlayerFrame.jsx'
import EpisodeGrid from './EpisodeGrid.jsx'
import ChapterList from './ChapterList.jsx'

/** Composition du lecteur podcast (passée en `children` à PlayerFrame) : les deux animateurs face à face, une onde entre eux. */
function Hosts({ hosts, wave = [] }) {
  const [a, b] = hosts
  const host = (h) => (
    <span className="pk-duo-host">
      <i style={{ background: h.color, color: h.ink }} aria-hidden="true">{h.initials}</i>
      <b>{h.name}</b>
    </span>
  )
  return (
    <div className="pk-duo">
      {a && host(a)}
      <span className="pk-duo-wave" aria-hidden="true">{wave.map((h, i) => <i key={i} style={{ height: `${Math.round(h * 100)}%` }} />)}</span>
      {b && host(b)}
    </div>
  )
}

/**
 * Exemple d'assemblage du kit : le podcast « Le Grin » (données de examples.js), panneau et zone principale.
 * Branché sur aucune route : référence pour l'étape suivante (brancher le kit dans les pages), à monter dans un aperçu au besoin.
 * Les actions (IA, génération, export) ne font rien ici.
 */
export default function PodcastExample({ onBack }) {
  const T = PODCAST
  const [step, setStep] = useState('concept')
  const [ep, setEp] = useState(T.units[0].id)
  const [studio, setStudio] = useState(T.studios[0].id)
  const [open, setOpen] = useState('') // une seule liste ouverte à la fois : 'studio' | 'unit' | ''
  const [playing, setPlaying] = useState(null)
  const [sub, setSub] = useState(T.subtitles.value)
  const [finishes, setFinishes] = useState(T.finishes)
  const [exportsOn, setExportsOn] = useState({})

  const index = T.units.findIndex((u) => u.id === ep)
  const cur = { ...T.units[index], badge: itemLabel(index) }
  const stage = T.studios.find((s) => s.id === studio)?.stage
  const listProps = (key) => ({ open: open === key, onOpenChange: (v) => setOpen(v ? key : '') })
  const known = ['Studio', ...T.cast.map((c) => c.name)]
  const prompt = T.prompts[ep] ?? ''
  const toggleFinish = (id, on) => setFinishes((fs) => fs.map((f) => (f.id === id ? { ...f, checked: on } : f)))
  // Vignette d'un épisode prêt : le décor du plateau choisi, avec les pastilles des deux animateurs (renderThumb).
  const units = T.units.map((u) => (u.status === 'ready' ? { ...u, thumb: stage } : u))
  const exportsList = T.exports.map((x) => (x.id in exportsOn ? { ...x, checked: exportsOn[x.id] } : x))

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, height: '100%' }}>
      {/* minWidth 0 : la colonne garde sa largeur d'une étape à l'autre (sans elle, le min-content des textes en nowrap la pilote). */}
      <div style={{ flex: '1 1 340px', maxWidth: 380, minWidth: 0, minHeight: 0, height: '100%' }}>
        <ProjectPanel title={T.title} icon={T.icon} onBack={onBack} steps={T.steps} step={step} onStep={setStep} stepsLabel={T.stepsLabel} cta={{ label: ctaFor(T, step, cur), price: T.price }}>
          {step === 'concept' && (
            <>
              <Section title="Concept"><p className="pk-box">{T.concept.text}</p></Section>
              <Section title="Format"><ChipRow items={T.concept.format} /></Section>
              <OutlineList title={T.concept.outlineTitle} items={T.concept.outline} />
              <DashedButton>{T.concept.aiLabel}</DashedButton>
            </>
          )}
          {step === 'cast' && (
            <>
              <CastGrid title="Personnages" meta={T.castMeta} items={T.cast} addLabel={T.castAdd} />
              <VoiceList title="Rôles et voix" items={T.cast} playing={playing} onPlay={setPlaying} />
              <SwatchPicker title="Plateau" options={T.studios} value={studio} onChange={setStudio} prefix={T.studioPrefix} custom={{ label: T.studioCustom }} listLabel="Choisir un style de plateau" {...listProps('studio')} />
              <DashedButton>{T.castAiLabel}</DashedButton>
            </>
          )}
          {step === 'units' && (
            <>
              <ItemPicker title="Épisode" unit={T.unit} items={T.units} value={ep} onChange={setEp} meta={`1 prêt sur ${T.unitsTotal}`} footnote={T.unitsFootnote} listLabel="Choisir un épisode" {...listProps('unit')} />
              <Section label="Réglages" className="pk-settings">
                {T.models.map((m) => <ModelSetting key={m.id} logo={logoFor(m.id)} name={m.name} detail={m.detail} />)}
                <ChipRow items={T.specs} />
              </Section>
              <PromptBox title={`Prompt de l’épisode ${cur.badge}`} text={prompt} ready={cur.status === 'ready'} known={known} emptyText={`Pas encore de prompt. Idée : ${cur.idea} Le prompt est écrit avec l’épisode.`} edit={{ label: 'Modifier dans Émission', onClick: () => setStep('concept') }} />
            </>
          )}
          {step === 'edit' && (
            <>
              <Section title="Épisode à monter"><ModelSetting name={`Épisode 1 · ${T.units[0].title}`} detail={durationLabel(T.units[0].duration)} /></Section>
              <Section title="Sous-titres incrustés"><ChipRow label="Sous-titres incrustés" items={T.subtitles.options} value={sub} onChange={setSub} /></Section>
              <OptionList title={T.finishTitle} items={finishes} onToggle={toggleFinish} />
              <ExportList items={exportsList} onToggle={(id, on) => setExportsOn((o) => ({ ...o, [id]: on }))} proPrice={T.price} />
            </>
          )}
        </ProjectPanel>
      </div>
      <main style={{ flex: '999 1 480px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 18 }}>
        <PlayerFrame background={stage} ready={cur.status === 'ready'} noun={T.player.noun} eyebrow={`${T.project} · Épisode ${cur.badge} sur ${T.unitsTotal}`} title={cur.title} meta={cur.status === 'ready' ? T.player.meta : undefined}
          emptyText={<>Épisode {cur.badge} pas encore généré.<br />Écris-le dans l’onglet Émission, puis génère-le.</>} onDownload={() => {}} onShare={() => {}}>
          <Hosts hosts={T.cast} wave={T.player.wave} />
        </PlayerFrame>
        <EpisodeGrid title="Épisodes" unit={T.unit} items={units} value={ep} onChange={setEp} meta={`1 prêt sur ${T.unitsTotal}`}
          renderThumb={() => <span className="pk-thumb-duo">{T.cast.map((c) => <i key={c.id} style={{ background: c.color }} />)}</span>} />
        {cur.status === 'ready' && <ChapterList title="Chapitres YouTube" items={T.chapters} />}
      </main>
    </div>
  )
}
