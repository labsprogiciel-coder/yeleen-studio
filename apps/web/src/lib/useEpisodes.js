import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ApiError } from './api.js'
import { useJobs } from './jobs.jsx'
import { episodesAvailable, generateEpisode, listEpisodes, productionWrite, saveEpisodeScript, seenProductionWrite, writeEpisodeScript } from './productions.js'
import {
  byId, episodeSeconds, episodesLoaded, isReady, isRunning, loadRetryDelay, pollEvery, requestIds, scriptErrorText, scriptFields, scriptWrittenText, settledText,
} from './episodeRun.js'
import { leaveGate, scriptSaver } from './episodeScripts.js'
import { followWrite, isPending, isStopped, resumeWrite, scriptPlan, writeError } from './aiWrites.js'

/**
 * Les épisodes générés d'une production (podcast ou série courte), partagés par le panneau et la scène : état de chaque épisode (script,
 * génération, vidéo) lu sur l'API, devis des modèles, scripts en cours d'écriture, lancement. Les règles et les textes sont dans
 * lib/episodeRun.js (pur) et l'envoi différé des scripts dans lib/episodeScripts.js.
 *
 * `prod` : l'objet de useProduction ; `kind` : 'podcast' | 'drama' | 'faceless' | 'conte' ; `say(texte)` : annonces (vidéo prête, échec d'une
 * génération suivie, issue d'une écriture de script reprise).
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
 *   (`writing` : champ fermé, lancement éteint ; script posé dans le champ et annoncé à la fin) ; une écriture terminée sans accusé
 *   de réception a déjà son script dans la lecture : seul l'accusé part (un échec est annoncé une fois). Démontage : plus aucune
 *   relecture, l'écriture continue côté serveur.
 * - Sans API (moteur simulé) : `available` faux, rien n'est lu, envoyé ni facturé ; le panneau le dit.
 */
