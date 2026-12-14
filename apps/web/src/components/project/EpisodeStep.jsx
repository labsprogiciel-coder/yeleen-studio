import { useEffect, useRef, useState } from 'react'
import { useJobs } from '../../lib/jobs.jsx'
import { useAssets } from '../../lib/assets.jsx'
import { useShare } from '../../lib/shareDialog.jsx'
import { useToast } from '../../lib/toasts.jsx'
import { logoFor } from '../../lib/modelLogos.js'
import { confirmable } from '../../lib/seasonWriter.js'
import { Amount } from '../Cauri.jsx'
import {
  EPISODE_LIMITS, MONTAGE_TEXT, SCRIPT_REWRITE_TEXT, SCRIPT_WRITING_TEXT, STALE_TEXT, VOICES_NOTE,
  SOON, confirmText, durationChoices, episodeChoice, episodeCta, episodeErrorText, episodeModels, episodeQuote, failureText, isReady, isRunning,
  launchedText, modelDetail, montageCta, progressText, scriptErrorText, scriptStateText, scriptWrittenText, settledText, splitText, videoAsset,
  videoSize,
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
 * « Générer l'épisode N » dans le panneau d'une production (podcast, série courte) : réglages (modèle, résolution, durée), script de
 * l'épisode, état de la génération, et l'action tangerine avec son prix réel. L'état vient de lib/useEpisodes.js (`eps`), les règles
 * et les textes de lib/episodeRun.js. Le podcast et la série s'en servent de la même façon (PodcastEditor.jsx, DramaEditor.jsx).
 */

/**
 * Ce que l'étape Épisodes calcule pour l'épisode `ep` (numéro `n`) : modèles proposés, choix retenu, devis, script, et l'action
 * tangerine prête pour ProjectPanel (`cta`). Une génération qui refait tout l'épisode (vidéo prête, ou échec avec d'autres réglages)
 * se confirme d'un second clic, comme la réécriture de la saison (un double clic ne confirme pas). `say(texte)` : annonces.
 */
export function useEpisodeStep({ eps, kind, data, ep, n, say, step }) {
  const e = eps.byId[ep] ?? null
  const models = episodeModels(eps.view, kind)
  const choice = episodeChoice({ models, defaultModel: eps.view?.defaultModel, picked: eps.picked, run: e?.run })
  const quote = episodeQuote({ view: eps.view, kind, data, model: choice.model, resolution: choice.resolution })
  const script = eps.scripts[ep]?.text ?? e?.script ?? ''
  const { balance = null } = useJobs() ?? {}
  const [confirming, setConfirming] = useState(false)
  const armed = useRef(0)
  useEffect(() => { setConfirming(false) }, [step, ep, choice.model?.id, choice.resolution, quote.cost, e?.status])
  const raw = episodeCta({ n, kind, limits: eps.view?.limits ?? null, available: eps.available, episode: e, quote, choice, ratio: data.format.ratio, script, balance, confirming })
  const launching = eps.launching === ep

  async function launch() {
    if (raw.disabled || raw.busy || raw.action === 'none' || launching) return
    if (raw.confirm) {
      if (!confirming) { armed.current = Date.now(); setConfirming(true); say(confirmText(raw, n)); return }
      if (!confirmable(armed.current, Date.now())) return // second clic d'un double clic : la mise en garde reste affichée
    }
    setConfirming(false)
    say('')
    const r = await eps.generate(ep, { model: choice.model.id, resolution: choice.resolution, expectedCost: raw.expectedCost, fresh: raw.fresh })
    if (r.ok) say(r.episode?.status === 'failed' ? settledText(r.episode, n) : launchedText({ mode: r.mode, cost: r.cost, n }))
    else if (r.error !== 'busy_local') say(episodeErrorText(r.error, { kind }))
  }
  const cta = { ...raw, ...(launching ? { label: 'Envoi…', busy: true } : {}), onClick: launch }
  return { e, models, choice, quote, script, cta }
}

/**
 * Réglages de l'épisode : modèle vidéo (la ligne s'ouvre sur la liste des modèles capables de faire un épisode, chacun avec son prix
 * pour cette durée, aligné à droite et jamais coupé), résolution (celles du modèle), durée de l'épisode (celles du format, « bientôt »
 * écrit sous celles qui ne se génèrent pas encore ; `onDuration` change le format de la production) et le découpage annoncé
 * (« 2 clips de 30 s, assemblés automatiquement »). Un modèle choisi, ou Échap, referme la liste et rend le focus à la ligne du modèle.
 */
export function EpisodeSettings({ eps, kind, data, models, choice, quote, onDuration, open, onOpen }) {
  const m = choice.model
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
  const durations = durationChoices(kind)
  const duration = kind === 'drama' ? data.format.seconds : data.format.minutes
  if (!m) return null
  return (
    <Section label="Réglages" className="pk-settings">
      <ModelSetting ref={row} logo={logoFor(m.id)} name={m.name} detail={modelDetail(m)} onClick={() => onOpen?.(!open)} expanded={open}
        label={`Modèle vidéo : ${m.name}. Changer de modèle`} onKeyDown={onKeyDown} />
      {open && (
        <ul className="pk-models" aria-label="Modèles vidéo capables de faire un épisode" onKeyDown={onKeyDown}>
          {models.map((x) => {
            const res = episodeChoice({ models: [x], picked: eps.picked }).resolution
            const q = episodeQuote({ view: eps.view, kind, data, model: x, resolution: res })
            const off = x.available === false
            return (
              <li key={x.id}>
                <button type="button" className="pk-row pk-model" aria-pressed={x.id === m.id} disabled={off} onClick={() => pick(x.id)}>
                  <ModelLogo logo={logoFor(x.id)} size={22} />
                  <span className="pk-model-txt">
                    <b>{x.name}</b>
                    <small>{off ? 'indisponible' : `${modelDetail(x)} · ${res}`}</small>
                  </span>
                  {!off && Number.isFinite(q.cost) && <span className="pk-model-price"><Amount n={q.cost} size={14} /></span>}
                </button>
              </li>
            )
          })}
        </ul>
      )}
      <p className="pk-sublabel" aria-hidden="true">Résolution</p>
      <ChipRow label="Résolution" items={m.resolutions.map((r) => ({ id: r, label: r, title: `${r} · ${videoSize(r, data.format.ratio)}` }))} value={choice.resolution}
        onChange={(r) => eps.setPicked({ model: m.id, resolution: r })} />
      <p className="pk-sublabel" aria-hidden="true">Durée de l’épisode</p>
      <ChipRow label="Durée de l’épisode" items={durations.map((x) => ({
        id: x.id,
        label: x.allowed ? x.label : <>{x.label}<small className="pk-chip-soon">{SOON}</small></>,
        aria: x.allowed ? x.aria : `${x.aria}, ${SOON}`,
        title: x.allowed ? x.label : `${x.label} · ${SOON}`,
      }))} value={duration} onChange={onDuration} />
      <p className="pk-note">{[splitText(quote), data.format.ratio, VOICES_NOTE].filter(Boolean).join(' · ')}</p>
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
  const max = eps.view?.limits?.script ?? EPISODE_LIMITS.script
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
    say(SCRIPT_WRITING_TEXT)
    const r = await eps.writeScript(ep, { model })
    if (r.ok) say(scriptWrittenText(r.remaining))
    else if (r.error !== 'busy_local') say(scriptErrorText(r.error, { kind }))
  }
  // Rien d'affiché pour un script vide jamais touché (rien n'a été enregistré) ; sinon l'état de l'enregistrement.
  const state = s?.state ?? (script ? 'saved' : null)
  const label = writing ? 'Écriture du script…' : confirming ? 'Confirmer\u00a0: réécrire le script' : script.trim() ? 'Réécrire le script avec l’IA' : 'Écrire le script avec l’IA'
  return (
    <Section className="pk-script">
      <Field label={`Script de l’épisode ${n}`} multiline rows={9} counter value={script} maxLength={max} readOnly={writing || !eps.available || undefined}
        disabled={!eps.available || undefined} aria-busy={writing || undefined}
        placeholder={kind === 'podcast' ? 'Les répliques des deux animateurs, une par ligne («\u00a0Prénom\u00a0: réplique\u00a0»).' : 'Mise en scène entre parenthèses, puis les répliques («\u00a0Prénom\u00a0: réplique\u00a0»).'}
        hint={'Découpé en une partie par clip («\u00a0[Partie 1]\u00a0», «\u00a0[Partie 2]\u00a0»…), sinon au fil des paragraphes.'}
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

/** État de la génération de l'épisode : en cours (avancement des clips), en échec (payé, remboursé, relance), prête (périmée ?). */
export function EpisodeRun({ e }) {
  if (isRunning(e)) {
    const parts = e.parts ?? []
    const done = parts.filter((p) => p.status === 'done').length
    return (
      <div className="pk-box pk-run" role="status">
        <p>{progressText(e)}</p>
        {parts.length > 1 && <span className="pk-run-bar" aria-hidden="true">{parts.map((p) => <i key={p.index} className={p.status} />)}</span>}
        {parts.length > 1 && <span className="sr-only">{done} clip{done > 1 ? 's' : ''} prêt{done > 1 ? 's' : ''} sur {parts.length}</span>}
      </div>
    )
  }
  if (e?.status === 'failed') return <p className="pk-box pk-fail">{failureText(e)}</p>
  if (isReady(e)) return e.stale ? <p className="pk-box pk-stale">{STALE_TEXT}</p> : <p className="pk-box pk-done">Vidéo prête\u00a0: elle est dans le lecteur et dans Mes générations.</p>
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
 */
export function EpisodeMontage({ e, n, title, ratio, video }) {
  const run = e?.run
  const detail = isReady(e) ? `${run?.resolution ?? ''} · ${videoSize(run?.resolution, run?.ratio ?? ratio)}` : isRunning(e) ? 'en cours' : 'pas encore générée'
  return (
    <Section title="Épisode à monter">
      <ModelSetting name={`Épisode ${n} · ${title}`} detail={detail} />
      {video && (
        <div className="pk-acts">
          <button type="button" className="pk-mini" onClick={video.download}>Télécharger la vidéo</button>
          <button type="button" className="pk-mini" onClick={video.share}>Partager</button>
        </div>
      )}
      {e?.stale && isReady(e) && <p className="pk-note">{STALE_TEXT}</p>}
      <p className="pk-note">{MONTAGE_TEXT}</p>
      <p className="pk-note">{VOICES_NOTE}</p>
    </Section>
  )
}

/** L'action tangerine de l'étape Montage : télécharger la vidéo prête, sinon aller la générer (étape Épisodes). */
export function montageAction({ eps, e, n, video, onStep }) {
  const c = montageCta({ n, available: eps.available, episode: e })
  const onClick = c.action === 'download' ? video?.download : c.action === 'units' ? () => onStep('units') : undefined
  return { ...c, onClick }
}
