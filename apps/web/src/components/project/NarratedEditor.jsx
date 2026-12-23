import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { minutesLabel, shortTitle } from '../../lib/facelessData.js'
import useMedia from '../../lib/useMedia.js'
import useEdgeFade from '../../lib/useEdgeFade.js'
import Icon from '../../lib/icons.jsx'
import { PHONE_MAX } from '../../lib/accountMenu.js'
import { radioKeys } from '../../lib/radioKeys.js'
import { ApiError } from '../../lib/api.js'
import { proposeIdea } from '../../lib/productions.js'
import { confirmable } from '../../lib/seasonWriter.js'
import {
  EPISODES_LOAD_FAILED_TEXT, SCRIPT_LOADING_TEXT, SCRIPT_LOAD_FAILED_TEXT, caurisWord, chaptersWithin, durationChoices, engineOf, episodeWords, failureHead,
  ideaErrorText, isReady, isRunning, isStillsRun, noApiText, progressHead, progressText, resolutionLabel, runDuration, scriptErrorText, scriptMax, scriptStateText,
  stageMeta, videoRatio,
} from '../../lib/episodeRun.js'
import { NO_EPISODES } from '../../lib/useEpisodes.js'
import {
  IDEA_MAX, canHoldTale, cleanIdea, cleanTitle, counterText, currentTale, failedPart, hasIdea, hasOtherTale, hasVideo, ideaProposedText, isFullDraft, keptText, newTale, nextTale,
  noticeShown, readyLabel, stageTales, startedTales, statusPill, taleList, taleName, taleSteps, taleWords, tileTale, upsertTale,
} from '../../lib/tales.js'
import { Amount } from '../Cauri.jsx'
import ModelLogo from '../ModelLogo.jsx'
import SaveState from './SaveState.jsx'
import ProjectPanel, { ToolIcon } from './ProjectPanel.jsx'
import Section from './Section.jsx'
import DashedButton from './DashedButton.jsx'
import PriceButton from './PriceButton.jsx'
import PlayerFrame from './PlayerFrame.jsx'
import Segmented from './Segmented.jsx'
import EpisodeGrid from './EpisodeGrid.jsx'
import ChapterList from './ChapterList.jsx'
import TaleSheet, { TalePicker } from './TaleSheet.jsx'
import NarratedSettings from './NarratedSettings.jsx'
import { EpisodeSettings, modelLogo, useEpisodeStep, useEpisodeVideo, useScriptWriter } from './EpisodeStep.jsx'
import '../../styles/chrome.css' // .sr-only, .amt
import '../../styles/menu.css' // .ml (ModelLogo)
import '../../styles/project-kit.css'

/*
 * Éditeur partagé des formats racontés en voix off sur des images (`isNarrated` : la vidéo faceless, FacelessEditor.jsx, et le conte
 * animé, ConteEditor.jsx), « Départ express » : un conte (une vidéo) à la fois, sur trois onglets, au téléphone comme au bureau.
 * - Idée : de quoi parle le conte (220 caractères, enregistrés dans la saison de la production : lib/tales.js), le style, le modèle,
 *   la résolution et la durée ; l'IA peut proposer une idée (gratuit) ; puis « Écrire le script avec l'IA » ou « moi-même ».
 * - Script : le conte ouvert, le rappel de ses réglages et de son idée, son script, et l'action de génération à son prix réel.
 * - Résultat : l'état de la vidéo (rien encore, en cours, prête, en échec, périmée) et la suite (« Épisode suivant »).
 * À droite des onglets, « Réglages » ouvre ce qui vaut pour toute la série (NarratedSettings.jsx) ; la ligne « Épisode » ouvre la liste
 * des contes commencés (TaleSheet.jsx). Les règles et les textes du parcours sont dans lib/tales.js et lib/episodeRun.js.
 * Ce qui change d'un format à l'autre vient de trois props :
 * - `kind` : 'faceless' ou 'conte', transmis tel quel au moteur des épisodes (EpisodeStep.jsx) et aux textes du parcours
 *   (lib/episodeRun.js `episodeWords`, lib/tales.js `taleWords` : « la vidéo », « l’épisode ») ;
 * - `kit` : le kit d'exemple (examples.js, FACELESS ou CONTE) : onglets, styles, musiques, et ses libellés `ui` ;
 * - `data` : les briques d'affichage du format (lib/facelessData.js, lib/conteData.js), sous des noms communs : `format`, `limits`,
 *   `name` (nom affiché), `style`, `chapters`, `voice` (voix ElevenLabs du narrateur), `tile` (sa tuile).
 * Les modèles proposés, en « Images + voix off » par défaut (images fixes Nano Banana 2 et voix ElevenLabs du narrateur,
 * `narrator.voiceId`, assemblées), ou en clips d'un modèle vidéo à son natif, payés en cauris : voir EpisodeStep.jsx.
 *
 * Téléphone et tablette (900 px au plus, comme Cinéma) : le retour, l'icône et le titre passent sur la ligne de « Créer / Créations »
 * (voir `onHead`), les onglets sont soulignés ; le modèle est une ligne avec son prix, sa liste une feuille qui monte du bas
 * (EpisodeSettings `sheet`) ; la vidéo prête se lit dans le panneau (la scène n'est pas à l'écran). Au bureau, les mêmes onglets dans
 * la pilule, la liste des modèles sur place, et les feuilles en cartes centrées.
 */
