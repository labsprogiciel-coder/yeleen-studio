import { useEffect, useId, useRef, useState } from 'react'
import {
  PODCAST_FORMAT, PODCAST_LIMITS as L, RATIO_LABELS, episodesTodoText, minutesLabel, namedHosts, podcastChapters, podcastEpisodePrompt, podcastEpisodes,
  podcastMentions, podcastPromptEmpty,
} from '../../lib/podcastData.js'
import { logoFor } from '../../lib/modelLogos.js'
import Icon from '../../lib/icons.jsx'
import { ApiError } from '../../lib/api.js'
import { writeSeason } from '../../lib/productions.js'
import { REWRITE_CONFIRM_TEXT, WRITING_TEXT, applySeason, confirmable, lateSeasons, mismatchText, seasonBlocker, seasonErrorText, seasonLabels, writtenText } from '../../lib/seasonWriter.js'
import { PODCAST } from './examples.js'
import ProjectPanel from './ProjectPanel.jsx'
import CastGrid from './CastGrid.jsx'
import Section from './Section.jsx'
import ChipRow from './ChipRow.jsx'
import Field from './Field.jsx'
import ItemPicker from './ItemPicker.jsx'
import ModelSetting from './ModelSetting.jsx'
import PromptBox from './PromptBox.jsx'
import OutlineEditor from './OutlineEditor.jsx'
import DashedButton from './DashedButton.jsx'
import VoiceList from './VoiceList.jsx'
import SwatchPicker from './SwatchPicker.jsx'
import OptionList from './OptionList.jsx'
import ExportList from './ExportList.jsx'
import PlayerFrame from './PlayerFrame.jsx'
import EpisodeGrid from './EpisodeGrid.jsx'
import ChapterList from './ChapterList.jsx'
import '../../styles/chrome.css' // .sr-only
import '../../styles/project-kit.css'

/*
 * Podcast d'une production (lib/useProduction.js, données de lib/podcastData.js) : le panneau à quatre étapes et sa scène, sur
 * les vraies données du compte. Le podcast d'exemple « Le Grin » garde ses propres composants (PodcastProject.jsx, PodcastExample.jsx) ;
 * d'examples.js, seuls les éléments communs à tout podcast servent ici : étapes, plateaux, formats d'export, noms des unités.
 */

/**
 * Actions qui coûteront des cauris (voix, vidéos des épisodes, montage) : rien derrière pour l'instant. L'écriture de la saison, elle,
 * existe (gratuite, lib/seasonWriter.js).
 */
export const PRODUCTION_SOON = 'La génération des voix et des vidéos et le montage des épisodes arrivent bientôt\u00a0: rien n’est lancé ni facturé. Ta saison et tes réglages, eux, sont gardés.'
/** Écoute des voix, sans extrait audio pour l'instant. */
export const PRODUCTION_VOICE_SOON = 'L’écoute des voix arrive bientôt : aucun son n’est joué pour l’instant.'

// Couleurs des pastilles des deux animateurs (couleurs du contenu, fixes dans les deux thèmes).
const HOST_COLORS = [{ color: '#ff5a1f', ink: '#3a1456' }, { color: '#2b3bff', ink: '#ffffff' }]
// Habillage : options cochées par défaut (`on`) tant que l'utilisateur n'y a pas touché ; le logo est PRO.
const FINISHES = [
  { id: 'intro', label: 'Générique de l’émission (5 s)', on: true },
  { id: 'names', label: 'Noms des animateurs à l’écran', on: true },
  { id: 'chapters', label: 'Chapitres YouTube dans la description', on: true },
  { id: 'logo', label: 'Mon logo au lieu du filigrane Qreativ', pro: true },
]
const CTA = { cast: 'Créer les 2 animateurs', edit: 'Monter les épisodes' }
const EPISODES_SHOWN = 12 // la grille de la scène : deux rangées de six, le reste en « + n épisodes à écrire »

