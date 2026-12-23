import { useEffect, useRef, useState } from 'react'
import { ApiError } from '../../lib/api.js'
import { productionWrite, seenProductionWrite, writeSeason } from '../../lib/productions.js'
import {
  appliedWrites, followWrite, isOutcome, isPending, isStopped, lastOutcomes, newestSeasons, olderThan, refusedWrites, resumeWrite, seasonArrival, seasonPlan,
  settledWrites, writeError,
} from '../../lib/aiWrites.js'
import { REWRITE_CONFIRM_TEXT, applySeason, confirmable, lateSeasons, seasonBlocker, seasonErrorText, writingText } from '../../lib/seasonWriter.js'

/**
 * « Écrire la saison avec l’IA » (gratuit, voir lib/seasonWriter.js) : enregistre d'abord ce qui attend (l'API lit la production
 * enregistrée), demande la saison, puis l'intègre au document (la sauvegarde automatique l'écrit). Une saison déjà écrite n'est
 * remplacée qu'au second clic (`confirming`, oublié au changement d'étape ; un double clic ne confirme pas, voir CONFIRM_DELAY).
 * Rend { write, writing, confirming }.
 * `onDone(n, remaining, from)` : saison reçue, `from` étant l'étape d'où l'écriture est partie (null : saison arrivée après le départ
 * d'un panneau précédent, ou écrite pendant que le projet était fermé) ; `say(texte)` : messages (attente, confirmation, échec).
 * `made()` : ids des épisodes à garder tels quels (déjà générés, voir applySeason) ; `ready` : ils sont connus, rien ne s'écrit ni ne
 * s'intègre avant.
 * `kind` : celui de la production ('podcast' par défaut, 'drama', 'faceless' ou 'conte') : normalisation de la saison reçue, textes de
 * l'attente et des échecs.
 *
 * L'écriture se fait côté serveur et se suit (lib/aiWrites.js `followWrite`) : une coupure du réseau pendant l'attente ne la perd plus.
 * `writes` (facultatif) : les écritures de la production que rend la lecture des épisodes (`episodes.view?.writes`). Production
 * chargée, une écriture de saison s'y trouve (lancée avant une coupure, un rechargement, ou dans une autre page) :
 * - en cours : le panneau se met en écriture (`writing`, annonce de l'attente) et la suit comme s'il l'avait lancée ; sauf s'il l'a
 *   déjà suivie jusqu'à son issue (`settledWrites` : la liste est celle d'une lecture partie pendant l'écriture) ;
 * - terminée et jamais montrée : la saison est intégrée et annoncée, ou l'échec annoncé ; puis l'accusé de réception part.
 * Les écritures se classent par leur âge (`startedAt`), pas par le moment où le panneau les découvre (`seasonPlan`) : une écriture
 * plus ancienne que la dernière saison intégrée ou reçue ici (`newestSeasons`) est dépassée, elle n'est ni intégrée ni annoncée
 * (seulement retenue et accusée). Un échec ne dépasse pas une saison : après une demande ratée, une saison réussie plus ancienne et
 * jamais montrée est encore intégrée ; seul l'échec d'une demande plus ancienne se tait (`lastOutcomes`). Pendant qu'une écriture
 * est suivie ici, une saison terminée trouvée dans la liste est intégrée sans rang : si elle est plus ancienne, celle qui est suivie
 * la remplacera ; si elle est plus récente (demandée ailleurs pendant que les relectures d'ici n'aboutissaient pas), c'est la saison
 * suivie qui est dépassée à son arrivée (`land` : plus ancienne que la dernière saison que ce panneau a intégrée, `landed`). L'échec
 * d'une ancienne demande ne se dit pas pendant ce suivi.
 * Une saison n'est intégrée qu'une fois (elle écraserait ce qui a été modifié depuis) : les écritures intégrées sont retenues
 * (`appliedWrites` : mémoire et stockage du navigateur, l'accusé de réception pouvant se perdre) pour les saisons retrouvées dans la
 * liste ou confiées par un panneau parti. L'écriture que ce panneau suit, elle, est intégrée à son document quoi qu'un autre onglet
 * ait retenu ou intégré (lui a intégré la saison au sien) : seul compte ce que ce panneau a déjà intégré (`integrated`, `landed`).
 * Une écriture dont le suivi se termine par une relecture refusée (session perdue) est reprise à la liste suivante, deux refus au
 * plus (`refusedWrites`) : un refus qui dure ne la fait pas reprendre, ni redire l'erreur, à chaque lecture.
 * L'accusé de réception et « intégrée » ne sont donnés qu'à une saison vraiment intégrée, ou dépassée par une plus récente.
 *
 * Panneau démonté pendant l'écriture : plus aucune relecture (l'écriture continue côté serveur, le prochain panneau ouvert sur la
 * production la retrouve dans `writes`), aucun état touché. Une saison reçue malgré tout après le démontage (réponse d'une API
 * d'avant ce changement, dernière relecture déjà partie) n'est pas appliquée ici, sa sauvegarde étant arrêtée et une autre ayant pu
 * enregistrer depuis : elle est confiée à `lateSeasons`, que le prochain panneau ouvert sur la même production intègre à son document,
 * sauf si une saison plus récente y a été intégrée entre-temps (`newestSeasons`).
 * Chaque demande est numérotée (`lateSeasons.ticket()`) : la réponse d'une demande plus ancienne que la dernière saison intégrée à la
 * production (panneau rouvert et saison réécrite entre-temps) est ignorée, sur les deux chemins.
 * L'annonce de l'attente (« Écriture de la saison… ») ne reste jamais quand plus rien ne s'écrit : un suivi qui se termine sans rien
 * annoncer (saison déjà intégrée par l'autre chemin, ou dépassée) l'efface.
 *
 * const { write, writing, confirming } = useSeasonWriter({ prod, step, say: setNotice, kind: 'drama', onDone, writes: episodes.view?.writes })
 */