const PHONE = `(max-width:${PHONE_MAX}px)`

// Libellé `t` du kit, ses `{clé}` remplacées par `vars` (« {name} · Vidéo {n}.mp4 »).
const fill = (t, vars) => t.replace(/\{(\w+)\}/g, (m, k) => (Object.hasOwn(vars, k) ? String(vars[k]) : m))

/**
 * Champ de texte d'un onglet raconté (l'idée, le script) : l'intitulé en clair à gauche, le compteur « 64 / 220 » à droite, le champ
 * dessous. `oneLine` : Entrée n'ajoute pas de retour à la ligne (l'idée tient sur une ligne dans les données). Les autres attributs
 * passent au champ.
 */
function TextField({ label, value, max, rows, oneLine = false, onChange, ...rest }) {
  const id = useId()
  return (
    <div className="pk-field pk-nfield">
      <div className="pk-field-head">
        <label htmlFor={id}>{label}</label>
        <span className="pk-nfield-count" aria-hidden="true">{counterText(value.length, max)}</span>
      </div>
      <textarea id={id} className="pk-input" rows={rows} value={value} maxLength={max}
        onKeyDown={oneLine ? (e) => { if (e.key === 'Enter') e.preventDefault() } : undefined}
        onChange={(e) => onChange?.(e.target.value)} {...rest} />
    </div>
  )
}

/**
 * Style visuel : des vignettes sur leur dégradé, nom dessous, en choix unique (radiogroup : ← → changent le choix). La rangée défile
 * de côté, au téléphone comme au bureau (le panneau y a la même largeur), et le bord où il en reste s'estompe. Le style choisi est
 * bordé, teinté et coché ; il est amené au milieu de la rangée, ce qui découvre ses voisins : à la souris, sans molette de côté, un
 * clic sur la vignette à demi visible suffit pour atteindre les suivantes. `children` : sous la rangée, dans la même section (le
 * récit d'une animation).
 */
export function StylePicker({ title, options, value, onChange, children }) {
  const [row, onScroll] = useEdgeFade([options.length])
  const current = options.some((o) => o.id === value) ? value : options[0]?.id
  // À l'ouverture et à chaque choix : le style choisi au milieu de la rangée (sans faire défiler la page).
  useEffect(() => {
    const el = row.current
    const on = el?.querySelector('[aria-checked="true"]')
    if (on && el.scrollWidth > el.clientWidth) el.scrollLeft = Math.max(0, on.offsetLeft - el.offsetLeft - (el.clientWidth - on.offsetWidth) / 2)
    onScroll()
  }, [current]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Section title={title} className="pk-stylesec">
      <div ref={row} className="pk-styles" role="radiogroup" aria-label={title} onScroll={onScroll}
        onKeyDown={(e) => radioKeys(e, options.map((o) => o.id), current, onChange)}>
        {options.map((o) => {
          const on = o.id === current
          return (
            <button key={o.id} data-id={o.id} type="button" role="radio" className="pk-style" aria-checked={on} tabIndex={on ? 0 : -1}
              title={o.desc ? `${o.name}\u00a0: ${o.desc}` : o.name} onClick={() => onChange?.(o.id)}>
              <span className="pk-style-tile" style={{ background: o.swatch }} aria-hidden="true">
                {on && <span className="pk-style-on"><Icon name="check" size={13} /></span>}
              </span>
              <span className="pk-style-n">{o.name}</span>
            </button>
          )
        })}
      </div>
      {children}
    </Section>
  )
}

/** Encart en pointillé d'un onglet qui n'a encore rien à montrer : une icône, un titre, une ligne facultative. */
function Placeholder({ icon, title, text }) {
  return (
    <div className="pk-hole">
      <Icon name={icon} size={26} />
      <b>{title}</b>
      {text && <span>{text}</span>}
    </div>
  )
}

/**
 * Lignes d'action du Résultat, dans une seule liste bordée : l'intitulé (et une sous-ligne d'une ligne), un prix facultatif, un chevron.
 * `rows` : [{ id, label, sub?, price?, onClick, disabled? }] ; les lignes absentes (null) sont ignorées.
 */
function LinkRows({ rows }) {
  const shown = rows.filter(Boolean)
  if (!shown.length) return null
  return (
    <ul className="pk-lrows">
      {shown.map((r) => (
        <li key={r.id}>
          <button type="button" className="pk-linkrow" onClick={r.onClick} disabled={r.disabled}>
            <span className="pk-tx"><b>{r.label}</b>{r.sub && <small>{r.sub}</small>}</span>
            {r.price != null && <span className="pk-linkrow-price"><Amount n={r.price} size={14} /></span>}
            <Icon name="chevR" size={16} />
          </button>
        </li>
      ))}
    </ul>
  )
}

/**
 * Pied « Aller à l'idée », « Aller au script » : une pilule à droite, pour un onglet qui attend un onglet d'avant. La flèche dit le
 * sens : à gauche pour l'onglet Idée (deux onglets plus tôt ou la porte d'à côté), `forward` : à droite du libellé (« Aller au script »,
 * la suite du parcours vue depuis le Résultat, comme sur la maquette).
 */
