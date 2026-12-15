import { useEffect, useId, useRef, useState } from 'react'
import {
  FACELESS_FORMAT, FACELESS_LIMITS as L, RATIO_LABELS, facelessChapters, facelessEpisodes, facelessExports, facelessFinishes, facelessStyle,
  facelessTodoText, minutesLabel, narratorTile, seriesName,
} from '../../lib/facelessData.js'
import Icon from '../../lib/icons.jsx'
import {
  SOON, chaptersWithin, durationChoices, episodeTodoText, isReady, notWrittenText, progressText, realExports, soonItems, stageMeta, videoRatio, withRuns,
} from '../../lib/episodeRun.js'
import { NO_EPISODES } from '../../lib/useEpisodes.js'
import { mismatchText, seasonLabels, writtenText } from '../../lib/seasonWriter.js'
import useSeasonWriter from './useSeasonWriter.js'
import SaveState from './SaveState.jsx'
import { FACELESS } from './examples.js'
import ProjectPanel from './ProjectPanel.jsx'
import Section from './Section.jsx'
import ChipRow from './ChipRow.jsx'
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
 * Série faceless d'une production (`kind: 'faceless'`, lib/useProduction.js, données de lib/facelessData.js) : des vidéos racontées
 * en voix off, sans visage à l'écran. Le panneau à quatre étapes (Prompt, Style, Vidéos, Montage) et sa scène, sur les vraies données
 * du compte, comme le podcast (PodcastEditor.jsx : déroulé, minutes, cadre) et la série courte (DramaEditor.jsx : montage, sous-titres).
 * La série d'exemple « Empires d’Afrique » (examples.js, FACELESS) fournit les libellés, les styles, les musiques et les exports.
 * Les vidéos se génèrent avec le moteur des épisodes (EpisodeStep.jsx) : clips d'un modèle vidéo à son natif, voix off comprise,
 * assemblés automatiquement et payés en cauris. L'unité s'appelle « la vidéo » à l'écran (`format.episodes`, `season` dans les données).
 */

/**
 * Ce qui n'existe pas encore : la voix ElevenLabs du narrateur, les images sur mesure et la création du style par l'IA. L'écriture
 * des vidéos (gratuite, lib/seasonWriter.js) et leur génération (EpisodeStep.jsx, lib/useEpisodes.js) existent.
 */
export const FACELESS_SOON = 'La voix ElevenLabs du narrateur, les images sur mesure et la création du style avec l’IA arrivent bientôt : rien n’est lancé ni facturé. Ta série et tes réglages, eux, sont gardés.'
/** Écoute et choix d'une voix : pas encore ; la voix off vient du modèle vidéo, d'après la description. */
export const FACELESS_VOICE_SOON = 'L’écoute et le choix d’une voix arrivent bientôt : la voix off est générée par le modèle vidéo d’après ta description.'
/** La musique choisie est demandée au modèle vidéo, clip par clip (son natif) ; une piste continue viendra avec le montage. */
export const FACELESS_MUSIC_NOTE = 'Jouée par le modèle vidéo avec la voix off, clip par clip ; une seule piste sous toute la vidéo arrive bientôt.'

const EPISODES_SHOWN = 6 // la grille de la scène : six vidéos, le reste en « + 14 vidéos à écrire » (comme la maquette)

// Résumé d'une vidéo (zone de texte, une seule ligne côté API) : Entrée n'ajoute pas de retour, un collage est remis à plat.
const noEnter = (ev) => { if (ev.key === 'Enter') ev.preventDefault() }
const flat = (v) => v.replace(/[\r\n]+/g, ' ')
// « voix d’Ibrahim », « voix de Moussa » (prénom du narrateur, s'il est donné).
const voiceOf = (name) => (/^[aeiouyhàâäéèêëîïôöûüÿæœ]/i.test(name) ? `voix d’${name}` : `voix de ${name}`)