export const showName = (title) => title.trim() || 'Ton émission'
const hostLabel = (h, i) => h.name.trim() || `Animateur ${i + 1}`
const has = (o, k) => Object.hasOwn(o, k)
// Résumé d'un épisode (zone de texte, une seule ligne côté API) : Entrée n'ajoute pas de retour, un collage est remis à plat.
const noEnter = (ev) => { if (ev.key === 'Enter') ev.preventDefault() }
const flat = (v) => v.replace(/[\r\n]+/g, ' ')

/**
 * État de l'enregistrement, en haut du panneau : rien tant que tout va bien (l'enregistrement est automatique, sans ligne
 * « Enregistré ») ; seule une panne s'affiche. La zone lue par les lecteurs d'écran (role="status", toujours présente) l'annonce une
 * fois, d'après la dernière issue connue (`outcome` de useProduction), et se vide au retour à la normale. Elle annonce aussi l'échec
 * du chargement (le message du panneau n'est pas lu) ; vidée pendant un nouvel essai, elle annonce de nouveau chaque échec.
 */
const failure = (error) => `Pas enregistré : ${error === 'unreachable' ? 'hors ligne' : error === 'account_blocked' ? 'compte bloqué' : 'réessaie plus tard'}`
export function SaveState({ load, save, error, outcome }) {
  const failed = load === 'ready' && save === 'error'
  const stable = load === 'failed' ? 'Ton émission n’a pas pu être chargée.' : load === 'ready' && outcome?.state === 'error' ? failure(outcome.error) : ''
  return (
    <span className="pk-save" data-state={failed ? 'error' : save}>
      {failed && <span aria-hidden="true"><i /><span className="pk-save-t">{failure(error)}</span></span>}
      <span className="sr-only" role="status">{stable}</span>
    </span>
  )
}

/**
 * « Écrire la saison avec l’IA » (gratuit, voir lib/seasonWriter.js) : enregistre d'abord ce qui attend (l'API lit la production
 * enregistrée), demande la saison, puis l'intègre au document (la sauvegarde automatique l'écrit). Une saison déjà écrite n'est
 * remplacée qu'au second clic (`confirming`, oublié au changement d'étape ; un double clic ne confirme pas, voir CONFIRM_DELAY).
 * Rend { write, writing, confirming }.
 * `onDone(n, remaining, from)` : saison reçue, `from` étant l'étape d'où l'écriture est partie (null : saison arrivée après le départ
 * d'un panneau précédent) ; `say(texte)` : messages (attente, confirmation, échec).
 * Panneau démonté pendant l'écriture : sa sauvegarde est arrêtée et une autre a pu enregistrer depuis ; la saison n'y est donc pas
 * appliquée mais confiée à `lateSeasons`, que le prochain panneau ouvert sur la même production intègre à son propre document.
 */
function useSeasonWriter({ prod, step, say, onDone }) {
  const [writing, setWriting] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const busy = useRef(false) // double clic : un seul envoi
  const armed = useRef(0) // heure du premier clic de la réécriture
  const alive = useRef(true)
  const done = useRef(onDone)
  done.current = onDone
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  useEffect(() => { setConfirming(false) }, [step])

  // Saison reçue après le départ d'un panneau précédent : intégrée ici dès que cette production est chargée.
  const { load, id, update } = prod
  const [arrivals, setArrivals] = useState(0)
  useEffect(() => lateSeasons.listen(() => setArrivals((k) => k + 1)), [])
  useEffect(() => {
    if (load !== 'ready' || id == null) return
    const late = lateSeasons.take(id)
    if (!late) return
    update((x) => ({ ...x, data: applySeason(x.data, late.season) }))
    done.current(late.season.length, late.remaining, null)
  }, [load, id, update, arrivals])

  async function write() {
    if (busy.current || prod.load !== 'ready') return
    const d = prod.doc.data
    const blocked = seasonBlocker(d)
    if (blocked) { setConfirming(false); say(seasonErrorText(blocked)); return }
    if (d.season.length > 0) {
      if (!confirming) { armed.current = Date.now(); setConfirming(true); say(REWRITE_CONFIRM_TEXT); return }
      if (!confirmable(armed.current, Date.now())) return // second clic d'un double clic : la mise en garde reste affichée
    }
    const from = step
    busy.current = true
    setConfirming(false)
    setWriting(true)
    say(WRITING_TEXT)
    try {
      const pid = await prod.sync()
      if (!pid) throw new ApiError(0, { error: 'not_saved' })
      const r = await writeSeason(pid)
      const season = Array.isArray(r?.season) ? r.season : []
      if (!season.length) throw new ApiError(502, { error: 'provider' })
      if (!alive.current) { lateSeasons.put(pid, { season, remaining: r.remaining }); return }
      prod.update((x) => ({ ...x, data: applySeason(x.data, season) }))
      done.current(season.length, r.remaining, from)
    } catch (e) {
      if (alive.current) say(seasonErrorText(e))
    } finally {
      busy.current = false
      if (alive.current) setWriting(false)
    }
  }
  return { write, writing, confirming }
}