function BackFoot({ label, onClick, forward = false }) {
  return (
    <div className="pk-nav">
      <button type="button" className="pk-nav-next" onClick={onClick}>
        {!forward && <Icon name="arrowL" size={16} />}
        <span>{label}</span>
        {forward && <Icon name="arrowR" size={16} />}
      </button>
    </div>
  )
}

/**
 * Panneau à trois onglets (Idée, Script, Résultat) d'un format raconté. Mêmes props que PodcastEditorPanel : `prod` (objet de
 * useProduction), `step`/`onStep` ('idea' | 'script' | 'edit'), `ep`/`onEp` (id du conte ouvert, partagé avec la scène ; null tant
 * qu'il n'est pas choisi : le panneau attend), `notice`/`say` (message au-dessus de l'action), `open`/`onOpen` (feuille ou liste
 * ouverte : 'model', 'tales', 'settings' ou ''), `episodes` (lib/useEpisodes.js, partagé avec la scène), `id`, `tabIndex`,
 * `className` (au panneau), `backName` (nom accessible du retour, voir ProjectPanel) ; plus `kind`, `kit` et `data` (voir plus haut).
 * `onHead({ title, icon, onBack })` puis `onHead(null)` au départ (Cinema.jsx) : de quoi montrer le retour, l'icône et le titre du
 * panneau sur la ligne de « Créer / Créations » sur téléphone ; le panneau n'affiche alors plus son propre en-tête.
 * Le conte ouvert est une entrée de la saison, ou un brouillon de la page tant que rien n'y est tapé : la première frappe dans
 * l'idée l'ajoute à la saison (enregistrement ordinaire de la production). Les prix affichés sont ceux du serveur.
 */
