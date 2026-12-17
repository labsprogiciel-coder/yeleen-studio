/**
 * Écritures de l'IA (« Écrire la saison avec l’IA », « Écrire le script avec l’IA ») suivies jusqu'au bout, sans React ni DOM (testé
 * sous Node, test/aiWrites.test.js). L'écriture dure une à deux minutes : elle se fait côté serveur, dans le compte, que la page reste
 * ouverte ou non (apps/api/src/writes.js). La demande (POST …/season, POST …/episodes/:ep/script, avec `async: true`) répond tout de
 * suite 202 { write: { id, name, ep, status, startedAt } } ; le site relit ensuite l'écriture (GET …/writes/:id) jusqu'à `done` (le
 * résultat est dans la vue) ou `failed` (`error` : { error, status, … }). Une connexion coupée pendant l'attente ne perd donc plus
 * rien : la relecture reprend, et une écriture terminée sans que la page l'ait vue revient dans `writes` de GET …/episodes, d'où
 * lib/useEpisodes.js et components/project/useSeasonWriter.js la reprennent à la réouverture du projet.
 *
 * Une API d'avant ce changement répond 200 avec le résultat directement ({ season, remaining }, { episode, script, remaining }) :
 * `followWrite` le rend tel quel. Dans les deux cas l'appelant reçoit cette ancienne réponse, ou une ApiError comme avant.
 */
import { ApiError } from './api.js'

/** Délai entre deux relectures d'une écriture en cours (ms), puis `WRITE_POLL_SLOW` une fois `WRITE_SLOW_AFTER` passé. */
export const WRITE_POLL = 2_000
export const WRITE_POLL_SLOW = 4_000
export const WRITE_SLOW_AFTER = 30_000
/**
 * Au-delà (ms depuis le départ du suivi), la page n'attend plus : `write_pending`. Le serveur, lui, a fini bien avant (une écriture
 * qui dépasse son délai y est close en échec) ; arriver ici veut dire que les relectures n'aboutissent pas (réseau coupé, API en
 * panne). L'écriture n'est pas perdue : elle revient dans `writes` à la prochaine lecture des épisodes.
 */
export const WRITE_GIVE_UP = 6 * 60_000

/** Délai avant la prochaine relecture, d'après le temps écoulé depuis le départ du suivi. */
export const writePollDelay = (elapsed) => (elapsed >= WRITE_SLOW_AFTER ? WRITE_POLL_SLOW : WRITE_POLL)

/** L'écriture est terminée (réussie ou ratée) ; tout autre état, même inconnu, se suit comme `running`. */
export const isFinished = (w) => w?.status === 'done' || w?.status === 'failed'

/** Résultat d'une écriture `done`, dans la forme de l'ancienne réponse : la vue sans son enveloppe ({ season, remaining }…). */
export function writeResult(w) {
  const { id, name, ep, status, startedAt, error, ...result } = w ?? {}
  return result
}

/**
 * L'échec d'une écriture `failed`, en ApiError comme si la demande l'avait rendu : statut et corps du serveur ({ error, status, … },
 * `reason` d'un refus compris), pour que les textes d'échec existants s'appliquent tels quels. Sans erreur lisible : 502 provider.
 */
export function writeError(w) {
  const body = w?.error && typeof w.error === 'object' && typeof w.error.error === 'string' ? w.error : { error: 'provider', status: 502 }
  return new ApiError(Number.isInteger(body.status) ? body.status : 502, body)
}

/** Le suivi a été arrêté par l'appelant (`active()` faux : panneau fermé) ; l'écriture, elle, continue côté serveur. Rien à annoncer. */
const stopped = () => new ApiError(0, { error: 'write_stopped' })
export const isStopped = (e) => e instanceof ApiError && e.body?.error === 'write_stopped'
/** La page a cessé d'attendre (`WRITE_GIVE_UP`) une écriture qui continue. */
export const isPending = (e) => e instanceof ApiError && e.body?.error === 'write_pending'

const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms) })
// Accusé de réception : au mieux. Raté (réseau), l'écriture reste dans `writes` et l'accusé repart à la prochaine lecture des épisodes.
function acknowledge(seen, id) {
  if (!seen) return
  try { Promise.resolve(seen(id)).catch(() => {}) } catch { /* au mieux */ }
}

// Une relecture ratée arrête-t-elle le suivi ? Non pour une coupure du réseau (statut 0), une panne de l'API (5xx) ou un refus
// passager (408, 429) : l'écriture continue côté serveur, la relecture suivante la retrouvera. Oui pour un refus net (401, 403, 404).
const fatal = (e) => e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429