/**
 * Panneau à quatre étapes (Prompt, Style, Vidéos, Montage) d'une série faceless. Mêmes props que PodcastEditorPanel : `prod` (objet
 * de useProduction), `step`/`onStep`, `ep`/`onEp` (vidéo choisie, partagée avec la scène), `notice`/`say` (message au-dessus de
 * l'action), `open`/`onOpen` (liste déroulante ouverte : 'unit', 'model', 'style' ou 'music'), `episodes` (lib/useEpisodes.js, partagé
 * avec la scène), `id`, `tabIndex`, `className` (au panneau), `backName` (nom accessible du retour, voir ProjectPanel).
 * Prompt : nom, concept, format (nombre de vidéos, durée, cadre) et déroulé ; l'écriture des vidéos part du bouton en pointillé et de
 * l'action tangerine (Prompt, et Vidéos tant que rien n'est écrit). Style : le narrateur (prénom et voix décrite, que le modèle vidéo
 * suit), le style visuel et la musique de fond, repris dans le prompt de chaque clip. Vidéos : réglages (le vrai modèle vidéo, la
 * résolution, la durée), script, puis « Générer la vidéo N » à son prix réel (EpisodeStep.jsx). Montage : la vidéo assemblée se
 * télécharge et se partage ; sous-titres, habillage et exports en haute définition arrivent bientôt.
 */