export function NarratedEditorPanel({ kind, kit, data, prod, episodes = NO_EPISODES, step, onStep, ep, onEp, notice, say, open = '', onOpen, onBack, onHead, backLabel = 'Vidéo', backName, id, tabIndex, className }) {
  const { doc, update, load } = prod
  const d = doc.data
  const ui = kit.ui
  const w = episodeWords(kind)
  const tw = taleWords(kind)
  const setData = (fn) => update((x) => ({ ...x, data: fn(x.data) }))
  const setFormat = (k, v) => setData((x) => ({ ...x, format: { ...x.format, [k]: v } }))
  const ready = load === 'ready' && ep != null
  const stepNow = useRef(step)
  stepNow.current = step
  const epNow = useRef(ep)
  epNow.current = ep
  const sheetNow = useRef(false) // une feuille ouverte (contes, réglages, modèles sur téléphone) ; la liste des modèles sur ordinateur n'en est pas une
  const refocus = useRef(false)
  // Téléphone et tablette : en-tête sur la ligne de « Créer / Créations » (donné à la page avant le premier affichage, pour qu'aucune
  // image ne montre l'écran sans titre), feuille des modèles, lecteur dans le panneau.
  const phone = useMedia(PHONE)
  sheetNow.current = Boolean(open) && (open !== 'model' || phone)
  // Message donné sous une feuille modale (le pied, avec sa zone « status », est alors inerte) : redit à sa fermeture, quelle qu'elle soit.
  const unheard = useRef('')
  const noticeNow = useRef(notice)
  if (notice !== noticeNow.current) {
    noticeNow.current = notice
    unheard.current = sheetNow.current && notice ? notice : ''
  }
  useEffect(() => {
    const t = unheard.current
    if (sheetNow.current || !t) return
    unheard.current = ''
    if (t !== noticeNow.current) return
    say('')
    setTimeout(() => { if (!noticeNow.current) say(t) }, 100) // vidé puis remis : la zone change, le lecteur d'écran l'annonce
  }, [open, phone]) // eslint-disable-line react-hooks/exhaustive-deps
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
  // Changement d'onglet depuis le corps ou le pied (`go`) : le bouton cliqué disparaît avec son onglet ; le corps du panneau, remis
  // en haut, prend alors le focus s'il s'est perdu. `anchor` : un repère caché dans le corps, pour le retrouver.
  const anchor = useRef(null)
  const settle = () => {
    if (!refocus.current) return
    refocus.current = false
    const body = anchor.current?.closest('.pk-body')
    if (!body) return
    body.scrollTop = 0
    const at = document.activeElement
    if (!at || at === document.body) body.focus({ preventScroll: true })
    // Téléphone : c'est la page qui défile ; les onglets reviennent à l'écran s'ils étaient passés au-dessus.
    if (body.closest('.pk-panel').getBoundingClientRect().top < 0) window.scrollTo(0, 0)
  }
  const go = (key) => {
    refocus.current = true
    if (key === stepNow.current) settle()
    else onStep(key)
  }
  useEffect(settle, [step, ep]) // eslint-disable-line react-hooks/exhaustive-deps

  // Les contes de la saison et celui qui est ouvert (un brouillon tant que son id n'y est pas).
  const tales = taleList(d.season, episodes.byId, episodes.scripts)
  const cur = currentTale(tales, ep)
  const n = cur.n
  const idea = cur.summary
  const ideaOk = hasIdea(cur)
  const next = nextTale(tales, cur.id, 0) // seul son rang sert à l'affichage ; l'identifiant d'un brouillon se tire au clic
  const fresh = newTale(tales, 0)
  const curNow = useRef(cur)
  curNow.current = cur
  const openTale = (t) => { if (!t) return; onEp(t.id); onOpen?.('') }
  const toNext = () => { const t = nextTale(tales, cur.id, Date.now()); if (t) { openTale(t); go('idea') } }
  const toNew = () => { const t = newTale(tales, Date.now()); if (t) { sheetPick.current = true; openTale(t); go('idea') } }
  // Feuille des contes fermée par un choix (« Nouveau conte », une ligne) : l'onglet a pu changer et le sélecteur qui l'avait ouverte
  // disparaître. Le focus va au champ de l'idée d'un conte neuf ou sans idée, sinon au sélecteur de l'onglet ouvert (jamais à la page).
  const sheetPick = useRef(false)
  const pickFocus = () => {
    const body = anchor.current?.closest('.pk-body')
    if (!body) return null
    const field = stepNow.current === 'idea' ? body.querySelector('.pk-nfield textarea:not(:disabled,[aria-disabled="true"])') : null
    if (field && !hasIdea(curNow.current)) return field
    return body.querySelector('.pk-tale') ?? field ?? body
  }
  const sheetClosed = () => {
    onOpen?.('')
    if (!sheetPick.current) return
    sheetPick.current = false
    pickFocus()?.focus({ preventScroll: true })
  }

  // Génération du conte ouvert (réglages, devis, script, action) et sa vidéo prête. Un lancement accepté ouvre le Résultat.
  const gen = useEpisodeStep({ eps: episodes, kind, data: d, ep: cur.id, n, say, step, onLaunched: () => { if (epNow.current === cur.id) go('edit') } })
  const e = gen.e
  const video = useEpisodeVideo(e, fill(ui.file, { name: data.name(doc.title), n }))
  const script = gen.script
  const hasScript = Boolean(script.trim())
  const untouched = !ideaOk && !hasScript && !e?.run // ni idée, ni script, ni génération : tout part de l'onglet Idée
  // « Écrire le script avec l'IA » : depuis l'onglet Idée, le script écrit ouvre l'onglet Script (si l'on y est encore, sur ce conte,
  // sans feuille ouverte : changer d'onglet fermerait les Réglages en pleine saisie ; l'annonce dit quand même que le script est prêt).
  const writer = useScriptWriter({
    eps: episodes, kind, ep: cur.id, model: gen.choice.model?.id, script, say, step,
    onWritten: () => { if (stepNow.current === 'idea' && epNow.current === cur.id && !sheetNow.current) go('script') },
  })
  const s = episodes.scripts[cur.id]
  const scriptState = s?.state ?? (script ? 'saved' : null)
  const running = isRunning(e)

  // Brouillon dans une saison pleine (saison remplacée ailleurs) : ni idée, ni proposition, ni script ; une raison au pied.
  const full = isFullDraft(tales, cur)
  // L'idée : la première frappe ajoute le conte à la saison ; les retours à la ligne deviennent des espaces.
  const setIdea = (v) => { if (!full) setData((x) => ({ ...x, season: upsertTale(x.season, cur.id, { summary: cleanIdea(v) }) })) }
  // « Proposer une idée avec l'IA » (gratuit) : elle remplace l'idée du champ et pose le titre du conte. Une idée tapée à la main
  // (autre que la dernière proposition) n'est remplacée qu'au second clic. Jamais en même temps que l'écriture du script du même
  // conte (l'idée changerait sous le script) : chacune éteint l'autre. Ni pendant une génération payante de ce conte : la proposition
  // en cours éteint « Générer » et « Régénérer » (sinon l'idée et le titre changeraient sous la vidéo, aussitôt « à régénérer »). Le
  // résultat va au conte demandé, même si un autre est ouvert.
  const proposals = useRef({})
  const [proposing, setProposingRaw] = useState(null) // conte dont l'idée est demandée à l'IA
  const askNow = useRef(null)
  const setProposing = (t) => { askNow.current = t; setProposingRaw(t) }
  const asking = proposing === cur.id
  const writingHere = episodes.writing === cur.id
  const [confirming, setConfirming] = useState(false)
  const armed = useRef(0)
  // Le second clic attendu ne vaut plus après un changement d'onglet, de conte ou d'idée, ni pendant l'écriture du script de ce conte.
  useEffect(() => { setConfirming(false) }, [step, ep, idea, writingHere])
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const docNow = useRef(d)
  docNow.current = d
  async function propose() {
    const tale = cur.id
    if (askNow.current || episodes.writing === tale || full) return
    if (!episodes.available) { say(noApiText(kind)); return } // sans API : la même raison que l'action du pied, rien n'est demandé
    if (idea.trim() && proposals.current[tale] !== idea) {
      if (!confirming) { armed.current = Date.now(); setConfirming(true); say(tw.proposeConfirmText); return }
      if (!confirmable(armed.current, Date.now())) return
    }
    setConfirming(false)
    setProposing(tale)
    say('')
    // Annonces seulement sur le conte demandé : ouvert ailleurs entre-temps, l'idée arrive sans bruit dans son conte.
    const tell = (text) => { if (alive.current && epNow.current === tale) say(text) }
    try {
      // Le conte entre dans la saison (vide s'il le faut) : la production existe alors côté serveur avant la demande.
      setData((x) => ({ ...x, season: upsertTale(x.season, tale, {}) }))
      const pid = await prod.sync()
      if (!pid) throw new ApiError(0, { error: 'not_saved' })
      const r = await proposeIdea(pid)
      const summary = cleanIdea(r?.idea?.summary).trim()
      if (!summary) throw new ApiError(502, { error: 'provider' })
      if (!alive.current) return
      // Saison remplie ailleurs pendant la demande : l'idée n'aurait nulle part où aller, rien n'est annoncé comme enregistré.
      if (!canHoldTale(docNow.current.season, tale)) { tell(tw.fullWhy); return }
      const title = cleanTitle(r.idea.title)
      proposals.current[tale] = summary
      setData((x) => ({ ...x, season: upsertTale(x.season, tale, title ? { summary, title } : { summary }) }))
      tell(ideaProposedText(r.remaining))
    } catch (error) {
      tell(ideaErrorText(error))
    } finally {
      if (alive.current) setProposing(null)
    }
  }

  // Ligne « Modèle et réglages » de l'onglet Script : le modèle choisi, « Standard · 1K · 5 min », son prix ; elle mène à l'onglet Idée.
  const m = gen.choice.model
  const engine = gen.engine
  const price = m && m.available !== false && Number.isFinite(gen.quote?.cost) && gen.quote.error !== 'duration_not_allowed' ? gen.quote.cost : null
  const duration = durationChoices(kind, engine).find((x) => x.id === d.format.minutes)?.label ?? minutesLabel(d.format.minutes)
  const settingsLine = m ? [resolutionLabel(m, gen.choice.resolution), gen.choice.resolution, duration].filter(Boolean).join(' · ') : ''

  // Pied de l'onglet : une seule action tangerine (ou une pilule vers l'onglet d'avant), jamais deux.
  const cta = gen.cta
  const loadWhy = writer.loadFailed ? EPISODES_LOAD_FAILED_TEXT : undefined
  // L'écriture du script attend la fin d'une proposition d'idée pour ce conte (éteinte sans perdre le focus, clic ignoré). Elle
  // désarme la proposition d'idée : la ligne ne garde pas « Confirmer : remplacer mon idée » pendant l'écriture.
  const write = () => { if (askNow.current !== cur.id) { setConfirming(false); writer.write() } }
  // Raison écrite au-dessus de l'action (« 20 épisodes au plus. ») : le champ de l'idée et la proposition, éteints, la citent.
  const whyId = useId()
  const writeCta = {
    label: writer.writing ? tw.writing : writer.confirming ? tw.rewriteConfirm : tw.writeAi, note: tw.free, onClick: write, busy: writer.writing, held: asking,
    disabled: !ideaOk || !episodes.available || writer.loading || Boolean(episodes.writing && !writer.writing),
    why: full ? tw.fullWhy : !ideaOk ? tw.ideaWhy : !episodes.available ? noApiText(kind) : loadWhy, whyId,
  }
  const busyFoot = (
    <button type="button" className="pk-cta pk-cta-run" aria-disabled="true" aria-busy="true"><span>{cta.label}</span><span className="pk-spin" aria-hidden="true" /></button>
  )
  let footer
  if (!ready) footer = <PriceButton label={tw.writeAi} note={tw.free} disabled />
  else if (step === 'idea') {
    footer = (
      <>
        <PriceButton {...writeCta} />
        <button type="button" className="pk-flink" disabled={!ideaOk} onClick={() => go('script')}>{tw.writeSelf}</button>
      </>
    )
  } else if (running) footer = busyFoot
  // Réécriture en cours, onglet Script : la même action occupée que sur l'onglet Idée (une seule ligne, pas de raison en plus).
  else if (writer.writing && step === 'script') footer = <PriceButton {...writeCta} />
  else if (untouched) footer = <BackFoot label={tw.toIdea} onClick={() => go('idea')} />
  else if (!hasScript && step === 'script') footer = <PriceButton {...writeCta} />
  else if (!hasScript && !e?.run) footer = <BackFoot forward label={tw.toScript} onClick={() => go('script')} />
  else if (step === 'edit' && e && isReady(e) && !e.stale) {
    footer = (
      <button type="button" className="pk-cta" disabled={!next} onClick={toNext}>
        <span>{tw.next}</span>
        <small className="pk-cta-note pk-cta-to">{next ? <>{tw.nextTarget(next.n)}<Icon name="arrowR" size={16} /></> : tw.full}</small>
      </button>
    )
  } else footer = <PriceButton {...cta} held={asking} />

  // Le sélecteur ne redit pas « Vidéo 1 » à qui n'en fait qu'une : il paraît dès qu'une autre est commencée. Seule, une vidéo au script
  // écrit mène à la suivante par une ligne sous le script (dessous : le champ ne bouge pas pendant la frappe).
  const others = hasOtherTale(tales, cur)
  const picker = others && <TalePicker kind={kind} tale={cur} tales={tales} onOpen={() => onOpen?.('tales')} />
  // Lancement ou échec de ce conte déjà dits par la carte du Résultat : l'annonce ne les redit pas au-dessus du pied.
  const shownNotice = notice && ready && !noticeShown(notice, { kind, step, n, e }) ? '' : notice
  // « Régénérer cet épisode » (vidéo prête) : la même action que le pied des autres états, confirmée d'un second clic.
  const regenRow = {
    id: 'regen', label: cta.confirm && cta.label.startsWith('Confirmer') ? cta.label : tw.regen, sub: cta.disabled ? cta.why : undefined,
    price: cta.price, onClick: cta.onClick, disabled: cta.disabled || cta.busy || asking,
  }
  const editRow = (sub) => ({ id: 'script', label: tw.editScript, sub: sub || undefined, onClick: () => go('script') })
  const nextRow = (wait) => next && { id: 'next', label: tw.prepare(next.n), sub: tw.prepareSub(wait), onClick: toNext }
  const tall = videoRatio(e, d.format.ratio) === '9:16'
  const player = phone && video && (
    <PlayerFrame aspect={videoRatio(e, d.format.ratio)} width={tall ? 200 : undefined} background={data.style(d.style).stage} ready video={e.video.url}
      noun={kit.player.noun} label={fill(ui.playerLabel, { name: data.name(doc.title), n })}
      pill={[`${w.Cap} ${n}`, runDuration(e.run?.seconds, kind)].filter(Boolean).join(' · ')} />
  )
  const shareRow = video && (
    <div className="pk-acts2">
      <button type="button" className="pk-act" onClick={video.download}><Icon name="download" size={18} /><span>{tw.download}</span></button>
      <button type="button" className="pk-act" onClick={video.share}><Icon name="share" size={18} /><span>{tw.share}</span></button>
    </div>
  )
  return (
    <ProjectPanel id={id} tabIndex={tabIndex} className={`pk-narrated pk-${kind}${compact ? ' pk-compact' : ''}${className ? ` ${className}` : ''}`} title={kit.panelTitle} label={kit.title} icon={kit.icon}
      subtitle={doc.title.trim() || undefined} onBack={onBack} backLabel={backLabel} backName={backName} compactHead={compact}
      aside={<SaveState load={load} save={prod.save} error={prod.error} outcome={prod.outcome} loadFailed={ui.loadFailed} />}
      steps={taleSteps(kit.steps, { step, run: e?.run })} step={step} onStep={onStep} stepsLabel={kit.stepsLabel} status={shownNotice} footer={footer}
      tabsAside={(
        <button type="button" className="pk-tabs-set" aria-haspopup="dialog" aria-label="Réglages" title="Réglages" disabled={!ready} onClick={() => onOpen?.('settings')}>
          <Icon name="settings" size={20} />
        </button>
      )}>
      <span ref={anchor} hidden />
      {load === 'failed' && (
        <Section title={ui.failedTitle}>
          <p className="pk-box muted">{ui.failedText}</p>
          <DashedButton onClick={prod.retry}>Réessayer</DashedButton>
        </Section>
      )}
      {load !== 'failed' && !ready && <p className="pk-box muted">{ui.loading}</p>}
      {ready && step === 'idea' && (
        <>
          {picker}
          {/* Brouillon d'une saison pleine : fermé sans perdre le focus (lecture seule, aria-disabled), la raison du pied citée. */}
          <TextField label={tw.ideaLabel} value={idea} max={IDEA_MAX} rows={3} oneLine placeholder={tw.ideaPlaceholder} readOnly={asking || full || undefined}
            aria-disabled={full || undefined} aria-describedby={full ? whyId : undefined} aria-busy={asking || undefined} onChange={setIdea} />
          <StylePicker title={ui.styleTitle} options={kit.styles} value={d.style} onChange={(v) => setData((x) => ({ ...x, style: v }))}>
            {/* Animation : le style de récit (« Conte » ou « Libre ») de toute la série, à côté du style visuel. */}
            {kit.recits && data.recit && (
              <div className={`pk-recit${phone ? ' boxed' : ''}`}>
                <Segmented label={kit.recitTitle} items={kit.recits} value={d.recit} onChange={(v) => setData((x) => data.recit(x, v))} />
              </div>
            )}
          </StylePicker>
          {/* « Images + voix off » ou un modèle vidéo, sa résolution et la durée : le devis vient de la production, à son prix réel. */}
          <EpisodeSettings eps={episodes} kind={kind} data={d} models={gen.models} choice={gen.choice} voice={gen.voice} title={ui.modelTitle} columns={phone}
            onDuration={(v) => setFormat('minutes', v)} open={open === 'model'} onOpen={(v) => onOpen?.(v ? 'model' : '')} sheet={phone} />
          {/* Pendant une recherche ou l'écriture du script de ce conte, ou saison pleine : éteint sans perdre le focus (aria-disabled, clic ignoré). */}
          <DashedButton data-row="" icon="sparkle" onClick={proposing || writingHere || full ? undefined : propose}
            aria-disabled={proposing || writingHere || full ? true : undefined} aria-describedby={full ? whyId : undefined} aria-busy={asking || undefined}>
            <span className="pk-ell">{asking ? tw.proposing : confirming ? tw.proposeConfirm : idea.trim() ? tw.proposeAgain : tw.propose}</span>
            <small className="pk-dash-note">{tw.free}</small>
          </DashedButton>
        </>
      )}
      {ready && step === 'script' && (
        <>
          {picker}
          {untouched ? <Placeholder icon="bulb" title={tw.noIdeaTitle} text={tw.noIdeaText} /> : (
            <>
              {m && (
                <Section title={tw.settings} className="pk-settings titled">
                  <button type="button" className="pk-mrow" onClick={() => go('idea')}
                    aria-label={`${tw.settings}\u00a0: ${[m.name, settingsLine, price != null ? caurisWord(price) : null].filter(Boolean).join(', ')}. ${tw.toSettings}`}>
                    <span className="pk-mlogo" aria-hidden="true"><ModelLogo logo={modelLogo(m)} size={22} /></span>
                    <span className="pk-tx"><b>{m.name}</b><small>{settingsLine}</small></span>
                    {price != null && <span className="pk-mrow-price"><Amount n={price} size={14} /></span>}
                    <Icon name="chevR" size={16} />
                  </button>
                </Section>
              )}
              {ideaOk && (
                <div className="pk-recap">
                  <p>{cur.title && <b>{cur.title}{/[.!?…]$/.test(cur.title) ? '' : '.'} </b>}{idea}</p>
                  <button type="button" className="pk-recap-edit" aria-label={tw.editIdea} title={tw.editIdea} onClick={() => go('idea')}><Icon name="pencil" size={18} /></button>
                </div>
              )}
              <Section className="pk-script">
                {/* Tant que les scripts enregistrés ne sont pas lus : champ fermé (un champ vide et ouvert ferait écraser le script enregistré). */}
                <TextField label={tw.scriptLabel(n)} value={script} max={episodes.view?.limits?.script ?? scriptMax(kind)} rows={9}
                  readOnly={writer.writing || writer.loading || !episodes.available || undefined} disabled={!episodes.available || undefined}
                  aria-busy={writer.writing || (writer.loading && !writer.loadFailed) || undefined}
                  placeholder={writer.loading ? (writer.loadFailed ? '' : SCRIPT_LOADING_TEXT) : tw.scriptShape}
                  onChange={(v) => episodes.setScript(cur.id, v)} />
                {writer.loadFailed && <p className="pk-script-state err" role="alert">{SCRIPT_LOAD_FAILED_TEXT}</p>}
                {writer.loadFailed && <DashedButton onClick={() => episodes.refresh()}>Réessayer</DashedButton>}
                {(hasScript || (episodes.available && !writer.loading && scriptState)) && (
                  <div className="pk-script-foot">
                    {hasScript && (
                      <button type="button" className="pk-flink" onClick={writer.writing || asking ? undefined : write} aria-disabled={writer.writing || asking || undefined}
                        aria-busy={writer.writing || undefined} disabled={!episodes.available || writer.loading}>
                        {writer.writing ? tw.writing : writer.confirming ? tw.rewriteConfirm : tw.rewriteAi}
                      </button>
                    )}
                    {episodes.available && !writer.loading && scriptState && (
                      <p className={`pk-script-state${scriptState === 'error' ? ' err' : ''}`} data-state={scriptState} role={scriptState === 'error' ? 'alert' : undefined}>
                        {scriptState === 'error' ? `${scriptStateText(scriptState)}\u00a0: ${scriptErrorText(s.error, { kind })}` : scriptStateText(scriptState)}
                      </p>
                    )}
                  </div>
                )}
              </Section>
              {!others && hasScript && <LinkRows rows={[nextRow(false)]} />}
            </>
          )}
        </>
      )}
      {ready && step === 'edit' && (
        <>
          {picker}
          {running ? (
            <>
              <div className="pk-card pk-card-run" role="status">
                <span className="pk-spin" aria-hidden="true" />
                <p><b>{progressHead(e)}</b><span>{tw.waitText(isStillsRun(e))}</span></p>
              </div>
              <LinkRows rows={[nextRow(true)]} />
            </>
          ) : e?.status === 'failed' ? (
            <>
              <div className="pk-card pk-card-fail" role="alert">
                <Icon name="alert" size={22} />
                <p><b>{failureHead(e)}</b>{keptText(e) && <span>{keptText(e)}</span>}</p>
              </div>
              {(e.paid > 0 || e.refunded > 0) && (
                <dl className="pk-ledger">
                  {e.paid > 0 && <div><dt>{tw.paid}</dt><dd><Amount n={e.paid} size={14} /></dd></div>}
                  {e.refunded > 0 && <div><dt>{tw.refunded}</dt><dd><Amount n={e.refunded} size={14} /></dd></div>}
                </dl>
              )}
              <LinkRows rows={[editRow(tw.editScriptSub(failedPart(e))), nextRow(false)]} />
            </>
          ) : isReady(e) ? (
            <>
              {e.stale && (
                <div className="pk-card pk-card-stale" role="status">
                  <Icon name="revert" size={22} />
                  <p><b>{tw.staleTitle}</b><span>{tw.staleText}</span></p>
                </div>
              )}
              {player}
              {shareRow}
              <LinkRows rows={e.stale ? [editRow()] : [editRow(), regenRow]} />
            </>
          ) : untouched ? <Placeholder icon="bulb" title={tw.noIdeaTitle} text={tw.noIdeaText} />
            : <Placeholder icon="playbox" title={tw.noVideoTitle} text={hasScript ? undefined : tw.noScriptText} />}
        </>
      )}
      {ready && (
        <>
          <TaleSheet open={open === 'tales'} onClose={sheetClosed} kind={kind} tales={tales} value={cur.id} fresh={fresh}
            onPick={(tid) => { sheetPick.current = true; onEp(tid); onOpen?.('') }} onNew={toNew} fallback={pickFocus} />
          <NarratedSettings open={open === 'settings'} onClose={() => onOpen?.('')} kit={kit} data={data} prod={prod} engine={engine} />
        </>
      )}
    </ProjectPanel>
  )
}

