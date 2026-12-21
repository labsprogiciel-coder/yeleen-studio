import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { VOICES } from '@studio/catalog/voices'
import { RATIO_LABELS, minutesLabel, shortTitle } from '../../lib/facelessData.js'
import { flagFor } from '../../lib/flags.js'
import { logoFor } from '../../lib/modelLogos.js'
import useListbox from '../../lib/useListbox.js'
import useMedia from '../../lib/useMedia.js'
import Icon from '../../lib/icons.jsx'
import { PHONE_MAX } from '../../lib/accountMenu.js'
import { stepNav } from '../../lib/projectKit.js'
import {
  SOON, STILLS, chaptersWithin, durationChoices, episodeWords, isReady, notWrittenText, progressText, readyCount, realExports, soonItems, stageMeta,
  videoRatio, withRuns,
} from '../../lib/episodeRun.js'
import { NO_EPISODES } from '../../lib/useEpisodes.js'
import { mismatchText, seasonLabels, writtenText } from '../../lib/seasonWriter.js'
import useSeasonWriter from './useSeasonWriter.js'
import SaveState from './SaveState.jsx'
import ProjectPanel, { ToolIcon } from './ProjectPanel.jsx'
import Section from './Section.jsx'
import ChipRow from './ChipRow.jsx'
import Segmented from './Segmented.jsx'
import { ratioChoices } from '../../lib/settingsChoices.js'
import Field from './Field.jsx'
import ItemPicker from './ItemPicker.jsx'
import OutlineEditor from './OutlineEditor.jsx'
import DashedButton from './DashedButton.jsx'
import VoiceList from './VoiceList.jsx'
import SwatchPicker from './SwatchPicker.jsx'
import OptionList from './OptionList.jsx'
import ExportList from './ExportList.jsx'
import PlayerFrame from './PlayerFrame.jsx'
import EpisodeGrid from './EpisodeGrid.jsx'
import ChapterList from './ChapterList.jsx'
import { EpisodeMontage, EpisodeRun, EpisodeScript, EpisodeSettings, montageAction, useEpisodeStep, useEpisodeVideo } from './EpisodeStep.jsx'
import '../../styles/chrome.css' // .sr-only
import '../../styles/project-kit.css'

/*
 * Éditeur partagé des formats racontés en voix off sur des images (`isNarrated` : la vidéo faceless, FacelessEditor.jsx, et le conte
 * animé, ConteEditor.jsx). Le panneau à quatre étapes et sa scène, sur les vraies données du compte (lib/useProduction.js), comme le
 * podcast (PodcastEditor.jsx : déroulé, minutes, cadre) et la série courte (DramaEditor.jsx : montage, sous-titres).
 * Ce qui change d'un format à l'autre vient de trois props :
 * - `kind` : 'faceless' ou 'conte', transmis tel quel au moteur des épisodes (EpisodeStep.jsx), à l'écriture (lib/seasonWriter.js) et
 *   aux textes du parcours (lib/episodeRun.js `episodeWords` : « la vidéo », « le conte ») ;
 * - `kit` : le kit d'exemple (examples.js, FACELESS ou CONTE) : étapes, styles, musiques, habillage, exports, et ses libellés `ui` ;
 * - `data` : les briques d'affichage du format (lib/facelessData.js, lib/conteData.js), sous des noms communs : `format`, `limits`,
 *   `name` (nom affiché), `style`, `episodes`, `todoText`, `chapters`, `finishes`, `exports`, `voice` (voix ElevenLabs du narrateur),
 *   `tile` (sa tuile).
 * Les modèles proposés, en « Images + voix off » par défaut (images fixes Nano Banana 2 et voix ElevenLabs du narrateur,
 * `narrator.voiceId`, assemblées), ou en clips d'un modèle vidéo à son natif, payés en cauris : voir EpisodeStep.jsx.
 *
 * Téléphone et tablette (900 px au plus, comme Cinéma), maquette « Studio mobile, panneau Conte » : l'en-tête tient sur trois niveaux
 * au lieu de quatre (le retour, l'icône et le titre passent sur la ligne de « Créer / Créations », voir `onHead` ; les étapes sont des
 * onglets soulignés en haut du panneau) ; le modèle est une ligne avec son prix, sa liste une feuille qui monte du bas
 * (EpisodeSettings `sheet`) ; à l'étape Style, le pied mène d'une étape à l'autre (« ← Recueil », « Suivant : Contes → ») au lieu
 * de l'action « Créer le style avec l'IA », qui reste en pointillé « bientôt » sous le style visuel, et la voix décrite se replie
 * tant que le modèle choisi est « Images + voix off », qui ne s'en sert pas. Au bureau, rien ne change.
 */
