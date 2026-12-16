import { useEffect, useState } from 'react'
import { logoFor } from '../../lib/modelLogos.js'
import { durationLabel, itemLabel, projectCrumb } from '../../lib/projectKit.js'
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
import { PodcastEditorPanel, PodcastEditorStage } from './PodcastEditor.jsx'
import useProduction, { CONFLICT_TEXT } from '../../lib/useProduction.js'
import useEpisodes from '../../lib/useEpisodes.js'
import { LEAVE_UNSAVED_TEXT } from '../../lib/episodeRun.js'
import '../../styles/project-kit.css'

/** Podcast d'exemple « Le Grin » : message des actions qui coûteraient des cauris (écrire, générer, monter). */
export const PODCAST_SOON = 'La génération des podcasts arrive bientôt. Ici, c’est un exemple : rien n’est lancé ni facturé.'
/** Message de l'écoute des voix, qui n'a pas encore d'extrait audio. */
export const PODCAST_VOICE_SOON = 'L’écoute des voix arrive bientôt. Ici, c’est un exemple : aucun son n’est joué.'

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
 * État d'un projet podcast, partagé par le panneau et la scène : étape, épisode choisi, plateau, liste ouverte, sous-titres,
 * habillage, exports, et le message des actions pas encore disponibles (`notice`, vidé au changement d'étape ;
 * `soon()` le message par défaut, `say(texte)` un autre).
 * En mémoire seulement : il dure tant que le composant qui appelle le hook reste monté.
 */
export function usePodcastProject(data = PODCAST, soonText = PODCAST_SOON) {
  const T = data
  const [step, setStepRaw] = useState('concept')
  const [ep, setEp] = useState(T.units[0].id)
  const [studio, setStudio] = useState(T.studios[0].id)
  const [open, setOpen] = useState('') // une seule liste ouverte à la fois : 'studio' | 'unit' | ''
  const [sub, setSub] = useState(T.subtitles.value)
  const [finishes, setFinishes] = useState(T.finishes)
  const [exportsOn, setExportsOn] = useState({})
  const [notice, setNotice] = useState('')

  const setStep = (s) => { setStepRaw(s); setNotice(''); setOpen('') }
  const index = Math.max(0, T.units.findIndex((u) => u.id === ep))
  const cur = { ...T.units[index], badge: itemLabel(index) }
  const stage = T.studios.find((s) => s.id === studio)?.stage
  const ready = T.units.filter((u) => u.status === 'ready').length
  return {
    T, step, setStep, ep, setEp, studio, setStudio, open, setOpen, sub, setSub,
    finishes, toggleFinish: (id, on) => setFinishes((fs) => fs.map((f) => (f.id === id ? { ...f, checked: on } : f))),
    exportsList: T.exports.map((x) => (x.id in exportsOn ? { ...x, checked: exportsOn[x.id] } : x)),
    toggleExport: (id, on) => setExportsOn((o) => ({ ...o, [id]: on })),
    notice, soon: () => setNotice(soonText), say: setNotice,
    cur, stage,
    // Vignette d'un épisode prêt : le décor du plateau choisi, avec les pastilles des deux animateurs (renderThumb).
    units: T.units.map((u) => (u.status === 'ready' ? { ...u, thumb: stage } : u)),
    ready,
    readyMeta: `${ready} prêt${ready > 1 ? 's' : ''} sur ${T.unitsTotal}`,
  }
}

/**
 * Panneau à quatre étapes (Émission, Animateurs, Épisodes, Montage) d'un projet podcast. `project` : l'objet de usePodcastProject.
 * Les actions payantes (bouton tangerine, « … avec l'IA ») et celles qui n'ont encore rien derrière (écouter une voix, ajouter un invité,
 * décrire son plateau) n'appellent rien : elles affichent `project.notice` au-dessus du bouton.
 * `id`, `tabIndex`, `className` passent au panneau (ProjectPanel).
 */
