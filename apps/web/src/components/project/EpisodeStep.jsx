import { useEffect, useRef, useState } from 'react'
import { useJobs } from '../../lib/jobs.jsx'
import { useAssets } from '../../lib/assets.jsx'
import { useShare } from '../../lib/shareDialog.jsx'
import { useToast } from '../../lib/toasts.jsx'
import { logoFor } from '../../lib/modelLogos.js'
import { STILLS_ENGINE, isNarrated } from '@studio/catalog/stills'
import { confirmable } from '../../lib/seasonWriter.js'
import { Amount } from '../Cauri.jsx'
import {
  SCRIPT_LOADING_TEXT, SCRIPT_LOAD_FAILED_TEXT, SCRIPT_REWRITE_TEXT, SOON, STILLS, confirmText, durationChoices, engineOf, episodeChoice, episodeCta, episodeDefaultModel, episodeErrorText,
  caurisWord, episodeModels, episodeQuote, episodeWords, failureText, isReady, isRunning, isStillsRun, launchModelId, launchedText, modelDetail, modelShort, montageCta,
  narratorVoiceId, progressText, replacedText, resolutionLabel, runDuration, scriptErrorText, scriptMax, scriptStateText, scriptWritingText,
  scriptWrittenText, settledText, staleText, stillsRows, videoAsset, videoSize,
} from '../../lib/episodeRun.js'
import { downloadAsset } from '../SendToMenu.jsx'
import ModelLogo from '../ModelLogo.jsx'
import Section from './Section.jsx'
import Segmented from './Segmented.jsx'
import SpecPills from './SpecPills.jsx'
import { specPill } from '../../lib/settingsChoices.js'
import Field from './Field.jsx'
import ModelSetting from './ModelSetting.jsx'
import ModelSheet from './ModelSheet.jsx'
import Icon from '../../lib/icons.jsx'
import DashedButton from './DashedButton.jsx'
import '../../styles/chrome.css' // .amt
import '../../styles/menu.css' // .ml (ModelLogo)
import '../../styles/project-kit.css'

/*
 * « Générer l'épisode N » dans le panneau d'une production (podcast, série courte, série faceless, animation) : réglages (modèle,
 * résolution, durée), script de l'épisode, état de la génération, et l'action tangerine avec son prix réel. L'état vient de
 * lib/useEpisodes.js (`eps`), les règles et les textes de lib/episodeRun.js. Le podcast, la série, la faceless et le conte s'en servent
 * de la même façon (PodcastEditor.jsx, DramaEditor.jsx, NarratedEditor.jsx) ; `kind` choisit l'unité des textes (« la vidéo N » d'une
 * faceless, « l’épisode N » d'une animation).
 * Vidéo faceless et animation (`isNarrated`) : « Images + voix off » (moteur `stills`, images fixes et voix ElevenLabs du narrateur)
 * est proposé en premier et par défaut, puis les modèles vidéo (clips animés) ; le lancement envoie `stills:<voix>` (la voix de
 * `narrator.voiceId`, sinon celle du format : Brian pour la faceless, George pour l’animation).
 */

/**
 * Ce que l'étape Épisodes calcule pour l'épisode `ep` (numéro `n`) : modèles proposés, choix retenu, devis, script, et l'action
 * tangerine prête pour ProjectPanel (`cta`). Une génération qui refait tout l'épisode (vidéo prête, ou échec avec d'autres réglages)
 * se confirme d'un second clic, comme la réécriture de la saison (un double clic ne confirme pas). `say(texte)` : annonces.
 * `onLaunched(r)` (facultatif) : appelé dès qu'un lancement est accepté, avant l'annonce (les formats racontés ouvrent alors Résultat).
 */