export default function useEpisodes(prod, kind, { say } = {}) {
  const available = episodesAvailable()
  const jobs = useJobs() ?? {}
  const wallet = useRef(jobs)
  wallet.current = jobs
  const announce = useRef(say)
  announce.current = say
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
    setEpisodes((m) => ({ ...m, [e.id]: fields ? { ...(m[e.id] ?? { id: e.id, status: e.status ?? 'idle' }), ...fields } : e }))
  }, [])

  const refreshRef = useRef(null) // la relecture (définie plus bas), pour l'enregistrement du script
  const saver = useMemo(() => scriptSaver({
    async save(ep, text) {
      const id = await prodRef.current.sync()
      if (!id) throw new ApiError(0, { error: 'not_saved' })
      const r = await saveEpisodeScript(id, ep, text)
      if (alive.current) put(r.episode, scriptFields(r.episode))
      // Relance refusée tant qu'une partie refusée pour son contenu n'a pas changé : le serveur relit le script enregistré.
      if (alive.current && known.current[ep]?.resume?.refused?.length) refreshRef.current?.()
    },
    onChange: (ep, s) => { if (alive.current) setScripts((m) => ({ ...m, [ep]: s })) },
  }), [put])
  useEffect(() => () => saver.stop(), [saver])

  /*
   * Écriture du script de `ep` par l'IA, suivie jusqu'à son issue (lib/aiWrites.js), champ fermé pendant ce temps (`writing`) : celle
   * lancée ici (`run` envoie la demande) ou une écriture en cours retrouvée dans `view.writes` (`run` la reprend ; `known` : son id).
   * Rend { ok, remaining } ou { ok: false, error }. Le script écrit remplace celui du champ.
   */
  const busyWrite = useRef(false) // une écriture est suivie ici : un seul envoi, une seule reprise
  const ownWrite = useRef(null) // son id, une fois connu : les lectures ne la font pas reprendre une seconde fois
  const toldFailed = useRef(new Set()) // écritures dont l'échec a déjà été annoncé ici (l'accusé de réception peut se perdre)
  const reread = useRef(new Set()) // écritures terminées pour lesquelles une lecture plus ancienne a déjà été refaite
  const [awaited, setAwaited] = useState(false) // une écriture continue peut-être sans que la page la suive : les épisodes sont relus
  const writeIo = useCallback((id) => ({ get: (w) => productionWrite(id, w), seen: (w) => seenProductionWrite(id, w), active: () => alive.current }), [])
  const trackWrite = useCallback(async (ep, run, known = null) => {
    let wid = known
    busyWrite.current = true
    ownWrite.current = known
    setWriting(ep)
    try {
      await saver.hold(ep) // aucun enregistrement en retard ne doit écraser le script de l'IA
      const r = await run((w) => { wid = w.id; ownWrite.current = w.id })
      saver.server(ep, r.script ?? r.episode?.script ?? '', { force: true })
      if (alive.current) put(r.episode, scriptFields(r.episode))
      return { ok: true, remaining: r.remaining }
    } catch (error) {
      saver.release(ep) // échec : le texte tapé peut de nouveau partir (Retour, démontage)
      if (wid != null && !isPending(error) && !isStopped(error)) toldFailed.current.add(wid)
      // Relectures sans réponse (réseau, API), ou demande restée sans réponse (réseau coupé : elle a pu arriver quand même) :
      // l'écriture, si elle existe, continue côté serveur. Les épisodes sont relus jusqu'à une lecture réussie, qui la reprend ou
      // ramène son script.
      if ((isPending(error) || error?.body?.error === 'unreachable') && alive.current) setAwaited(true)
      return { ok: false, error }
    } finally {
      ownWrite.current = null
      busyWrite.current = false
      if (alive.current) setWriting(null)
    }
  }, [saver, put])

  // Écritures de script rendues par une lecture des épisodes (`next` : les épisodes de cette lecture). Rend vrai s'il faut relire.
  const heedWrites = useCallback((id, writes, next) => {
    const plan = scriptPlan(writes, next, {
      skip: ownWrite.current, busy: busyWrite.current, told: (wid) => toldFailed.current.has(wid), reread: (wid) => reread.current.has(wid),
    })
    // Lecture faite juste avant que l'écriture n'enregistre son script : il n'y est pas encore, une relecture (l'accusé part après).
    for (const wid of plan.reread) reread.current.add(wid)
    for (const w of plan.failures) {
      toldFailed.current.add(w.id)
      announce.current?.(scriptErrorText(writeError(w), { kind }))
    }
    for (const wid of plan.ack) seenProductionWrite(id, wid).catch(() => { /* au mieux : il repart à la prochaine lecture */ })
    const running = plan.resume
    if (running) {
      trackWrite(running.ep, () => resumeWrite({ write: running, ...writeIo(id) }), running.id).then((r) => {
        if (!alive.current || isStopped(r.error)) return
        announce.current?.(r.ok ? scriptWrittenText(r.remaining) : scriptErrorText(r.error, { kind }))
      })
    }
    return plan.reread.length > 0
  }, [kind, trackWrite, writeIo])

  // Lecture : la plus récente l'emporte ; annonce les générations suivies qui viennent de finir et relit le solde (remboursements).
  const seq = useRef(0)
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
      const next = byId(list)
      setView(rest)
      // Script tapé, enregistré ou écrit par l'IA pendant la lecture : celui de la réponse est l'ancien, les champs du script restent.
      setEpisodes((m) => {
        const out = { ...next }
        for (const e of Object.values(next)) if (m[e.id] && saver.changedSince(e.id, mark)) out[e.id] = { ...e, ...scriptFields(m[e.id]) }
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
      setAwaited(false) // cette lecture dit où en sont les écritures : celle qu'on n'attendait plus est reprise, ou son script est là
      if (heedWrites(id, rest.writes, next)) refreshRef.current?.()
    } catch {
      if (alive.current && my === seq.current) setLoad((l) => (l === 'ready' ? l : 'failed'))
    }
  }, [available, saver, kind, heedWrites])
  refreshRef.current = refresh
  useEffect(() => { known.current = episodes }, [episodes])

  // Ouverture (production chargée et enregistrée), puis relecture quand ce qui fait le devis ou le « périmé » change, une fois enregistré.
  const d = prod.doc?.data
  const fmtKey = d ? `${episodeSeconds(kind, d)}|${d.format?.ratio}|${(d.season ?? []).map((e) => `${e.id}:${e.title}:${e.summary}`).join('|')}` : ''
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
  // la prochaine lecture réussie) : relecture régulière, et tout de suite au retour sur l'onglet.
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

  /** Le script tapé dans le champ : affiché tout de suite, enregistré après un court calme. Rien tant que les épisodes ne sont pas lus. */
  const setScript = useCallback((ep, text) => { if (available && loadedRef.current) saver.edit(ep, text) }, [available, saver])

  /**
   * « Écrire le script avec l'IA » : { ok, remaining } ou { ok: false, error }. Le script écrit remplace celui du champ. `error`
   * `write_pending` : la page a cessé d'attendre, l'écriture continue et son script arrivera par la lecture des épisodes (de même
   * après une demande restée sans réponse, `unreachable`, si elle était arrivée au serveur).
   */
  const writeScript = useCallback(async (ep, { model } = {}) => {
    if (busyWrite.current) return { ok: false, error: 'busy_local' }
    if (!loadedRef.current) return { ok: false, error: 'not_loaded' } // le script enregistré n'est pas encore connu : rien ne le remplace
    const r = await trackWrite(ep, async (onWrite) => {
      const id = await prodRef.current.sync()
      if (!id) throw new ApiError(0, { error: 'not_saved' })
      return followWrite({ start: () => writeEpisodeScript(id, ep, { model }), onWrite, ...writeIo(id) })
    })
    // Panneau fermé pendant l'attente : rien à annoncer (comme un clic ignoré), l'écriture continue côté serveur.
    return !r.ok && isStopped(r.error) ? { ok: false, error: 'busy_local' } : r
  }, [trackWrite, writeIo])

  /**
   * Lance (ou relance) la génération : { model, resolution, expectedCost, fresh } ; le script en attente est enregistré d'abord. Rend
   * { ok: true, mode, cost } ou { ok: false, error } (ApiError). Les réglages identiques réutilisent la même demande tant qu'elle n'a pas
   * été acceptée : un nouvel essai après une coupure ne facture pas deux fois.
   */
  const ids = useRef(null)
  ids.current ??= requestIds()
  const busyLaunch = useRef(false)
  const generate = useCallback(async (ep, { model, resolution, expectedCost, fresh = false }) => {
    if (busyLaunch.current) return { ok: false, error: 'busy_local' }
    if (!loadedRef.current) return { ok: false, error: 'busy_local' } // épisodes pas encore lus : l'action est éteinte, rien n'est lancé
    busyLaunch.current = true
    setLaunching(ep)
    try {
      const saved = await saver.flush(ep)
      if (saved.state === 'error') throw saved.error ?? new ApiError(0, { error: 'not_saved' })
      const id = await prodRef.current.sync()
      if (!id) throw new ApiError(0, { error: 'not_saved' })
      const spec = { model, resolution, expectedCost, ...(fresh ? { fresh: true } : {}) }
      const requestId = ids.current.take({ id, ep, ...spec })
      const r = await generateEpisode(id, ep, { requestId, ...spec })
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
  }, [saver, put, refresh])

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
