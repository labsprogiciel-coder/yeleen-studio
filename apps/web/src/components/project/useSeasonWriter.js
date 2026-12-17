import { useEffect, useRef, useState } from 'react'
import { ApiError } from '../../lib/api.js'
import { productionWrite, seenProductionWrite, writeSeason } from '../../lib/productions.js'
import { appliedWrites, followWrite, isPending, isStopped, resumeWrite, seasonPlan, writeError } from '../../lib/aiWrites.js'
import { REWRITE_CONFIRM_TEXT, applySeason, confirmable, lateSeasons, seasonBlocker, seasonErrorText, writingText } from '../../lib/seasonWriter.js'

/**
 * « Écrire la saison avec l’IA » (gratuit, voir lib/seasonWriter.js) : enregistre d'abord ce qui attend (l'API lit la production
 * enregistrée), demande la saison, puis l'intègre au document (la sauvegarde automatique l'écrit). Une saison déjà écrite n'est
 * remplacée qu'au second clic (`confirming`, oublié au changement d'étape ; un double clic ne confirme pas, voir CONFIRM_DELAY).
 * Rend { write, writing, confirming }.
 * `onDone(n, remaining, from)` : saison reçue, `from` étant l'étape d'où l'écriture est partie (null : saison arrivée après le départ
 * d'un panneau précédent, ou écrite pendant que le projet était fermé) ; `say(texte)` : messages (attente, confirmation, échec).
 * `kind` : celui de la production ('podcast' par défaut, 'drama', 'faceless' ou 'conte') : normalisation de la saison reçue, textes de
 * l'attente et des échecs.
 *
 * L'écriture se fait côté serveur et se suit (lib/aiWrites.js `followWrite`) : une coupure du réseau pendant l'attente ne la perd plus.
 * `writes` (facultatif) : les écritures de la production que rend la lecture des épisodes (`episodes.view?.writes`). Production
 * chargée, une écriture de saison s'y trouve (lancée avant une coupure, un rechargement, ou dans une autre page) :
 * - en cours : le panneau se met en écriture (`writing`, annonce de l'attente) et la suit comme s'il l'avait lancée ;
 * - terminée et jamais montrée : la saison est intégrée et annoncée, ou l'échec annoncé ; puis l'accusé de réception part.
 * Une saison n'est intégrée qu'une fois (elle écraserait ce qui a été modifié depuis) : les écritures intégrées sont retenues
 * (`appliedWrites` : mémoire et stockage du navigateur), l'accusé de réception pouvant se perdre.
 *
 * Panneau démonté pendant l'écriture : plus aucune relecture (l'écriture continue côté serveur, le prochain panneau ouvert sur la
 * production la retrouve dans `writes`), aucun état touché. Une saison reçue malgré tout après le démontage (réponse d'une API
 * d'avant ce changement, dernière relecture déjà partie) n'est pas appliquée ici, sa sauvegarde étant arrêtée et une autre ayant pu
 * enregistrer depuis : elle est confiée à `lateSeasons`, que le prochain panneau ouvert sur la même production intègre à son document.
 * Chaque demande est numérotée (`lateSeasons.ticket()`) : la réponse d'une demande plus ancienne que la dernière saison intégrée à la
 * production (panneau rouvert et saison réécrite entre-temps) est ignorée, sur les deux chemins.
 *
 * const { write, writing, confirming } = useSeasonWriter({ prod, step, say: setNotice, kind: 'drama', onDone, writes: episodes.view?.writes })
 */