export function useEpisodeStep({ eps, kind, data, ep, n, say, step, onLaunched }) {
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
  const raw = episodeCta({ n, kind, limits: eps.view?.limits ?? null, available: eps.available, episode: e, quote, choice, ratio: data.format.ratio, script, balance, confirming, writing: eps.writing === ep, voice, loaded: !eps.available || eps.loaded, loadFailed: eps.load === 'failed' })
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
    if (r.ok) {
      onLaunched?.(r)
      say(r.episode?.status === 'failed' ? settledText(r.episode, n, kind) : launchedText({ mode: r.mode, cost: r.cost, n, kind, engine }))
    } else if (r.error !== 'busy_local') say(episodeErrorText(r.error, { kind }))
  }
  const cta = { ...raw, ...(launching ? { label: 'Envoi…', busy: true } : {}), onClick: launch }
  return { e, models, choice, engine, voice, quote, script, cta }
}

// Logo d'un modèle proposé : « Images + voix off » prend celui de son modèle d'images (Nano Banana 2).
const STILLS_IMAGE_MODEL = STILLS_ENGINE.image
const logoOf = (m) => logoFor(engineOf(m) === STILLS ? STILLS_IMAGE_MODEL : m.id)
/** Logo d'un modèle proposé, pour une ligne dessinée ailleurs (ligne « Modèle et réglages » des formats racontés). */
export const modelLogo = logoOf
// Choix de résolution : « 480p » (taille réelle en infobulle) ; « 1K » et « Standard » à côté pour « Images + voix off ».
const resolutionChip = (m, r, ratio) => {
  const sub = resolutionLabel(m, r)
  if (sub) return { id: r, label: r, sub, title: `${r} · ${sub}`, aria: `${r}, ${sub}` }
  return { id: r, label: r, title: `${r} · ${videoSize(r, ratio)}` }
}

/**
 * Réglages de l'épisode : modèle vidéo (la ligne s'ouvre sur la liste des modèles capables de faire un épisode, chacun avec son prix
 * pour cette durée, aligné à droite et jamais coupé), résolution (celles du modèle), durée de l'épisode (celles du format, « bientôt »
 * écrit sous celles qui ne se génèrent pas encore ; `onDuration` change le format de la production) — deux réglages compacts
 * (Segmented : l'intitulé à gauche, le choix à droite), sans note en dessous. Un modèle choisi, ou Échap, referme la liste et rend le focus à la ligne du modèle.
 * « Images + voix off » (vidéo faceless, animation) : résolutions 1K « Standard » et 2K « HD », jusqu'à 10 min (5 min pour un
 * conte), `voice` : la voix du narrateur ; présenté en deux lignes comme la maquette (`stillsRows`) : « Nano Banana · images », qui
 * ouvre la liste des modèles, puis « ElevenLabs · voix off · Brian » (« George » d'un conte), simple information.
 * `specs` (série) : petites pastilles d'information sous le modèle, avec leur icône (« 9:16 », « Son ON », voir lib/dramaData.js
 * `dramaSpecs`, et SpecPills).
 * `sheet` (formats racontés sur téléphone, NarratedEditor.jsx) : le modèle tient sur une seule ligne avec son prix pour les réglages
 * choisis (logo, nom, détail dessous, prix, chevron), et la liste s'ouvre en feuille depuis le bas de l'écran (ModelSheet.jsx) au
 * lieu d'allonger la page : deux groupes (images fixes, clips animés), une ligne par modèle, les prix alignés en colonne. La ligne
 * « ElevenLabs · voix off » disparaît (la voix se choisit dans les réglages).
 * `title` (formats racontés) : titre visible de la section (« Modèle ») ; `columns` : la résolution et la durée côte à côte, chacune
 * sous son intitulé (maquette Express-Depart). Sans eux, rien ne change (podcast, série).
 */
