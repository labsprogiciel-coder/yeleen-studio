import { useEffect, useId, useRef, useState } from 'react'
import {
  DRAMA_FORMAT, DRAMA_LIMITS as L, castTiles, dramaEpisodes, dramaExports, dramaFinishes, dramaFormat, dramaSpecs, dramaSubtitles, dramaTodoText,
  fichesLabel, insecables, secondsLabel, setTiles,
} from '../../lib/dramaData.js'
import Icon from '../../lib/icons.jsx'
import {
  NOT_WRITTEN_TEXT, SOON, episodeModels, episodeTodoText, isReady, nativeSound, progressText, readyCount, realExports, runDuration, runModelName,
  soonItems, stageMeta, withRuns,
} from '../../lib/episodeRun.js'
import { NO_EPISODES } from '../../lib/useEpisodes.js'
import useMedia from '../../lib/useMedia.js'
import { PHONE_MAX } from '../../lib/accountMenu.js'
import { mismatchText, seasonLabels, writtenText } from '../../lib/seasonWriter.js'
import useSeasonWriter from './useSeasonWriter.js'
import SaveState from './SaveState.jsx'
import { DRAMA } from './examples.js'
import ProjectPanel from './ProjectPanel.jsx'
import FormatSwitch from './FormatSwitch.jsx'
import CastGrid from './CastGrid.jsx'
import CheckList from './CheckList.jsx'
import Section from './Section.jsx'
import ChipRow from './ChipRow.jsx'
import Field from './Field.jsx'
import ItemPicker from './ItemPicker.jsx'
import DashedButton from './DashedButton.jsx'
import OptionList from './OptionList.jsx'
import ExportList from './ExportList.jsx'
import PlayerFrame from './PlayerFrame.jsx'
import EpisodeGrid from './EpisodeGrid.jsx'
import { EpisodeMontage, EpisodeRun, EpisodeScript, EpisodeSettings, montageAction, useEpisodeStep, useEpisodeVideo } from './EpisodeStep.jsx'
import '../../styles/chrome.css' // .sr-only
import '../../styles/project-kit.css'

/*
 * Série courte d'une production (`kind: 'drama'`, lib/useProduction.js, données de lib/dramaData.js) : le panneau à quatre étapes
 * (Bible, Casting, Épisodes, Montage) et sa scène, sur les vraies données du compte, comme le podcast (PodcastEditor.jsx). La série
 * d'exemple « Feu Ami » (examples.js, DRAMA) fournit les libellés, les règles, les deux cadres et ce qui en dépend.
 * Le cadre (9:16, le short drama ; 16:9, la série en épisodes) se choisit en haut du panneau et change le lecteur, la liste des
 * épisodes, les exports, la note du casting et les sous-titres par défaut.
 */

/**
 * Ce qui n'existe pas encore : la génération des fiches (personnages, décors). L'écriture de la saison (gratuite, lib/seasonWriter.js)
 * et la génération des épisodes (EpisodeStep.jsx, lib/useEpisodes.js) existent.
 */
export const DRAMA_SOON = 'La génération des fiches des personnages et des décors arrive bientôt : rien n’est lancé ni facturé. Ta série et tes réglages, eux, sont gardés.'

const EPISODES_SHOWN = 6 // la liste de la scène : six épisodes, le reste en « + 24 épisodes à écrire »
const PHONE = `(max-width:${PHONE_MAX}px)` // téléphone et tablette : une vue à la fois (Créer / Créations), comme Cinéma

export const seriesName = (title) => title.trim() || 'Ta série'
// Résumé d'un épisode (zone de texte, une seule ligne côté API) : Entrée n'ajoute pas de retour, un collage est remis à plat.
const noEnter = (ev) => { if (ev.key === 'Enter') ev.preventDefault() }
const flat = (v) => v.replace(/[\r\n]+/g, ' ')
// Identifiant d'un personnage ou d'un décor ajouté : « perso-9 », le premier libre.
const freeId = (prefix, items) => {
  const taken = new Set(items.map((it) => it.id))
  let k = items.length + 1
  while (taken.has(`${prefix}-${k}`)) k++
  return `${prefix}-${k}`
}

/**
 * Fiche d'un personnage ou d'un décor, ouverte sous sa grille : nom (cité dans les prompts en @Nom), rôle ou description. Le nom prend
 * le focus à l'ouverture ; « Fermer » rend le focus à la tuile, « Retirer » au corps du panneau.
 */