/**
 * Panneau à quatre étapes (Émission, Animateurs, Épisodes, Montage) d'une production podcast. `prod` : l'objet de useProduction
 * (doc, update, sync, load, save…) ; `step`, `onStep` : étape ouverte ; `notice` : message au-dessus de l'action (« arrive bientôt »,
 * écriture de la saison, conflit), `say(texte)` le change. `open`, `onOpen` : liste déroulante ouverte (plateau, épisode). `id`, `tabIndex`,
 * `className` : au panneau.
 * `ep`, `onEp` : épisode choisi, partagé avec la scène (le choisir dans le panneau ou dans la grille change les deux).
 * L'écriture de la saison part du bouton en pointillé de l'étape Émission et de l'action tangerine (Émission, et Épisodes tant que la
 * saison n'est pas écrite). L'étape Épisodes suit la maquette : sélecteur d'épisode, réglages, prompt de l'épisode (déduit de
 * l'émission, voir podcastEpisodePrompt) ; titre et résumé d'un épisode écrit se modifient sous le prompt, repliés par défaut.
 * Une fois la saison écrite, son action devient « Générer l'épisode n ».
 */
export function PodcastEditorPanel({ prod, step, onStep, ep, onEp, notice, say, open = '', onOpen, onBack, backLabel = 'Vidéo', id, tabIndex, className }) {
  const { doc, update, load } = prod
  const d = doc.data
  const soon = () => say(PRODUCTION_SOON)
  const setData = (fn) => update((x) => ({ ...x, data: fn(x.data) }))
  const setFormat = (k, v) => setData((x) => ({ ...x, format: { ...x.format, [k]: v } }))
  const setFlag = (k, fid, on) => setData((x) => ({ ...x, [k]: { ...x[k], [fid]: on } }))
  const setEpisode = (eid, patch) => setData((x) => ({ ...x, season: x.season.map((e) => (e.id === eid ? { ...e, ...patch } : e)) }))
  const ready = load === 'ready'
  const stepNow = useRef(step)
  stepNow.current = step
  const refocus = useRef(null)
  const { write, writing, confirming } = useSeasonWriter({
    prod, step, say,
    // Toujours sur l'étape d'où l'écriture est partie (Émission), sans saisie en cours : l'étape Épisodes s'ouvre (ce qui vide le
    // message), puis le succès s'annonce. Sinon (autre étape, champ en cours de saisie, saison arrivée après un départ) : l'annonce
    // seule, rien ne bouge sous les doigts.
    onDone: (n, remaining, from) => {
      const at = document.activeElement
      const typing = at?.matches?.('input, textarea, select, [contenteditable="true"]')
      if (from != null && from !== 'units' && from === stepNow.current && !typing) {
        // Le focus était dans le contenu de l'étape, qui disparaît (bouton en pointillé) : il ira au corps du panneau, qui reste.
        refocus.current = at?.closest?.('.pk-body') ?? null
        onStep('units')
      }
      say(writtenText(n, remaining))
    },
  })
  useEffect(() => {
    const body = refocus.current
    refocus.current = null
    const at = document.activeElement
    if (body?.isConnected && (!at || at === document.body)) body.focus({ preventScroll: true })
  }, [step])
  const season = d.season
  // Titre et résumé de l'épisode choisi : repliés par défaut (la maquette n'a pas de champs), repliés de nouveau au changement d'étape.
  const [editing, setEditing] = useState(false)
  useEffect(() => { setEditing(false) }, [step])
  // Dépliés, les champs s'ouvrent sous le bas du corps du panneau (prompt long) : on les amène en vue, sans toucher au focus.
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
  const labels = seasonLabels({ episodes: d.format.episodes, written: season.length, confirming })
  // Tous les épisodes (24 au plus), pour le sélecteur ; l'épisode choisi est celui de la scène, le premier s'il n'existe plus.
  const eps = podcastEpisodes(d.format, L.season, season)
  const index = Math.max(0, eps.items.findIndex((it) => it.id === ep))
  const cur = eps.items[index]
  const n = index + 1
  const written = cur?.status === 'written'
  const editId = useId()
  // « Modifier dans Émission » disparaît avec l'étape : le focus va au corps du panneau, qui reste (voir l'effet sur `step`).
  const toConcept = () => {
    refocus.current = document.activeElement?.closest?.('.pk-body') ?? null
    onStep('concept')
  }
  // Écrire la saison : gratuit (pas de prix, « Gratuit ») ; les autres actions coûteront des cauris (étape 3).
  const writes = step === 'concept' || (step === 'units' && !season.length)
  const cta = writes
    ? { label: writing ? 'Écriture de la saison…' : labels.cta, note: 'Gratuit', onClick: write, busy: writing, disabled: !ready }
    : { label: step === 'units' ? `Générer l’épisode ${n}` : CTA[step], price: PODCAST.price, onClick: soon, disabled: !ready }
  return (
    <ProjectPanel id={id} tabIndex={tabIndex} className={className} title={PODCAST.title} icon={PODCAST.icon} onBack={onBack} backLabel={backLabel}
      aside={<SaveState load={load} save={prod.save} error={prod.error} outcome={prod.outcome} />}
      steps={PODCAST.steps} step={step} onStep={onStep} stepsLabel={PODCAST.stepsLabel} status={notice} cta={cta}>
      {load === 'loading' && <p className="pk-box muted">Chargement de ton émission…</p>}
      {load === 'failed' && (
        <Section title="Émission">
          <p className="pk-box muted">Ton émission n’a pas pu être chargée. Vérifie ta connexion, puis réessaie.</p>
          <DashedButton onClick={prod.retry}>Réessayer</DashedButton>
        </Section>
      )}
      {ready && step === 'concept' && (
        <>
          <Field label="Nom de l’émission" value={doc.title} maxLength={L.title} placeholder="Ex. Le Grin" autoComplete="off"
            onChange={(v) => update((x) => ({ ...x, title: v }))} />
          <Field label="Concept" multiline rows={4} counter value={d.concept} maxLength={L.concept}
            placeholder="De quoi parle ton émission, pour qui, sur quel ton ? Ex. Deux amis, un thé, et les questions d’argent qu’on n’ose pas poser."
            onChange={(v) => setData((x) => ({ ...x, concept: v }))} />
          <Section title="Format" className="pk-format">
            <p className="pk-sublabel" aria-hidden="true">Épisodes par saison</p>
            <ChipRow label="Épisodes par saison" items={PODCAST_FORMAT.episodes.map((n) => ({ id: n, label: String(n) }))} value={d.format.episodes} onChange={(v) => setFormat('episodes', v)} />
            <p className="pk-sublabel" aria-hidden="true">Durée d’un épisode<span className="pk-unit-alt"> (minutes)</span></p>
            <ChipRow label="Durée d’un épisode" items={PODCAST_FORMAT.minutes.map((m) => ({ id: m, label: <>{m}<span className="pk-unit">{'\u00a0'}min</span></>, title: `${m} min`, aria: `${m} minutes` }))}
              value={d.format.minutes} onChange={(v) => setFormat('minutes', v)} />
            <p className="pk-sublabel" aria-hidden="true">Cadre</p>
            <ChipRow label="Cadre" items={PODCAST_FORMAT.ratio.map((r) => ({ id: r, label: RATIO_LABELS[r] }))} value={d.format.ratio} onChange={(v) => setFormat('ratio', v)} />
          </Section>
          <OutlineEditor title="Déroulé de chaque épisode" items={d.outline} limits={{ title: L.segmentTitle, duration: L.segmentDuration }}
            onChange={(oid, patch) => setData((x) => ({ ...x, outline: x.outline.map((o) => (o.id === oid ? { ...o, ...patch } : o)) }))} />
          {/* Pendant l'écriture : désactivé sans perdre le focus (aria-disabled, clic ignoré). */}
          <DashedButton onClick={writing ? undefined : write} aria-disabled={writing || undefined} aria-busy={writing || undefined}>{labels.button}</DashedButton>
        </>
      )}
      {ready && step === 'cast' && (
        <>
          <CastGrid title="Personnages" meta={PODCAST.castMeta} addLabel={PODCAST.castAdd} onAdd={soon}
            items={d.hosts.map((h, i) => ({ id: h.id, name: hostLabel(h, i), initials: namedHosts([h])[0]?.initials || `A${i + 1}`, ...HOST_COLORS[i] }))} />
          <VoiceList title="Rôles et voix" items={d.hosts.map((h, i) => ({ id: h.id, name: hostLabel(h, i), voice: h.voice || 'à choisir' }))} onPlay={() => say(PRODUCTION_VOICE_SOON)} />
          <SwatchPicker title="Plateau" options={PODCAST.studios} value={d.studio} onChange={(v) => setData((x) => ({ ...x, studio: v }))} prefix={PODCAST.studioPrefix}
            custom={{ label: PODCAST.studioCustom, onClick: soon }} listLabel="Choisir un style de plateau" open={open === 'studio'} onOpenChange={(v) => onOpen?.(v ? 'studio' : '')} />
          <DashedButton onClick={soon}>{PODCAST.castAiLabel}</DashedButton>
        </>
      )}
      {ready && step === 'units' && cur && (
        <>
          <ItemPicker title="Épisode" unit={PODCAST.unit} items={eps.items} value={cur.id} onChange={onEp} meta={eps.meta}
            footnote={mismatchText(season.length, d.format.episodes) ?? episodesTodoText(season.length, eps.total)} listLabel="Choisir un épisode"
            open={open === 'unit'} onOpenChange={(v) => onOpen?.(v ? 'unit' : '')} />
          <Section label="Réglages" className="pk-settings">
            <ModelSetting logo={logoFor('happy-wan')} name="Happy Wan" detail="vidéo" />
            <ModelSetting logo={logoFor('eleven')} name="ElevenLabs" detail={`${d.hosts.length} voix`} />
            <ChipRow items={['720p', minutesLabel(d.format.minutes), d.format.ratio]} />
          </Section>
          <PromptBox title={`Prompt de l’épisode ${n}`} text={written ? podcastEpisodePrompt(d, index) : ''} ready={written} known={podcastMentions(d.hosts)}
            emptyText={podcastPromptEmpty(cur.summary)} edit={{ label: 'Modifier dans Émission', onClick: toConcept }}>
            {written && (
              <div className="pk-ep-edit" ref={editRef}>
                <button type="button" className="pk-ep-toggle" aria-expanded={editing} aria-controls={editId} onClick={toggleEdit}>
                  Modifier le titre et le résumé<Icon name="chevD" size={14} />
                </button>
                {/* Titre et résumé de l'épisode choisi (l'API les garde sur une ligne) : Entrée n'ajoute pas de retour, un collage est remis à plat. */}
                <div id={editId} className="pk-ep-fields" hidden={!editing}>
                  {editing && (
                    <>
                      <Field label={`Titre de l’épisode ${n}`} value={season[index].title} maxLength={L.episodeTitle} placeholder="Titre de l’épisode" autoComplete="off"
                        onChange={(v) => setEpisode(season[index].id, { title: flat(v) })} />
                      <Field label={`Résumé de l’épisode ${n}`} multiline rows={4} counter value={season[index].summary} maxLength={L.episodeSummary}
                        placeholder={'De quoi parlent les animateurs\u00a0?'} onKeyDown={noEnter} onChange={(v) => setEpisode(season[index].id, { summary: flat(v) })} />
                    </>
                  )}
                </div>
              </div>
            )}
          </PromptBox>
        </>
      )}
      {ready && step === 'edit' && (
        <>
          <OptionList title="Habillage" items={FINISHES.map((f) => ({ ...f, checked: has(d.options, f.id) ? d.options[f.id] : Boolean(f.on) }))} onToggle={(fid, on) => setFlag('options', fid, on)} proPrice={PODCAST.price} />
          <ExportList items={exportItems(d)} onToggle={(fid, on) => setFlag('exports', fid, on)} proPrice={PODCAST.price} />
        </>
      )}
    </ProjectPanel>
  )
}

