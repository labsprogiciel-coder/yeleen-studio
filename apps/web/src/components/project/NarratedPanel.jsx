import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { sequencesOf } from '@studio/catalog/episodes'
import useMedia from '../../lib/useMedia.js'
import Icon from '../../lib/icons.jsx'
import { PHONE_MAX } from '../../lib/accountMenu.js'
import { useJobs } from '../../lib/jobs.jsx'
import { useAssets } from '../../lib/assets.jsx'
import { useRecharge } from '../../lib/rechargeDialog.jsx'
import { shortfall } from '../../lib/topups.js'
import { englishPairs } from '../../lib/english.js'
import { episodePercent, partPercent, percentText } from '../../lib/progress.js'
import { fill } from '../../lib/projectKit.js'
import { NO_EPISODES } from '../../lib/useEpisodes.js'
import useNow from '../../lib/useNow.js'
import {
  EPISODES_LOADING_TEXT, EPISODES_LOAD_FAILED_TEXT, STILLS, caurisWord, engineOf, episodeCta, episodeDefaultModel, episodeModels, failureHead, isAsked, isReady, isRunning, isStillsRun, launchModelId, narratorVoiceId,
  noApiText, quoteErrorText, redoFailedText, replacedText, runDuration, runModelId, runSequences, runVoice, sameLength, scriptErrorText, scriptMax, scriptStateText, sequenceRows, settledText, soundFixed, unitTag, videoRatio,
} from '../../lib/episodeRun.js'
import { applyTitle, counterText, currentTale, isFullDraft, keptText, newTale, nextTale, nextVersion, noticeShown, taleList, taleName, taleWords, talesMax, upsertTale } from '../../lib/tales.js'
import {
  briefOf, citeItems, citePattern, cleanRequest, clipOf, durationRows, fileId, filesAccept, filesHint, fitSequences, filesMax, filesNotice, handWritten, launchErrorText, modelRows, needsScript, panelChoice, panelView, qualityRows, quoteAt,
  requestLine, resolveFiles, resolveImages, rewriteText, secondsOf, sequenceChoices, shortText, splitFiles, taskRows, unknownOutcome, withDuration, withRun, withRunRecit,
} from '../../lib/narratedPanel.js'
import { frameIcon } from '../../lib/settingsChoices.js'
import { FileError, fileErrorText, sendFiles } from '../../lib/launchFiles.js'
import { Amount } from '../Cauri.jsx'
import Menu from '../Menu.jsx'
import EnhanceButton from '../EnhanceButton.jsx'
import MentionTextarea from '../MentionTextarea.jsx'
import ModelLogo from '../ModelLogo.jsx'
import AssetThumb from '../AssetThumb.jsx'
import { useArrival } from '../Skeleton.jsx'
import AssetModal from '../cinema/AssetModal.jsx'
import SaveState from './SaveState.jsx'
import { FootSkeleton, PanelSkeleton } from './ProjectSkeleton.jsx'
import SettingsBar from './SettingsBar.jsx'
import Field from './Field.jsx'
import ProjectPanel, { ToolIcon } from './ProjectPanel.jsx'
import Section from './Section.jsx'
import DashedButton from './DashedButton.jsx'
import PriceButton from './PriceButton.jsx'
import PlayerFrame from './PlayerFrame.jsx'
import Sheet from './Sheet.jsx'
import NarratedSettings from './NarratedSettings.jsx'
import StylePicker from './StylePicker.jsx'
import StyleSheet from './StyleSheet.jsx'
import { modelLogo, useEpisodeVideo } from './EpisodeStep.jsx'
import '../../styles/edit-panel.css' // .ep-msel, .ep-ell
import '../../styles/project-kit.css'

const PHONE = `(max-width:${PHONE_MAX}px)`

/** Un fichier joint : sa vignette et son × ; grisé quand le modèle ne l'utilisera pas. */
function FileTile({ f, used, onRemove }) {
  return (
    <li className={used ? undefined : 'off'}>
      <span className="pk-fp-tile" role="img" aria-label={used ? f.name : `${f.name}, ne servira pas`} title={f.name}>
        {f.asset ? <AssetThumb asset={f.asset} /> : <Icon name="alert" size={18} />}
      </span>
      <button type="button" aria-label={`Retirer ${f.name}`} onClick={() => onRemove(f)}><span aria-hidden="true"><Icon name="close" size={11} /></span></button>
    </li>
  )
}

/** Les fichiers joints : une vignette par fichier, cinq par rangée, chacune avec son ×. `used` : ceux que le modèle utilisera. */
function Files({ files, used, onRemove, onAdd, canAdd, addRef }) {
  return (
    <div className="pk-fp-files">
      <div className="pk-fp-filesh">
        <b>Tes fichiers <span>{files.length}</span></b>
        {canAdd && <button ref={addRef} type="button" className="pk-fp-add" aria-haspopup="dialog" onClick={onAdd}>Ajouter</button>}
      </div>
      <ul className="pk-fp-grid">
        {files.map((f) => <FileTile key={f.id} f={f} used={used.includes(f)} onRemove={onRemove} />)}
      </ul>
    </div>
  )
}

/** Les photos du produit d'une pub : la même grille, finie par une tuile « + » (seule, elle en prend toute la largeur). `words` : kit.photos. */
function Photos({ words, files, used, onRemove, onAdd, canAdd, addRef }) {
  return (
    <div className="pk-fp-photos">
      <b>{words.title}</b>
      <ul className="pk-fp-grid">
        {files.map((f) => <FileTile key={f.id} f={f} used={used.includes(f)} onRemove={onRemove} />)}
        {canAdd && (
          <li className={files.length ? undefined : 'wide'}>
            <button ref={addRef} type="button" className="pk-fp-plus" aria-haspopup="dialog" aria-label={words.addLabel} title={files.length ? words.addLabel : undefined} onClick={onAdd}>
              <Icon name="plus" size={20} />{files.length === 0 && words.add}
            </button>
          </li>
        )}
      </ul>
    </div>
  )
}