function Sheet({ list, item, onChange, onRemove, onClose }) {
  const cast = list === 'cast'
  const noun = cast ? 'personnage' : 'décor'
  return (
    <Section title={cast ? 'Fiche du personnage' : 'Fiche du décor'} className="pk-sheet"
      action={<button type="button" className="pk-mini" onClick={onClose}>Fermer</button>}>
      <Field label="Nom" value={item.name} maxLength={L.name} placeholder={cast ? 'Ex. Karim' : 'Ex. Tente'} autoComplete="off" autoFocus
        hint="Cité dans les prompts en @Nom." onChange={(v) => onChange({ name: v })} />
      {cast
        ? <Field label="Rôle" value={item.role} maxLength={L.role} placeholder="Ex. Le chef" autoComplete="off" onChange={(v) => onChange({ role: v })} />
        : <Field label="Description" value={item.desc} maxLength={L.setDesc} placeholder="Ex. La tente de briefing, la nuit" autoComplete="off" onChange={(v) => onChange({ desc: v })} />}
      <button type="button" className="pk-mini pk-remove" onClick={onRemove}>Retirer ce {noun}</button>
    </Section>
  )
}

/**
 * Panneau à quatre étapes (Bible, Casting, Épisodes, Montage) d'une série courte. Mêmes props que PodcastEditorPanel : `prod` (objet
 * de useProduction), `step`/`onStep`, `ep`/`onEp` (épisode choisi, partagé avec la scène), `notice`/`say` (message au-dessus de
 * l'action), `open`/`onOpen` (liste déroulante ouverte : 'unit' ou 'model'), `episodes` (lib/useEpisodes.js, partagé avec la scène),
 * `id`, `tabIndex`, `className` (au panneau), `backName` (nom accessible du retour, voir ProjectPanel).
 * En haut, la bascule de format (9:16 ou 16:9). L'écriture de la saison part du bouton en pointillé de la Bible et de l'action
 * tangerine (Bible, et Épisodes tant que la saison n'est pas écrite). Épisodes : « 1 prêt sur 30 », réglages (modèle, cadre et son,
 * résolution, durée), même pour un épisode pas encore écrit (comme la maquette), script de l'épisode, puis « Générer l'épisode N » à
 * son prix réel (EpisodeStep.jsx) ; sur téléphone, où la scène est dans l'autre vue, un lecteur compact de l'épisode sous le
 * sélecteur (comme la maquette SerieMobile). Montage : la vidéo assemblée se télécharge et se
 * partage ; sous-titres, habillage et exports en haute définition arrivent bientôt. Les fiches aussi.
 * Casting : une tuile ouvre la fiche du personnage ou du décor (nom et rôle), « + Personnage » et « + Décor » en ajoutent.
 */
