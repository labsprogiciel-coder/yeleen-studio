import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ApiError } from './api.js'
import { useJobs } from './jobs.jsx'
import { episodesAvailable, generateEpisode, listEpisodes, productionWrite, saveEpisodeScript, seenProductionWrite, writeEpisodeScript } from './productions.js'
import {
  byId, episodeErrorText, episodeSeconds, episodesLoaded, isReady, isRunning, keepAcrossRead, loadRetryDelay, pollEvery, requestIds, savedFields, scriptErrorText, scriptWrittenText, settledText,
} from './episodeRun.js'
import { leaveGate, scriptSaver } from './episodeScripts.js'
import {
  ackTitles, awaitedScript, followWrite, isFinished, isOutcome, isPending, isStopped, recentIds, refusedWrites, resumeWrite, scriptPlan, settledWrites, writeError,
} from './aiWrites.js'
import { readEpisode } from './progress.js'

// Refus du lancement demandé avec un script (`launch` d'une écriture de vidéo faceless), en erreur d'API : même texte qu'un refus direct.
const refusal = (l) => (l && l.ok === false ? new ApiError(l.status ?? 0, l) : null)

// Écritures de script dont le titre a déjà été remis au panneau (pour la page : un panneau rouvert ne le remet pas une seconde fois).
const titledWrites = recentIds()

/**
 * Les épisodes générés d'une production (podcast ou série courte), partagés par le panneau et la scène : état de chaque épisode (script,
 * génération, vidéo) lu sur l'API, devis des modèles, scripts en cours d'écriture, lancement. Les règles et les textes sont dans
 * lib/episodeRun.js (pur) et l'envoi différé des scripts dans lib/episodeScripts.js.
 *
 * `prod` : l'objet de useProduction ; `kind` : 'podcast' | 'drama' | 'faceless' | 'conte' ; `say(texte)` : annonces (vidéo prête, échec d'une
 * génération suivie, issue d'une écriture de script reprise). `onTitle(ep, titre)` (formats racontés, lib/tales.js) : le titre que
 * l'IA propose avec un script qu'elle vient d'écrire (écriture lancée ici, reprise, ou retrouvée terminée), à poser sur l'épisode ;
 * `onTitle(ep, titre, { launched: true })` : la vidéo est déjà lancée avec ce titre.
 * Vidéo faceless : `writeScript(ep, { model, launch })` demande aussi la génération une fois le script écrit (« Générer la vidéo » en un
 * clic, faite par le serveur, page ouverte ou non) ; son issue revient avec l'écriture (`launch`).
 * Rend { available, load, loaded, view, byId, picked, setPicked, scripts, setScript, writing, writeScript, launching, generate, refresh, leave }.
 * - Lecture : à l'ouverture, puis quand la durée, le cadre ou la saison enregistrés changent (le devis du serveur suit la production
 *   enregistrée), et toutes les 15 s (60 s onglet masqué) tant qu'un épisode est en cours ; plus rien quand rien ne tourne.
 * - `loaded` : les épisodes enregistrés sont connus (lus, ou production que le serveur n'a pas encore ou vient de recevoir d'ici, voir
 *   `episodesLoaded`). Tant que c'est faux (lecture en route, `load` 'loading' ; ou ratée, `load` 'failed'), rien ne s'écrit ni ne se
 *   lance : le panneau ferme le champ du script et le dit. Une lecture ratée repart toute seule (2 s, 5 s, 15 s, puis toutes les
 *   30 s), au retour du réseau et au retour sur l'onglet ; `refresh()` la relance à la main.
 * - Une lecture partie avant une frappe ou un enregistrement arrive avec l'ancien script : il ne remplace pas le champ (voir
 *   `mark`/`since` dans lib/episodeScripts.js), sinon la frappe suivante enregistrerait l'ancien texte.
 * - « Écrire le script avec l'IA » se fait côté serveur et se suit (lib/aiWrites.js) : une coupure du réseau pendant l'attente ne
 *   perd plus le script. Chaque lecture rend aussi les écritures de la production (`view.writes`) : une écriture de script en cours
 *   que cette page ne suit pas (lancée avant une coupure, un rechargement, ou ailleurs) est reprise comme si elle était partie d'ici
 *   (`writing` : champ fermé, lancement éteint ; script posé dans le champ et annoncé à la fin), sauf si elle a déjà été suivie ici
 *   jusqu'à son issue (lecture partie pendant l'écriture, arrivée après) ; une écriture terminée sans accusé de réception a déjà
 *   son script dans la lecture : seul l'accusé part (un échec est annoncé une fois). Démontage : plus aucune relecture, l'écriture
 *   continue côté serveur.
 * - Écriture dont l'issue reste inconnue (demande restée sans réponse, attente abandonnée : `write_pending`) : le serveur a peut-être
 *   réécrit le script, donc le texte du champ reste retenu (ni « Retour » ni le démontage ne l'envoient, il écraserait celui de
 *   l'IA) et les épisodes sont relus jusqu'à une lecture réussie, qui tranche (`awaitedScript`) : script de l'IA posé dans le champ
 *   et annoncé, écriture en cours reprise, ou texte tapé rendu à l'envoi si rien n'a été réécrit (échec, demande jamais arrivée).
 *   Seul le texte d'avant le clic est retenu : une frappe pendant cette attente le rend à l'envoi tout de suite (« Retour » et le
 *   démontage l'enregistrent comme d'habitude), et le script de l'IA ne passe plus par-dessus (une écriture encore en cours, elle,
 *   est reprise comme toute écriture en cours : le serveur réécrira le script de toute façon).
 * - Sans API (moteur simulé) : `available` faux, rien n'est lu, envoyé ni facturé ; le panneau le dit.
 */
