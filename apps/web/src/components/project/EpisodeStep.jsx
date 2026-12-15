import { useEffect, useRef, useState } from 'react'
import { useJobs } from '../../lib/jobs.jsx'
import { useAssets } from '../../lib/assets.jsx'
import { useShare } from '../../lib/shareDialog.jsx'
import { useToast } from '../../lib/toasts.jsx'
import { logoFor } from '../../lib/modelLogos.js'
import { STILLS_ENGINE } from '@studio/catalog/stills'
import { confirmable } from '../../lib/seasonWriter.js'
import { Amount } from '../Cauri.jsx'
import {
  SCRIPT_REWRITE_TEXT, SOON, STILLS, confirmText, durationChoices, engineOf, episodeChoice, episodeCta, episodeDefaultModel, episodeErrorText,
  episodeModels, episodeQuote, episodeWords, failureText, isReady, isRunning, isStillsRun, launchModelId, launchedText, modelDetail, montageCta,
  montageText, narratorVoiceId, progressText, replacedText, resolutionLabel, runDuration, runVoice, scriptErrorText, scriptMax, scriptStateText, scriptWritingText,
  scriptWrittenText, settledText, splitText, staleText, stillsRows, videoAsset, videoSize, voicesNote,
} from '../../lib/episodeRun.js'
import { downloadAsset } from '../SendToMenu.jsx'
import ModelLogo from '../ModelLogo.jsx'
import Section from './Section.jsx'
import ChipRow from './ChipRow.jsx'
import Field from './Field.jsx'
import ModelSetting from './ModelSetting.jsx'
import DashedButton from './DashedButton.jsx'
import '../../styles/chrome.css' // .amt
import '../../styles/menu.css' // .ml (ModelLogo)
import '../../styles/project-kit.css'

/*
 * « Générer l'épisode N » dans le panneau d'une production (podcast, série courte, série faceless) : réglages (modèle, résolution,
 * durée), script de l'épisode, état de la génération, et l'action tangerine avec son prix réel. L'état vient de lib/useEpisodes.js
 * (`eps`), les règles et les textes de lib/episodeRun.js. Le podcast, la série et la faceless s'en servent de la même façon
 * (PodcastEditor.jsx, DramaEditor.jsx, FacelessEditor.jsx) ; `kind` choisit l'unité des textes (« la vidéo N » d'une faceless).
 * Vidéo faceless : « Images + voix off » (moteur `stills`, images fixes et voix ElevenLabs du narrateur) est proposé en premier et par
 * défaut, puis les modèles vidéo (clips animés) ; le lancement envoie `stills:<voix>` (la voix de `narrator.voiceId`, Brian par défaut).
 */

/**
 * Ce que l'étape Épisodes calcule pour l'épisode `ep` (numéro `n`) : modèles proposés, choix retenu, devis, script, et l'action
 * tangerine prête pour ProjectPanel (`cta`). Une génération qui refait tout l'épisode (vidéo prête, ou échec avec d'autres réglages)
 * se confirme d'un second clic, comme la réécriture de la saison (un double clic ne confirme pas). `say(texte)` : annonces.
 */
