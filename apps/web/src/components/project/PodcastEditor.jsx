import { useEffect, useId, useRef, useState } from 'react'
import {
  PODCAST_FORMAT, PODCAST_LIMITS as L, RATIO_LABELS, episodesTodoText, introLabel, minutesLabel, namedHosts, podcastChapters, podcastEpisodes, podcastWaitText,
} from '../../lib/podcastData.js'
import Icon from '../../lib/icons.jsx'
import {
  SOON, chaptersWithin, episodeTodoText, isReady, notWrittenText, progressText, readyCount, realExports, runSound, soonItems, stageMeta, withRuns,
} from '../../lib/episodeRun.js'
import { NO_EPISODES } from '../../lib/useEpisodes.js'
import { mismatchText, seasonLabels, writtenText } from '../../lib/seasonWriter.js'
import useSeasonWriter from './useSeasonWriter.js'
import SaveState from './SaveState.jsx'
import { PODCAST } from './examples.js'
import ProjectPanel from './ProjectPanel.jsx'
import CastGrid from './CastGrid.jsx'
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

export { SaveState }

/*
 * Podcast d'une production (lib/useProduction.js, données de lib/podcastData.js) : le panneau à quatre étapes et sa scène, sur
 * les vraies données du compte. Le podcast d'exemple « Le Grin » garde ses propres composants (PodcastProject.jsx, PodcastExample.jsx) ;
 * d'examples.js, seuls les éléments communs à tout podcast servent ici : étapes, plateaux, formats d'export, noms des unités.
 */

/**
 * Ce qui n'existe pas encore : les animateurs générés, le plateau sur mesure et le choix des voix (les voix viennent du modèle vidéo).
 * L'écriture de la saison (gratuite, lib/seasonWriter.js) et la génération des épisodes (EpisodeStep.jsx, lib/useEpisodes.js) existent.
 */
export const PRODUCTION_SOON = 'La création des animateurs, le plateau sur mesure et le choix des voix arrivent bientôt\u00a0: rien n’est lancé ni facturé. Ta saison et tes réglages, eux, sont gardés.'
/** Écoute des voix, sans extrait audio pour l'instant. */
export const PRODUCTION_VOICE_SOON = 'L’écoute des voix arrive bientôt : aucun son n’est joué pour l’instant.'

// Couleurs des pastilles des deux animateurs (couleurs du contenu, fixes dans les deux thèmes).
const HOST_COLORS = [{ color: '#ff5a1f', ink: '#3a1456' }, { color: '#2b3bff', ink: '#ffffff' }]
// Vignette d'un épisode prêt dans la grille : fond prune et une pastille par animateur, comme la maquette (pas d'image d'aperçu).
const READY_THUMB = '#2a1240'
// Habillage : options cochées par défaut (`on`) tant que l'utilisateur n'y a pas touché ; le logo est PRO. Le générique prend le nom
// de l'émission (`introLabel`).
const FINISHES = [
  { id: 'intro', on: true },
  { id: 'names', label: 'Noms des animateurs à l’écran', on: true },
  { id: 'chapters', label: 'Chapitres YouTube dans la description', on: true },
  { id: 'logo', label: 'Mon logo au lieu du filigrane Qreativ', pro: true },
]
const CTA = { cast: 'Créer les 2 animateurs' }
const EPISODES_SHOWN = 12 // la grille de la scène : deux rangées de six, le reste en « + n épisodes à écrire »

export const showName = (title) => title.trim() || 'Ton émission'
const hostLabel = (h, i) => h.name.trim() || `Animateur ${i + 1}`
const has = (o, k) => Object.hasOwn(o, k)
// Résumé d'un épisode (zone de texte, une seule ligne côté API) : Entrée n'ajoute pas de retour, un collage est remis à plat.
const noEnter = (ev) => { if (ev.key === 'Enter') ev.preventDefault() }
const flat = (v) => v.replace(/[\r\n]+/g, ' ')