export function FacelessEditorPanel({ prod, episodes = NO_EPISODES, step, onStep, ep, onEp, notice, say, open = '', onOpen, onBack, backLabel = 'Vidéo', backName, id, tabIndex, className }) {
  const { doc, update, load } = prod
  const d = doc.data
  const soon = () => say(FACELESS_SOON)
  const setData = (fn) => update((x) => ({ ...x, data: fn(x.data) }))
  const setFormat = (k, v) => setData((x) => ({ ...x, format: { ...x.format, [k]: v } }))
  const setNarrator = (k, v) => setData((x) => ({ ...x, narrator: { ...x.narrator, [k]: v } }))
  const setFlag = (k, fid, on) => setData((x) => ({ ...x, [k]: { ...x[k], [fid]: on } }))
  const setEpisode = (eid, patch) => setData((x) => ({ ...x, season: x.season.map((e) => (e.id === eid ? { ...e, ...patch } : e)) }))
  const ready = load === 'ready'
  const stepNow = useRef(step)
  stepNow.current = step
  const refocus = useRef(null)
  const { write, writing, confirming } = useSeasonWriter({
    prod, step, say, kind: 'faceless',
    // Comme le podcast : partie de l'étape Prompt sans saisie en cours, l'écriture ouvre l'étape Vidéos ; sinon l'annonce seule.
    onDone: (n, remaining, from) => {
      const at = document.activeElement
      const typing = at?.matches?.('input, textarea, select, [contenteditable="true"]')
      if (from != null && from !== 'units' && from === stepNow.current && !typing) {
        // Depuis l'action tangerine (hors du corps), le focus va aussi au corps du panneau, qui reste : il ne se perd pas.
        refocus.current = at?.closest?.('.pk-body') ?? at?.closest?.('.pk-panel')?.querySelector?.('.pk-body') ?? null
        onStep('units')
      }
      say(writtenText(n, remaining, 'faceless'))
    },
  })
  useEffect(() => {
    const body = refocus.current
    refocus.current = null
    const at = document.activeElement
    if (body?.isConnected && (!at || at === document.body)) body.focus({ preventScroll: true })
  }, [step])
  const season = d.season
  // Titre et résumé de la vidéo choisie : repliés par défaut, repliés de nouveau au changement d'étape.
  const [editing, setEditing] = useState(false)
  useEffect(() => { setEditing(false) }, [step])
  const editRef = useRef(null)
  const toggleEdit = () => {
    const next = !editing
    setEditing(next)
    if (!next) return
    requestAnimationFrame(() => {
      const still = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      editRef.current?.scrollIntoView?.({ block: 'nearest', behavior: still ? 'auto' : 'smooth' })
    })
  }
  const labels = seasonLabels({ episodes: d.format.episodes, written: season.length, confirming, kind: 'faceless' })
  // Toutes les vidéos (20 au plus), pour le sélecteur ; la vidéo choisie est celle de la scène, la première si elle n'existe plus.
  const eps = facelessEpisodes(d.format, L.season, season)
  const index = Math.max(0, eps.items.findIndex((it) => it.id === ep))
  const cur = eps.items[index]
  const n = index + 1
  const written = cur?.status === 'written'
  const editId = useId()
  // Génération de la vidéo choisie (réglages, devis, script, action) et sa vidéo prête.
  const gen = useEpisodeStep({ eps: episodes, kind: 'faceless', data: d, ep: cur?.id, n, say, step })
  const video = useEpisodeVideo(gen.e, `${seriesName(doc.title)} · Vidéo ${n}.mp4`)
  // « Modifier dans Prompt » disparaît avec l'étape : le focus va au corps du panneau, qui reste (voir l'effet sur `step`).
  const toConcept = () => {
    refocus.current = document.activeElement?.closest?.('.pk-body') ?? null
    onStep('concept')
  }
  // Écrire les vidéos : gratuit (pas de prix, « Gratuit »). Vidéos : « Générer la vidéo N » au prix du serveur ; Montage :
  // télécharger la vidéo assemblée ; voix et style sur mesure : bientôt.
  const writes = step === 'concept' || (step === 'units' && !season.length)
  const cta = writes
    ? { label: writing ? 'Écriture des vidéos…' : labels.cta, note: 'Gratuit', onClick: write, busy: writing, disabled: !ready }
    : step === 'cast' ? { label: FACELESS.cta.cast, price: FACELESS.price, note: SOON, onClick: soon, disabled: !ready }
      : !ready ? { label: step === 'units' ? `Générer la vidéo ${n}` : `Monter la vidéo ${n}`, disabled: true }
        : step === 'units' ? (written ? gen.cta : { label: `Générer la vidéo ${n}`, disabled: true, title: notWrittenText('faceless', season.length) }) // le corps dit déjà où l'écrire
          : montageAction({ eps: episodes, e: gen.e, n, video, onStep, kind: 'faceless' })
  // Résolution et cadre des exports : ceux de la vidéo prête, sinon ceux choisis pour la prochaine génération.
  const resolution = isReady(gen.e) ? gen.e.run?.resolution : gen.choice.resolution
  const ratio = videoRatio(gen.e, d.format.ratio)
  return (
    <ProjectPanel id={id} tabIndex={tabIndex} className={className} title={FACELESS.title} icon={FACELESS.icon}
      subtitle={doc.title.trim() || undefined} onBack={onBack} backLabel={backLabel} backName={backName}
      aside={<SaveState load={load} save={prod.save} error={prod.error} outcome={prod.outcome} loadFailed="Ta série n’a pas pu être chargée." />}
      steps={FACELESS.steps} step={step} onStep={onStep} stepsLabel={FACELESS.stepsLabel} status={notice} cta={cta}>
      {load === 'loading' && <p className="pk-box muted">Chargement de ta série…</p>}
      {load === 'failed' && (
        <Section title="Série">
          <p className="pk-box muted">Ta série n’a pas pu être chargée. Vérifie ta connexion, puis réessaie.</p>
          <DashedButton onClick={prod.retry}>Réessayer</DashedButton>
        </Section>
      )}
      {ready && step === 'concept' && (
        <>
          <Field label="Nom de la série" value={doc.title} maxLength={L.title} placeholder="Ex. Empires d’Afrique" autoComplete="off"
            onChange={(v) => update((x) => ({ ...x, title: v }))} />
          <Field label={FACELESS.concept.title} multiline rows={4} counter value={d.concept} maxLength={L.concept}
            placeholder="De quoi parlent tes vidéos, sur quel ton ? Ex. L’histoire des grands empires d’Afrique racontée comme un film."
            onChange={(v) => setData((x) => ({ ...x, concept: v }))} />
          <Section title="Format" className="pk-format">
            <p className="pk-sublabel" aria-hidden="true">Vidéos par série</p>
            <ChipRow label="Vidéos par série" items={FACELESS_FORMAT.episodes.map((k) => ({ id: k, label: String(k) }))} value={d.format.episodes} onChange={(v) => setFormat('episodes', v)} />
            <p className="pk-sublabel" aria-hidden="true">Durée d’une vidéo<span className="pk-unit-alt"> (minutes)</span></p>
            {/* Comme les réglages de l'étape Vidéos : une durée que le serveur ne génère pas encore (10 min) est marquée « bientôt ». */}
            <ChipRow label="Durée d’une vidéo" items={durationChoices('faceless').map((x) => ({
              id: x.id,
              label: <>{x.id}<span className="pk-unit">{' '}min</span>{!x.allowed && <small className="pk-chip-soon">{SOON}</small>}</>,
              title: x.allowed ? `${x.id} min` : `${x.id} min · ${SOON}`,
              aria: x.allowed ? x.aria : `${x.aria}, ${SOON}`,
            }))} value={d.format.minutes} onChange={(v) => setFormat('minutes', v)} />
            <p className="pk-sublabel" aria-hidden="true">Cadre</p>
            <ChipRow label="Cadre" items={FACELESS_FORMAT.ratio.map((r) => ({ id: r, label: RATIO_LABELS[r] }))} value={d.format.ratio} onChange={(v) => setFormat('ratio', v)} />
          </Section>
          <OutlineEditor title="Déroulé de chaque vidéo" items={d.outline} limits={{ title: L.segmentTitle, duration: L.segmentDuration }}
            onChange={(oid, patch) => setData((x) => ({ ...x, outline: x.outline.map((o) => (o.id === oid ? { ...o, ...patch } : o)) }))} />
          {/* Pendant l'écriture : désactivé sans perdre le focus (aria-disabled, clic ignoré). */}
          <DashedButton onClick={writing ? undefined : write} aria-disabled={writing || undefined} aria-busy={writing || undefined}>{labels.button}</DashedButton>
        </>
      )}
      {ready && step === 'cast' && (
        <>
          {/* Écoute et choix d'une voix : pas encore (« écoute bientôt », boutons annoncés « bientôt ») ; la voix décrite, elle, sert déjà. */}
          <VoiceList title="Voix off" meta={`écoute ${SOON}`} soon={SOON} solo items={[narratorTile(d.narrator)]}
            onPlay={() => say(FACELESS_VOICE_SOON)} onChange={() => say(FACELESS_VOICE_SOON)} />
          <div className="pk-narrator">
            <Field label="Prénom du narrateur" value={d.narrator.name} maxLength={L.narratorName} placeholder="Ex. Ibrahim" autoComplete="off"
              hint="Donné au modèle vidéo avec la voix, pour garder le même narrateur dans toutes les parties." onChange={(v) => setNarrator('name', v)} />
            <Field label="Voix" value={d.narrator.voice} maxLength={L.narratorVoice} placeholder="Ex. grave de conteur, accent d’Afrique de l’Ouest" autoComplete="off"
              onChange={(v) => setNarrator('voice', v)} />
          </div>
          <SwatchPicker title="Style visuel" options={FACELESS.styles} value={d.style} onChange={(v) => setData((x) => ({ ...x, style: v }))}
            listLabel="Choisir un style visuel" open={open === 'style'} onOpenChange={(v) => onOpen?.(v ? 'style' : '')} />
          <SwatchPicker title="Musique de fond" options={FACELESS.music} value={d.music} onChange={(v) => setData((x) => ({ ...x, music: v }))}
            listLabel="Choisir une musique de fond" open={open === 'music'} onOpenChange={(v) => onOpen?.(v ? 'music' : '')} />
          <p className="pk-note">{FACELESS_MUSIC_NOTE}</p>
          <DashedButton onClick={soon} label={`${FACELESS.styleAiLabel}, ${SOON}`}>
            {FACELESS.styleAiLabel}<small className="pk-dash-soon" aria-hidden="true">{SOON}</small>
          </DashedButton>
        </>
      )}
      {ready && step === 'units' && cur && (
        <>
          <ItemPicker title="Vidéo" unit={FACELESS.unit} items={withRuns(eps.items, episodes.byId)} value={cur.id} onChange={onEp} meta={eps.meta}
            footnote={mismatchText(season.length, d.format.episodes, 'faceless') ?? facelessTodoText(season.length, eps.total)} listLabel="Choisir une vidéo"
            open={open === 'unit'} onOpenChange={(v) => onOpen?.(v ? 'unit' : '')} />
          {written ? (
            <>
              {/* Le vrai modèle vidéo choisi (voix off et musique en son natif), sa résolution, la durée et le découpage. */}
              <EpisodeSettings eps={episodes} kind="faceless" data={d} models={gen.models} choice={gen.choice} quote={gen.quote}
                onDuration={(v) => setFormat('minutes', v)} open={open === 'model'} onOpen={(v) => onOpen?.(v ? 'model' : '')} />
              <EpisodeRun e={gen.e} kind="faceless" />
              <EpisodeScript eps={episodes} kind="faceless" ep={cur.id} n={n} model={gen.choice.model?.id} script={gen.script} say={say} step={step} />
            </>
          ) : <p className="pk-box muted">{episodeTodoText('faceless', cur.summary, season.length)}</p>}
          {/* Titre et résumé de la vidéo (l'IA en part pour écrire le script) ; « Modifier dans Prompt » pour toute la série. */}
          <Section title={`Vidéo ${n}`} className="pk-ep-sum" action={<button type="button" className="pk-mini" onClick={toConcept}>Modifier dans Prompt</button>}>
            {written && cur.summary && <p className="pk-note">{cur.summary}</p>}
            {written && (
              <div className="pk-ep-edit" ref={editRef}>
                <button type="button" className="pk-ep-toggle" aria-expanded={editing} aria-controls={editId} onClick={toggleEdit}>
                  Modifier le titre et le résumé<Icon name="chevD" size={14} />
                </button>
                {/* Titre et résumé de la vidéo choisie (l'API les garde sur une ligne) : Entrée n'ajoute pas de retour, un collage est remis à plat. */}
                <div id={editId} className="pk-ep-fields" hidden={!editing}>
                  {editing && (
                    <>
                      <Field label={`Titre de la vidéo ${n}`} value={season[index].title} maxLength={L.episodeTitle} placeholder="Titre de la vidéo" autoComplete="off"
                        onChange={(v) => setEpisode(season[index].id, { title: flat(v) })} />
                      <Field label={`Résumé de la vidéo ${n}`} multiline rows={4} counter value={season[index].summary} maxLength={L.episodeSummary}
                        placeholder={'Que raconte cette vidéo ?'} onKeyDown={noEnter} onChange={(v) => setEpisode(season[index].id, { summary: flat(v) })} />
                    </>
                  )}
                </div>
              </div>
            )}
          </Section>
        </>
      )}
      {ready && step === 'edit' && cur && (
        <>
          <EpisodeMontage e={gen.e} n={n} title={cur.title} ratio={d.format.ratio} video={video} kind="faceless" />
          {/* Pas encore fait (pas de ffmpeg) : visible, marqué « bientôt » ; les choix sont gardés pour plus tard. */}
          <Section title="Sous-titres incrustés" meta={SOON}>
            <ChipRow label="Sous-titres incrustés (bientôt)" items={FACELESS.subtitles.options} value={d.subtitles} onChange={(v) => setData((x) => ({ ...x, subtitles: v }))} />
          </Section>
          <OptionList title={FACELESS.finishTitle} items={soonItems(facelessFinishes(d))} onToggle={(fid, on) => setFlag('options', fid, on)} proPrice={FACELESS.price} />
          <ExportList title={FACELESS.exportsTitle} items={realExports(facelessExports(d), { resolution, ratio })} onToggle={(fid, on) => setFlag('exports', fid, on)} proPrice={FACELESS.price} />
        </>
      )}
    </ProjectPanel>
  )
}