async function poll({ write, since, get, seen, sleep = pause, now = Date.now, active = () => true }) {
  let w = write
  for (;;) {
    // Issue connue. L'accusé de réception dit « l'issue a été montrée » : pas d'accusé si l'appelant n'est plus là pour la montrer
    // (une issue arrivée après son départ reste alors dans `writes`, et le prochain panneau l'annonce).
    if (w.status === 'done') {
      if (active()) acknowledge(seen, w.id)
      return writeResult(w)
    }
    if (w.status === 'failed') {
      if (active()) acknowledge(seen, w.id)
      throw writeError(w)
    }
    if (!active()) throw stopped()
    const elapsed = now() - since
    if (elapsed >= WRITE_GIVE_UP) throw new ApiError(0, { error: 'write_pending' })
    await sleep(writePollDelay(elapsed))
    if (!active()) throw stopped() // appelant parti pendant l'attente : plus aucune relecture
    try {
      const r = await get(write.id)
      if (r?.write && typeof r.write === 'object') w = { ...r.write, id: write.id }
    } catch (e) {
      if (!fatal(e)) continue
      // Écriture inconnue du serveur (effacée, ou API revenue à une version sans cette route) : elle n'aboutira pas. Production
      // supprimée entre-temps (404 not_found), session perdue, compte suspendu : le refus tel quel, avec son texte habituel.
      if (e.status === 404 && e.body?.error !== 'not_found') throw new ApiError(502, { error: 'provider' })
      throw e
    }
  }
}

/**
 * Lance une écriture et la suit jusqu'au bout : rend la réponse de l'ancienne route synchrone ({ season, remaining } ou
 * { episode, script, remaining }), ou rejette avec l'ApiError de l'échec (celle de la demande, ou `writeError` d'une écriture ratée).
 *
 * - `start()` : la demande (POST). Sa réponse sans `write` (API d'avant ce changement, qui a attendu et répond le résultat) est rendue
 *   telle quelle ; ses refus (429 busy, 400 concept_too_short, réseau coupé…) remontent tels quels.
 * - `get(id)` : relit l'écriture ({ write }), toutes les `WRITE_POLL` ms puis `WRITE_POLL_SLOW` après `WRITE_SLOW_AFTER`. Une relecture
 *   ratée par le réseau ou par une panne de l'API n'est pas un échec de l'écriture : le suivi continue. 404 `write_not_found` :
 *   ApiError(502, provider). Après `WRITE_GIVE_UP` sans issue : ApiError(0, { error: 'write_pending' }) (voir `isPending`).
 * - `seen(id)` : accusé de réception d'une écriture terminée, envoyé sans l'attendre ; son échec est ignoré.
 * - `onWrite(write)` : l'écriture que la demande vient de rendre (son id, pour que l'appelant sache laquelle il suit).
 * - `active()` : faux quand l'appelant n'attend plus (panneau fermé) : plus aucune relecture, rejet `isStopped`. Une issue déjà reçue
 *   est rendue quand même (sans accusé de réception), à l'appelant d'en faire ce qu'il peut.
 * - `sleep(ms)`, `now()` : attente et horloge (tests).
 */
export async function followWrite({ start, onWrite, now = Date.now, ...io }) {
  const since = now()
  const r = await start()
  if (!r?.write || typeof r.write !== 'object') return r
  if (typeof r.write.id !== 'string' || !r.write.id) throw new ApiError(502, { error: 'provider' }) // écriture sans id : rien à relire
  onWrite?.(r.write)
  return poll({ ...io, write: r.write, since, now })
}

/**
 * Le même suivi pour une écriture déjà connue (`write` : sa vue, trouvée dans `writes` à la réouverture d'un projet), sans la
 * demande : mêmes relectures, mêmes issues, même abandon (`WRITE_GIVE_UP` compté depuis cette reprise). Une vue déjà terminée est
 * rendue (ou rejetée) sans aucune relecture.
 */
export async function resumeWrite({ write, now = Date.now, ...io }) {
  if (!write || typeof write.id !== 'string' || !write.id) throw new ApiError(502, { error: 'provider' })
  return poll({ ...io, write, since: now(), now })
}

/**
 * Écritures `name` ('season' | 'script') d'une liste `writes` (GET …/episodes), de la plus ancienne à la plus récente (`startedAt`),
 * pour les traiter dans l'ordre où elles ont été demandées : { finished: celles terminées et sans accusé de réception, running: celle
 * en cours (la plus récente, il n'y en a qu'une par cible) ou null }. `skip` : id d'une écriture déjà suivie ici, laissée de côté.
 */
export function writesOf(writes, name, { skip = null } = {}) {
  const list = (Array.isArray(writes) ? writes : [])
    .filter((w) => w && typeof w === 'object' && w.name === name && typeof w.id === 'string' && w.id && w.id !== skip)
    .sort((a, b) => (Number(a.startedAt) || 0) - (Number(b.startedAt) || 0))
  const live = list.filter((w) => !isFinished(w))
  return { finished: list.filter(isFinished), running: live.length ? live[live.length - 1] : null }
}