export function useEpisodeStep({ eps, kind, data, ep, n, say, step }) {
  const e = eps.byId[ep] ?? null
  const models = episodeModels(eps.view, kind)
  const choice = episodeChoice({ models, defaultModel: episodeDefaultModel(eps.view, kind), picked: eps.picked, run: e?.run })
  const engine = engineOf(choice.model)
  // Voix du narrateur (« Images + voix off ») : celle de la production, sinon la voix par défaut ; une autre voix refait toute la vidéo.
  const voice = engine === STILLS ? narratorVoiceId(data, choice.model) : null
  const quote = episodeQuote({ view: eps.view, kind, data, model: choice.model, resolution: choice.resolution })
  const script = eps.scripts[ep]?.text ?? e?.script ?? ''
  const { balance = null } = useJobs() ?? {}
  const [confirming, setConfirming] = useState(false)
  const armed = useRef(0)
  useEffect(() => { setConfirming(false) }, [step, ep, choice.model?.id, choice.resolution, quote.cost, e?.status, voice])
  const raw = episodeCta({ n, kind, limits: eps.view?.limits ?? null, available: eps.available, episode: e, quote, choice, ratio: data.format.ratio, script, balance, confirming, writing: eps.writing === ep, voice })
  const launching = eps.launching === ep

  async function launch() {
    // Le script de cet épisode en cours de réécriture par l'IA : rien n'est lancé (on paierait l'ancien script).
    if (raw.disabled || raw.busy || raw.action === 'none' || launching || eps.writing === ep) return
    if (raw.confirm) {
      if (!confirming) { armed.current = Date.now(); setConfirming(true); say(confirmText(raw, n, kind, { stills: isStillsRun(e) })); return }
      if (!confirmable(armed.current, Date.now())) return // second clic d'un double clic : la mise en garde reste affichée
    }
    setConfirming(false)
    say('')
    const model = launchModelId(choice.model, voice)
    const r = await eps.generate(ep, { model, resolution: choice.resolution, expectedCost: raw.expectedCost, fresh: raw.fresh })
    if (r.ok) say(r.episode?.status === 'failed' ? settledText(r.episode, n, kind) : launchedText({ mode: r.mode, cost: r.cost, n, kind, engine }))
    else if (r.error !== 'busy_local') say(episodeErrorText(r.error, { kind }))
  }
  const cta = { ...raw, ...(launching ? { label: 'Envoi…', busy: true } : {}), onClick: launch }
  return { e, models, choice, engine, voice, quote, script, cta }
}

// Logo d'un modèle proposé : « Images + voix off » prend celui de son modèle d'images (Nano Banana 2).
const STILLS_IMAGE_MODEL = STILLS_ENGINE.image
const logoOf = (m) => logoFor(engineOf(m) === STILLS ? STILLS_IMAGE_MODEL : m.id)
// Puce de résolution : « 480p » (taille réelle en infobulle) ; « 1K » et « Standard » dessous pour « Images + voix off ».
const resolutionChip = (m, r, ratio) => {
  const sub = resolutionLabel(m, r)
  if (sub) return { id: r, label: <>{r}<small className="pk-chip-soon">{sub}</small></>, title: `${r} · ${sub}`, aria: `${r}, ${sub}` }
  return { id: r, label: r, title: `${r} · ${videoSize(r, ratio)}` }
}

/**
 * Réglages de l'épisode : modèle vidéo (la ligne s'ouvre sur la liste des modèles capables de faire un épisode, chacun avec son prix
 * pour cette durée, aligné à droite et jamais coupé), résolution (celles du modèle), durée de l'épisode (celles du format, « bientôt »
 * écrit sous celles qui ne se génèrent pas encore ; `onDuration` change le format de la production) et le découpage annoncé
 * (« 2 clips de 30 s, assemblés automatiquement »). Un modèle choisi, ou Échap, referme la liste et rend le focus à la ligne du modèle.
 * « Images + voix off » (vidéo faceless) : résolutions 1K « Standard » et 2K « HD », jusqu'à 10 min, `voice` : la voix du narrateur ;
 * présenté en deux lignes comme la maquette (`stillsRows`) : « Nano Banana · images », qui ouvre la liste des modèles, puis
 * « ElevenLabs · voix off · Brian », simple information.
 * `specs` (série) : informations sous le modèle, comme les puces de la maquette (« 9:16 », « Son ON », voir lib/dramaData.js
 * `dramaSpecs`) ; le cadre n'est alors plus répété dans la note du découpage.
 */