export function DramaEditorPanel({ prod, episodes = NO_EPISODES, step, onStep, ep, onEp, notice, say, open = '', onOpen, onBack, backLabel = 'Vidéo', backName, id, tabIndex, className }) {
  const { doc, update, load } = prod
  const d = doc.data
  const soon = () => say(DRAMA_SOON)
  const setData = (fn) => update((x) => ({ ...x, data: fn(x.data) }))
  const setFormat = (k, v) => setData((x) => ({ ...x, format: { ...x.format, [k]: v } }))
  const setFlag = (k, fid, on) => setData((x) => ({ ...x, [k]: { ...x[k], [fid]: on } }))
  const setEpisode = (eid, patch) => setData((x) => ({ ...x, season: x.season.map((e) => (e.id === eid ? { ...e, ...patch } : e)) }))
  const ready = load === 'ready'
  const fmt = dramaFormat(d.format.ratio)
  const tall = fmt.id === '9:16'
  const stepNow = useRef(step)
  stepNow.current = step
  const refocus = useRef(null)
  const { write, writing, confirming } = useSeasonWriter({
    prod, step, say, kind: 'drama',
    // Comme le podcast : partie de la Bible sans saisie en cours, l'écriture ouvre l'étape Épisodes ; sinon l'annonce seule.
    onDone: (n, remaining, from) => {
      const at = document.activeElement
      const typing = at?.matches?.('input, textarea, select, [contenteditable="true"]')
      if (from != null && from !== 'units' && from === stepNow.current && !typing) {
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

  // Fiche ouverte à l'étape Casting : { list: 'cast' | 'sets', id }, fermée au changement d'étape.
  const [sheet, setSheet] = useState(null)
  useEffect(() => { setSheet(null) }, [step])
  const bodyRef = useRef(null) // corps du panneau (retour du focus après « Fermer » ou « Retirer »)
  const focusLater = (selector) => {
    const body = document.activeElement?.closest?.('.pk-body') ?? bodyRef.current
    bodyRef.current = body
    requestAnimationFrame(() => {
      const el = selector ? body?.querySelector(selector) : null
      ;(el ?? body)?.focus({ preventScroll: !el })
    })
  }
  const addItem = (list) => {
    const items = d[list]
    if (items.length >= (list === 'cast' ? L.cast : L.sets)) return
    const nid = freeId(list === 'cast' ? 'perso' : 'decor', items)
    setData((x) => ({ ...x, [list]: [...x[list], list === 'cast' ? { id: nid, name: '', role: '' } : { id: nid, name: '', desc: '' }] }))
    setSheet({ list, id: nid })
  }
  const editItem = (list, iid, patch) => setData((x) => ({ ...x, [list]: x[list].map((it) => (it.id === iid ? { ...it, ...patch } : it)) }))
  const closeSheet = () => {
    const at = sheet
    setSheet(null)
    if (at) focusLater(`.pk-tile[data-id="${CSS.escape(at.id)}"]`)
  }
  const removeItem = () => {
    if (!sheet) return
    const { list, id: iid } = sheet
    setData((x) => ({ ...x, [list]: x[list].filter((it) => it.id !== iid) }))
    setSheet(null)
    focusLater(null)
  }
  const sheetItem = sheet && d[sheet.list].find((it) => it.id === sheet.id)
  const sheetFor = (list) => sheet?.list === list && sheetItem && (
    <Sheet key={sheet.id} list={list} item={sheetItem} onChange={(patch) => editItem(list, sheet.id, patch)} onRemove={removeItem} onClose={closeSheet} />
  )

  // Titre et résumé de l'épisode choisi : repliés par défaut (la maquette n'a pas de champs), repliés de nouveau au changement d'étape.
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
  const labels = seasonLabels({ episodes: d.format.episodes, written: season.length, confirming })
  // Tous les épisodes (30 au plus), pour le sélecteur ; l'épisode choisi est celui de la scène, le premier s'il n'existe plus.
  // « 1 prêt sur 30 » à côté du sélecteur (comme la maquette) : les épisodes générés, sur toute la saison.
  const all = dramaEpisodes(d.format, L.season, season).items
  const eps = dramaEpisodes(d.format, L.season, season, { ready: readyCount(all, episodes.byId) })
  const index = Math.max(0, eps.items.findIndex((it) => it.id === ep))
  const cur = eps.items[index]
  const n = index + 1
  const written = cur?.status === 'written'
  const editId = useId()
  // Génération de l'épisode choisi (réglages, devis, script, action) et sa vidéo prête.
  const gen = useEpisodeStep({ eps: episodes, kind: 'drama', data: d, ep: cur?.id, n, say, step })
  const video = useEpisodeVideo(gen.e, `${seriesName(doc.title)} · Épisode ${n}.mp4`)
  // « Modifier dans la Bible » disparaît avec l'étape : le focus va au corps du panneau, qui reste (voir l'effet sur `step`).
  const toConcept = () => {
    refocus.current = document.activeElement?.closest?.('.pk-body') ?? null
    onStep('concept')
  }
  // Écrire la saison : gratuit (pas de prix, « Gratuit »). Épisodes : « Générer l'épisode N » au prix du serveur ; Montage :
  // télécharger la vidéo assemblée ; fiches : bientôt.
  const writes = step === 'concept' || (step === 'units' && !season.length)
  const cta = writes
    ? { label: writing ? 'Écriture de la saison…' : labels.cta, note: 'Gratuit', onClick: write, busy: writing, disabled: !ready }
    : step === 'cast' ? { label: fichesLabel(d.cast.length), price: DRAMA.price, note: SOON, onClick: soon, disabled: !ready }
      : !ready ? { label: step === 'units' ? `Générer l’épisode ${n}` : `Monter l’épisode ${n}`, disabled: true }
        : step === 'units' ? (written ? gen.cta : { label: `Générer l’épisode ${n}`, disabled: true, title: NOT_WRITTEN_TEXT }) // le corps dit déjà où l'écrire
          : montageAction({ eps: episodes, e: gen.e, n, video, onStep })
  // Résolution des exports : celle de la vidéo prête, sinon celle choisie pour la prochaine génération.
  const resolution = isReady(gen.e) ? gen.e.run?.resolution : gen.choice.resolution
  // Téléphone : le lecteur de la scène n'est pas à l'écran (vue « Créations ») ; l'étape Épisodes en montre un compact.
  const phone = useMedia(PHONE)
  const name = doc.title.trim()
  return (
    <ProjectPanel id={id} tabIndex={tabIndex} className={['pk-drama', className].filter(Boolean).join(' ')} title={DRAMA.title} icon={DRAMA.icon} tone={DRAMA.tone}
      phoneTitle={name || undefined} phoneTag={fmt.label.split(' · ')}
      onBack={onBack} backLabel={backLabel} backName={backName}
      aside={<SaveState load={load} save={prod.save} error={prod.error} outcome={prod.outcome} loadFailed="Ta série n’a pas pu être chargée." />}
      top={<FormatSwitch label="Format" options={DRAMA.formats.map((f) => ({ id: f.id, label: f.label }))} value={fmt.id} disabled={!ready} onChange={(v) => setFormat('ratio', v)} />}
      steps={DRAMA.steps} step={step} onStep={onStep} stepsLabel={DRAMA.stepsLabel} status={notice} cta={cta}>
      {load === 'loading' && <p className="pk-box muted">Chargement de ta série…</p>}
      {load === 'failed' && (
        <Section title="Série">
          <p className="pk-box muted">Ta série n’a pas pu être chargée. Vérifie ta connexion, puis réessaie.</p>
          <DashedButton onClick={prod.retry}>Réessayer</DashedButton>
        </Section>
      )}
      {ready && step === 'concept' && (
        <>
          <Field label="Nom de la série" value={doc.title} maxLength={L.title} placeholder="Ex. Feu Ami" autoComplete="off"
            onChange={(v) => update((x) => ({ ...x, title: v }))} />
          <Field label={DRAMA.concept.title} multiline rows={4} counter value={d.concept} maxLength={L.concept}
            placeholder="Qui, quel danger, quel secret ? Ex. Le capitaine Karim comprend que sa mission est un piège."
            onChange={(v) => setData((x) => ({ ...x, concept: v }))} />
          <Section title="Format" className="pk-format">
            <p className="pk-sublabel" aria-hidden="true">Épisodes par saison</p>
            <ChipRow label="Épisodes par saison" items={DRAMA_FORMAT.episodes.map((k) => ({ id: k, label: String(k) }))} value={d.format.episodes} onChange={(v) => setFormat('episodes', v)} />
            <p className="pk-sublabel" aria-hidden="true">Durée d’un épisode<span className="pk-unit-alt"> (secondes)</span></p>
            <ChipRow label="Durée d’un épisode" items={DRAMA_FORMAT.seconds.map((s) => ({ id: s, label: <>{s}<span className="pk-unit">{' '}s</span></>, title: `${s} s`, aria: `${s} secondes` }))}
              value={d.format.seconds} onChange={(v) => setFormat('seconds', v)} />
          </Section>
          {tall && <CheckList title={DRAMA.concept.rulesTitle} items={DRAMA.concept.rules} />}
          {/* Pendant l'écriture : désactivé sans perdre le focus (aria-disabled, clic ignoré). */}
          <DashedButton onClick={writing ? undefined : write} aria-disabled={writing || undefined} aria-busy={writing || undefined}>{labels.button}</DashedButton>
        </>
      )}
      {ready && step === 'cast' && (
        <>
          <CastGrid title="Personnages" meta={d.cast.length ? String(d.cast.length) : undefined} items={castTiles(d.cast)}
            addLabel={d.cast.length < L.cast ? DRAMA.castAdd : undefined} onAdd={() => addItem('cast')} onOpen={(cid) => setSheet({ list: 'cast', id: cid })} />
          {sheetFor('cast')}
          <CastGrid title="Décors" items={setTiles(d.sets)} addLabel={d.sets.length < L.sets ? DRAMA.setAdd : undefined}
            onAdd={() => addItem('sets')} onOpen={(sid) => setSheet({ list: 'sets', id: sid })} />
          {sheetFor('sets')}
          <p className="pk-note">{fmt.castNote}</p>
          <DashedButton onClick={soon}>{DRAMA.castAiLabel}</DashedButton>
        </>
      )}
      {ready && step === 'units' && cur && (
        <>
          <ItemPicker title="Épisode" unit={DRAMA.unit} items={withRuns(eps.items, episodes.byId)} value={cur.id} onChange={onEp} meta={eps.meta}
            footnote={mismatchText(season.length, d.format.episodes) ?? dramaTodoText(season.length, eps.total)} listLabel="Choisir un épisode"
            open={open === 'unit'} onOpenChange={(v) => onOpen?.(v ? 'unit' : '')} />
          {phone && <PanelPlayer e={gen.e} n={n} total={eps.total} name={seriesName(doc.title)} cur={cur} ratio={fmt.id} video={video} />}
          {/* Modèle, cadre et son, résolution, durée et découpage : aussi pour un épisode pas encore écrit, comme la maquette (le devis
              vient de la production, rien n'est demandé de plus). */}
          <EpisodeSettings eps={episodes} kind="drama" data={d} models={gen.models} choice={gen.choice} quote={gen.quote}
            specs={dramaSpecs(d.format.ratio, nativeSound(gen.choice.model))}
            onDuration={(v) => setFormat('seconds', v)} open={open === 'model'} onOpen={(v) => onOpen?.(v ? 'model' : '')} />
          {written ? (
            <>
              <EpisodeRun e={gen.e} />
              <EpisodeScript eps={episodes} kind="drama" ep={cur.id} n={n} model={gen.choice.model?.id} script={gen.script} say={say} step={step} />
            </>
          ) : <p className="pk-box muted">{episodeTodoText('drama', cur.summary)}</p>}
          {/* Titre et résumé de l'épisode (l'IA en part pour écrire le script) ; « Modifier dans la Bible » pour la saison entière. */}
          <Section title={`Épisode ${n}`} className="pk-ep-sum" action={<button type="button" className="pk-tlink" onClick={toConcept}>Modifier dans la Bible</button>}>
            {written && cur.summary && <p className="pk-note">{insecables(cur.summary)}</p>}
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
                        placeholder={'Que se passe-t-il, et comment l’épisode se termine-t-il ?'} onKeyDown={noEnter} onChange={(v) => setEpisode(season[index].id, { summary: flat(v) })} />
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
          <EpisodeMontage e={gen.e} n={n} title={cur.title} ratio={fmt.id} video={video} kind="drama" />
          {/* Pas encore fait (pas de ffmpeg) : visible, marqué « bientôt » ; les choix sont gardés pour plus tard. */}
          <Section title="Sous-titres incrustés" meta={SOON}>
            <ChipRow label="Sous-titres incrustés (bientôt)" items={DRAMA.subtitles.options} value={dramaSubtitles(d)} onChange={(v) => setData((x) => ({ ...x, subtitles: v }))} />
          </Section>
          <OptionList title={DRAMA.finishTitle} items={soonItems(dramaFinishes(d, { index, name: doc.title }))} onToggle={(fid, on) => setFlag('options', fid, on)} proPrice={DRAMA.price} />
          <ExportList title={DRAMA.exportsTitle} items={realExports(dramaExports(d), { resolution, ratio: fmt.id })} onToggle={(fid, on) => setFlag('exports', fid, on)} proPrice={DRAMA.price} />
        </>
      )}
    </ProjectPanel>
  )
}

/** Lecteur vide : le résumé de l'épisode s'il est écrit, sinon où l'écrire (comme la maquette : « Écris-le dans la Bible »). */
function EmptyEpisode({ n, summary }) {
  return summary
    ? <span className="pk-pl-wait"><span className="pk-pl-sum">{insecables(summary)}</span></span>
    : <>Épisode {n} pas encore écrit.<br />Écris-le dans la Bible, puis génère-le.</>
}

/**
 * Lecteur compact de l'épisode choisi, dans le panneau sur téléphone (maquette SerieMobile) : la vidéo prête s'y lit, avec la pastille
 * « Épisode 1 · 48 s » ; sinon ce que dit le lecteur de la scène (en cours, résumé, où l'écrire). Pas de légende : le sélecteur juste
 * au-dessus donne déjà le numéro et le titre. Au bureau, seul le lecteur de la scène existe.
 */
function PanelPlayer({ e, n, total, name, cur, ratio, video }) {
  const tall = ratio === '9:16'
  const ready = isReady(e)
  const dur = ready ? runDuration(e.run?.seconds, 'drama') : ''
  return (
    <PlayerFrame aspect={ratio} width={tall ? 200 : undefined} ready={ready} video={video ? e.video.url : undefined}
      onDownload={video?.download} onShare={video?.share} noun={DRAMA.player.noun} label={`${name}, épisode ${n} sur ${total}`}
      pill={[`Épisode ${n}`, dur].filter(Boolean).join(' · ')}
      emptyText={progressText(e) || <EmptyEpisode n={n} summary={cur?.summary} />} />
  )
}

/**
 * Scène d'une série courte : lecteur en attente (téléphone 9:16 de 338 px à gauche, liste des épisodes à droite ; en 16:9, lecteur
 * pleine largeur et grille de vignettes dessous), sur le décor de la série, avec son nom et le titre de l'épisode choisi (résumé au
 * centre s'il est écrit). Liste : six épisodes, « Écrit » ou « À écrire », le reste résumé (« + 24 épisodes à écrire »). Pas de
 * chapitres. `ep`, `onEp` : épisode choisi (synchronisé avec le sélecteur du panneau). `as` : élément racine.
 * `episodes` (lib/useEpisodes.js) : un épisode généré se lit dans le lecteur (Télécharger, Partager) ; la liste montre l'état des
 * générations (« En cours », « Prêt », « Échec »).
 */
export function DramaEditorStage({ prod, episodes = NO_EPISODES, ep, onEp, as: Tag = 'div', className = '', ...rest }) {
  const { doc } = prod
  const d = doc.data
  const name = seriesName(doc.title)
  const fmt = dramaFormat(d.format.ratio)
  const tall = fmt.id === '9:16'
  // Le lecteur suit l'épisode choisi, même au-delà des six de la liste (choisi dans le sélecteur du panneau).
  const { items, total } = dramaEpisodes(d.format, L.season, d.season)
  // « 1 prêt sur 30 » en tête de la liste, comme la maquette : les épisodes générés, sur toute la saison.
  const shown = dramaEpisodes(d.format, EPISODES_SHOWN, d.season, { ready: readyCount(items, episodes.byId) })
  const index = Math.max(0, items.findIndex((it) => it.id === ep))
  const cur = items[index]
  const e = cur ? episodes.byId[cur.id] ?? null : null
  const video = useEpisodeVideo(e, `${name} · Épisode ${index + 1}.mp4`)
  const running = progressText(e)
  // « 48 s · prêt · généré avec Happy Wan » : le modèle de la génération, s'il est connu (sinon « 720p · 60 s · prêt »).
  const by = isReady(e) ? runModelName(e.run, episodeModels(episodes.view, 'drama')) : null
  return (
    <Tag className={`pk-stage pk-drama-stage${className ? ` ${className}` : ''}`} {...rest}>
      <div className={`pk-split${tall ? ' tall' : ''}`}>
        <PlayerFrame aspect={fmt.id} frame={tall ? DRAMA.player.frame : undefined} width={tall ? DRAMA.player.width : undefined} ready={isReady(e)}
          video={video ? e.video.url : undefined} onDownload={video?.download} onShare={video?.share}
          noun={DRAMA.player.noun} label={`${name}, épisode ${index + 1} sur ${total}`} eyebrow={`${name} · Épisode ${index + 1} sur ${total}`} title={cur?.title}
          meta={stageMeta(e, cur?.status === 'written' ? `${secondsLabel(d.format.seconds)} · écrit, pas encore généré` : 'Pas encore écrit', 'drama', { by })}
          emptyText={running || <EmptyEpisode n={index + 1} summary={cur?.summary} />} />
        <EpisodeGrid title="Épisodes" unit={DRAMA.unit} items={withRuns(shown.items, episodes.byId)} value={cur?.id} onChange={onEp} meta={shown.meta}
          layout={tall ? 'rows' : 'grid'} columns={6} more={shown.more ?? undefined} />
      </div>
    </Tag>
  )
}