const PHONE = `(max-width:${PHONE_MAX}px)`

// Libellé `t` du kit, ses `{clé}` remplacées par `vars` (« {name} · Vidéo {n}.mp4 »).
const fill = (t, vars) => t.replace(/\{(\w+)\}/g, (m, k) => (Object.hasOwn(vars, k) ? String(vars[k]) : m))

// « Voix masculine · accent américain · Grave, profond » : une voix de la liste.
const voiceDesc = (v) => `${v.gender === 'f' ? 'Voix féminine' : 'Voix masculine'}${flagFor(v.country) ? ` · accent ${flagFor(v.country).accent}` : ''} · ${v.trait}`
const ELEVEN = logoFor('eleven-v3')

/**
 * Voix off du narrateur (ou du conteur) : la tuile (logo ElevenLabs, « Voix Brian · grave, profond »), son écoute (« bientôt » : pas
 * encore d'extrait) et le choix parmi les voix ElevenLabs prêtes à l'emploi : « Changer la voix » ouvre la liste (genre, accent et
 * caractère de chacune, drapeau de l'accent en pastille). `narrator` : celui de la production (`voiceId` vide : la voix par défaut du
 * format, Brian ou George) ; `onChange(id)` ; `open`/`onOpenChange` : liste ouverte (une seule liste du panneau à la fois). `ui`, `data` :
 * libellés et briques du format. Clavier et fermeture : lib/useListbox.js.
 */