/**
 * Panneau à quatre étapes (Émission, Animateurs, Épisodes, Montage) d'une production podcast. `prod` : l'objet de useProduction
 * (doc, update, sync, load, save…) ; `step`, `onStep` : étape ouverte ; `notice` : message au-dessus de l'action (« arrive bientôt »,
 * écriture de la saison, conflit), `say(texte)` le change. `open`, `onOpen` : liste déroulante ouverte (plateau, épisode). `id`, `tabIndex`,
 * `className` : au panneau ; `backName` : nom accessible du retour (voir ProjectPanel).
 * `ep`, `onEp` : épisode choisi, partagé avec la scène (le choisir dans le panneau ou dans la grille change les deux).
 * L'écriture de la saison part du bouton en pointillé de l'étape Émission et de l'action tangerine (Émission, et Épisodes tant que la
 * saison n'est pas écrite). L'étape Épisodes : sélecteur d'épisode (« 1 prêt sur 12 »), réglages (modèle vidéo, résolution, durée),
 * même pour un épisode pas encore écrit (comme la maquette), puis état de la génération et script de l'épisode (écrit à la main ou
 * par l'IA), ou, pas encore écrit, où l'écrire ; titre et résumé d'un épisode écrit se modifient dessous, repliés par défaut.
 * Une fois la saison écrite, son action devient « Générer l'épisode n », à son prix réel (EpisodeStep.jsx, `episodes` :
 * lib/useEpisodes.js, partagé avec la scène). Montage : la vidéo assemblée de l'épisode choisi se télécharge et se partage ;
 * sous-titres, habillage et extraits arrivent bientôt (les choix sont gardés).
 */