export default function useSeasonWriter({ prod, step, say, onDone, kind = 'podcast', writes = null, made = null, ready = true }) {
  const madeNow = useRef(made)
  madeNow.current = made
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
  // Ce que ce panneau a dit en dernier (null : le succès, annoncé par `onDone`) : l'annonce de l'attente ne reste pas après le suivi.
  const said = useRef(null)
  const announce = (text) => { said.current = text; tell.current(text) }
  const integrated = useRef(new Set()) // écritures dont ce panneau a intégré la saison à son document
  const landed = useRef(new Map()) // par production, l'âge (`startedAt`) de la saison la plus récente que ce panneau a intégrée

  // La saison entre dans le document : retenue comme intégrée (son écriture `wid`, son âge `age` : `startedAt`), puis annoncée.
  function integrate(pid, { season, remaining, wid = null, age = null }, from) {
    if (wid != null) { appliedWrites.add(wid); integrated.current.add(wid) }
    newestSeasons.raise(pid, age)
    const at = age == null ? NaN : Number(age)
    if (Number.isFinite(at) && !(landed.current.get(pid) >= at)) landed.current.set(pid, at)
    update((x) => ({ ...x, data: applySeason(x.data, season, kind, madeNow.current?.()) }))
    said.current = null
    done.current(season.length, remaining, from)
  }

  // Saison reçue après le départ d'un panneau précédent : intégrée ici dès que cette production est chargée, sauf si son écriture
  // l'a déjà été (suivie aussi par ce panneau, ou intégrée avant un rechargement).
  const [arrivals, setArrivals] = useState(0)
  useEffect(() => lateSeasons.listen(() => setArrivals((k) => k + 1)), [])
  useEffect(() => {
    if (load !== 'ready' || id == null || !ready) return
    const late = lateSeasons.take(id)
    if (!late) return
    // Une saison plus récente a été intégrée à cette production depuis (trouvée dans la liste avant le départ du panneau, ou dans un
    // autre onglet) : celle-ci est dépassée, elle ne la remplace pas.
    const passed = olderThan(late.at, newestSeasons.get(id))
    const what = passed ? 'passed' : seasonArrival({ write: late.write, integrated: (wid) => appliedWrites.has(wid) })
    if (late.write != null) {
      if (passed) appliedWrites.add(late.write)
      acknowledge(id, late.write)
    }
    if (what === 'apply') integrate(id, { season: late.season, remaining: late.remaining, wid: late.write, age: late.at }, null)
  }, [load, id, update, arrivals, kind, ready]) // eslint-disable-line react-hooks/exhaustive-deps

  // Une saison reçue (demande d'ici, écriture reprise, écriture terminée trouvée dans `writes`) : intégrée une seule fois. `wid` : id
  // de son écriture (null : réponse directe d'une API d'avant ce changement), `age` : son `startedAt` ; `token` : numéro de la demande
  // (ordre des saisons ; null : sans rang, elle ne passe devant aucune). Rend ce qu'il en a été fait (`seasonArrival`).
  function land(pid, r, { token, from, wid, age }) {
    const season = Array.isArray(r?.season) ? r.season : []
    if (!season.length) throw new ApiError(502, { error: 'provider' })
    // Plus ancienne qu'une saison que ce panneau a déjà intégrée (trouvée dans la liste pendant ce suivi) : dépassée, quel que soit
    // son numéro. Ce qu'un autre onglet a intégré à son propre document ne compte pas ici.
    const older = olderThan(age, landed.current.get(pid))
    const what = seasonArrival({
      write: wid, integrated: (w) => integrated.current.has(w), alive: alive.current, claim: () => !older && lateSeasons.claim(pid, token, wid),
    })
    if (what === 'later') lateSeasons.put(pid, { season, remaining: r.remaining, token, write: wid, at: age })
    else if (what === 'passed' && wid != null) appliedWrites.add(wid) // dépassée par une demande plus récente : plus jamais intégrée
    else if (what === 'apply') integrate(pid, { season, remaining: r.remaining, wid, age }, from)
    return what
  }

  // Une écriture suivie jusqu'à son issue, panneau en écriture pendant ce temps : celle lancée ici (`begin` enregistre puis demande) ou
  // celle retrouvée en cours dans `writes` (`begin` la reprend). `begin(io, onWrite)` rend { pid, r } (production, réponse) ;
  // `onWrite(pid, write)` : l'écriture suivie est connue.
  async function track({ from, begin }) {
    const token = lateSeasons.ticket()
    let on = null // production de l'écriture suivie
    let wid = null
    let age = null // son `startedAt`
    busy.current = true
    setConfirming(false)
    setWriting(true)
    announce(writingText(kind))
    const io = (pid) => ({ get: (w, o) => productionWrite(pid, w, o), seen: (w) => seenProductionWrite(pid, w), active: () => alive.current })
    // Issue connue (saison reçue, ou échec dit par le serveur) : l'écriture ne sera plus reprise d'une liste en retard, et l'échec
    // d'une demande plus ancienne ne se dira plus. Une saison reçue dépasse en plus toute saison plus ancienne (après `land`, qui
    // compare d'abord son âge à celui de la dernière intégrée) ; un échec, non : une saison réussie plus ancienne reste à intégrer.
    const settle = () => {
      if (wid == null) return
      settledWrites.add(wid)
      lastOutcomes.raise(on, age)
    }
    try {
      const { pid, r } = await begin(io, (p, w) => { on = p; wid = w.id; age = w.startedAt; own.current = w.id })
      settle()
      land(pid, r, { token, from, wid, age })
      newestSeasons.raise(on, age)
    } catch (e) {
      if (isStopped(e)) return // panneau démonté : rien à dire, l'écriture continue côté serveur
      // Relecture refusée (session perdue), attente abandonnée : l'écriture court peut-être encore, la prochaine liste la reprendra.
      if (isOutcome(e)) { if (alive.current) settle() } // panneau démonté : pas close ici, le prochain panneau ouvert annoncera cet échec
      else if (wid != null && !isPending(e)) refusedWrites.note(wid) // refus qui dure : pas reprise à chaque liste
      if (alive.current) announce(seasonErrorText(e, kind))
    } finally {
      own.current = null
      busy.current = false
      if (alive.current) {
        setWriting(false)
        // Rien n'a été annoncé (saison déjà intégrée ici par l'autre chemin, ou dépassée) : l'attente ne reste pas affichée.
        if (said.current === writingText(kind)) announce('')
      }
    }
  }

  // Écritures de saison rendues par la lecture des épisodes, chaque lecture traitée une fois (`lastList` : la dernière liste traitée ;
  // le double effet de StrictMode et un nouveau rendu avec la même liste ne reprennent ni n'annoncent rien deux fois).
  const lastList = useRef(null)
  useEffect(() => {
    if (load !== 'ready' || id == null || !Array.isArray(writes) || lastList.current === writes) return
    lastList.current = writes
    const following = busy.current
    const plan = seasonPlan(writes, {
      skip: own.current, busy: following, floor: newestSeasons.get(id), quiet: lastOutcomes.get(id),
      applied: (wid) => appliedWrites.has(wid), told: (wid) => settledWrites.has(wid),
      settled: (wid) => settledWrites.has(wid) || refusedWrites.spent(wid),
    })
    // Saisons terminées qu'une plus récente dépasse (dans la liste, ou déjà intégrée ici) : elles ne seront jamais intégrées.
    for (const wid of plan.retire) appliedWrites.add(wid)
    const landed = plan.integrate
    if (landed) {
      // Une écriture est suivie ici : cette saison entre sans rang. Plus ancienne, la saison suivie la remplacera à son arrivée ; plus
      // récente, c'est la saison suivie qui sera dépassée (`land` compare les âges).
      try {
        land(id, landed, { token: following ? null : lateSeasons.ticket(), from: null, wid: landed.id, age: landed.startedAt })
      } catch (e) {
        announce(seasonErrorText(e, kind)) // terminée sans saison lisible : dite comme un échec, rien à intégrer
      }
      settledWrites.add(landed.id)
    }
    for (const w of plan.failures) {
      settledWrites.add(w.id)
      lastOutcomes.raise(id, w.startedAt)
      announce(seasonErrorText(writeError(w), kind))
    }
    for (const wid of plan.ack) acknowledge(id, wid)
    // En cours, et aucune écriture suivie ici : le panneau se met en écriture et la suit comme s'il l'avait lancée.
    const running = plan.resume
    if (running) {
      track({
        from: at.current,
        begin: async (io, onWrite) => {
          onWrite(id, running)
          return { pid: id, r: await resumeWrite({ write: running, ...io(id) }) }
        },
      })
    }
  }, [load, id, writes, kind]) // eslint-disable-line react-hooks/exhaustive-deps

  async function write() {
    if (busy.current || prod.load !== 'ready' || !ready) return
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
        return { pid, r: await followWrite({ start: () => writeSeason(pid), onWrite: (w) => onWrite(pid, w), ...io(pid) }) }
      },
    })
  }
  return { write, writing, confirming }
}