// Formats d'export du podcast (YouTube, Shorts, audio) ; l'image principale suit le cadre choisi.
function exportItems(d) {
  return PODCAST.exports.map((x) => ({
    ...x,
    ...(x.id === 'youtube' && d.format.ratio === '9:16' ? { meta: '1080 × 1920' } : {}),
    ...(has(d.exports, x.id) ? { checked: d.exports[x.id] } : {}),
  }))
}

/**
 * Lecteur vide : les animateurs nommés (initiales sur leur couleur), puis le résumé de l'épisode s'il est écrit, sinon où écrire la
 * saison (masqué dans un petit lecteur).
 */
function EmptyPlayer({ hosts, n, summary }) {
  return (
    <span className="pk-pl-wait">
      {hosts.length > 0 && (
        <span className="pk-pl-hosts">
          {hosts.map((h) => (
            <span key={h.id}><i style={{ background: h.color, color: h.ink }} aria-hidden="true">{h.initials}</i><b>{h.name}</b></span>
          ))}
        </span>
      )}
      {summary
        ? <span className="pk-pl-sum">{summary}</span>
        : <span>Épisode {n} pas encore écrit.<span className="pk-pl-more"><br />Écris la saison depuis l’onglet Émission.</span></span>}
    </span>
  )
}

/**
 * Scène d'une production podcast : lecteur (16:9 ou 9:16 selon le format) en attente, sur le décor du plateau choisi, avec le nom
 * de l'émission, ses animateurs et le titre de l'épisode choisi (résumé au centre s'il est écrit) ; grille des épisodes, « Écrit »
 * ou « À écrire » (douze au plus, le reste résumé) ; chapitres déduits du déroulé. `ep`, `onEp` : épisode choisi. `as` : élément racine.
 */