/** Où en est la vidéo : une ligne par étape, faite, en cours ou à venir. */
function Tasks({ rows }) {
  const said = { done: 'Fait', on: 'En cours', todo: 'À venir' }
  return (
    <ul className="pk-fp-tasks">
      {rows.map((t) => (
        <li key={t.id} data-state={t.state}>
          {t.state === 'on' ? <span className="pk-spin" role="img" aria-label={said.on} /> : <span className="pk-fp-dot" role="img" aria-label={said[t.state]}>{t.state === 'done' && <Icon name="check" size={15} />}</span>}
          <b>{t.name}</b>
          {t.count && <span>{t.count}</span>}
        </li>
      ))}
    </ul>
  )
}

/** Les séquences d'un épisode prêt : une vignette chacune, à son moment ; en toucher une propose de la refaire, elle seule, à son prix. */
function Sequences({ rows, url, background, disabled, onRedo }) {
  const [picked, setPicked] = useState(null)
  const row = rows.find((r) => r.index === picked)
  return (
    <div className="pk-fp-seqs">
      <b>Séquences</b>
      <ul data-n={rows.length}>
        {rows.map((r) => (
          <li key={r.index}>
            <button type="button" aria-pressed={r.index === picked} aria-label={`Séquence ${r.index + 1}, à ${r.time}`} onClick={() => setPicked(r.index === picked ? null : r.index)}>
              <span style={{ background }}><video src={`${url}#t=${r.start + 0.5}`} muted playsInline preload="metadata" tabIndex={-1} aria-hidden="true" /></span>{r.time}
            </button>
          </li>
        ))}
      </ul>
      {row && <button type="button" className="pk-fp-redo" disabled={disabled} onClick={() => onRedo(row)}>{`Refaire la séquence ${row.index + 1}`}<Amount n={row.cost} size={16} /></button>}
    </div>
  )
}

/** Carte à toucher : un titre, une ligne dessous, une icône à droite. */
function Card({ title, text, icon, disabled, onClick, ...rest }) {
  return (
    <button type="button" className="pk-fp-card" disabled={disabled} onClick={onClick} {...rest}>
      <span className="pk-tx"><b>{title}</b><small>{text}</small></span>
      {icon && !disabled && <Icon name={icon} size={18} />}
    </button>
  )
}

/** Feuille « Le script » : le texte écrit par l'IA, modifiable, enregistré tout seul ; le titre aussi pour un podcast ou une série (`onTitle`). */
function ScriptSheet({ open, onClose, kind, eps, ep, script, title, titleMax, onTitle, locked }) {
  const id = useId()
  const s = eps.scripts[ep]
  const state = s?.state ?? (script ? 'saved' : null)
  const max = eps.view?.limits?.script ?? scriptMax(kind)
  return (
    <Sheet open={open} onClose={onClose} title="Le script" note={onTitle ? undefined : 'Écrit par l’IA, à relire si tu veux'} className={`pk-fp-script${onTitle ? ' pk-show' : ''}`} focus="textarea">
      {onTitle && <Field label="Titre de l’épisode" value={title} maxLength={titleMax} readOnly={locked || undefined} onChange={onTitle} />}
      <label className={onTitle ? 'pk-show-l' : 'sr-only'} htmlFor={id}>{onTitle ? 'Texte' : taleWords(kind).scriptOf}</label>
      <textarea id={id} className="pk-input" rows={onTitle ? 11 : 16} value={script} maxLength={max} readOnly={!eps.loaded || eps.writing === ep || locked || undefined} onChange={(e) => eps.setScript(ep, e.target.value)} />
      <div className="pk-script-foot">
        <span className="pk-nfield-count" aria-hidden="true">{counterText(script.length, max)}</span>
        {state && <p className={`pk-script-state${state === 'error' ? ' err' : ''}`} role={state === 'error' ? 'alert' : undefined}>{state === 'error' ? `${scriptStateText(state)}\u00a0: ${scriptErrorText(s.error, { kind })}` : scriptStateText(state)}</p>}
      </div>
    </Sheet>
  )
}

// Photos ou style choisis à la main : la version n'est plus une simple reprise de la précédente (voir taleList et nextVersion).
const TOUCHED = { carried: undefined }

/**
 * Panneau d'un projet vidéo (vidéo faceless, épisode d'animation, de podcast ou de série), sans étapes ni onglets, dans l'ordre où l'on y pense : le modèle
 * (et la durée, la qualité : ce sont eux qui font le prix ; le récit d'une animation), le style d'une animation, « Décris ta vidéo », les fichiers, puis « Générer la vidéo ». Un seul clip : la demande part telle quelle au modèle vidéo.
 * « Images + voix off », podcast et série : le script n'est jamais demandé, Qreativ l'écrit ; il se relit une fois la vidéo prête. Dans les deux cas
 * la vidéo est lancée dans la foulée, côté serveur (`writeScript` avec `launch`, lib/useEpisodes.js).
 * Le même écran montre ensuite l'avancement, puis la vidéo prête (Partager, « Ta demande » à modifier, « Le script », Télécharger).
 * `kind`, `kit`, `data` : voir NarratedStage.jsx (les mots, « vidéo » ou « épisode », viennent de lib/tales.js `taleWords`) ; `prod`,
 * `episodes`, `ep`/`onEp`, `notice`/`say`, `open`/`onOpen` ('settings' : « Style et voix » ou « Série et voix », 'script', 'styles' : tous les styles d'une animation), `onHead` (en-tête sur la ligne de « Créer / Créations » au téléphone). Règles et textes :
 * lib/narratedPanel.js ; envoi des fichiers : lib/launchFiles.js.
 * `ask` : change quand la tuile « + » de la scène ouvre une vidéo neuve, le focus va à sa description.
 * Les fichiers joints sont gardés avec la vidéo (`files` de la saison : identifiants de la bibliothèque) et envoyés au lancement. Avec
 * « Images + voix off », chaque photo prend la place d'une image, qui n'est ni générée ni payée ; un modèle de clips les reçoit en
 * références.
 * Podcast et série (`data.show`) : pas de fichiers joints ; à leur place `Blocks` (personnages et décors, ou animateurs et plateau). Leurs
 * images (`images(data)`, `swapImages` : lib/dramaData.js, lib/podcastData.js) partent au lancement comme références, chacune avec son
 * personnage, son décor ou son animateur (`ref`) ; la feuille des réglages est `Sheets` (« Ta série », « Ton émission »), où la saison s'écrit d'un coup si on veut (`season` :
 * useSeasonWriter.js). Pendant cette écriture, le panneau attend : la saison reçue remplace titres et descriptions.
 */