export function PodcastEditorPanel({ prod, episodes = NO_EPISODES, step, onStep, ep, onEp, notice, say, open = '', onOpen, onBack, backLabel = 'Vidéo', backName, id, tabIndex, className }) {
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
  // Dépliés, les champs s'ouvrent sous le bas du corps du panneau (script long) : on les amène en vue, sans toucher au focus.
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
  // « 1 prêt sur 12 » à côté du sélecteur (comme la maquette) : les épisodes générés, sur toute la saison.
  const all = podcastEpisodes(d.format, L.season, season).items
  const eps = podcastEpisodes(d.format, L.season, season, { ready: readyCount(all, episodes.byId) })
  const index = Math.max(0, eps.items.findIndex((it) => it.id === ep))
  const cur = eps.items[index]
  const n = index + 1
  const written = cur?.status === 'written'
  const editId = useId()
  // Génération de l'épisode choisi (réglages, devis, script, action) et sa vidéo prête.
  const gen = useEpisodeStep({ eps: episodes, kind: 'podcast', data: d, ep: cur?.id, n, say, step })
  const video = useEpisodeVideo(gen.e, `${showName(doc.title)} · Épisode ${n}.mp4`)
  // « Modifier dans Émission » disparaît avec l'étape : le focus va au corps du panneau, qui reste (voir l'effet sur `step`).
  const toConcept = () => {
    refocus.current = document.activeElement?.closest?.('.pk-body') ?? null
    onStep('concept')
  }
  // Écrire la saison : gratuit (pas de prix, « Gratuit »). Épisodes : « Générer l'épisode N » au prix du serveur ; Montage :
  // télécharger la vidéo assemblée ; animateurs : bientôt.
  const writes = step === 'concept' || (step === 'units' && !season.length)
  const cta = writes
    ? { label: writing ? 'Écriture de la saison…' : labels.cta, note: 'Gratuit', onClick: write, busy: writing, disabled: !ready }
    : step === 'cast' ? { label: CTA.cast, price: PODCAST.price, note: SOON, onClick: soon, disabled: !ready }
      : !ready ? { label: step === 'units' ? `Générer l’épisode ${n}` : `Monter l’épisode ${n}`, disabled: true }
        : step === 'units' ? (written ? gen.cta : { label: `Générer l’épisode ${n}`, disabled: true, title: notWrittenText('podcast', season.length) }) // le corps dit déjà où l'écrire
          : montageAction({ eps: episodes, e: gen.e, n, video, onStep })
  // Résolution des exports : celle de la vidéo prête, sinon celle choisie pour la prochaine génération.
  const resolution = isReady(gen.e) ? gen.e.run?.resolution : gen.choice.resolution
  return (
    <ProjectPanel id={id} tabIndex={tabIndex} className={className} title={PODCAST.title} icon={PODCAST.icon} subtitle={doc.title.trim() || undefined}
      onBack={onBack} backLabel={backLabel} backName={backName}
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
          <ItemPicker title="Épisode" unit={PODCAST.unit} items={withRuns(eps.items, episodes.byId)} value={cur.id} onChange={onEp} meta={eps.meta}
            footnote={mismatchText(season.length, d.format.episodes) ?? episodesTodoText(season.length, eps.total)} listLabel="Choisir un épisode"
            open={open === 'unit'} onOpenChange={(v) => onOpen?.(v ? 'unit' : '')} />
          {/* Modèle vidéo, résolution, durée et découpage : aussi pour un épisode pas encore écrit, comme la maquette (le devis vient de la
              production, rien n'est demandé de plus). */}
          <EpisodeSettings eps={episodes} kind="podcast" data={d} models={gen.models} choice={gen.choice} quote={gen.quote}
            onDuration={(v) => setFormat('minutes', v)} open={open === 'model'} onOpen={(v) => onOpen?.(v ? 'model' : '')} />
          {written ? (
            <>
              <EpisodeRun e={gen.e} />
              <EpisodeScript eps={episodes} kind="podcast" ep={cur.id} n={n} model={gen.choice.model?.id} script={gen.script} say={say} step={step} />
            </>
          ) : <p className="pk-box muted">{episodeTodoText('podcast', cur.summary, season.length)}</p>}
          {/* Titre et résumé de l'épisode (l'IA en part pour écrire le script) ; « Modifier dans Émission » pour la saison entière. */}
          <Section title={`Épisode ${n}`} className="pk-ep-sum" action={<button type="button" className="pk-tlink" onClick={toConcept}>Modifier dans Émission</button>}>
            {written && cur.summary && <p className="pk-note">{cur.summary}</p>}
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
          </Section>
        </>
      )}
      {ready && step === 'edit' && cur && (
        <>
          <EpisodeMontage e={gen.e} n={n} title={cur.title} ratio={d.format.ratio} video={video} kind="podcast" />
          {/* Pas encore fait (pas de ffmpeg) : visible, marqué « bientôt » ; les choix sont gardés pour plus tard. */}
          <Section title="Sous-titres incrustés" meta={SOON}>
            <ChipRow label="Sous-titres incrustés (bientôt)" items={PODCAST.subtitles.options} value={d.subtitles} onChange={(v) => setData((x) => ({ ...x, subtitles: v }))} />
          </Section>
          <OptionList title="Habillage" items={soonItems(FINISHES.map((f) => ({ ...f, label: f.label ?? introLabel(doc.title), checked: has(d.options, f.id) ? d.options[f.id] : Boolean(f.on) })))}
            onToggle={(fid, on) => setFlag('options', fid, on)} proPrice={PODCAST.price} />
          <ExportList items={realExports(exportItems(d), { resolution, ratio: d.format.ratio })} onToggle={(fid, on) => setFlag('exports', fid, on)} proPrice={PODCAST.price} />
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

/** Lecteur sans vidéo : deux lignes de texte, comme la maquette (voir `podcastWaitText`) ; la seconde s'efface dans un très petit
 *  lecteur (`.pk-pl-more`), pour ne pas chevaucher la légende. */
function WaitText({ lines }) {
  return <>{lines[0]}<span className="pk-pl-more"><br />{lines[1]}</span></>
}

/**
 * Scène d'une production podcast : lecteur (16:9 ou 9:16 selon le format) en attente, sur le décor du plateau choisi, avec le nom
 * de l'émission et le titre de l'épisode choisi, et au centre ce qui reste à faire (texte seul, comme la maquette) ; grille des
 * épisodes, « Écrit » ou « À écrire » (douze au plus, le reste résumé ; « 1 prêt sur 12 » en tête) ; chapitres YouTube déduits du
 * déroulé, une fois l'épisode prêt. `ep`, `onEp` : épisode choisi. `as` : élément racine.
 * `episodes` (lib/useEpisodes.js) : un épisode généré se lit dans le lecteur (Télécharger, Partager ; méta « 5 min 12 · prêt · 2 voix ») ;
 * la grille montre l'état des générations (« En cours », « Prêt », « Échec ») et, pour un épisode prêt, une vignette prune aux
 * pastilles des animateurs (les générations n'ont pas d'image d'aperçu).
 */
export function PodcastEditorStage({ prod, episodes = NO_EPISODES, ep, onEp, as: Tag = 'div', className = '', ...rest }) {
  const { doc } = prod
  const d = doc.data
  const name = showName(doc.title)
  // Le lecteur suit l'épisode choisi, même au-delà des douze de la grille (choisi dans le sélecteur du panneau).
  const { items, total } = podcastEpisodes(d.format, L.season, d.season)
  // « 1 prêt sur 12 » en tête de la grille, comme la maquette : les épisodes générés, sur toute la saison.
  const eps = podcastEpisodes(d.format, EPISODES_SHOWN, d.season, { ready: readyCount(items, episodes.byId) })
  // Vignette d'un épisode prêt : fond prune, une pastille par animateur (`renderThumb`).
  const tiles = withRuns(eps.items, episodes.byId).map((it) => (it.status === 'ready' ? { ...it, thumb: READY_THUMB } : it))
  const index = Math.max(0, items.findIndex((it) => it.id === ep))
  const tall = d.format.ratio === '9:16'
  const hosts = namedHosts(d.hosts)
  const studio = PODCAST.studios.find((s) => s.id === d.studio) ?? PODCAST.studios[0]
  const cur = items[index]
  const e = cur ? episodes.byId[cur.id] ?? null : null
  const ready = isReady(e)
  const video = useEpisodeVideo(e, `${name} · Épisode ${index + 1}.mp4`)
  const running = progressText(e)
  const isWritten = cur?.status === 'written'
  // Méta : épisode prêt « 5 min 12 · prêt · 2 voix » (les voix des animateurs, seulement si le modèle a fait le son) ; écrit, la
  // durée visée et les animateurs ; pas encore écrit, « Pas encore écrit » comme la maquette.
  const fallback = isWritten ? `${minutesLabel(d.format.minutes)} · ${hosts.length ? hosts.map((h) => h.name).join(' et ') : '2 animateurs'}` : 'Pas encore écrit'
  const voices = ready && runSound(e.run) ? d.hosts.length : null
  const script = Boolean(String(episodes.scripts?.[cur?.id]?.text ?? e?.script ?? '').trim())
  // Chapitres : seulement un épisode prêt (comme la maquette), et ceux qui commencent avant sa fin (le déroulé peut être plus long).
  const chapters = ready ? chaptersWithin(podcastChapters(d.outline), e.run?.seconds) : []
  return (
    <Tag className={`pk-stage${className ? ` ${className}` : ''}`} {...rest}>
      <PlayerFrame aspect={d.format.ratio} width={tall ? 300 : undefined} background={studio.stage} ready={ready} noun="l’épisode"
        video={video ? e.video.url : undefined} onDownload={video?.download} onShare={video?.share}
        label={`${name}, épisode ${index + 1} sur ${total}`} eyebrow={`${name} · Épisode ${index + 1} sur ${total}`} title={cur?.title}
        meta={stageMeta(e, fallback, 'podcast', { voices })}
        emptyText={running || <WaitText lines={podcastWaitText(index + 1, { isWritten, written: d.season.length, script })} />} />
      <EpisodeGrid title="Épisodes" unit={PODCAST.unit} items={tiles} value={items[index]?.id} onChange={onEp} meta={eps.meta} more={eps.more ?? undefined}
        renderThumb={() => <span className="pk-thumb-duo">{d.hosts.map((h, i) => <i key={h.id} style={{ background: HOST_COLORS[i]?.color }} />)}</span>} />
      {chapters.length > 0 && <ChapterList title="Chapitres YouTube" items={chapters} />}
    </Tag>
  )
}