/**
 * Ce qu'un panneau fait des écritures de saison d'une lecture des épisodes (components/project/useSeasonWriter.js) :
 * - `integrate` : la saison terminée la plus récente, si elle n'a pas déjà été intégrée (`applied(id)`), sinon null ;
 * - `retire` : ids des saisons terminées plus anciennes qu'elle : jamais intégrées (une plus récente existe), à retenir comme telles ;
 * - `failures` : écritures ratées à annoncer : celles venues après la dernière saison réussie, pas encore annoncées (`told(id)`) ;
 * - `ack` : ids de toutes les écritures terminées (accusé de réception : leur issue est montrée, ou dépassée) ;
 * - `resume` : l'écriture en cours à suivre, ou null si une écriture est déjà suivie ici (`busy` : celle qu'on vient de demander
 *   est celle-ci, la demande s'y rattache).
 * `skip` : id de l'écriture suivie ici, laissée de côté quel que soit son état (son suivi rendra son issue).
 */
export function seasonPlan(writes, { skip = null, busy = false, applied = () => false, told = () => false } = {}) {
  const { finished, running } = writesOf(writes, 'season', { skip })
  const done = finished.filter((w) => w.status === 'done')
  const latest = done.length ? done[done.length - 1] : null
  return {
    integrate: latest && !applied(latest.id) ? latest : null,
    retire: done.filter((w) => w !== latest).map((w) => w.id),
    failures: finished.slice(latest ? finished.indexOf(latest) + 1 : 0).filter((w) => w.status === 'failed' && !told(w.id)),
    ack: finished.map((w) => w.id),
    resume: busy ? null : running,
  }
}

/**
 * Le même pour les écritures de script (lib/useEpisodes.js) ; `episodes` : les épisodes de la même lecture ({ id: épisode }). Le script
 * d'une écriture terminée est déjà dans la lecture (l'API l'enregistre avant de la dire terminée), il n'y a qu'à en accuser réception :
 * - `reread` : ids des écritures terminées dont le script est plus récent (`episode.scriptAt`) que celui de la lecture : elle a lu les
 *   épisodes juste avant l'enregistrement. Une relecture, une seule par écriture (`reread(id)` : déjà faite), l'accusé après ;
 * - `failures` : écritures ratées pas encore annoncées (`told(id)`) ; `ack` : ids des écritures terminées, hors `reread` ;
 * - `resume` : l'écriture en cours à suivre (elle dit son épisode, `ep`), ou null si une écriture est déjà suivie ici (`busy`).
 */
export function scriptPlan(writes, episodes, { skip = null, busy = false, told = () => false, reread = () => false } = {}) {
  const { finished, running } = writesOf(writes, 'script', { skip })
  const early = finished.filter((w) => w.status === 'done' && Number(w.episode?.scriptAt) > (Number(episodes?.[w.ep]?.scriptAt) || 0) && !reread(w.id))
  return {
    reread: early.map((w) => w.id),
    failures: finished.filter((w) => w.status === 'failed' && !told(w.id)),
    ack: finished.filter((w) => !early.includes(w)).map((w) => w.id),
    resume: !busy && running && typeof running.ep === 'string' && running.ep ? running : null,
  }
}

/* Saisons déjà intégrées ------------------------------------------------------------------------------------------------------ */

export const APPLIED_KEY = 'qv.writes.applied'
export const APPLIED_MAX = 20

function browserStorage() {
  try { return globalThis.localStorage ?? null } catch { return null } // stockage refusé (navigation privée, réglages)
}

/**
 * Mémoire des écritures dont le résultat a déjà été intégré au document (une saison) : la même ne doit jamais l'être deux fois, elle
 * écraserait ce qui a été modifié depuis. Or une écriture terminée revient dans `writes` tant que son accusé de réception n'est pas
 * arrivé au serveur (réseau coupé juste après), y compris après un rechargement de la page : les ids sont donc gardés en mémoire et
 * dans le stockage du navigateur (`qv.writes.applied`, les `max` derniers ; chaque accès protégé : stockage refusé ou plein, la
 * mémoire seule). `storage()` : rend le stockage (relu à chaque fois, un autre onglet a pu y écrire), ou null.
 */
export function appliedStore({ storage = browserStorage, key = APPLIED_KEY, max = APPLIED_MAX } = {}) {
  let mem = [] // du plus ancien au plus récent
  const read = () => {
    let stored = []
    try {
      const v = JSON.parse(storage()?.getItem(key) ?? 'null')
      if (Array.isArray(v)) stored = v.filter((x) => typeof x === 'string' && x)
    } catch { /* illisible ou refusé : la mémoire */ }
    mem = [...stored.filter((x) => !mem.includes(x)), ...mem].slice(-max)
    return mem
  }
  return {
    has: (id) => typeof id === 'string' && read().includes(id),
    add(id) {
      if (typeof id !== 'string' || !id) return
      mem = [...read().filter((x) => x !== id), id].slice(-max)
      try { storage()?.setItem(key, JSON.stringify(mem)) } catch { /* plein ou refusé : en mémoire seulement */ }
    },
  }
}
/** Celle de la page (les identifiants d'écriture sont uniques, toutes productions confondues). */
export const appliedWrites = appliedStore()