/** Lecteur vide : l'idée du conte si elle est écrite, sinon où l'écrire. `ui` : libellés du kit. */
function EmptyVideo({ ui, n, summary }) {
  if (summary) return <span className="pk-pl-wait"><span className="pk-pl-sum">{summary}</span></span>
  return <>{fill(ui.emptyTitle, { n })}<br />{ui.emptyWrite}</>
}

/**
 * Scène d'un format raconté : lecteur (16:9 ou 9:16 selon le format) en attente, sur le décor du style visuel choisi, avec le nom du
 * recueil (de la chaîne) et le titre du conte ouvert (son idée au centre tant qu'il n'a pas de vidéo) ; grille des contes commencés
 * seulement, sous leur nom (« 3 · Kacou Ananzè », « Épisode 4 » sans titre) et leur état (« Idée », « Écrit », « En cours », « Prêt »,
 * « Échec », « À régénérer ») ; chapitres YouTube déduits du déroulé, une fois la vidéo prête. `ep`, `onEp` : conte ouvert. `as` :
 * élément racine. `episodes` (lib/useEpisodes.js) : une vidéo générée se lit dans le lecteur (Télécharger, Partager, badge du kit) ;
 * la vignette d'un conte prêt prend le décor du style visuel avec son titre court (les générations n'ont pas encore d'image d'aperçu).
 * `kind`, `kit`, `data` : voir plus haut. `onNew` (vidéo faceless) : la grille finit par une tuile « + » qui ouvre une vidéo neuve ; elle
 * montre alors aussi la vidéo ouverte encore vide, une vidéo sans script n'a pas de ligne d'état (« Idée »
 * n'apprend rien) et une vidéo en création a une bordure animée au lieu de « En cours ».
 */