export function PodcastEditorStage({ prod, ep, onEp, as: Tag = 'div', className = '', ...rest }) {
  const { doc } = prod
  const d = doc.data
  const name = showName(doc.title)
  const eps = podcastEpisodes(d.format, EPISODES_SHOWN, d.season)
  // Le lecteur suit l'épisode choisi, même au-delà des douze de la grille (choisi dans le sélecteur du panneau).
  const { items, total } = podcastEpisodes(d.format, L.season, d.season)
  const index = Math.max(0, items.findIndex((it) => it.id === ep))
  const tall = d.format.ratio === '9:16'
  const hosts = namedHosts(d.hosts.map((h, i) => ({ ...h, ...HOST_COLORS[i] })))
  const studio = PODCAST.studios.find((s) => s.id === d.studio) ?? PODCAST.studios[0]
  return (
    <Tag className={`pk-stage${className ? ` ${className}` : ''}`} {...rest}>
      <PlayerFrame aspect={d.format.ratio} width={tall ? 300 : undefined} background={studio.stage} ready={false} noun="l’épisode"
        label={`${name}, épisode ${index + 1} sur ${total}`} eyebrow={`${name} · Épisode ${index + 1} sur ${total}`} title={items[index]?.title}
        meta={`${minutesLabel(d.format.minutes)} · ${hosts.length ? hosts.map((h) => h.name).join(' et ') : '2 animateurs'}`}
        emptyText={<EmptyPlayer hosts={hosts} n={index + 1} summary={items[index]?.summary} />} />
      <EpisodeGrid title="Épisodes" unit={PODCAST.unit} items={eps.items} value={items[index]?.id} onChange={onEp} meta={eps.meta} more={eps.more ?? undefined} />
      <ChapterList title="Chapitres YouTube" items={podcastChapters(d.outline)} />
    </Tag>
  )
}