export function PodcastPanel({ project: p, onBack, backLabel = 'Vidéo', id, tabIndex, className }) {
  const { T, step, cur } = p
  const listProps = (key) => ({ open: p.open === key, onOpenChange: (v) => p.setOpen(v ? key : '') })
  const known = ['Studio', ...T.cast.map((c) => c.name)]
  const prompt = T.prompts[p.ep] ?? ''
  return (
    <ProjectPanel id={id} tabIndex={tabIndex} className={className} title={T.title} icon={T.icon} onBack={onBack} backLabel={backLabel}
      steps={T.steps} step={step} onStep={p.setStep} stepsLabel={T.stepsLabel} status={p.notice}
      cta={{ label: ctaFor(T, step, cur), price: T.price, onClick: p.soon }}>
      {step === 'concept' && (
        <>
          <Section title="Concept"><p className="pk-box">{T.concept.text}</p></Section>
          <Section title="Format"><ChipRow items={T.concept.format} /></Section>
          <OutlineList title={T.concept.outlineTitle} items={T.concept.outline} />
          <DashedButton onClick={p.soon}>{T.concept.aiLabel}</DashedButton>
        </>
      )}
      {step === 'cast' && (
        <>
          <CastGrid title="Personnages" meta={T.castMeta} items={T.cast} addLabel={T.castAdd} onAdd={p.soon} />
          <VoiceList title="Rôles et voix" items={T.cast} onPlay={() => p.say(PODCAST_VOICE_SOON)} />
          <SwatchPicker title="Plateau" options={T.studios} value={p.studio} onChange={p.setStudio} prefix={T.studioPrefix} custom={{ label: T.studioCustom, onClick: p.soon }} listLabel="Choisir un style de plateau" {...listProps('studio')} />
          <DashedButton onClick={p.soon}>{T.castAiLabel}</DashedButton>
        </>
      )}
      {step === 'units' && (
        <>
          <ItemPicker title="Épisode" unit={T.unit} items={T.units} value={p.ep} onChange={p.setEp} meta={p.readyMeta} footnote={T.unitsFootnote} listLabel="Choisir un épisode" {...listProps('unit')} />
          <Section label="Réglages" className="pk-settings">
            {T.models.map((m) => <ModelSetting key={m.id} logo={logoFor(m.id)} name={m.name} detail={m.detail} />)}
            <ChipRow items={T.specs} />
          </Section>
          <PromptBox title={`Prompt de l’épisode ${cur.badge}`} text={prompt} ready={cur.status === 'ready'} known={known} emptyText={`Pas encore de prompt. Idée : ${cur.idea} Le prompt est écrit avec l’épisode.`} edit={{ label: 'Modifier dans Émission', onClick: () => p.setStep('concept') }} />
        </>
      )}
      {step === 'edit' && (
        <>
          <Section title="Épisode à monter"><ModelSetting name={`Épisode 1 · ${T.units[0].title}`} detail={durationLabel(T.units[0].duration)} /></Section>
          <Section title="Sous-titres incrustés"><ChipRow label="Sous-titres incrustés" items={T.subtitles.options} value={p.sub} onChange={p.setSub} /></Section>
          <OptionList title={T.finishTitle} items={p.finishes} onToggle={p.toggleFinish} />
          <ExportList items={p.exportsList} onToggle={p.toggleExport} proPrice={T.price} />
        </>
      )}
    </ProjectPanel>
  )
}

/**
 * Scène d'un projet podcast : lecteur 16:9 de l'épisode choisi, grille des épisodes (synchronisée avec le panneau), chapitres YouTube
 * d'un épisode prêt. `as` : l'élément racine (`div` par défaut, `main` dans une page) ; `id`, `tabIndex`, `className` lui passent.
 * `onDownload` / `onShare` : outils du lecteur, absents si non fournis (le podcast d'exemple n'a pas de fichier à télécharger).
 */