export function EpisodeSettings({ eps, kind, data, models, choice, quote, voice = null, specs = null, onDuration, open, onOpen }) {
  const m = choice.model
  const engine = engineOf(m)
  const row = useRef(null)
  const close = () => {
    onOpen?.(false)
    row.current?.focus() // la liste (et le bouton qui avait le focus) disparaît : le focus ne retombe pas sur la page
  }
  const pick = (id) => {
    eps.setPicked({ model: id, resolution: null })
    close()
  }
  const onKeyDown = (ev) => {
    if (ev.key !== 'Escape' || !open) return
    ev.preventDefault()
    ev.stopPropagation()
    close()
  }
  const durations = durationChoices(kind, engine)
  const duration = kind === 'drama' ? data.format.seconds : data.format.minutes
  const w = episodeWords(kind)
  if (!m) return null
  const rows = kind === 'faceless' && engine === STILLS ? stillsRows(voice) : null
  return (
    <Section label="Réglages" className="pk-settings">
      {rows
        ? <ModelSetting ref={row} logo={logoFor(rows[0].model)} name={rows[0].name} detail={rows[0].detail} onClick={() => onOpen?.(!open)} expanded={open}
            label={`Modèle vidéo : ${m.name} (${rows.map((r) => `${r.name} · ${r.detail}`).join(', ')}). Changer de modèle`} title={`${m.name} · ${modelDetail(m)}`} onKeyDown={onKeyDown} />
        : <ModelSetting ref={row} logo={logoOf(m)} name={m.name} detail={modelDetail(m)} onClick={() => onOpen?.(!open)} expanded={open}
            label={`Modèle vidéo : ${m.name}. Changer de modèle`} onKeyDown={onKeyDown} />}
      {open && (
        <ul className="pk-models" aria-label={`Modèles vidéo capables de faire ${w.a}`} onKeyDown={onKeyDown}>
          {models.map((x) => {
            const res = episodeChoice({ models: [x], picked: eps.picked }).resolution
            const q = episodeQuote({ view: eps.view, kind, data, model: x, resolution: res })
            const off = x.available === false
            return (
              <li key={x.id}>
                <button type="button" className="pk-row pk-model" aria-pressed={x.id === m.id} disabled={off} onClick={() => pick(x.id)} title={x.tagline ? `${x.name} · ${x.tagline}` : undefined}>
                  <ModelLogo logo={logoOf(x)} size={22} />
                  <span className="pk-model-txt">
                    <b>{x.name}</b>
                    <small>{off ? 'indisponible' : [x.tagline, modelDetail(x), [res, resolutionLabel(x, res)].filter(Boolean).join(' ')].filter(Boolean).join(' · ')}</small>
                  </span>
                  {!off && Number.isFinite(q.cost) && <span className="pk-model-price"><Amount n={q.cost} size={14} /></span>}
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {rows && <ModelSetting logo={logoFor(rows[1].model)} name={rows[1].name} detail={rows[1].detail} />}
      {specs?.length > 0 && (
        <ul className="pk-chips pk-specs" style={{ '--n': specs.length }} aria-label="Cadre et son">
          {specs.map((x) => <li key={x} className="pk-chip"><span>{x}</span></li>)}
        </ul>
      )}
      <p className="pk-sublabel" aria-hidden="true">Résolution</p>
      <ChipRow label="Résolution" items={m.resolutions.map((r) => resolutionChip(m, r, data.format.ratio))} value={choice.resolution}
        onChange={(r) => eps.setPicked({ model: m.id, resolution: r })} />
      <p className="pk-sublabel" aria-hidden="true">{`Durée de ${w.the}`}</p>
      <ChipRow label={`Durée de ${w.the}`} items={durations.map((x) => ({
        id: x.id,
        label: x.allowed ? x.label : <>{x.label}<small className="pk-chip-soon">{SOON}</small></>,
        aria: x.allowed ? x.aria : `${x.aria}, ${SOON}`,
        title: x.allowed ? x.label : `${x.label} · ${SOON}`,
      }))} value={duration} onChange={onDuration} />
      <p className="pk-note">{[splitText(quote, { voice }), specs?.length ? null : data.format.ratio, voicesNote(kind, engine, voice)].filter(Boolean).join(' · ')}</p>
    </Section>
  )
}

/**
 * Le script de l'épisode : écrit par l'utilisateur (enregistré tout seul sur l'API, état à côté du champ) ou par l'IA (« Écrire le
 * script avec l'IA », gratuit, sous quota ; un script déjà là n'est remplacé qu'au second clic). Sans API : champ éteint, message clair.
 */
export function EpisodeScript({ eps, kind, ep, n, model, script, say, step }) {
  const s = eps.scripts[ep]
  const writing = eps.writing === ep
  const max = eps.view?.limits?.script ?? scriptMax(kind)
  const stills = engineOf({ id: model }) === STILLS
  const [confirming, setConfirming] = useState(false)
  const armed = useRef(0)
  useEffect(() => { setConfirming(false) }, [ep, step])
  async function write() {
    if (writing || eps.writing || !eps.available) return
    if (script.trim()) {
      if (!confirming) { armed.current = Date.now(); setConfirming(true); say(SCRIPT_REWRITE_TEXT); return }
      if (!confirmable(armed.current, Date.now())) return
    }
    setConfirming(false)
    say(scriptWritingText(stills ? STILLS : 'clips'))
    const r = await eps.writeScript(ep, { model })
    if (r.ok) say(scriptWrittenText(r.remaining))
    else if (r.error !== 'busy_local') say(scriptErrorText(r.error, { kind }))
  }
  // Rien d'affiché pour un script vide jamais touché (rien n'a été enregistré) ; sinon l'état de l'enregistrement.
  const state = s?.state ?? (script ? 'saved' : null)
  const label = writing ? 'Écriture du script…' : confirming ? 'Confirmer\u00a0: réécrire le script' : script.trim() ? 'Réécrire le script avec l’IA' : 'Écrire le script avec l’IA'
  return (
    <Section className="pk-script">
      <Field label={`Script de ${episodeWords(kind).the} ${n}`} multiline rows={9} counter value={script} maxLength={max} readOnly={writing || !eps.available || undefined}
        disabled={!eps.available || undefined} aria-busy={writing || undefined}
        placeholder={SCRIPT_PLACEHOLDERS[kind] ?? SCRIPT_PLACEHOLDERS.drama}
        hint={stills ? STILLS_SCRIPT_HINT : 'Découpé en une partie par clip («\u00a0[Partie 1]\u00a0», «\u00a0[Partie 2]\u00a0»…), sinon au fil des paragraphes.'}
        onChange={(v) => eps.setScript(ep, v)} />
      {eps.available && state && (
        <p className={`pk-script-state${state === 'error' ? ' err' : ''}`} data-state={state} role={state === 'error' ? 'alert' : undefined}>
          {state === 'error' ? `${scriptStateText(state)}\u00a0: ${scriptErrorText(s.error, { kind })}` : scriptStateText(state)}
        </p>
      )}
      <DashedButton onClick={writing ? undefined : write} disabled={!eps.available} aria-disabled={writing || undefined} aria-busy={writing || undefined}>{label}</DashedButton>
      <p className="pk-note">Gratuit. Tu peux ensuite relire et modifier le script.</p>
    </Section>
  )
}

// « Images + voix off » : une partie par minute, ses lignes d'images et sa voix off (1 000 caractères au plus, lue en un seul appel).
const STILLS_SCRIPT_HINT = 'Une partie par minute («\u00a0[Partie 1]\u00a0», «\u00a0[Partie 2]\u00a0»…)\u00a0: des lignes d’images entre parenthèses et environ 800 caractères de voix off (1\u00a0000 au plus).'

// Ce que le script attend, selon le `kind`.
const SCRIPT_PLACEHOLDERS = {
  podcast: 'Les répliques des deux animateurs, une par ligne («\u00a0Prénom\u00a0: réplique\u00a0»).',
  drama: 'Mise en scène entre parenthèses, puis les répliques («\u00a0Prénom\u00a0: réplique\u00a0»).',
  faceless: 'Une ligne d’images entre parenthèses, puis la voix off («\u00a0Narrateur\u00a0: texte\u00a0»).',
}

/**
 * État de la génération de l'épisode : en cours (avancement des clips, ou des parties d'une vidéo « Images + voix off »), en échec
 * (payé, remboursé, relance), prête (périmée ? images remplacées par leur voisine ?).
 */
export function EpisodeRun({ e, kind }) {
  if (isRunning(e)) {
    const parts = e.parts ?? []
    const done = parts.filter((p) => p.status === 'done').length
    const unit = isStillsRun(e) ? ['partie', 'parties', 'prête', 'prêtes'] : ['clip', 'clips', 'prêt', 'prêts']
    return (
      <div className="pk-box pk-run" role="status">
        <p>{progressText(e)}</p>
        {parts.length > 1 && <span className="pk-run-bar" aria-hidden="true">{parts.map((p) => <i key={p.index} className={p.status} />)}</span>}
        {parts.length > 1 && <span className="sr-only">{done} {done > 1 ? unit[1] : unit[0]} {done > 1 ? unit[3] : unit[2]} sur {parts.length}</span>}
      </div>
    )
  }
  if (e?.status === 'failed') return <p className="pk-box pk-fail">{failureText(e)}</p>
  if (isReady(e)) {
    if (e.stale) return <p className="pk-box pk-stale">{staleText(kind)}</p>
    const replaced = replacedText(e)
    return <p className="pk-box pk-done">{`Vidéo prête\u00a0: elle est dans le lecteur et dans Mes générations.${replaced ? ` ${replaced}` : ''}`}</p>
  }
  return null
}

/** Télécharger et partager la vidéo prête d'un épisode (comme un fichier de Ma bibliothèque) ; null sans vidéo. */
export function useEpisodeVideo(e, name) {
  const assets = useAssets()
  const { openShare } = useShare()
  const toast = useToast()
  const asset = videoAsset(e, name)
  if (!asset) return null
  return {
    asset,
    download: () => downloadAsset(assets, asset).catch(() => toast?.('Téléchargement impossible\u00a0: fichier introuvable.')),
    share: () => openShare(asset),
  }
}

/**
 * Étape Montage d'un épisode : l'assemblage des clips est fait à la génération ; la vidéo prête se télécharge et se partage ici. Le
 * reste (sous-titres, habillage, exports en haute définition) arrive bientôt (voir `montageAction` pour l'action tangerine).
 * La ligne « Épisode 1 · L’Ordre » donne à droite la durée de la vidéo prête, comme les maquettes (« 48 s », « 8 min 04 » : voir
 * `runDuration`, selon `kind`) ; sa taille est dans la liste des exports. Simple information : il n'y a rien à y choisir.
 */
export function EpisodeMontage({ e, n, title, ratio, video, kind, engine = 'clips', voice = null }) {
  const run = e?.run
  const w = episodeWords(kind)
  // Moteur et voix : ceux de la génération affichée, sinon ceux choisis pour la prochaine.
  const eng = e?.run ? (isStillsRun(e) ? STILLS : 'clips') : engine
  // Vidéo prête sans durée connue (ancienne génération) : sa résolution et sa taille, comme avant.
  const size = () => [run?.resolution, videoSize(run?.resolution, run?.ratio ?? ratio)].filter(Boolean).join(' · ')
  // Accordé à l'unité de la ligne (« Épisode 1 … pas encore généré », « Vidéo 1 … pas encore générée »).
  const detail = isReady(e) ? runDuration(run?.seconds, kind) || size() : isRunning(e) ? 'en cours' : `pas encore généré${w.e}`
  return (
    <Section title={`${w.Cap} à monter`}>
      <ModelSetting name={`${w.Cap} ${n} · ${title}`} detail={detail} />
      {video && (
        <div className="pk-acts">
          <button type="button" className="pk-mini" onClick={video.download}>Télécharger la vidéo</button>
          <button type="button" className="pk-mini" onClick={video.share}>Partager</button>
        </div>
      )}
      {e?.stale && isReady(e) && <p className="pk-note">{staleText(kind)}</p>}
      <p className="pk-note">{montageText(kind, eng)}</p>
      <p className="pk-note">{voicesNote(kind, eng, eng === STILLS ? runVoice(e?.run) ?? voice : null)}</p>
    </Section>
  )
}

/** L'action tangerine de l'étape Montage : télécharger la vidéo prête, sinon aller la générer (étape Épisodes ou Vidéos). */
export function montageAction({ eps, e, n, video, onStep, kind }) {
  const c = montageCta({ n, available: eps.available, episode: e, kind })
  const onClick = c.action === 'download' ? video?.download : c.action === 'units' ? () => onStep('units') : undefined
  return { ...c, onClick }
}