/**
 * Lecteur vide : le résumé de la vidéo si elle est écrite, sinon où l'écrire. `written` : vidéos déjà écrites ; l'écriture refait
 * toute la série, donc « réécris les vidéos » quand une partie l'est déjà.
 */
function EmptyVideo({ n, summary, written = 0 }) {
  if (summary) return <span className="pk-pl-wait"><span className="pk-pl-sum">{summary}</span></span>
  return written > 0
    ? <>Vidéo {n} pas encore écrite.<br />Réécris les vidéos dans l’onglet Prompt (toute la série est réécrite), puis génère-la.</>
    : <>Vidéo {n} pas encore écrite.<br />Écris les vidéos dans l’onglet Prompt, puis génère-la.</>
}

/**
 * Scène d'une série faceless : lecteur (16:9 ou 9:16 selon le format) en attente, sur le décor du style visuel choisi, avec le nom de
 * la série et le titre de la vidéo choisie (résumé au centre si elle est écrite) ; grille des vidéos, « Écrite » ou « À écrire » (six
 * au plus, le reste résumé) ; chapitres YouTube déduits du déroulé, une fois la vidéo prête. `ep`, `onEp` : vidéo choisie. `as` :
 * élément racine. `episodes` (lib/useEpisodes.js) : une vidéo générée se lit dans le lecteur (Télécharger, Partager) ; la grille montre
 * l'état des générations (« En cours », « Prête », « Échec »).
 */