export function EpisodeSettings({ eps, kind, data, models, choice, voice = null, specs = null, onDuration, open, onOpen, sheet = false, title, columns = false }) {
  const m = choice.model
  const engine = engineOf(m)
  const row = useRef(null)
  const list = useRef(null)
  // Formats racontés, liste dans le panneau (bureau) : ouverte sous la ligne du modèle, elle est amenée à l'écran (le pied du panneau
  // la cachait presque entière sur un écran peu haut). Podcast et série : rien ne change.
  useEffect(() => {
    if (open && !sheet && isNarrated(kind)) list.current?.scrollIntoView?.({ block: 'nearest' })
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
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
  const sets = (
    <>
      <Segmented label="Résolution" items={m.resolutions.map((r) => resolutionChip(m, r, data.format.ratio))} value={choice.resolution}
        onChange={(r) => eps.setPicked({ model: m.id, resolution: r })} />
      <Segmented label={`Durée ${w.of}`} items={durations.map((x) => ({ id: x.id, label: x.label, aria: x.aria, soon: x.allowed ? null : SOON }))}
        value={duration} onChange={onDuration} />
    </>
  )
  // Deux colonnes égales ; une durée à plus de trois choix (faceless : 3, 5, 8 et 10 min) prend les deux tiers.
  const settings = columns ? <div className={`pk-set2${durations.length > 3 ? ' wide' : ''}`}>{sets}</div> : sets
  if (sheet) {
    // Prix du modèle choisi, à la résolution choisie : le même que celui de l'action tangerine (hors relance au prix de ce qui manque).
    const q = episodeQuote({ view: eps.view, kind, data, model: m, resolution: choice.resolution })
    const price = m.available !== false && Number.isFinite(q.cost) && q.error !== 'duration_not_allowed' ? q.cost : null
    const line = m.available === false ? 'indisponible' : engine === STILLS ? (m.tagline ?? modelDetail(m)) : modelDetail(m)
    // Une ligne de la feuille : le prix d'un autre modèle est celui de sa résolution par défaut ; pas de prix pour une durée qu'il
    // ne fait pas encore, comme sur la ligne du modèle et l'action tangerine.
    const item = (x) => {
      const res = x.id === m.id ? choice.resolution : episodeChoice({ models: [x], picked: eps.picked }).resolution
      const xq = episodeQuote({ view: eps.view, kind, data, model: x, resolution: res })
      const off = x.available === false
      return { id: x.id, name: x.name, detail: modelShort(x, res), logo: logoOf(x), off, price: !off && Number.isFinite(xq.cost) && xq.error !== 'duration_not_allowed' ? xq.cost : null }
    }
    const groups = [
      { id: 'stills', title: 'Images fixes · voix ElevenLabs', items: models.filter((x) => engineOf(x) === STILLS).map(item) },
      { id: 'clips', title: 'Clips animés · son du modèle', items: models.filter((x) => engineOf(x) !== STILLS).map(item) },
    ]
    return (
      <Section title={title} label={title ? undefined : 'Réglages'} className={`pk-settings${title ? ' titled' : ''}`}>
        <button ref={row} type="button" className="pk-mrow" aria-haspopup="dialog" onClick={() => onOpen?.(true)}
          aria-label={`Modèle\u00a0: ${[m.name, line, price != null ? caurisWord(price) : null].filter(Boolean).join(', ')}. Changer de modèle`}>
          <span className="pk-mlogo" aria-hidden="true"><ModelLogo logo={logoOf(m)} size={22} /></span>
          <span className="pk-tx"><b>{m.name}</b><small>{line}</small></span>
          {price != null && <span className="pk-mrow-price"><Amount n={price} size={14} /></span>}
          <Icon name="chevD" size={16} />
        </button>
        {/* Fermée (aussi après un choix), la feuille rend le focus à la ligne du modèle, même là où le navigateur ne le fait pas seul.
            Le modèle déjà choisi, retouché, ferme sans rien changer : sa résolution reste celle affichée. */}
        <ModelSheet open={Boolean(open)} onClose={() => { onOpen?.(false); row.current?.focus({ preventScroll: true }) }}
          title="Choisir le modèle" note={`Prix pour ${w.this}, avec les réglages actuels`} groups={groups} value={m.id}
          onPick={(id) => { if (id !== m.id) eps.setPicked({ model: id, resolution: null }); onOpen?.(false) }} />
        {specs?.length > 0 && <SpecPills label="Cadre et son" items={specs.map(specPill)} />}
        {settings}
      </Section>
    )
  }
  const rows = isNarrated(kind) && engine === STILLS ? stillsRows(voice) : null
  return (
    <Section title={title} label={title ? undefined : 'Réglages'} className={`pk-settings${title ? ' titled' : ''}`}>
      {rows
        ? <ModelSetting ref={row} logo={logoFor(rows[0].model)} name={rows[0].name} detail={rows[0].detail} onClick={() => onOpen?.(!open)} expanded={open}
            label={`Modèle vidéo : ${m.name} (${rows.map((r) => `${r.name} · ${r.detail}`).join(', ')}). Changer de modèle`} title={`${m.name} · ${modelDetail(m)}`} onKeyDown={onKeyDown} />
        : <ModelSetting ref={row} logo={logoOf(m)} name={m.name} detail={modelDetail(m)} onClick={() => onOpen?.(!open)} expanded={open}
            label={`Modèle vidéo : ${m.name}. Changer de modèle`} onKeyDown={onKeyDown} />}
      {open && (
        <ul ref={list} className="pk-models" aria-label={`Modèles vidéo capables de faire ${w.a}`} onKeyDown={onKeyDown}>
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
      {specs?.length > 0 && <SpecPills label="Cadre et son" items={specs.map(specPill)} />}
      {settings}
    </Section>
  )
}

/**
 * « Écrire le script avec l'IA » pour l'épisode `ep` : gratuit, sous quota ; un script déjà là n'est remplacé qu'au second clic (un
 * double clic ne confirme pas). Rend { write, writing, confirming, loading, loadFailed, stills } : `write()` lance (ou arme la
 * confirmation), `writing` : écriture de cet épisode en cours, `loading` : scripts enregistrés pas encore lus (rien ne s'écrit),
 * `stills` : le modèle choisi est « Images + voix off ». `onWritten(r)` (facultatif) : appelé dès que le script est écrit, avant
 * l'annonce (`r.title` : le titre que l'IA propose pour un conte ou une vidéo faceless). Sert à EpisodeScript et aux formats racontés.
 */
export function useScriptWriter({ eps, kind, ep, model, script, say, step, onWritten }) {
  const writing = eps.writing === ep
  const stills = engineOf({ id: model }) === STILLS
  const [confirming, setConfirming] = useState(false)
  const armed = useRef(0)
  useEffect(() => { setConfirming(false) }, [ep, step])
  const loading = eps.available && !eps.loaded // scripts enregistrés pas encore lus
  const loadFailed = loading && eps.load === 'failed'
  async function write() {
    if (writing || eps.writing || !eps.available || loading) return
    if (script.trim()) {
      if (!confirming) { armed.current = Date.now(); setConfirming(true); say(SCRIPT_REWRITE_TEXT); return }
      if (!confirmable(armed.current, Date.now())) return
    }
    setConfirming(false)
    say(scriptWritingText(stills ? STILLS : 'clips'))
    const r = await eps.writeScript(ep, { model })
    if (r.ok) {
      onWritten?.(r)
      say(scriptWrittenText(r.remaining))
    } else if (r.error !== 'busy_local') say(scriptErrorText(r.error, { kind }))
  }
  return { write, writing, confirming, loading, loadFailed, stills }
}

/**
 * Le script de l'épisode : écrit par l'utilisateur (enregistré tout seul sur l'API, état à côté du champ) ou par l'IA (« Écrire le
 * script avec l'IA », gratuit, sous quota ; un script déjà là n'est remplacé qu'au second clic). Sans API : champ éteint, message clair.
 * Tant que les épisodes enregistrés ne sont pas lus (`eps.loaded` faux) : champ fermé et « Chargement du script… », ou l'échec et
 * « Réessayer » (la lecture repart aussi toute seule) ; un champ vide et ouvert ferait écraser le script enregistré.
 */
export function EpisodeScript({ eps, kind, ep, n, model, script, say, step }) {
  const s = eps.scripts[ep]
  const max = eps.view?.limits?.script ?? scriptMax(kind)
  const { write, writing, confirming, loading, loadFailed, stills } = useScriptWriter({ eps, kind, ep, model, script, say, step })
  // Rien d'affiché pour un script vide jamais touché (rien n'a été enregistré) ; sinon l'état de l'enregistrement.
  const state = s?.state ?? (script ? 'saved' : null)
  const label = writing ? 'Écriture du script…' : confirming ? 'Confirmer\u00a0: réécrire le script' : script.trim() ? 'Réécrire le script avec l’IA' : 'Écrire le script avec l’IA'
  return (
    <Section className="pk-script">
      <Field label={`Script ${episodeWords(kind).of} ${n}`} multiline rows={9} counter value={script} maxLength={max} readOnly={writing || loading || !eps.available || undefined}
        disabled={!eps.available || undefined} aria-busy={writing || (loading && !loadFailed) || undefined}
        placeholder={loading ? (loadFailed ? '' : SCRIPT_LOADING_TEXT) : SCRIPT_PLACEHOLDERS[kind] ?? SCRIPT_PLACEHOLDERS.drama}
        hint={stills ? STILLS_SCRIPT_HINT : 'Découpé en une partie par clip («\u00a0[Partie 1]\u00a0», «\u00a0[Partie 2]\u00a0»…), sinon au fil des paragraphes.'}
        onChange={(v) => eps.setScript(ep, v)} />
      {loading && !loadFailed && <p className="pk-script-state" role="status">{SCRIPT_LOADING_TEXT}</p>}
      {loadFailed && <p className="pk-script-state err" role="alert">{SCRIPT_LOAD_FAILED_TEXT}</p>}
      {loadFailed && <DashedButton onClick={() => eps.refresh()}>Réessayer</DashedButton>}
      {eps.available && !loading && state && (
        <p className={`pk-script-state${state === 'error' ? ' err' : ''}`} data-state={state} role={state === 'error' ? 'alert' : undefined}>
          {state === 'error' ? `${scriptStateText(state)}\u00a0: ${scriptErrorText(s.error, { kind })}` : scriptStateText(state)}
        </p>
      )}
      <DashedButton onClick={writing ? undefined : write} disabled={!eps.available || loading} aria-disabled={writing || undefined} aria-busy={writing || undefined}>{label}</DashedButton>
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
  conte: 'Une ligne d’images entre parenthèses, puis la voix du narrateur («\u00a0Narrateur\u00a0: texte\u00a0»).',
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
 * Étape Montage d'un épisode : l'assemblage des clips est fait à la génération ; la vidéo prête se télécharge et se partage ici (voir
 * `montageAction` pour l'action tangerine). Pas de note sous la ligne : les options à venir sont marquées « bientôt » dans leur section.
 * La ligne « Épisode 1 · L’Ordre » donne à droite la durée de la vidéo prête, comme les maquettes (« 48 s », « 8 min 04 » : voir
 * `runDuration`, selon `kind`) ; sa taille est dans la liste des exports. Simple information : il n'y a rien à y choisir.
 */
export function EpisodeMontage({ e, n, title, ratio, video, kind }) {
  const run = e?.run
  const w = episodeWords(kind)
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
    </Section>
  )
}

/** L'action tangerine de l'étape Montage : télécharger la vidéo prête, sinon aller la générer (étape Épisodes ou Vidéos). */
export function montageAction({ eps, e, n, video, onStep, kind }) {
  const c = montageCta({ n, available: eps.available, episode: e, kind })
  const onClick = c.action === 'download' ? video?.download : c.action === 'units' ? () => onStep('units') : undefined
  return { ...c, onClick }
}