export default function useEpisodes(prod, kind, { say, onTitle } = {}) {
  const available = episodesAvailable()
  const jobs = useJobs() ?? {}
  const wallet = useRef(jobs)
  wallet.current = jobs
  const announce = useRef(say)
  announce.current = say
  const titled = useRef(onTitle)
  titled.current = onTitle
  // Titre proposé avec le script (`title`, absent quand il n'est pas utilisable) : remis au panneau, qui décide de le poser.
  const giveTitle = (ep, title, launched = false) => { if (typeof title === 'string' && title.trim()) titled.current?.(ep, title, { launched }) }
  const prodRef = useRef(prod)
  prodRef.current = prod
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

  const [load, setLoad] = useState(available ? 'idle' : 'off') // 'idle' | 'loading' | 'ready' | 'failed' | 'off'
  const [view, setView] = useState(null) // la dernière réponse de GET …/episodes, sans les épisodes
  const [episodes, setEpisodes] = useState({}) // id → épisode
  const [picked, setPicked] = useState(null) // { model, resolution } choisis dans le panneau (null : ceux par défaut)
  const [scripts, setScripts] = useState({}) // id → { text, state, error }
  const [writing, setWriting] = useState(null) // épisode dont l'IA écrit le script
  const [launching, setLaunching] = useState(null) // épisode en cours de lancement
  const known = useRef({}) // épisodes connus (annonce d'une génération terminée)

  // Production née dans cette page (elle n'avait pas d'id, le serveur vient de lui en donner un) : aucun script enregistré à attendre.
  const origin = useRef({ blank: false, born: null })
  if (prod.load === 'ready') {
    if (prod.id == null) origin.current.blank = true
    else if (origin.current.blank) origin.current = { blank: false, born: prod.id }
  }
  const loaded = available && prod.load === 'ready' && episodesLoaded({ load, id: prod.id, born: origin.current.born })
  const loadedRef = useRef(loaded)
  loadedRef.current = loaded

  // Un épisode reçu : il remplace l'ancien ; `fields` : seulement ces champs (les routes du script ne relisent pas la génération).
  const put = useCallback((e, fields = null) => {
    if (!e?.id) return
    setEpisodes((m) => ({ ...m, [e.id]: fields ? { ...(m[e.id] ?? { id: e.id, status: e.status ?? 'idle' }), ...fields } : readEpisode(e, m[e.id]) }))
  }, [])

  const refreshRef = useRef(null) // la relecture (définie plus bas), pour l'enregistrement du script
  // Date (`scriptAt`) du script le plus récent que cette page connaît de chaque épisode (lectures, enregistrements, scripts de l'IA) :
  // le repère d'une écriture dont l'issue reste inconnue (un script daté d'après est celui qu'elle a écrit).
  const scriptAts = useRef({})
  const noteScript = useCallback((ep, e) => {
    const at = Number(e?.scriptAt) || 0
    if (at > (scriptAts.current[ep] ?? 0)) scriptAts.current[ep] = at
  }, [])
  const saver = useMemo(() => scriptSaver({
    async save(ep, text) {
      const id = await prodRef.current.sync()
      if (!id) throw new ApiError(0, { error: 'not_saved' })
      const r = await saveEpisodeScript(id, ep, text)
      noteScript(ep, r.episode)
      if (alive.current) put(r.episode, savedFields(r.episode))
      // Relance refusée tant qu'une partie refusée pour son contenu n'a pas changé : le serveur relit le script enregistré.
      if (alive.current && known.current[ep]?.resume?.refused?.length) refreshRef.current?.()
    },
    onChange: (ep, s) => { if (alive.current) setScripts((m) => ({ ...m, [ep]: s })) },
  }), [put, noteScript, kind])
  useEffect(() => () => saver.stop(), [saver])

  /*
   * Lancement fait par le serveur après le script (`launch`) : accepté, l'épisode est montré en cours tout de suite puis relu, et le
   * solde suit ; refusé, seul le solde est mis à jour (le script, lui, est gardé).
   */
  const heedLaunch = useCallback((ep, launch) => {
    if (!launch || !alive.current) return
    if (Number.isFinite(launch.balance)) wallet.current.syncBalance?.(launch.balance)
    else if (launch.ok) wallet.current.reloadWallet?.()
    if (!launch.ok) return
    ids.current?.settle()
    put({ id: ep, status: 'busy' }, { status: 'busy', readAt: null }) // avancement inconnu jusqu'à la relecture
    known.current = { ...known.current, [ep]: { ...known.current[ep], id: ep, status: 'busy' } }
    refreshRef.current?.()
  }, [put])

  /*
   * Écriture du script de `ep` par l'IA, suivie jusqu'à son issue (lib/aiWrites.js), champ fermé pendant ce temps (`writing`) : celle
   * lancée ici (`run` envoie la demande) ou une écriture en cours retrouvée dans `view.writes` (`run` la reprend ; `known` : son id).
   * Rend { ok, remaining, title? } ou { ok: false, error }. Le script écrit remplace celui du champ.
   */
  const busyWrite = useRef(false) // une écriture est suivie ici : un seul envoi, une seule reprise
  const ownWrite = useRef(null) // son id, une fois connu : les lectures ne la font pas reprendre une seconde fois
  const toldFailed = useRef(new Set()) // écritures dont l'échec a déjà été annoncé ici (l'accusé de réception peut se perdre)
  const reread = useRef(new Set()) // écritures terminées pour lesquelles une lecture plus ancienne a déjà été refaite
  // Épisodes dont l'écriture est restée sans issue connue : { at: `scriptAt` connu au clic, mark: repère du champ à l'abandon, after:
  // numéro de la dernière lecture partie avant }. Leur texte reste retenu (`hold`) et les épisodes sont relus (`awaited`) jusqu'à ce
  // qu'une lecture partie après tranche (`heedWrites` ; une lecture déjà en route ne sait rien de la demande, elle ne décide pas).
  const awaiting = useRef(new Map())
  const seq = useRef(0) // numéro de la dernière lecture des épisodes partie
  const [awaited, setAwaited] = useState(false)
  const moreWrites = useRef(false) // une autre écriture de script court pendant celle qui est suivie (autre onglet, autre épisode)
  const writeIo = useCallback((id) => ({ get: (w, o) => productionWrite(id, w, o), seen: (w) => seenProductionWrite(id, w), active: () => alive.current }), [])
  const trackWrite = useCallback(async (ep, run, known = null) => {
    let wid = known
    busyWrite.current = true
    ownWrite.current = known
    setWriting(ep)
    // Épisode déjà sans issue connue (nouvel essai, ou reprise de son écriture) : son repère reste celui du premier clic.
    let base = awaiting.current.get(ep)?.at ?? null
    const pendingBefore = base != null
    awaiting.current.delete(ep)
    try {
      await saver.hold(ep) // aucun enregistrement en retard ne doit écraser le script de l'IA
      base ??= scriptAts.current[ep] ?? 0 // après l'envoi en route : son script est celui d'ici, pas celui de l'IA
      const r = await run((w) => { wid = w.id; ownWrite.current = w.id })
      if (wid != null) settledWrites.add(wid)
      saver.server(ep, r.script ?? r.episode?.script ?? '', { force: true })
      noteScript(ep, r.episode)
      if (alive.current) put(r.episode, savedFields(r.episode))
      if (alive.current) {
        giveTitle(ep, r.title, Boolean(r.launch?.ok))
        if (wid != null) titledWrites.add(wid)
        if (r.brief) setView((v) => ({ ...v, briefs: { ...v?.briefs, [ep]: r.brief } }))
        heedLaunch(ep, r.launch)
      }
      return { ok: true, remaining: r.remaining, title: typeof r.title === 'string' ? r.title : undefined, ...(r.launch ? { launch: r.launch } : {}) }
    } catch (error) {
      const stopped = isStopped(error)
      // Relectures sans réponse (réseau, API), ou demande restée sans réponse (réseau coupé : elle a pu arriver quand même) :
      // l'écriture, si elle existe, continue côté serveur et réécrira le script. De même pour une écriture connue dont la relecture
      // est refusée sans rien dire d'elle (session perdue, 5xx) : seuls un échec dit par le serveur ou un 404 la disent close.
      const unknown = isPending(error) || error?.body?.error === 'unreachable' || (wid != null && !stopped && !isOutcome(error) && error?.status !== 404)
      // Échec dit par le serveur : l'écriture est close. Une relecture refusée (session perdue) ne dit rien d'elle : pas close.
      if (wid != null && isOutcome(error)) { toldFailed.current.add(wid); settledWrites.add(wid) }
      // Refus qui dure : reprise à la lecture suivante, deux refus au plus (pas à chaque lecture, l'erreur redite à chaque fois).
      else if (wid != null && !stopped && !isPending(error)) refusedWrites.note(wid)
      if (!stopped && (unknown || pendingBefore)) {
        // Issue inconnue (ou celle d'un essai précédent toujours inconnue) : le texte tapé reste retenu, il écraserait le script de
        // l'IA. Les épisodes sont relus jusqu'à une lecture réussie, qui reprend l'écriture, ramène son script ou rend le texte.
        awaiting.current.set(ep, { at: base ?? scriptAts.current[ep] ?? 0, mark: saver.mark(), after: seq.current })
        if (alive.current) setAwaited(true)
      } else saver.release(ep) // échec net (dit par le serveur, ou demande refusée) : rien ne sera réécrit, le texte tapé peut repartir
      return { ok: false, error }
    } finally {
      ownWrite.current = null
      busyWrite.current = false
      if (alive.current) setWriting(null)
      // Une seule écriture est suivie à la fois : s'il en courait une autre, les épisodes sont relus pour la reprendre à son tour.
      if (alive.current && moreWrites.current) { moreWrites.current = false; refreshRef.current?.() }
    }
  }, [saver, put, noteScript, heedLaunch])

  // Écritures de script rendues par une lecture des épisodes (`next` : ses épisodes, `my` : son numéro). Rend vrai s'il faut relire.
  const heedWrites = useCallback((id, writes, next, my) => {
    // Épisodes sans issue connue : cette lecture la donne (sauf écriture encore en cours, reprise plus bas ou à une lecture suivante).
    for (const [ep, held] of [...awaiting.current]) {
      if (my <= held.after) continue
      const out = awaitedScript(writes, ep, { base: held.at, scriptAt: next[ep]?.scriptAt, touched: saver.changedSince(ep, held.mark) })
      if (out.wait) continue
      awaiting.current.delete(ep)
      if (out.write) {
        // Terminée pendant que la page ne la suivait plus : son script, posé et annoncé comme celui d'une écriture suivie jusqu'au bout.
        const w = out.write
        settledWrites.add(w.id)
        reread.current.add(w.id) // le script vient de l'écriture elle-même : aucune relecture à refaire pour lui
        saver.server(ep, w.script ?? w.episode?.script ?? '', { force: true })
        noteScript(ep, w.episode)
        put({ id: ep, ...w.episode }, savedFields(w.episode))
        // Titre proposé par l'écriture : jamais sur un épisode déjà lancé (une génération partie d'ailleurs, vue par cette lecture).
        if (w.launch?.ok || !next[ep]?.run) giveTitle(ep, w.title, Boolean(w.launch?.ok))
        titledWrites.add(w.id)
        if (w.brief) setView((v) => ({ ...v, briefs: { ...v?.briefs, [ep]: w.brief } }))
        if (!w.launch) announce.current?.(scriptWrittenText(w.remaining))
        else if (!w.launch.ok) announce.current?.(episodeErrorText(refusal(w.launch), { kind }))
        else ids.current?.settle()
      } else if (out.take) saver.server(ep, next[ep]?.script ?? '', { force: true })
      else saver.release(ep)
    }
    const plan = scriptPlan(writes, next, {
      skip: ownWrite.current, busy: busyWrite.current, told: (wid) => toldFailed.current.has(wid), reread: (wid) => reread.current.has(wid),
      settled: (wid) => settledWrites.has(wid) || refusedWrites.spent(wid),
    })
    // Lecture faite juste avant que l'écriture n'enregistre son script : il n'y est pas encore, une relecture (l'accusé part après).
    for (const wid of plan.reread) reread.current.add(wid)
    for (const w of plan.failures) {
      toldFailed.current.add(w.id)
      announce.current?.(scriptErrorText(writeError(w), { kind }))
    }
    // Terminée sans que la page la suive (fermée, « Retour », rechargée) : son titre est remis comme celui d'une écriture suivie,
    // avant l'accusé (le panneau ne le pose que sur un conte sans titre ni génération).
    for (const t of ackTitles(writes, plan.ack, { episodes: next, given: (wid) => titledWrites.has(wid) })) giveTitle(t.ep, t.title, Boolean(t.launched))
    // Lancement refusé pendant que la page était fermée (solde, prix changé…) : dit une fois ; le script est là, il suffit de relancer.
    for (const w of Array.isArray(writes) ? writes : []) {
      if (w?.launch?.ok === false && plan.ack.includes(w.id) && !titledWrites.has(w.id) && !isRunning(next[w.ep])) announce.current?.(episodeErrorText(refusal(w.launch), { kind }))
    }
    for (const wid of plan.ack) {
      titledWrites.add(wid)
      seenProductionWrite(id, wid).catch(() => { /* au mieux : il repart à la prochaine lecture */ })
    }
    const running = plan.resume
    const followed = running?.id ?? ownWrite.current
    moreWrites.current = (busyWrite.current || Boolean(running)) && (Array.isArray(writes) ? writes : []).some((w) => w && w.name === 'script' && !isFinished(w) && w.id !== followed)
    if (running) {
      trackWrite(running.ep, () => resumeWrite({ write: running, ...writeIo(id) }), running.id).then((r) => {
        if (!alive.current || isStopped(r.error)) return
        const no = refusal(r.launch)
        if (r.launch?.ok) return // la vidéo est en cours : le panneau le montre
        announce.current?.(no ? episodeErrorText(no, { kind }) : r.ok ? scriptWrittenText(r.remaining) : scriptErrorText(r.error, { kind }))
      })
    }
    return plan.reread.length > 0
  }, [kind, saver, put, noteScript, trackWrite, writeIo])

  // Lecture : la plus récente l'emporte ; annonce les générations suivies qui viennent de finir et relit le solde (remboursements).
  const refresh = useCallback(async () => {
    const id = prodRef.current.id
    if (!available || id == null) return
    const my = ++seq.current
    const mark = saver.mark() // ce qui change ici après ce repère est plus récent que cette lecture
    setLoad((l) => (l === 'ready' ? l : 'loading'))
    try {
      const r = await listEpisodes(id)
      if (!alive.current || my !== seq.current || prodRef.current.id !== id) return
      const { episodes: list, ...rest } = r ?? {}
      const readAt = Date.now() // l'âge des clips est celui de cette lecture (lib/progress.js)
      const next = byId(list)
      setView(rest)
      // Script tapé, enregistré ou écrit par l'IA pendant la lecture : celui de la réponse est l'ancien (voir keepAcrossRead).
      setEpisodes((m) => {
        const out = {}
        for (const e of Object.values(next)) {
          const was = m[e.id]
          const read = readEpisode(e, was, readAt)
          out[e.id] = was && saver.changedSince(e.id, mark) ? keepAcrossRead(was, read) : read
        }
        return out
      })
      setLoad('ready')
      for (const e of Object.values(next)) saver.server(e.id, e.script ?? '', { since: mark })
      let settled = false
      for (const e of Object.values(next)) {
        const before = known.current[e.id]
        if (isRunning(before) && !isRunning(e)) {
          settled = true
          const season = prodRef.current.doc?.data?.season ?? []
          const n = season.findIndex((x) => x.id === e.id) + 1
          const text = n > 0 ? settledText(e, n, kind) : ''
          if (text) announce.current?.(text)
        }
      }
      known.current = next
      if (settled) wallet.current.reloadWallet?.()
      const again = heedWrites(id, rest.writes, next, my)
      for (const e of Object.values(next)) noteScript(e.id, e)
      // Cette lecture dit où en sont les écritures : celle dont on ne savait plus rien est reprise, son script est là, ou le texte
      // tapé est rendu. Il ne reste à relire que pour un épisode dont l'écriture court encore sans pouvoir être reprise maintenant,
      // ou dont cette lecture, partie trop tôt, ne dit rien.
      setAwaited(awaiting.current.size > 0)
      if (again) refreshRef.current?.()
    } catch {
      if (alive.current && my === seq.current) setLoad((l) => (l === 'ready' ? l : 'failed'))
    }
  }, [available, saver, kind, heedWrites])
  refreshRef.current = refresh
  useEffect(() => { known.current = episodes }, [episodes])

  // Ouverture (production chargée et enregistrée), puis relecture quand ce qui fait le devis ou le « périmé » change, une fois enregistré.
  const d = prod.doc?.data
  const fmtKey = d ? `${d.format?.minutes}|${d.format?.seconds}|${d.format?.ratio}|${(d.season ?? []).map((e) => `${e.id}:${e.title}:${e.summary}:${(e.files ?? []).join(',')}`).join('|')}` : ''
  const fetched = useRef(null)
  useEffect(() => {
    if (!available || prod.load !== 'ready' || prod.id == null) return
    const first = fetched.current?.id !== prod.id
    if (!first && (fetched.current.key === fmtKey || prod.save !== 'saved')) return
    const t = setTimeout(() => { fetched.current = { id: prod.id, key: fmtKey }; refresh() }, first ? 0 : 300)
    return () => clearTimeout(t)
  }, [available, prod.load, prod.id, prod.save, fmtKey, refresh])

  // Lecture ratée avant d'avoir rien lu (réseau coupé à l'ouverture) : elle repart toute seule, de plus en plus espacée, et tout de
  // suite au retour du réseau ou sur l'onglet. Sans cela le champ du script resterait fermé jusqu'à la réouverture du projet.
  const failures = useRef(0)
  useEffect(() => {
    if (load === 'ready') failures.current = 0
    if (load !== 'failed') return
    const hidden = () => typeof document !== 'undefined' && document.hidden
    const again = () => { failures.current += 1; refresh() }
    const t = hidden() ? null : setTimeout(again, loadRetryDelay(failures.current))
    const onBack = () => { if (!hidden()) { clearTimeout(t); again() } }
    window.addEventListener('online', onBack)
    document.addEventListener('visibilitychange', onBack)
    return () => { clearTimeout(t); window.removeEventListener('online', onBack); document.removeEventListener('visibilitychange', onBack) }
  }, [load, refresh])

  // Suivi tant qu'un épisode tourne, ou qu'une écriture de script continue peut-être sans que la page la suive (`awaited`, jusqu'à
  // la lecture réussie qui tranche) : relecture régulière, et tout de suite au retour sur l'onglet.
  const running = awaited || Object.values(episodes).some(isRunning)
  useEffect(() => {
    if (!running) return
    let t = null
    const hidden = () => typeof document !== 'undefined' && document.hidden
    const next = () => { t = setTimeout(async () => { await refresh(); if (alive.current) next() }, pollEvery(hidden())) }
    const onShow = () => { if (!hidden()) { clearTimeout(t); refresh().then(() => { if (alive.current) { clearTimeout(t); next() } }) } }
    next()
    document.addEventListener('visibilitychange', onShow)
    return () => { clearTimeout(t); document.removeEventListener('visibilitychange', onShow) }
  }, [running, refresh])

  /**
   * Le script tapé dans le champ : affiché tout de suite, enregistré après un court calme. Rien tant que les épisodes ne sont pas lus.
   * Épisode dont l'écriture est restée sans issue connue : ce qui est tapé maintenant est plus récent que la demande, il n'est plus
   * retenu (la lecture qui tranche le verra changé, `touched`, et ne posera pas le script de l'IA par-dessus).
   */
  const setScript = useCallback((ep, text) => {
    if (!available || !loadedRef.current) return
    if (awaiting.current.has(ep)) saver.release(ep)
    saver.edit(ep, text)
  }, [available, saver])

  /**
   * « Écrire le script avec l'IA » : { ok, remaining, title? } ou { ok: false, error }. Le script écrit remplace celui du champ. `error`
   * `write_pending` : la page a cessé d'attendre, l'écriture continue et son script arrivera par la lecture des épisodes (de même
   * après une demande restée sans réponse, `unreachable`, si elle était arrivée au serveur).
   * `launch` ({ resolution, expectedCost, files? }, vidéo faceless) : le serveur lance la vidéo dès le script écrit. Accepté : `launch.ok`
   * dans le résultat. Refusé : { ok: false, error, written: true, title? }, le script est gardé et un nouveau clic relance sans le réécrire.
   */
  const ids = useRef(null)
  ids.current ??= requestIds()
  // Production enregistrée, avant une action payante : son id. Refus si elle ne l'est pas, ou si la version d'un autre appareil vient de
  // remplacer celle de l'écran (`since` : prod.conflicts() au clic) : on paierait une autre demande que celle affichée.
  const settled = useCallback(async (since) => {
    const id = await prodRef.current.sync()
    if (!id) throw new ApiError(0, { error: 'not_saved' })
    if ((prodRef.current.conflicts?.() ?? 0) !== since) throw new ApiError(0, { error: 'changed_elsewhere' })
    return id
  }, [])
  const writeScript = useCallback(async (ep, { model, launch = null, asked, since = prodRef.current.conflicts?.() ?? 0 } = {}) => {
    if (busyWrite.current) return { ok: false, error: 'busy_local' }
    if (!loadedRef.current) return { ok: false, error: 'not_loaded' } // le script enregistré n'est pas encore connu : rien ne le remplace
    const r = await trackWrite(ep, async (onWrite) => {
      const id = await settled(launch ? since : prodRef.current.conflicts?.() ?? 0)
      // Même demande tant qu'elle n'a pas été acceptée : un nouvel essai après une coupure ne lance pas deux vidéos.
      const { english: _, ...same } = launch ?? {}
      const ask = launch && { requestId: ids.current.take({ id, ep, model, by: 'script', asked, ...same }), ...launch }
      return followWrite({ start: () => writeEpisodeScript(id, ep, { model, ...(ask ? { launch: ask } : {}) }), onWrite, ...writeIo(id) })
    })
    const no = refusal(r.launch)
    if (no) return { ok: false, error: no, written: true, title: r.title }
    // Panneau fermé pendant l'attente : rien à annoncer (comme un clic ignoré), l'écriture continue côté serveur.
    return !r.ok && isStopped(r.error) ? { ok: false, error: 'busy_local' } : r
  }, [trackWrite, writeIo, settled])

  /**
   * Lance (ou relance) la génération : { model, resolution, expectedCost, fresh } ; le script en attente est enregistré d'abord. Rend
   * { ok: true, mode, cost } ou { ok: false, error } (ApiError). Les réglages identiques réutilisent la même demande tant qu'elle n'a pas
   * été acceptée : un nouvel essai après une coupure ne facture pas deux fois. `files` : fichiers joints ([{ kind, url }], faceless) ; `asked` :
   * ce qui est demandé (texte, script, style…) ; `redo` : le rang d'une séquence à refaire, seule ; pour qu'une autre demande aux mêmes réglages ne passe pas pour la même.
   */
  const busyLaunch = useRef(false)
  const generate = useCallback(async (ep, { model, resolution, expectedCost, fresh = false, redo = null, files = [], english, asked, since = prodRef.current.conflicts?.() ?? 0 }) => {
    if (busyLaunch.current) return { ok: false, error: 'busy_local' }
    if (!loadedRef.current) return { ok: false, error: 'busy_local' } // épisodes pas encore lus : l'action est éteinte, rien n'est lancé
    busyLaunch.current = true
    setLaunching(ep)
    try {
      const saved = await saver.flush(ep)
      if (saved.state === 'error') throw saved.error ?? new ApiError(0, { error: 'not_saved' })
      const id = await settled(since)
      const spec = { model, resolution, expectedCost, ...(fresh ? { fresh: true } : {}), ...(redo != null ? { redo } : {}), ...(files.length ? { files } : {}) }
      const requestId = ids.current.take({ id, ep, asked, ...spec })
      const r = await generateEpisode(id, ep, { requestId, ...spec, ...(english ? { english } : {}) })
      ids.current.settle()
      if (alive.current) {
        put(r.episode)
        known.current = { ...known.current, [ep]: r.episode }
      }
      wallet.current.syncBalance?.(r.balance)
      return { ok: true, mode: r.mode ?? 'fresh', cost: r.cost, episode: r.episode, replay: Boolean(r.replay) }
    } catch (error) {
      const b = error?.body ?? {}
      if (b.episode && alive.current) put(b.episode)
      if (Number.isFinite(b.balance)) wallet.current.syncBalance?.(b.balance)
      if (b.error === 'price_changed') refresh()
      return { ok: false, error }
    } finally {
      busyLaunch.current = false
      if (alive.current) setLaunching(null)
    }
  }, [saver, put, refresh, settled])

  /**
   * « Retour » : `leave(go, stay)` enregistre d'abord les scripts pas encore enregistrés, puis appelle `go()` (quitter) ou, au premier
   * échec, `stay()` (le panneau reste ouvert, le texte dans son champ) ; un nouveau « Retour » réessaie puis quitte. Un clic pendant
   * l'attente est ignoré, et rien n'est appelé si le projet a été fermé entre-temps (lib/episodeScripts.js, leaveGate).
   */
  const gate = useMemo(() => leaveGate(() => saver.flushAll()), [saver])
  const leave = useCallback(async (go, stay) => {
    const ok = available ? await gate() : true
    if (ok == null || !alive.current) return
    if (ok) go?.()
    else stay?.()
  }, [available, gate])

  return { available, load, loaded, view, byId: episodes, picked, setPicked, scripts, setScript, writing, writeScript, launching, generate, refresh, leave, isReady }
}

/** Sans le hook (scène ou panneau rendus seuls, tests d'intégration) : rien de lancé, rien d'affiché. */
export const NO_EPISODES = Object.freeze({
  available: false, load: 'off', loaded: false, view: null, byId: {}, picked: null, setPicked: () => {}, scripts: {}, setScript: () => {}, writing: null,
  writeScript: async () => ({ ok: false, error: 'unavailable' }), launching: null, generate: async () => ({ ok: false, error: 'unavailable' }), refresh: async () => {},
  leave: async (go) => { go?.() }, isReady,
})