export default function useSeasonWriter({ prod, step, say, onDone, kind = 'podcast', writes = null }) {
  const [writing, setWriting] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const busy = useRef(false) // une écriture est suivie ici (lancée ou reprise) : un seul envoi, une seule reprise
  const own = useRef(null) // son id, une fois connu : la liste `writes` ne la fait pas reprendre une seconde fois
  const armed = useRef(0) // heure du premier clic de la réécriture
  const alive = useRef(true)
  const done = useRef(onDone)
  done.current = onDone
  const tell = useRef(say)
  tell.current = say
  const at = useRef(step)
  at.current = step
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  useEffect(() => { setConfirming(false) }, [step])

  const { load, id, update } = prod
  const acknowledge = (pid, wid) => { seenProductionWrite(pid, wid).catch(() => { /* au mieux : il repart à la prochaine lecture */ }) }

  // Saison reçue après le départ d'un panneau précédent : intégrée ici dès que cette production est chargée.
  const [arrivals, setArrivals] = useState(0)
  useEffect(() => lateSeasons.listen(() => setArrivals((k) => k + 1)), [])
  useEffect(() => {
    if (load !== 'ready' || id == null) return
    const late = lateSeasons.take(id)
    if (!late) return
    if (late.write != null) {
      acknowledge(id, late.write)
      if (appliedWrites.has(late.write)) return // la même écriture, suivie aussi par ce panneau, y est déjà intégrée
      appliedWrites.add(late.write)
    }
    update((x) => ({ ...x, data: applySeason(x.data, late.season, kind) }))
    done.current(late.season.length, late.remaining, null)
  }, [load, id, update, arrivals, kind]) // eslint-disable-line react-hooks/exhaustive-deps

  // Une saison reçue (demande d'ici, écriture reprise, écriture terminée trouvée dans `writes`) : intégrée une seule fois. `wid` : id
  // de son écriture (null : réponse directe d'une API d'avant ce changement) ; `token` : numéro de la demande (ordre des saisons).
  function land(pid, r, { token, from, wid }) {
    const season = Array.isArray(r?.season) ? r.season : []
    if (!season.length) throw new ApiError(502, { error: 'provider' })
    if (wid != null && appliedWrites.has(wid)) return // déjà intégrée (trouvée aussi dans `writes`, ou par un autre suivi)
    if (!alive.current) { lateSeasons.put(pid, { season, remaining: r.remaining, token, write: wid }); return }
    if (wid != null) appliedWrites.add(wid) // intégrée, ou dépassée par une plus récente : dans les deux cas plus jamais intégrée
    if (!lateSeasons.claim(pid, token)) return // une demande plus récente a déjà été intégrée
    update((x) => ({ ...x, data: applySeason(x.data, season, kind) }))
    done.current(season.length, r.remaining, from)
  }

  // Une écriture suivie jusqu'à son issue, panneau en écriture pendant ce temps : celle lancée ici (`begin` enregistre puis demande) ou
  // celle retrouvée en cours dans `writes` (`begin` la reprend). `begin(io, onWrite)` rend { pid, r } (production, réponse).
  const failed = useRef(new Set()) // écritures dont l'échec a déjà été annoncé ici (l'accusé de réception peut se perdre)
  async function track({ from, begin }) {
    const token = lateSeasons.ticket()
    let wid = null
    busy.current = true
    setConfirming(false)
    setWriting(true)
    tell.current(writingText(kind))
    const io = (pid) => ({ get: (w) => productionWrite(pid, w), seen: (w) => seenProductionWrite(pid, w), active: () => alive.current })
    try {
      const { pid, r } = await begin(io, (w) => { wid = w.id; own.current = w.id })
      land(pid, r, { token, from, wid })
    } catch (e) {
      if (isStopped(e)) return // panneau démonté : rien à dire, l'écriture continue côté serveur
      if (wid != null && !isPending(e)) failed.current.add(wid)
      if (alive.current) tell.current(seasonErrorText(e, kind))
    } finally {
      own.current = null
      busy.current = false
      if (alive.current) setWriting(false)
    }
  }

  // Écritures de saison rendues par la lecture des épisodes, chaque lecture traitée une fois (`lastList` : la dernière liste traitée ;
  // le double effet de StrictMode et un nouveau rendu avec la même liste ne reprennent ni n'annoncent rien deux fois).
  const lastList = useRef(null)
  useEffect(() => {
    if (load !== 'ready' || id == null || !Array.isArray(writes) || lastList.current === writes) return
    lastList.current = writes
    const plan = seasonPlan(writes, {
      skip: own.current, busy: busy.current, applied: (wid) => appliedWrites.has(wid), told: (wid) => failed.current.has(wid),
    })
    // Plusieurs saisons terminées sans accusé de réception : seule la plus récente est intégrée, les autres ne le seront jamais.
    for (const wid of plan.retire) appliedWrites.add(wid)
    if (plan.integrate) {
      try { land(id, plan.integrate, { token: lateSeasons.ticket(), from: null, wid: plan.integrate.id }) } catch { /* saison illisible : rien à intégrer */ }
    }
    for (const w of plan.failures) {
      failed.current.add(w.id)
      tell.current(seasonErrorText(writeError(w), kind))
    }
    for (const wid of plan.ack) acknowledge(id, wid)
    // En cours, et aucune écriture suivie ici : le panneau se met en écriture et la suit comme s'il l'avait lancée.
    const running = plan.resume
    if (running) {
      track({
        from: at.current,
        begin: async (io, onWrite) => {
          onWrite(running)
          return { pid: id, r: await resumeWrite({ write: running, ...io(id) }) }
        },
      })
    }
  }, [load, id, writes, kind]) // eslint-disable-line react-hooks/exhaustive-deps

  async function write() {
    if (busy.current || prod.load !== 'ready') return
    const d = prod.doc.data
    const blocked = seasonBlocker(d)
    if (blocked) { setConfirming(false); say(seasonErrorText(blocked, kind)); return }
    if (d.season.length > 0) {
      if (!confirming) { armed.current = Date.now(); setConfirming(true); say(REWRITE_CONFIRM_TEXT); return }
      if (!confirmable(armed.current, Date.now())) return // second clic d'un double clic : la mise en garde reste affichée
    }
    await track({
      from: step,
      begin: async (io, onWrite) => {
        const pid = await prod.sync()
        if (!pid) throw new ApiError(0, { error: 'not_saved' })
        return { pid, r: await followWrite({ start: () => writeSeason(pid), onWrite, ...io(pid) }) }
      },
    })
  }
  return { write, writing, confirming }
}