function NarratorVoice({ ui, data, narrator, onChange, onPlay, open, onOpenChange }) {
  const lb = useListbox({ open, onOpenChange })
  const cur = data.voice(narrator.voiceId)
  return (
    <div className="pk-pick">
      <VoiceList title={ui.voiceTitle} meta={`voix ElevenLabs · écoute ${SOON}`} logo={ELEVEN} solo playSoon={SOON} items={[data.tile(narrator)]} onPlay={onPlay}
        onChange={lb.toggle} changeRef={lb.btn} changeProps={{ 'aria-haspopup': 'listbox', 'aria-expanded': lb.open, onKeyDown: lb.onButtonKey }} />
      {lb.open && (
        <div ref={lb.list} className="pk-pop" onKeyDown={lb.onListKey}>
          <div role="listbox" aria-label={ui.voiceListLabel}>
            {VOICES.map((v) => {
              const flag = flagFor(v.country)
              return (
                <button key={v.id} type="button" role="option" aria-selected={v.id === cur.id} className="pk-opt sw" title={`${v.label} : ${voiceDesc(v)}`}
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
 * Voix décrite sur téléphone, tant que le modèle choisi est « Images + voix off » (qui lit la voix ElevenLabs et ne s'en sert pas) :
 * repliée sous un titre qui dit à quoi elle sert, pour que l'étape Style tienne sur un écran. Un toucher la déplie ; ce qui est
 * saisi est gardé. `children` : le champ.
 */
function DescribedVoice({ children }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <div className="pk-fold">
      <button type="button" className="pk-fold-t" aria-expanded={open} aria-controls={id} onClick={() => setOpen((v) => !v)}>
        <span className="pk-tx"><b>Voix décrite pour les clips animés</b><small>Non utilisée avec «&nbsp;Images + voix off&nbsp;»</small></span>
        <Icon name="chevD" size={16} />
      </button>
      <div id={id} className="pk-fold-b" hidden={!open}>{children}</div>
    </div>
  )
}

const EPISODES_SHOWN = 6 // la grille de la scène : six unités, sans ligne « + 14 vidéos à écrire » (la maquette n'en montre pas)

/**
 * Panneau à quatre étapes (Chaîne ou Recueil, Style, Vidéos ou Contes, Montage) d'un format raconté. Mêmes props que
 * PodcastEditorPanel : `prod` (objet de useProduction), `step`/`onStep`, `ep`/`onEp` (unité choisie, partagée avec la scène),
 * `notice`/`say` (message au-dessus de l'action), `open`/`onOpen` (liste déroulante ouverte : 'unit', 'model', 'style', 'music' ou
 * 'voice'), `episodes` (lib/useEpisodes.js, partagé avec la scène), `id`, `tabIndex`, `className` (au panneau), `backName` (nom
 * accessible du retour, voir ProjectPanel) ; plus `kind`, `kit` et `data` (voir plus haut).
 * `onHead({ title, icon, onBack })` puis `onHead(null)` au départ (Cinema.jsx) : de quoi montrer le retour, l'icône et le titre du
 * panneau sur la ligne de « Créer / Créations » sur téléphone ; le panneau n'affiche alors plus son propre en-tête.
 * Première étape : nom, concept, format (nombre d'unités, durée, cadre) et déroulé ; l'écriture des unités part du bouton en pointillé
 * et de l'action tangerine (première étape, et troisième tant que rien n'est écrit). Style : la voix ElevenLabs du narrateur (liste des
 * voix, écoute bientôt) et la voix décrite (que suit le modèle vidéo des clips animés), le style visuel et la musique de fond
 * (clips animés seulement pour l'instant), repris dans le prompt de chaque image ou clip. Troisième étape : réglages (« Images + voix
 * off » ou un modèle vidéo, la résolution, la durée), même pour une unité pas encore écrite (comme la maquette), puis, une fois écrite,
 * l'état de sa génération et son script ; rien d'autre sous la durée. « Générer la vidéo N » (« le conte N ») à son prix réel
 * (EpisodeStep.jsx). Montage : la vidéo assemblée se télécharge et se partage ; sous-titres, habillage et exports en haute définition
 * arrivent bientôt.
 */
export function NarratedEditorPanel({ kind, kit, data, prod, episodes = NO_EPISODES, step, onStep, ep, onEp, notice, say, open = '', onOpen, onBack, onHead, backLabel = 'Vidéo', backName, id, tabIndex, className }) {
  const { doc, update, load } = prod
  const d = doc.data
  const ui = kit.ui
  const L = data.limits
  const w = episodeWords(kind)
  const soon = () => say(ui.soon)
  const setData = (fn) => update((x) => ({ ...x, data: fn(x.data) }))
  const setFormat = (k, v) => setData((x) => ({ ...x, format: { ...x.format, [k]: v } }))
  const setNarrator = (k, v) => setData((x) => ({ ...x, narrator: { ...x.narrator, [k]: v } }))
  const setFlag = (k, fid, on) => setData((x) => ({ ...x, [k]: { ...x[k], [fid]: on } }))
  const ready = load === 'ready'
  const stepNow = useRef(step)
  stepNow.current = step
  const refocus = useRef(null)
  // Téléphone et tablette : en-tête sur la ligne de « Créer / Créations » (donné à la page avant le premier affichage, pour qu'aucune
  // image ne montre l'écran sans titre), feuille des modèles, pied de navigation de l'étape Style, voix décrite repliée.
  const phone = useMedia(PHONE)
  const compact = phone && Boolean(onHead)
  // Passage du bureau au téléphone (tablette tournée) : la liste des modèles ouverte se ferme, au lieu de devenir une feuille modale
  // que personne n'a demandée, invisible si la vue « Créations » cache le panneau.
  useEffect(() => { if (open === 'model') onOpen?.('') }, [phone]) // eslint-disable-line react-hooks/exhaustive-deps
  const backNow = useRef(onBack)
  backNow.current = onBack
  useLayoutEffect(() => {
    if (!onHead) return undefined
    onHead({ title: kit.panelTitle, icon: <ToolIcon icon={kit.icon} />, onBack: () => backNow.current?.() })
    return () => onHead(null)
  }, [onHead, kit])
  // Pied de l'étape Style sur téléphone : l'étape d'avant et la suivante. Le bouton cliqué disparaît avec ce pied : le focus va au corps.
  const nav = stepNav(kit.steps, step)
  const go = (key) => (ev) => {
    refocus.current = ev.currentTarget.closest('.pk-panel')?.querySelector('.pk-body') ?? null
    onStep(key)
  }
  const { write, writing, confirming } = useSeasonWriter({
    prod, step, say, kind, writes: episodes.view?.writes,
    // Comme le podcast : partie de la première étape sans saisie en cours, l'écriture ouvre la troisième ; sinon l'annonce seule.
    onDone: (n, remaining, from) => {
      const at = document.activeElement
      const typing = at?.matches?.('input, textarea, select, [contenteditable="true"]')
      if (from != null && from !== 'units' && from === stepNow.current && !typing) {
        // Depuis l'action tangerine (hors du corps), le focus va aussi au corps du panneau, qui reste : il ne se perd pas.
        refocus.current = at?.closest?.('.pk-body') ?? at?.closest?.('.pk-panel')?.querySelector?.('.pk-body') ?? null
        onStep('units')
      }
      say(writtenText(n, remaining, kind))
    },
  })
  useEffect(() => {
    const body = refocus.current
    refocus.current = null
    const at = document.activeElement
    if (body?.isConnected && (!at || at === document.body)) body.focus({ preventScroll: true })
  }, [step])
  const season = d.season
  const labels = seasonLabels({ episodes: d.format.episodes, written: season.length, confirming, kind })
  // Toutes les unités (20 au plus), pour le sélecteur ; l'unité choisie est celle de la scène, la première si elle n'existe plus.
  // « 1 prête sur 20 » à côté du sélecteur (comme la maquette) : les unités générées, sur toute la série ou tout le recueil.
  const all = data.episodes(d.format, L.season, season).items
  const eps = data.episodes(d.format, L.season, season, { ready: readyCount(all, episodes.byId) })
  const index = Math.max(0, eps.items.findIndex((it) => it.id === ep))
  const cur = eps.items[index]
  const n = index + 1
  const written = cur?.status === 'written'
  // Génération de l'unité choisie (réglages, devis, script, action) et sa vidéo prête.
  const gen = useEpisodeStep({ eps: episodes, kind, data: d, ep: cur?.id, n, say, step })
  const video = useEpisodeVideo(gen.e, fill(ui.file, { name: data.name(doc.title), n }))
  // Écrire les unités : gratuit (pas de prix, « Gratuit »). Troisième étape : « Générer la vidéo N » au prix du serveur ; Montage :
  // télécharger la vidéo assemblée ; voix et style sur mesure : bientôt.
  const writes = step === 'concept' || (step === 'units' && !season.length)
  const cta = writes
    ? { label: writing ? ui.writing : labels.cta, note: 'Gratuit', onClick: write, busy: writing, disabled: !ready }
    : step === 'cast' ? { label: kit.styleAiLabel, price: kit.price, note: SOON, onClick: soon, disabled: !ready } // la voix se choisit déjà ; le style par l'IA, bientôt
      : !ready ? { label: step === 'units' ? `Générer ${w.the} ${n}` : `Monter ${w.the} ${n}`, disabled: true }
        : step === 'units' ? (written ? gen.cta : { label: `Générer ${w.the} ${n}`, disabled: true, title: notWrittenText(kind, season.length) }) // le sélecteur dit combien en écrire
          : montageAction({ eps: episodes, e: gen.e, n, video, onStep, kind })
  // Moteur choisi pour la prochaine génération (« Images + voix off » par défaut) : durées permises, textes de la voix et de la musique.
  const engine = gen.engine
  // Résolution et cadre des exports : ceux de la vidéo prête, sinon ceux choisis pour la prochaine génération.
  const resolution = isReady(gen.e) ? gen.e.run?.resolution : gen.choice.resolution
  const ratio = videoRatio(gen.e, d.format.ratio)
  const voiceField = (hint) => (
    <Field label={ui.narratorVoiceLabel} value={d.narrator.voice} maxLength={L.narratorVoice} placeholder={ui.narratorVoicePlaceholder} autoComplete="off"
      hint={hint} onChange={(v) => setNarrator('voice', v)} />
  )
  const styleAi = (
    <DashedButton onClick={soon} label={`${kit.styleAiLabel}, ${SOON}`} icon={phone ? 'sparkle' : undefined} data-row={phone ? '' : undefined}>
      {phone ? <span className="pk-ell">{kit.styleAiLabel}</span> : kit.styleAiLabel}<small className="pk-dash-soon" aria-hidden="true">{SOON}</small>
    </DashedButton>
  )
  const footer = phone && ready && step === 'cast' && (nav.prev || nav.next) ? (
    <div className="pk-nav">
      {nav.prev && <button type="button" className="pk-nav-prev" onClick={go(nav.prev.key)}><Icon name="arrowL" size={16} /><span>{nav.prev.label}</span></button>}
      {nav.next && <button type="button" className="pk-nav-next" onClick={go(nav.next.key)}><span>Suivant&nbsp;: {nav.next.label}</span><Icon name="arrowR" size={16} /></button>}
    </div>
  ) : undefined
  return (
    <ProjectPanel id={id} tabIndex={tabIndex} className={`pk-narrated pk-${kind}${compact ? ' pk-compact' : ''}${className ? ` ${className}` : ''}`} title={kit.panelTitle} label={kit.title} icon={kit.icon}
      subtitle={doc.title.trim() || undefined} onBack={onBack} backLabel={backLabel} backName={backName} compactHead={compact}
      aside={<SaveState load={load} save={prod.save} error={prod.error} outcome={prod.outcome} loadFailed={ui.loadFailed} />}
      steps={kit.steps} step={step} onStep={onStep} stepsLabel={kit.stepsLabel} status={notice} cta={cta} footer={footer}>
      {load === 'loading' && <p className="pk-box muted">{ui.loading}</p>}
      {load === 'failed' && (
        <Section title={ui.failedTitle}>
          <p className="pk-box muted">{ui.failedText}</p>
          <DashedButton onClick={prod.retry}>Réessayer</DashedButton>
        </Section>
      )}
      {ready && step === 'concept' && (
        <>
          <Field label={ui.nameLabel} value={doc.title} maxLength={L.title} placeholder={ui.namePlaceholder} autoComplete="off"
            onChange={(v) => update((x) => ({ ...x, title: v }))} />
          <Field label={kit.concept.title} multiline rows={4} counter value={d.concept} maxLength={L.concept}
            placeholder={ui.conceptPlaceholder}
            onChange={(v) => setData((x) => ({ ...x, concept: v }))} />
          <Section title="Format" className="pk-format">
            <Segmented label={ui.episodesLabel} items={data.format.episodes.map((k) => ({ id: k, label: String(k) }))} value={d.format.episodes} onChange={(v) => setFormat('episodes', v)} />
            {/* Comme les réglages de la troisième étape : une durée que le serveur ne génère pas encore pour le moteur choisi (10 min en
                clips animés d'une faceless) est marquée « bientôt ». */}
            <Segmented label={ui.durationLabel} items={durationChoices(kind, engine).map((x) => ({ id: x.id, label: x.label, aria: x.aria, soon: x.allowed ? null : SOON }))}
              value={d.format.minutes} onChange={(v) => setFormat('minutes', v)} />
            <Segmented label="Cadre" items={ratioChoices(data.format.ratio, RATIO_LABELS)} value={d.format.ratio} onChange={(v) => setFormat('ratio', v)} />
          </Section>
          <OutlineEditor title={ui.outlineTitle} items={d.outline} limits={{ title: L.segmentTitle, duration: L.segmentDuration }}
            onChange={(oid, patch) => setData((x) => ({ ...x, outline: x.outline.map((o) => (o.id === oid ? { ...o, ...patch } : o)) }))} />
          {/* Pendant l'écriture : désactivé sans perdre le focus (aria-disabled, clic ignoré). */}
          <DashedButton onClick={writing ? undefined : write} aria-disabled={writing || undefined} aria-busy={writing || undefined}>{labels.button}</DashedButton>
        </>
      )}
      {ready && step === 'cast' && (
        <>
          {/* Voix ElevenLabs du narrateur : choisie dans la liste (par défaut celle du format) ; seule l'écoute d'un extrait est « bientôt ». */}
          <NarratorVoice ui={ui} data={data} narrator={d.narrator} onChange={(v) => setNarrator('voiceId', v)}
            onPlay={() => say(engine === STILLS ? ui.voiceSoon : ui.voiceSoonClips)} open={open === 'voice'} onOpenChange={(v) => onOpen?.(v ? 'voice' : '')} />
          {/* Téléphone, « Images + voix off » : la voix décrite ne sert pas, elle se replie (son titre le dit, sans la note du champ). */}
          {phone && engine === STILLS ? <DescribedVoice>{voiceField()}</DescribedVoice> : voiceField(ui.narratorVoiceHint)}
          <SwatchPicker title={ui.styleTitle} options={kit.styles} value={d.style} onChange={(v) => setData((x) => ({ ...x, style: v }))}
            listLabel={ui.styleListLabel} open={open === 'style'} onOpenChange={(v) => onOpen?.(v ? 'style' : '')} />
          {/* Téléphone : « Créer le style avec l'IA » juste sous le style visuel (ce n'est plus l'action du pied) ; au bureau, en fin d'étape. */}
          {phone && styleAi}
          <SwatchPicker title={ui.musicTitle} options={kit.music} value={d.music} onChange={(v) => setData((x) => ({ ...x, music: v }))}
            listLabel={ui.musicListLabel} open={open === 'music'} onOpenChange={(v) => onOpen?.(v ? 'music' : '')} />
          {!phone && styleAi}
        </>
      )}
      {ready && step === 'units' && cur && (
        <>
          <ItemPicker title={ui.pickerTitle} unit={kit.unit} items={withRuns(eps.items, episodes.byId)} value={cur.id} onChange={onEp} meta={eps.meta}
            footnote={mismatchText(season.length, d.format.episodes, kind) ?? data.todoText(season.length, eps.total)} listLabel={ui.pickerListLabel}
            open={open === 'unit'} onOpenChange={(v) => onOpen?.(v ? 'unit' : '')} />
          {/* « Images + voix off » ou le vrai modèle vidéo choisi (voix off et musique en son natif), sa résolution, la durée et le découpage :
              aussi pour une unité pas encore écrite, comme la maquette (le devis vient de la production, rien n'est demandé de plus). */}
          <EpisodeSettings eps={episodes} kind={kind} data={d} models={gen.models} choice={gen.choice} voice={gen.voice}
            onDuration={(v) => setFormat('minutes', v)} open={open === 'model'} onOpen={(v) => onOpen?.(v ? 'model' : '')} sheet={phone} />
          {/* Une unité écrite : l'état de sa génération et son script (requis pour la générer). Rien d'autre sous les réglages. */}
          {written && (
            <>
              <EpisodeRun e={gen.e} kind={kind} />
              <EpisodeScript eps={episodes} kind={kind} ep={cur.id} n={n} model={gen.choice.model?.id} script={gen.script} say={say} step={step} />
            </>
          )}
        </>
      )}
      {ready && step === 'edit' && cur && (
        <>
          <EpisodeMontage e={gen.e} n={n} title={cur.title} ratio={d.format.ratio} video={video} kind={kind} />
          {/* Pas encore fait (pas de ffmpeg) : visible, marqué « bientôt » ; les choix sont gardés pour plus tard. */}
          <Section title="Sous-titres incrustés" meta={SOON}>
            <ChipRow label="Sous-titres incrustés (bientôt)" items={kit.subtitles.options} value={d.subtitles} onChange={(v) => setData((x) => ({ ...x, subtitles: v }))} />
          </Section>
          <OptionList title={kit.finishTitle} items={soonItems(data.finishes(d))} onToggle={(fid, on) => setFlag('options', fid, on)} proPrice={kit.price} />
          <ExportList title={kit.exportsTitle} items={realExports(data.exports(d), { resolution, ratio })} onToggle={(fid, on) => setFlag('exports', fid, on)} proPrice={kit.price} />
        </>
      )}
    </ProjectPanel>
  )
}

/**
 * Lecteur vide : le résumé de l'unité si elle est écrite, sinon où l'écrire. `written` : unités déjà écrites ; l'écriture refait toute
 * la série (tout le recueil), donc « réécris les vidéos » (« les contes ») quand une partie l'est déjà. `ui` : libellés du kit.
 */
function EmptyVideo({ ui, n, summary, written = 0 }) {
  if (summary) return <span className="pk-pl-wait"><span className="pk-pl-sum">{summary}</span></span>
  return <>{fill(ui.emptyTitle, { n })}<br />{written > 0 ? ui.emptyRewrite : ui.emptyWrite}</>
}

/**
 * Scène d'un format raconté : lecteur (16:9 ou 9:16 selon le format) en attente, sur le décor du style visuel choisi, avec le nom de
 * la série (du recueil) et le titre de l'unité choisie (résumé au centre si elle est écrite) ; grille des unités, « Écrite » ou
 * « À écrire » (les six premières, « 1 prête sur 20 » en tête comme la maquette) ; chapitres YouTube déduits du déroulé, une fois
 * l'unité prête. `ep`, `onEp` : unité choisie. `as` : élément racine. `episodes` (lib/useEpisodes.js) : une unité générée se lit dans
 * le lecteur (Télécharger, Partager, badge du kit) ; la grille montre l'état des générations (« En cours », « Prête », « Échec ») et,
 * pour une unité prête, une vignette sur le décor du style visuel avec son titre court (« MANSA MUSA ») : les générations n'ont pas
 * encore d'image d'aperçu. `kind`, `kit`, `data` : voir plus haut.
 */
export function NarratedEditorStage({ kind, kit, data, prod, episodes = NO_EPISODES, ep, onEp, as: Tag = 'div', className = '', ...rest }) {
  const { doc } = prod
  const d = doc.data
  const ui = kit.ui
  const name = data.name(doc.title)
  const style = data.style(d.style)
  // Le lecteur suit l'unité choisie, même au-delà des six de la grille (choisie dans le sélecteur du panneau).
  const { items, total } = data.episodes(d.format, data.limits.season, d.season)
  const shown = data.episodes(d.format, EPISODES_SHOWN, d.season, { ready: readyCount(items, episodes.byId) })
  // Vignette d'une unité prête : le décor du style visuel (pas d'image d'aperçu dans la génération), son titre court par-dessus.
  const tiles = withRuns(shown.items, episodes.byId).map((it) => (it.status === 'ready' ? { ...it, thumb: style.stage } : it))
  const index = Math.max(0, items.findIndex((it) => it.id === ep))
  const cur = items[index]
  const e = cur ? episodes.byId[cur.id] ?? null : null
  // Cadre du lecteur : celui de la vidéo prête (le format a pu changer depuis), sinon celui choisi.
  const aspect = videoRatio(e, d.format.ratio)
  const tall = aspect === '9:16'
  const at = { name, n: index + 1, total }
  const video = useEpisodeVideo(e, fill(ui.file, at))
  const running = progressText(e)
  const ready = isReady(e)
  // Chapitres : seulement une unité prête, et ceux qui commencent avant sa fin (le déroulé peut être plus long que la vidéo).
  const chapters = ready ? chaptersWithin(data.chapters(d.outline), e.run?.seconds) : []
  return (
    <Tag className={`pk-stage pk-narrated pk-${kind}${className ? ` ${className}` : ''}`} {...rest}>
      <PlayerFrame aspect={aspect} width={tall ? 300 : undefined} background={style.stage} ready={ready} noun={kit.player.noun} badge={kit.player.badge}
        video={video ? e.video.url : undefined} onDownload={video?.download} onShare={video?.share}
        label={fill(ui.playerLabel, at)} eyebrow={fill(ui.eyebrow, at)} title={cur?.title}
        meta={`${stageMeta(e, cur?.status === 'written' ? `${minutesLabel(d.format.minutes)} · ${ui.writtenMeta}` : ui.todoMeta, kind)}`}
        emptyText={running || <EmptyVideo ui={ui} n={index + 1} summary={cur?.summary} written={d.season.length} />} />
      <EpisodeGrid title={ui.gridTitle} unit={kit.unit} items={tiles} value={cur?.id} onChange={onEp} meta={shown.meta}
        renderThumb={(it) => <span className="pk-thumb-t">{shortTitle(it.title)}</span>} />
      {chapters.length > 0 && <ChapterList title={ui.chaptersTitle} items={chapters} />}
    </Tag>
  )
}