export function FacelessEditorStage({ prod, episodes = NO_EPISODES, ep, onEp, as: Tag = 'div', className = '', ...rest }) {
  const { doc } = prod
  const d = doc.data
  const name = seriesName(doc.title)
  const shown = facelessEpisodes(d.format, EPISODES_SHOWN, d.season)
  // Le lecteur suit la vidéo choisie, même au-delà des six de la grille (choisie dans le sélecteur du panneau).
  const { items, total } = facelessEpisodes(d.format, L.season, d.season)
  const index = Math.max(0, items.findIndex((it) => it.id === ep))
  const cur = items[index]
  const e = cur ? episodes.byId[cur.id] ?? null : null
  // Cadre du lecteur : celui de la vidéo prête (le format a pu changer depuis), sinon celui choisi.
  const aspect = videoRatio(e, d.format.ratio)
  const tall = aspect === '9:16'
  const video = useEpisodeVideo(e, `${name} · Vidéo ${index + 1}.mp4`)
  const running = progressText(e)
  const narrator = d.narrator.name.trim()
  const voixDe = narrator ? ` · ${voiceOf(narrator)}` : ''
  const ready = isReady(e)
  // Chapitres : seulement une vidéo prête, et ceux qui commencent avant sa fin (le déroulé peut être plus long que la vidéo).
  const chapters = ready ? chaptersWithin(facelessChapters(d.outline), e.run?.seconds) : []
  return (
    <Tag className={`pk-stage${className ? ` ${className}` : ''}`} {...rest}>
      <PlayerFrame aspect={aspect} width={tall ? 300 : undefined} background={facelessStyle(d.style).stage} ready={ready} noun={FACELESS.player.noun}
        video={video ? e.video.url : undefined} onDownload={video?.download} onShare={video?.share}
        label={`${name}, vidéo ${index + 1} sur ${total}`} eyebrow={`${name} · Vidéo ${index + 1} sur ${total}`} title={cur?.title}
        meta={`${stageMeta(e, cur?.status === 'written' ? `${minutesLabel(d.format.minutes)} · écrite, pas encore générée${voixDe}` : 'Pas encore écrite', 'faceless')}${ready ? voixDe : ''}`}
        emptyText={running || <EmptyVideo n={index + 1} summary={cur?.summary} written={d.season.length} />} />
      <EpisodeGrid title="Vidéos" unit={FACELESS.unit} items={withRuns(shown.items, episodes.byId)} value={cur?.id} onChange={onEp} meta={shown.meta} more={shown.more ?? undefined} />
      {chapters.length > 0 && <ChapterList title="Chapitres YouTube" items={chapters} />}
    </Tag>
  )
}