export function PodcastStage({ project: p, as: Tag = 'div', className = '', onDownload, onShare, ...rest }) {
  const { T, cur } = p
  const ready = cur.status === 'ready'
  return (
    <Tag className={`pk-stage${className ? ` ${className}` : ''}`} {...rest}>
      <PlayerFrame background={p.stage} ready={ready} noun={T.player.noun} eyebrow={`${T.project} · Épisode ${cur.badge} sur ${T.unitsTotal}`} title={cur.title} meta={ready ? T.player.meta : undefined}
        emptyText={<>Épisode {cur.badge} pas encore généré.<br />Écris-le dans l’onglet Émission, puis génère-le.</>} onDownload={onDownload} onShare={onShare}>
        <Hosts hosts={T.cast} wave={T.player.wave} />
      </PlayerFrame>
      <EpisodeGrid title="Épisodes" unit={T.unit} items={p.units} value={p.ep} onChange={p.setEp} meta={p.readyMeta}
        renderThumb={() => <span className="pk-thumb-duo">{T.cast.map((c) => <i key={c.id} style={{ background: c.color }} />)}</span>} />
      {ready && <ChapterList title="Chapitres YouTube" items={T.chapters} />}
    </Tag>
  )
}

/**
 * Podcast de Cinéma, en deux éléments frères : le panneau à étapes puis la scène, à poser dans une mise en page à deux colonnes
 * (Cinéma : `.cx-body`). Ce sont les données du compte, pas l'exemple « Le Grin » : la production podcast la plus récente
 * (lib/useProduction.js), ou un podcast vide créé côté serveur à la première modification, enregistré tout seul (PodcastEditor.jsx).
 * `panel` et `stage` : props passées au panneau et à la scène (id, classe, élément racine…).
 * « Retour » enregistre d'abord ce qui attend, scripts compris (useEpisodes.leave : un échec garde le panneau ouvert une fois). À l'ouverture, si le focus s'est perdu (le bouton
 * cliqué a disparu avec la liste), il va au panneau (`panel.id`, `tabIndex` -1).
 * `onCrumb(texte, nom)` : le fil d'Ariane de la barre du haut (« Le Grin · Podcast », et le nom seul pour le téléphone), redonné quand le nom change.
 *
 * <PodcastProject onBack={() => openTool(null)} panel={{ id: 'cx-outils' }} stage={{ as: 'main', id: 'main' }} />
 */
export default function PodcastProject({ onBack, onCrumb, panel = {}, stage = {} }) {
  const [step, setStepRaw] = useState('concept')
  const [notice, setNotice] = useState('')
  const [open, setOpen] = useState('') // liste ouverte : 'studio' | 'unit' | 'model' (modèles vidéo de l'épisode) | ''
  const [ep, setEp] = useState('ep1') // épisode choisi, le même dans le panneau (sélecteur) et la scène (grille, lecteur)
  const prod = useProduction('podcast', { onConflict: () => setNotice(CONFLICT_TEXT) })
  // Épisodes générés (script, génération, vidéo), partagés par le panneau et la scène.
  const episodes = useEpisodes(prod, 'podcast', { say: setNotice })
  const setStep = (s) => { setStepRaw(s); setNotice(''); setOpen('') }
  const back = onBack && (async () => { prod.flush(); if (await episodes.leave()) onBack(); else setNotice(LEAVE_UNSAVED_TEXT) })
  // Fil d'Ariane de la barre du haut : « Le Grin · Podcast ».
  const crumb = projectCrumb(prod.doc.title, PODCAST.crumb)
  useEffect(() => { onCrumb?.(crumb, prod.doc.title.trim()) }, [crumb]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const at = document.activeElement
    if (panel.id && (!at || at === document.body)) document.getElementById(panel.id)?.focus({ preventScroll: true })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <PodcastEditorPanel prod={prod} episodes={episodes} step={step} onStep={setStep} ep={ep} onEp={setEp} notice={notice} say={setNotice} open={open} onOpen={setOpen} onBack={back} {...panel} />
      <PodcastEditorStage prod={prod} episodes={episodes} ep={ep} onEp={setEp} {...stage} />
    </>
  )
}