export function NarratedEditorStage({ kind, kit, data, prod, episodes = NO_EPISODES, ep, onEp, onNew, as: Tag = 'div', className = '', ...rest }) {
  const { doc } = prod
  const d = doc.data
  const ui = kit.ui
  const name = data.name(doc.title)
  const style = data.style(d.style)
  const tales = taleList(d.season, episodes.byId, episodes.scripts)
  const cur = currentTale(tales, ep)
  const e = cur.e
  // Vignette d'un conte prêt : le décor du style visuel (pas d'image d'aperçu dans la génération), son titre court par-dessus.
  const add = onNew && prod.load === 'ready' && ep != null
    ? { label: taleWords(kind).fresh, onClick: onNew, full: tileTale(tales, cur, 0) ? '' : taleWords(kind).full } : undefined
  // Avec la tuile « + », une vidéo en création a une bordure animée, dès l'écriture de son script.
  const running = (t) => t.status === 'busy' || episodes.writing === t.id || episodes.launching === t.id
  const stateOf = (t) => (running(t) ? { ...statusPill('busy', kind), running: true } : { ...statusPill(t.status, kind), ...(t.status === 'idea' ? { statusLabel: '' } : {}) })
  const tiles = (add ? stageTales(tales, cur) : startedTales(tales)).map((t) => ({
    id: t.id, badge: String(t.n), title: taleName(kind, t.title, t.n), caption: t.title ? `${t.n} · ${t.title}` : taleName(kind, t.title, t.n),
    ...(add ? stateOf(t) : statusPill(t.status, kind)), thumb: hasVideo(t) ? style.stage : undefined,
  }))
  // Cadre du lecteur : celui de la vidéo prête (le format a pu changer depuis), sinon celui choisi.
  const aspect = videoRatio(e, d.format.ratio)
  const tall = aspect === '9:16'
  const at = { name, n: cur.n }
  const video = useEpisodeVideo(e, fill(ui.file, at))
  const progress = progressText(e)
  const ready = isReady(e)
  // Chapitres : seulement une vidéo prête, et ceux qui commencent avant sa fin (le déroulé peut être plus long que la vidéo).
  const chapters = ready ? chaptersWithin(data.chapters(d.outline), e.run?.seconds) : []
  return (
    <Tag className={`pk-stage pk-narrated pk-${kind}${className ? ` ${className}` : ''}`} {...rest}>
      <PlayerFrame aspect={aspect} width={tall ? 300 : undefined} background={style.stage} ready={ready} noun={kit.player.noun} badge={kit.player.badge}
        video={video ? e.video.url : undefined} onDownload={video?.download} onShare={video?.share}
        label={fill(ui.playerLabel, at)} eyebrow={fill(ui.eyebrow, at)} title={cur.title || undefined}
        meta={`${stageMeta(e, cur.script.trim() ? `${minutesLabel(d.format.minutes)} · ${ui.writtenMeta}` : ui.todoMeta, kind)}`}
        emptyText={progress || <EmptyVideo ui={ui} n={cur.n} summary={cur.summary.trim()} />} />
      {(tiles.length > 0 || add) && (
        <EpisodeGrid title={ui.gridTitle} unit={kit.unit} items={tiles} value={cur.id} onChange={onEp} meta={readyLabel(tales, kind)} add={add}
          renderThumb={(it) => <span className="pk-thumb-t">{shortTitle(it.title)}</span>} />
      )}
      {chapters.length > 0 && <ChapterList title={ui.chaptersTitle} items={chapters} />}
    </Tag>
  )
}