export default function NarratedPanel({ kind, kit, data, season = null, prod, episodes: eps = NO_EPISODES, ep, onEp, notice, say, open = '', onOpen, onBack, onHead, ask = 0, backLabel = 'Vidéo', backName, id, tabIndex, className }) {
  const { doc, update, load } = prod
  const all = doc.data
  const ui = kit.ui
  const show = data.show ?? null
  const max = talesMax(kind)
  const ready = load === 'ready' && ep != null
  const loading = !ready && load !== 'failed'
  const arrive = useArrival(loading)
  const setData = (fn) => update((x) => { const next = fn(x.data); return next === x.data ? x : { ...x, data: next } })
  const phone = useMedia(PHONE)
  const compact = phone && Boolean(onHead)
  const backNow = useRef(onBack)
  backNow.current = onBack
  useLayoutEffect(() => {
    if (!onHead) return undefined
    onHead({ title: kit.panelTitle, icon: <ToolIcon icon={kit.icon} />, onBack: () => backNow.current?.() })
    return () => onHead(null)
  }, [onHead, kit])
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

  // La vidéo ouverte (un brouillon tant que rien n'y est écrit) et son épisode sur le serveur.
  const tales = taleList(all.season, eps.byId, eps.scripts, kind)
  const cur = currentTale(tales, ep)
  const full = isFullDraft(tales, cur, max)
  const tw = taleWords(kind, cur.n)
  const e = cur.e
  const now = useNow((phone || runSequences(e?.run) > 1) && isRunning(e))
  const percent = percentText(episodePercent(e, now)) // sur téléphone, le lecteur n'est pas sous les yeux
  const patch = (tale, p) => setData((x) => ({ ...x, season: upsertTale(x.season, tale, p, max) }))
  const epNow = useRef(ep)
  epNow.current = ep

  // Modèle, durée, qualité et prix.
  // Demande en cours de modification après une vidéo, par vidéo : ce qu'elle était, pour « Garder la vidéo actuelle ».
  const [edits, setEdits] = useState({})
  const edit = edits[cur.id] ?? null
  const endEdit = (tale) => setEdits(({ [tale]: _, ...rest }) => rest)
  // Durée, cadre, récit, modèle, qualité et voix sont communs aux vidéos. Une vidéo déjà lancée garde les siens tant que sa demande n'est pas rouverte :
  // ceux choisis pour une autre ne changent ni sa relance ni son prix.
  const ran = e?.run && !edit ? e.run : null
  const known = eps.view?.briefs?.[cur.id]
  const own = kit.photos && cur.style ? { ...all, style: cur.style } : all // pub : chaque version garde son style
  const d = ran ? withRunRecit({ kind, data: withRun(kind, own, ran), recits: kit.recits, withRecit: data.recit, known, script: cur.script, summary: cur.summary, modelId: runModelId(ran.model) }) : own
  // Pose dans la série le format et le récit donnés (ceux de cette vidéo, que le serveur lit dans la production).
  const adopt = (x, from) => ({ ...(kit.recits && x.recit !== from.recit ? data.recit(x, from.recit) : x), format: from.format, ...(kit.photos ? { style: from.style } : {}) })
  const models = episodeModels(eps.view, kind)
  const choice = panelChoice({ kind, view: eps.view, data: d, models, picked: ran ? null : eps.picked, run: e?.run, defaultModel: episodeDefaultModel(eps.view, kind) })
  const { model, resolution } = choice
  const at = { kind, view: eps.view, data: d, model }
  const seconds = secondsOf(kind, d, model)
  const { pool, synced, getFile, addUpload } = useAssets()
  const files = show ? resolveImages(show.images(d), pool) : resolveFiles(cur.files, pool)
  const photosFor = (m) => (engineOf(m) === STILLS ? splitFiles(files, m.id, secondsOf(kind, d, m), kind).used.length : 0)
  const { used } = splitFiles(files, model?.id, seconds, kind)
  const quote = quoteAt({ ...at, resolution, photos: photosFor(model) })
  const voice = engineOf(model) === STILLS ? (ran && runVoice(ran)) || narratorVoiceId(d, model) : null
  const { balance = null } = useJobs() ?? {}
  const { openRecharge } = useRecharge()

  // Script : celui qui est là sert-il encore à cette demande ? (voir needsScript)
  const brief = model ? briefOf({ kind, data: d, summary: cur.summary, modelId: model.id }) : null
  const opened = useRef({}) // demande de chaque vidéo à son ouverture : { brief, summary }
  if (ready && eps.loaded && brief && !opened.current[cur.id]) opened.current[cur.id] = { brief, summary: cur.summary }
  const kept = useRef({}) // script remis par « Garder la vidéo actuelle », avec sa demande : { script, brief }
  const back = kept.current[cur.id]
  const rewrite = needsScript({ script: cur.script, brief, known, opened: opened.current[cur.id]?.brief, own: Boolean(ran) }) && !(back?.brief === brief && back.script === cur.script)

  // Un seul clip : la demande part telle quelle au modèle vidéo. Un vrai script (d'avant, ou « Images + voix off ») reste à lire ; pas la demande, déjà sur sa carte.
  const direct = !show && engineOf(model) !== STILLS
  const scripted = Boolean(cur.script.trim()) && !isAsked({ kind, script: cur.script, ep: cur, edited: handWritten({ script: cur.script, known }), stills: ran ? isStillsRun(e) : !direct })
  const asIs = direct && (rewrite || !scripted)

  const editing = Boolean(edit)
  // Lancement parti d'ici, de l'envoi des fichiers à la réponse du serveur : { id, sending, scripting }.
  const [going, setGoing] = useState(null)
  const goingNow = useRef(false)
  const mine = going?.id === cur.id ? going : null
  const scripting = eps.writing === cur.id || Boolean(mine?.scripting)
  const seasonal = Boolean(season?.writing) // la saison s'écrit : elle remplacera titres et descriptions
  const view = panelView({ e, busy: scripting || Boolean(mine) || eps.launching === cur.id, editing })
  useEffect(() => { if (isRunning(e)) endEdit(cur.id) }, [e?.status]) // eslint-disable-line react-hooks/exhaustive-deps

  // Podcast et série : descriptions et titres tapés pendant cette visite. Un titre tapé reste ; celui d'une description refaite est repris du nouveau script.
  const typed = useRef({ text: new Map(), title: new Set() })
  // « Améliorer » peut répondre (ou « Annuler » être touché) après le lancement : la demande d'une vidéo lancée ne bouge plus.
  const writable = useRef(null)
  writable.current = ready && view === 'input' && !full && !seasonal ? cur.id : null
  const setRequest = (tale, text) => {
    if (!alive.current || writable.current !== tale) return false
    if (notice) say('')
    const summary = cleanRequest(text, data.limits.episodeSummary)
    typed.current.text.set(tale, summary)
    patch(tale, { summary })
    return true
  }

  // Focus : le bouton cliqué disparaît quand l'écran change ; le corps du panneau le prend s'il s'est perdu (jamais la page).
  const anchor = useRef(null)
  const field = useRef(null)
  const wantField = useRef(false)
  const asked = useRef(ask)
  useEffect(() => {
    if (asked.current !== ask) { asked.current = ask; wantField.current = true }
    const on = document.activeElement
    if (wantField.current && field.current) { wantField.current = false; field.current.focus(); return }
    if (!on || on === document.body) anchor.current?.focus({ preventScroll: true })
  }, [view, cur.id, ask])

  // Fichiers : ajoutés depuis la bibliothèque ; un élément de la bibliothèque Qreativ (gardé pour la visite seulement) est copié.
  const [library, setLibrary] = useState(false)
  const addBtn = useRef(null)
  const room = filesMax(model?.id, seconds, kind) - files.length
  const accept = filesAccept(model?.id, seconds, kind)
  const ownFiles = async (list) => (await Promise.all(list.map(async (a) => {
    if (a.source !== 'yeleen') return a
    const f = await getFile(a)
    return addUpload(new File([f], f.name, { type: f.type, lastModified: 1 })) // même date : ajouté deux fois, il n'est copié qu'une
  }))).filter(Boolean)
  async function addFiles(list) {
    const tale = cur.id
    try {
      const ids = (await ownFiles(list)).map(fileId)
      setData((x) => {
        const now = x.season.find((s) => s.id === tale)?.files ?? []
        return { ...x, season: upsertTale(x.season, tale, { files: [...new Set([...now, ...ids])].slice(0, data.limits.files), ...TOUCHED }) }
      })
    } catch {
      say(`${kit.photos ? 'Cette photo n’a pas pu être ajoutée' : 'Ce fichier n’a pas pu être ajouté'}. Réessaie.`)
    }
  }
  const removeFile = (f) => {
    patch(cur.id, { files: (cur.files ?? []).filter((x) => x !== f.id), ...TOUCHED })
    setTimeout(() => { if (document.activeElement === document.body) addBtn.current?.focus() })
  }
  // Import pas encore copié sur le compte quand il a été joint : son identifiant de compte le remplace (valable sur tous les appareils),
  // tant qu'aucune vidéo n'en est faite (le changer la ferait paraître modifiée ; les images d'une série n'y comptent pas).
  const swap = (show || !e?.run) && files.some((f) => f.asset && fileId(f.asset) !== f.id)
  useEffect(() => {
    if (!swap || goingNow.current) return
    if (show) setData((x) => show.swapImages(x, files.filter((f) => f.asset).map((f) => [f.id, fileId(f.asset)])))
    else patch(cur.id, { files: files.map((f) => (f.asset ? fileId(f.asset) : f.id)) })
  }, [swap, going]) // eslint-disable-line react-hooks/exhaustive-deps

  // « Générer la vidéo » : fichiers envoyés, script écrit s'il le faut, puis génération ; `resume` : seulement ce qui manque après un échec ; `redo` : le rang
  // d'une séquence à refaire, seule, avec les réglages de la vidéo prête.
  async function launch({ cost, resume = false, redo: seq = null }) {
    if (goingNow.current) return
    goingNow.current = true
    const since = prod.conflicts()
    const tale = cur.id
    const n = cur.n
    const write = rewrite && !resume && seq == null
    const tell = (text) => { if (alive.current) say(epNow.current === tale ? text : `${taleName(kind, '', n)}\u00a0: ${text}`) }
    // Une reprise « Images + voix off » garde les photos du lancement ; des clips refaits ont besoin de leurs références.
    const send = resume && voice ? [] : used
    // Autre demande : l'ancien titre, tiré de l'ancien texte, laisse la place à celui du nouveau script.
    const retitle = write && cur.title && cur.summary.trim() && (show ? typed.current.text.get(tale) === cur.summary && !typed.current.title.has(tale) : cur.summary !== opened.current[tale]?.summary || e?.stale)
    setGoing({ id: tale, sending: send.length > 0, scripting: write, redo: seq })
    say('')
    try {
      const sent = send.length ? await sendFiles(send, { getFile, stills: Boolean(voice), ratio: d.format.ratio }) : []
      if (!alive.current) return // page quittée pendant l'envoi : rien n'est lancé
      if (prod.conflicts() !== since) { tell(launchErrorText('changed_elsewhere', { kind })); return }
      setGoing({ id: tale, sending: false, scripting: write, redo: seq })
      if (d !== all && seq == null) setData((x) => adopt(x, d))
      if (!resume && seq == null) patch(tale, { ...(show ? {} : { files: files.map((f) => (f.asset ? fileId(f.asset) : f.id)) }), ...(kit.photos ? { style: d.style } : {}), ...(retitle ? { title: '' } : {}) })
      const unnumbered = (list) => list?.map(({ image: _, ...it }) => it) // l'image compte par son fichier envoyé : son identifiant peut changer
      const spec = { model: launchModelId(model, voice), resolution, expectedCost: cost, since, asked: JSON.stringify([cur.summary, write ? null : cur.script, d.style, d.format, d.recit, ...(show ? [unnumbered(d.cast), unnumbered(d.sets), unnumbered(d.hosts), d.studio] : [])]) }
      const english = show || voice ? undefined : englishPairs([cur.summary]) // la demande part telle quelle (un seul clip) : en anglais au modèle
      const r = write
        ? await eps.writeScript(tale, { model: spec.model, since, asked: spec.asked, launch: { resolution, expectedCost: cost, ...(sent.length ? { files: sent } : {}), ...(english ? { english } : {}) } })
        : await eps.generate(tale, { ...spec, english, files: sent, ...(seq != null ? { redo: seq } : { fresh: !resume && Boolean(e?.run) }) })
      if (!alive.current) return
      if (r.ok) {
        endEdit(tale)
        typed.current.text.delete(tale)
        if (seq == null) opened.current[tale] = { brief, summary: cur.summary }
        if (r.episode?.status === 'failed') tell(settledText(r.episode, n, kind))
        return
      }
      // Lancement refusé : le titre du nouveau script s'il est écrit, sinon celui d'avant (issue inconnue : il arrivera avec le script).
      if (retitle && (r.written || !unknownOutcome(r.error))) setData((x) => ({ ...x, season: applyTitle(x.season, tale, (r.written && r.title) || cur.title) }))
      if (r.error === 'busy_local') return
      if (['price_changed', 'running'].includes(r.error?.body?.error)) eps.refresh()
      tell(launchErrorText(r.error, { kind, scripting: write && !r.written, asked: asIs }))
    } catch (error) {
      tell(error instanceof FileError ? fileErrorText(error) : launchErrorText(error, { kind, asked: asIs }))
    } finally {
      goingNow.current = false
      if (alive.current) setGoing(null)
    }
  }

  const startEdit = () => {
    say('')
    setEdits((x) => ({ ...x, [cur.id]: { title: cur.title, summary: cur.summary, files: cur.files ?? [], script: cur.script, brief: rewrite ? null : brief, format: all.format, recit: all.recit, style: all.style, own: cur.style, picked: eps.picked } }))
    // Le panneau s'ouvre sur les réglages de cette vidéo.
    if (d !== all) setData((x) => adopt(x, d))
    eps.setPicked({ model: model?.id, resolution })
  }
  const keep = () => {
    say('')
    setData((x) => ({ ...adopt(x, edit), ...(kit.styleFamilies ? { style: edit.style } : {}), season: upsertTale(x.season, cur.id, { title: edit.title, summary: edit.summary, ...(show ? {} : { files: edit.files }), ...(kit.photos ? { style: edit.own ?? edit.style } : {}) }, max) }))
    typed.current.text.delete(cur.id)
    eps.setPicked(edit.picked)
    // Script réécrit ou retouché entre-temps : celui de la vidéo revient aussi, sinon elle resterait « à régénérer ».
    if (cur.script !== edit.script) {
      if (edit.brief) kept.current[cur.id] = { script: edit.script, brief: edit.brief }
      eps.setScript(cur.id, edit.script)
    }
    endEdit(cur.id)
  }
  const upNext = show ? nextTale : (all, _, clock) => newTale(all, clock)
  const fresh = upNext(tales, cur, 0, max)
  const another = () => {
    const t = upNext(tales, cur, Date.now(), max)
    if (!t) return
    say('')
    if (kit.photos) setData((x) => nextVersion(x, cur, t.id, { format: d.format, max }))
    wantField.current = true
    onEp(t.id)
  }

  const video = useEpisodeVideo(e, fill(ui.file, { name: data.name(doc.title), n: unitTag(kind, cur.n) }))
  const done = isReady(e)
  const redo = Boolean(e?.run)
  // Vidéo prête dont le script ou la demande a changé depuis : la refaire passe avant le téléchargement.
  const stale = done && Boolean(e.stale)

  /* Pied : une seule action orange. */
  const things = show ? 'images' : kit.photos ? 'photos' : 'fichiers'
  const short = shortfall(balance, quote.cost)
  const shortFoot = (s) => (
    <>
      <p className="pk-fp-short" role="status">{shortText(s.missing)}</p>
      <button type="button" className="pk-cta" aria-haspopup="dialog" onClick={() => openRecharge({ pack: s.pack.id })}><span>Recharger mon solde</span></button>
    </>
  )
  const wait = seasonal ? 'La saison s’écrit\u00a0: attends un instant.' : going || (rewrite && eps.writing) ? tw.waitOther : undefined
  // Fichiers joints pas encore lus sur le compte : lancer maintenant se ferait sans eux.
  const unread = files.some((f) => !f.asset) && synced !== 'ready'
    ? synced === 'failed' ? `Tes ${things} n’ont pas pu être chargé${things === 'fichiers' ? '' : 'e'}s\u00a0: vérifie ta connexion, ou retire-les.` : `Chargement de tes ${things}…` : undefined
  // L'avis, juste au-dessus du bouton : fichiers qui ne serviront pas ; script modifié à la main qui sera remplacé.
  const advice = ready
    ? [!unread ? filesNotice({ kind, files, model, models, view: eps.view, data: d }) : '', rewrite && (direct ? scripted : true) && handWritten({ script: cur.script, known }) ? rewriteText({ script: cur.script, known, asked: asIs }) : ''].filter(Boolean).join(' ')
    : ''
  const adviceLine = advice && <p className="pk-fp-advice" role="status">{advice}</p>
  const makeFoot = (label) => {
    const why = !eps.available ? noApiText(kind)
      : !eps.loaded ? (eps.load === 'failed' ? EPISODES_LOAD_FAILED_TEXT : EPISODES_LOADING_TEXT)
        : full ? tw.fullWhy
          : !quote.ok ? quoteErrorText(quote.error, { kind, quote, limits: eps.view?.limits })
            : wait ?? unread
    if (!why && short) return <>{adviceLine}{shortFoot(short)}</>
    const go = () => {
      // La description, pas le titre (qui ne se voit pas ici) ; un script d'avant ce panneau peut s'en passer.
      if (cur.summary.trim() || !rewrite) return launch({ cost: quote.cost })
      if (view !== 'input') { wantField.current = true; startEdit() }
      say(tw.askFirst)
      field.current?.focus()
      return undefined
    }
    return <>{adviceLine}<PriceButton label={label} price={quote.ok ? quote.cost : null} disabled={Boolean(why)} why={why} onClick={go} /></>
  }
  const downloadCta = <button type="button" className="pk-cta" onClick={video?.download}><span>Télécharger</span><Icon name="download" size={20} /></button>
  const anotherBtn = <button type="button" className="pk-fp-second" disabled={!fresh || seasonal} onClick={another}>{fresh ? tw.another : tw.full}</button>
  let footer
  if (loading) footer = <FootSkeleton />
  else if (!ready) footer = <PriceButton label={tw.make} disabled />
  else if (view === 'running') {
    footer = <button type="button" className="pk-cta pk-cta-run" aria-disabled="true" aria-busy="true"><span>{mine?.sending ? `Envoi de tes ${things}…` : tw.making}</span></button>
  } else if (view === 'failed') {
    // Mêmes réglages et même texte : la relance ne paie que ce qui manque. Sinon la vidéo est refaite.
    const cta = episodeCta({ n: cur.n, kind, limits: eps.view?.limits, episode: e, quote, choice, ratio: d.format.ratio, script: cur.script, balance, voice, loaded: eps.loaded, asked: asIs })
    // `price` seul ne suffit pas : après un échec complet, reprendre coûte autant que refaire, et le serveur refuserait une reprise d'autres réglages.
    const same = d.format.ratio === e.run?.ratio && sameLength(kind, e.run, quote) && model?.id === runModelId(e.run?.model) && resolution === e.run?.resolution
    const resumes = !rewrite && same && Number.isFinite(e.resume?.cost)
    // La relance renvoie les fichiers joints (sauf « Images + voix off », qui les garde) : pas avant de les avoir retrouvés, ni sans dire ce qui manque.
    const hold = wait ?? (voice ? undefined : unread)
    const lacking = resumes && !voice && !unread ? filesNotice({ kind, files, model, models, view: eps.view, data: d }) : ''
    footer = (
      <>
        {lacking && <p className="pk-fp-advice" role="status">{lacking}</p>}
        {!resumes ? makeFoot(tw.remake) : cta.short ? shortFoot(cta.short)
          : <PriceButton label={tw.relaunch} price={cta.price} disabled={cta.disabled || Boolean(hold)} why={cta.why ?? hold} onClick={() => launch({ cost: cta.price, resume: true })} />}
        {anotherBtn}
      </>
    )
  } else if (view === 'ready') {
    footer = stale
      ? <>{makeFoot(tw.remake)}<button type="button" className="pk-fp-second" onClick={video?.download}>{tw.downloadOld}</button></>
      : <>{downloadCta}{anotherBtn}</>
  } else {
    footer = <>{makeFoot(redo ? tw.remake : tw.make)}{editing && <button type="button" className="pk-fp-second" onClick={keep}>{done ? tw.keep : 'Annuler'}</button>}</>
  }

  // Fin ou échec de cette vidéo : la carte le dit déjà.
  const told = Boolean(notice) && ready && (!noticeShown(notice, { kind, n: cur.n, e }) || (view === 'ready' && notice === settledText(e, cur.n, kind)))
  const gear = show?.label ?? ui.settingsTitle
  const settings = ready && view === 'input' && !kit.plain && (
    <button type="button" className="pk-fp-gear" aria-haspopup="dialog" aria-label={gear} title={gear} onClick={() => onOpen?.('settings')}><Icon name="settings" size={20} /></button>
  )
  // Ce qui a été lancé (réglages de la génération) tant que la demande n'est pas rouverte ; sinon les choix du panneau.
  const shown = e?.run?.id && !scripting && !mine ? { model: models.find((m) => m.id === runModelId(e.run.model))?.name, seconds: e.run.seconds, cost: done ? e.cost : null } : { model: model?.name, seconds, cost: quote.cost }
  const requestCard = <Card title="Ta demande" text={requestLine({ text: cur.summary || cur.title, files: show || kit.photos ? 0 : files.length, ...(kit.photos ? { style: data.style(d.style).name, photos: files.length } : {}), ...shown })} icon="pencil" disabled={view === 'running'} onClick={startEdit} />
  const scriptCard = scripted && <Card title="Le script" text={show ? taleName(kind, cur.title, cur.n) : 'Écrit par l’IA, à relire si tu veux'} icon="chevR" aria-haspopup="dialog" onClick={() => onOpen?.('script')} />
  const items = modelRows({ kind, view: eps.view, data: d, models, choice, photosFor }).map((r) => ({
    id: r.id, title: r.name, desc: r.text, logo: modelLogo(models.find((m) => m.id === r.id)), cauris: r.cost, per: r.length, disabled: r.off,
  }))
  const locked = !ready || full || seasonal
  // Podcast et série : « @ » cite un animateur, un personnage ou un décor par son nom (MentionTextarea).
  const cites = ready && show ? citeItems(show.cites(d), files) : []
  const names = cites.map((c) => c.token)
  const asking = {
    ref: field, id: `${id ?? kind}-texte`, rows: 4, value: cur.summary, maxLength: data.limits.episodeSummary, readOnly: full || seasonal || undefined, placeholder: tw.askPlaceholder,
  }
  // Modèle, qualité : le nombre de séquences baisse s'il devenait trop cher avec eux.
  const pick = (picked) => {
    eps.setPicked(picked)
    if (kind === 'podcast') setData((x) => fitSequences({ kind, view: eps.view, data: x, ...panelChoice({ kind, view: eps.view, data: x, models, picked, run: e?.run, defaultModel: episodeDefaultModel(eps.view, kind) }) }))
  }
  // Barre de réglages. Le son (série) : `format.sound: false` quand il est coupé, sans effet sur le prix.
  const fixedSound = soundFixed(model)
  const sound = fixedSound || d.format.sound !== false
  const setSound = () => {
    if (fixedSound) { say(`${model.name} génère toujours le son.`); return }
    setData((x) => { const { sound: _, ...format } = x.format; return { ...x, format: sound ? { ...format, sound: false } : format } })
  }
  const ratios = show?.ratios ?? kit.ratios
  const sets = ready && view === 'input' && model ? [
    { label: 'Qualité', icon: 'display', items: qualityRows(at), value: resolution, onChange: (v) => pick({ model: model.id, resolution: v }) },
    { label: 'Durée', icon: 'clock', items: durationRows(model), value: clipOf(kind, d, model), onChange: (v) => setData((x) => fitSequences({ kind, view: eps.view, data: withDuration(x, v, model), model, resolution })) },
    ...(ratios ? [{ label: show ? 'Cadre' : 'Format', icon: frameIcon(d.format.ratio), items: ratios, value: d.format.ratio, onChange: (v) => setData((x) => ({ ...x, format: { ...x.format, ratio: v } })) }] : []),
    ...(show?.sound ? [{ label: 'Son', icon: sound ? 'sound' : 'mute', text: sound ? 'Son' : 'Muet', on: sound, fixed: fixedSound, onToggle: setSound }] : []),
    ...(kind === 'podcast' ? [{ label: 'Séquences', icon: 'stack', wide: true, items: sequenceChoices({ ...at, resolution }), value: sequencesOf(kind, d), onChange: (v) => setData((x) => ({ ...x, format: { ...x.format, sequences: v } })) }] : []),
    ...(kit.recits ? [{ label: kit.recitTitle, icon: 'book', items: kit.recits, value: d.recit, onChange: (v) => setData((x) => data.recit(x, v)) }] : []),
  ] : []
  // Animation : le style se choisit dans le panneau, avant la description ; « Tout voir » ouvre les familles. Faceless : dans « Style et voix ».
  const setStyle = (v) => setData((x) => ({ ...x, style: v, ...(kit.photos ? { season: upsertTale(x.season, cur.id, { style: v, ...TOUCHED }, max) } : {}) }))
  // Podcast prêt en plusieurs séquences : en refaire une, elle seule.
  const sequences = kind === 'podcast' && view === 'ready' ? sequenceRows(e) : []
  const redoSequence = (row) => {
    const missing = shortfall(balance, row.cost)
    if (missing) { say(shortText(missing.missing)); openRecharge({ pack: missing.pack.id }); return }
    launch({ cost: row.cost, redo: row.index })
  }
  const stage = data.stage ? data.stage(d) : data.style(d.style).stage
  return (
    <ProjectPanel id={id} tabIndex={tabIndex} className={`pk-narrated pk-${kind} pk-fp${compact ? ' pk-compact' : ''}${arrive ? ' pk-arrive' : ''}${className ? ` ${className}` : ''}`} title={kit.panelTitle} label={kit.title} icon={kit.icon}
      onBack={onBack} backLabel={backLabel} backName={backName} compactHead={compact} status={told ? '' : notice} footer={footer}
      aside={<><SaveState load={load} save={prod.save} error={prod.error} outcome={prod.outcome} loadFailed={ui.loadFailed} />{!compact && settings}</>}>
      <span ref={anchor} tabIndex={-1} className="pk-fp-anchor" />
      {load === 'failed' && (
        <Section title={ui.failedTitle}>
          <p className="pk-box muted">{ui.failedText}</p>
          <DashedButton onClick={prod.retry}>Réessayer</DashedButton>
        </Section>
      )}
      {loading && <PanelSkeleton kind={kind} />}

      {ready && view === 'input' && model && (
        <>
          <div className="pk-fp-model">
            <div className="pk-fp-modelh"><b>Modèle</b>{compact && settings}</div>
            <Menu items={items} value={model.id} onChange={(v) => pick({ model: v, resolution: null })} menuWidth={330} className="ep-msel" listClass="pk-fp-list"
              label={`Modèle\u00a0: ${[model.name, quote.ok ? caurisWord(quote.cost) : null].filter(Boolean).join(', ')}`}>
              <ModelLogo logo={modelLogo(model)} size={20} /><span className="ep-ell">{model.name}</span>{quote.ok && <span className="pk-fp-price"><Amount n={quote.cost} size={16} /></span>}
            </Menu>
            <SettingsBar sets={sets} disabled={locked} />
          </div>
          {(kit.styleFamilies || kit.plain) && (
            <StylePicker className="pk-fp-style" title={ui.styleTitle} options={kit.styles} value={d.style} onChange={setStyle} disabled={locked}
              action={kit.styleFamilies && <button type="button" className="pk-fp-add" aria-haspopup="dialog" aria-label={`Tout voir\u00a0: les ${kit.styles.length} styles`} disabled={locked} onClick={() => onOpen?.('styles')}>Tout voir</button>} />
          )}
          <div className="pk-fp-ask">
            <label htmlFor={`${id ?? kind}-texte`}>{tw.ask}</label>
            <div className="pk-fp-box">
              {show
                ? <MentionTextarea {...asking} onChange={(text) => setRequest(cur.id, text)} items={cites} pattern={citePattern(names)} isRef={(t) => names.includes(t)} emptyHint={show.citeHint} />
                : <textarea {...asking} onChange={(ev) => setRequest(cur.id, ev.target.value)} />}
              {!full && !seasonal && <div className="pk-fp-boxf"><EnhanceButton key={cur.id} kind="brief" {...(show ? { show: kind, seconds, cites: names } : voice ? { minutes: d.format.minutes } : { seconds, ...(kit.photos ? { format: kind } : {}) })} text="Améliorer" tu value={cur.summary} onChange={(text) => setRequest(cur.id, text)} /></div>}
            </div>
          </div>
          {show ? <show.Blocks d={all} setData={setData} onOpen={onOpen} locked={!ready} files={files} used={used} ownFiles={ownFiles} say={say} /> : kit.photos ? <Photos words={kit.photos} files={files} used={used} onRemove={removeFile} onAdd={() => setLibrary(true)} canAdd={Boolean(accept) && room > 0 && !full} addRef={addBtn} /> : files.length ? <Files files={files} used={used} onRemove={removeFile} onAdd={() => setLibrary(true)} canAdd={Boolean(accept) && room > 0} addRef={addBtn} /> : (
            <button ref={addBtn} type="button" className="pk-fp-drop" aria-haspopup="dialog" disabled={!accept || full} onClick={() => setLibrary(true)}>
              <Icon name="plus" size={20} />
              <span className="pk-tx"><b>Ajouter tes fichiers</b><small>{filesHint(model, seconds)}</small></span>
            </button>
          )}
          {!rewrite && scriptCard}
        </>
      )}

      {ready && view === 'running' && (
        <>
          <div className="pk-fp-state">
            <div className="pk-fp-head"><div role="status"><b>{tw.preparing}</b><p>{mine?.sending ? `Tes ${things} partent\u00a0: garde la page ouverte.` : 'Tu peux quitter la page.'}</p></div>{phone && percent && <span className="pk-fp-pct">{percent}</span>}</div>
            <Tasks rows={taskRows({ e, scripting: scripting || Boolean(mine?.sending), stills: engineOf(model) === STILLS, asked: asIs, sequences: sequencesOf(kind, d), redo: mine?.redo, percent: (p) => partPercent(e, p, now) })} />
          </div>
          {requestCard}
        </>
      )}

      {ready && view === 'ready' && (
        <>
          <div className="pk-fp-state ok">
            {phone && video && (
              <PlayerFrame aspect={videoRatio(e, d.format.ratio)} width={videoRatio(e, d.format.ratio) === '9:16' ? 200 : undefined} background={stage} ready video={e.video.url}
                noun={kit.player.noun} label={fill(ui.playerLabel, { name: data.name(doc.title), n: unitTag(kind, cur.n) })} />
            )}
            <div className="pk-fp-okrow">
              <div role="status"><b>{tw.readyTitle}</b><p>{[runDuration(e.run?.seconds, kind), `format ${videoRatio(e, d.format.ratio)}`].filter(Boolean).join(', ')}</p></div>
              {video && <button type="button" className="pk-fp-share" onClick={video.share}><Icon name="share" size={17} />Partager</button>}
            </div>
            {replacedText(e) && <p>{replacedText(e)}</p>}
            {stale && <p>{tw.staleTitle}</p>}
            {redoFailedText(e) && <p>{redoFailedText(e)}</p>}
          </div>
          {sequences.length > 0 && <Sequences key={`${cur.id}-${e.video.url}`} rows={sequences} url={e.video.url} background={stage} disabled={Boolean(wait ?? unread)} onRedo={redoSequence} />}
          {requestCard}
          {scriptCard}
        </>
      )}

      {ready && view === 'failed' && (
        <>
          <div className="pk-card pk-card-fail" role="alert">
            <Icon name="alert" size={22} />
            <p><b>{failureHead(e)}</b>{keptText(e) && <span>{keptText(e)}</span>}{e.refunded > 0 && <span>{`${caurisWord(e.refunded)} remboursé${e.refunded >= 2 ? 's' : ''} sur ton solde.`}</span>}</p>
          </div>
          {requestCard}
          {scriptCard}
        </>
      )}

      {ready && (
        <>
          <ScriptSheet open={open === 'script'} onClose={() => onOpen?.('')} kind={kind} eps={eps} ep={cur.id} script={cur.script} locked={seasonal}
            {...(show ? { title: all.season.find((x) => x.id === cur.id)?.title ?? '', titleMax: data.limits.episodeTitle, onTitle: (title) => { typed.current.title.add(cur.id); patch(cur.id, { title }) } } : {})} />
          {show ? <show.Sheets prod={prod} d={all} setData={setData} open={open} onOpen={onOpen} season={season} eps={eps} say={say} /> : (
            <>
              {!kit.plain && <NarratedSettings open={open === 'settings'} onClose={() => onOpen?.('')} kit={kit} data={data} prod={prod} engine={engineOf(model)}>
                {!kit.styleFamilies && <StylePicker title={ui.styleTitle} options={kit.styles} value={d.style} onChange={setStyle} />}
              </NarratedSettings>}
              {kit.styleFamilies && <StyleSheet open={open === 'styles'} onClose={() => onOpen?.('')} title={ui.styleTitle} families={kit.styleFamilies} options={kit.styles} value={d.style} onChange={setStyle} />}
              <AssetModal open={library} onClose={() => setLibrary(false)} onAdd={addFiles} accept={accept} max={Math.max(0, room)} taken={files.filter((f) => f.asset).map((f) => f.asset.id)} />
            </>
          )}
        </>
      )}
    </ProjectPanel>
  )
}
