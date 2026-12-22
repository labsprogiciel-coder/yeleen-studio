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

/**
 * Temps laissé à une relecture pour répondre (ms). Sur un réseau mobile une requête peut rester bloquée, sans réponse ni échec, bien
 * plus longtemps que l'écriture : sans cette borne le suivi ne reviendrait jamais à son horloge, et `WRITE_GIVE_UP` ne tomberait pas.
 */
export const WRITE_REPLY_WAIT = 15_000

/** Délai avant la prochaine relecture, d'après le temps écoulé depuis le départ du suivi. */
export const writePollDelay = (elapsed) => (elapsed >= WRITE_SLOW_AFTER ? WRITE_POLL_SLOW : WRITE_POLL)
/**
 * Temps laissé à la relecture qui part `elapsed` ms après le départ du suivi : `WRITE_REPLY_WAIT`, moins quand l'abandon approche
 * (l'attente ne le dépasse pas), et jamais moins de `WRITE_POLL_SLOW` : la relecture du réveil d'une page gelée (téléphone verrouillé
 * au-delà de `WRITE_GIVE_UP`) garde le temps de répondre avant l'abandon.
 */
export const writeReplyWait = (elapsed) => Math.min(WRITE_REPLY_WAIT, Math.max(WRITE_GIVE_UP - elapsed, WRITE_POLL_SLOW))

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
/**
 * L'échec est l'issue de l'écriture elle-même (le serveur la dit ratée, ou ne la connaît plus) : elle est close, rien ne la reprendra.
 * Faux pour tout autre rejet du suivi : refus de la relecture (session perdue, compte suspendu, production supprimée), abandon de
 * l'attente, suivi arrêté, refus de la demande ; l'écriture, si elle existe, peut alors courir encore.
 */
const outcomes = new WeakSet()
const outcome = (e) => { outcomes.add(e); return e }
export const isOutcome = (e) => outcomes.has(e)

// Attente de `ms` ; `signal` (AbortSignal) l'écourte, minuterie rendue (une réponse arrivée n'en laisse pas une de 15 s derrière elle).
const pause = (ms, signal) => new Promise((resolve) => {
  const t = setTimeout(resolve, ms)
  signal?.addEventListener('abort', () => { clearTimeout(t); resolve() }, { once: true })
})
// Accusé de réception : au mieux. Raté (réseau), l'écriture reste dans `writes` et l'accusé repart à la prochaine lecture des épisodes.
function acknowledge(seen, id) {
  if (!seen) return
  try { Promise.resolve(seen(id)).catch(() => {}) } catch { /* au mieux */ }
}

// Une relecture ratée arrête-t-elle le suivi ? Non pour une coupure du réseau (statut 0), une panne de l'API (5xx) ou un refus
// passager (408, 429) : l'écriture continue côté serveur, la relecture suivante la retrouvera. Oui pour un refus net (401, 403, 404).
const fatal = (e) => e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429

// Une relecture lancée : `reply` résout toujours, en { r } (réponse) ou { e } (échec), et `out` vaut la même chose une fois arrivée ;
// `stop()` l'annule (`signal`, que `get` peut passer à sa requête).
function ask(get, id) {
  const ctl = new AbortController()
  const a = { out: null, late: false, stop: () => ctl.abort() }
  a.reply = (async () => get(id, { signal: ctl.signal }))().then((r) => ({ r }), (e) => ({ e })).then((out) => { a.out = out; return out })
  return a
}
// `reply`, attendue `ms` au plus (par `sleep`, écourtée dès que la réponse est là) ; au-delà : LATE.
const LATE = Symbol('late')
async function within(reply, ms, sleep) {
  const timer = new AbortController()
  try {
    return await Promise.race([reply, Promise.resolve(sleep(ms, timer.signal)).then(() => LATE)])
  } finally { timer.abort() }
}

async function poll({ write, since, get, seen, sleep = pause, now = Date.now, active = () => true }) {
  let w = write
  let asked = null // la relecture en route (une seule à la fois)
  try {
    for (;;) {
      // Issue connue. L'accusé de réception dit « l'issue a été montrée » : pas d'accusé si l'appelant n'est plus là pour la montrer
      // (une issue arrivée après son départ reste alors dans `writes`, et le prochain panneau l'annonce).
      if (w.status === 'done') {
        if (active()) acknowledge(seen, w.id)
        return writeResult(w)
      }
      if (w.status === 'failed') {
        if (active()) acknowledge(seen, w.id)
        throw outcome(writeError(w))
      }
      if (!active()) throw stopped()
      const elapsed = now() - since
      if (elapsed >= WRITE_GIVE_UP) throw new ApiError(0, { error: 'write_pending' })
      await sleep(writePollDelay(elapsed))
      if (!active()) throw stopped() // appelant parti pendant l'attente : plus aucune relecture
      // Une relecture, attendue `writeReplyWait` au plus. Restée sans réponse (requête bloquée) : annulée, et comptée comme une coupure
      // du réseau, le suivi continue. Annulée, elle rend la main et la suivante part au tour d'après ; si `get` ne sait pas annuler,
      // c'est elle qui est attendue de nouveau (jamais deux relectures en route, elles s'empileraient sur une connexion bloquée).
      if (asked?.late && asked.out?.e) asked = null
      asked ??= ask(get, write.id)
      const out = await within(asked.reply, writeReplyWait(now() - since), sleep)
      if (out === LATE) {
        asked.late = true
        asked.stop()
        continue
      }
      asked = null
      if (!out.e) {
        if (out.r?.write && typeof out.r.write === 'object') w = { ...out.r.write, id: write.id }
        continue
      }
      if (!fatal(out.e)) continue
      // Écriture inconnue du serveur (effacée, ou API revenue à une version sans cette route) : elle n'aboutira pas. Production
      // supprimée entre-temps (404 not_found), session perdue, compte suspendu : le refus tel quel, avec son texte habituel.
      if (out.e.status === 404 && out.e.body?.error !== 'not_found') throw outcome(new ApiError(502, { error: 'provider' }))
      throw out.e
    }
  } finally { asked?.stop() } // suivi terminé (issue, abandon, appelant parti) : la relecture encore en route n'a plus d'objet
}

/**
 * Lance une écriture et la suit jusqu'au bout : rend la réponse de l'ancienne route synchrone ({ season, remaining } ou
 * { episode, script, remaining }), ou rejette avec l'ApiError de l'échec (celle de la demande, ou `writeError` d'une écriture ratée).
 *
 * - `start()` : la demande (POST). Sa réponse sans `write` (API d'avant ce changement, qui a attendu et répond le résultat) est rendue
 *   telle quelle ; ses refus (429 busy, 400 concept_too_short, réseau coupé…) remontent tels quels.
 * - `get(id, { signal })` : relit l'écriture ({ write }), toutes les `WRITE_POLL` ms puis `WRITE_POLL_SLOW` après `WRITE_SLOW_AFTER`.
 *   Une relecture ratée par le réseau ou par une panne de l'API n'est pas un échec de l'écriture : le suivi continue, de même quand
 *   elle reste sans réponse (`writeReplyWait` : `signal` l'annule alors). 404 `write_not_found` : ApiError(502, provider). Après
 *   `WRITE_GIVE_UP` sans issue : ApiError(0, { error: 'write_pending' }) (voir `isPending`).
 * - `seen(id)` : accusé de réception d'une écriture terminée, envoyé sans l'attendre ; son échec est ignoré.
 * - `onWrite(write)` : l'écriture que la demande vient de rendre (son id, pour que l'appelant sache laquelle il suit).
 * - `active()` : faux quand l'appelant n'attend plus (panneau fermé) : plus aucune relecture, rejet `isStopped`. Une issue déjà reçue
 *   est rendue quand même (sans accusé de réception), à l'appelant d'en faire ce qu'il peut.
 * - `sleep(ms, signal)`, `now()` : attente et horloge (tests). `sleep` sert aussi de minuterie à chaque relecture ; `signal` : la
 *   réponse est arrivée, cette attente n'a plus d'objet.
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

const startedAt = (w) => Number(w?.startedAt) || 0
const scriptAt = (e) => Number(e?.scriptAt) || 0

/**
 * Ce qu'un panneau fait des écritures de saison d'une lecture des épisodes (components/project/useSeasonWriter.js). Les écritures se
 * classent par leur âge (`startedAt`, l'horloge du serveur), pas par le moment où la page les découvre : une écriture terminée sans
 * accusé de réception (réponse de sa demande perdue, attente abandonnée, page fermée) reste listée 24 h, et peut l'être après une
 * plus récente déjà intégrée ici. `floor` : `startedAt` de la saison la plus récente que cette page a intégrée ou suivie jusqu'à son
 * issue pour cette production (`newestSeasons`), ou null ; une écriture plus ancienne est dépassée.
 * - `integrate` : la saison terminée la plus récente, si elle n'est ni dépassée ni déjà intégrée (`applied(id)`), sinon null. Quand
 *   une écriture est suivie ici (`busy`), elle est forcément plus ancienne que celle-là (une demande pour la même cible s'y serait
 *   rattachée) : le panneau l'intègre sans lui donner de rang, la saison suivie la remplacera ;
 * - `retire` : ids des saisons terminées qui ne seront jamais intégrées (une plus récente existe, ici ou dans la liste) : à retenir
 *   comme telles ;
 * - `failures` : écritures ratées à annoncer : venues après la dernière saison réussie, ni dépassées ni déjà annoncées (`told(id)`),
 *   et rien pendant qu'une écriture est suivie ici (l'échec d'une demande plus ancienne ne remplace pas l'attente de la nouvelle).
 *   Pour un échec, « dépassé » se compte aussi depuis `quiet` : `startedAt` de la dernière écriture dont cette page a déjà dit
 *   l'issue, échec compris (`lastOutcomes`). Un échec ne dépasse pas une saison : une écriture réussie plus ancienne que lui, jamais
 *   montrée, reste à intégrer (la demande a coûté une écriture du jour), seul l'échec d'une demande plus ancienne se tait ;
 * - `ack` : ids de toutes les écritures terminées (accusé de réception : leur issue est montrée, ou dépassée ; celui d'`integrate`
 *   ne part qu'une fois la saison intégrée) ;
 * - `resume` : l'écriture en cours à suivre, ou null si une écriture est déjà suivie ici (`busy` : celle qu'on vient de demander
 *   est celle-ci, la demande s'y rattache) ou si cette page l'a déjà suivie jusqu'à son issue (`settled(id)` : la liste est alors
 *   celle d'une lecture partie pendant l'écriture et arrivée après, la reprendre rejouerait son issue).
 * `skip` : id de l'écriture suivie ici, laissée de côté quel que soit son état (son suivi rendra son issue).
 */
export function seasonPlan(writes, { skip = null, busy = false, applied = () => false, told = () => false, floor = null, quiet = null, settled = () => false } = {}) {
  const { finished, running } = writesOf(writes, 'season', { skip })
  const passed = (w) => floor != null && startedAt(w) < floor
  const hushed = (w) => passed(w) || (quiet != null && startedAt(w) < quiet)
  const done = finished.filter((w) => w.status === 'done')
  const latest = done.length ? done[done.length - 1] : null
  const integrate = latest && !passed(latest) && !applied(latest.id) ? latest : null
  return {
    integrate,
    retire: done.filter((w) => w !== integrate && !applied(w.id)).map((w) => w.id),
    failures: busy ? [] : finished.slice(latest ? finished.indexOf(latest) + 1 : 0).filter((w) => w.status === 'failed' && !hushed(w) && !told(w.id)),
    ack: finished.map((w) => w.id),
    resume: busy || !running || settled(running.id) ? null : running,
  }
}

/**
 * Une saison arrive à un panneau (réponse de l'écriture qu'il suit, saison confiée par un panneau parti) : qu'en fait-il ?
 * - 'already' : son écriture (`write` : id, null pour une API d'avant les écritures suivies) y est déjà intégrée (`integrated(id)`) :
 *   rien, l'intégrer une seconde fois écraserait ce qui a été modifié depuis ;
 * - 'later' : le panneau est démonté (`alive` faux) : sa sauvegarde est arrêtée, la saison attend le prochain (`lateSeasons`) ;
 * - 'passed' : une demande plus récente a déjà été intégrée à la production (`claim()` faux, voir `seasonInbox`) : jamais intégrée ;
 * - 'apply' : à intégrer au document.
 * `claim` n'est appelé que s'il décide (il note la saison comme la dernière intégrée).
 */
export function seasonArrival({ write = null, integrated = () => false, alive = true, claim = () => true } = {}) {
  if (write != null && integrated(write)) return 'already'
  if (!alive) return 'later'
  return claim() ? 'apply' : 'passed'
}

/**
 * Le même pour les écritures de script (lib/useEpisodes.js) ; `episodes` : les épisodes de la même lecture ({ id: épisode }). Le script
 * d'une écriture terminée est déjà dans la lecture (l'API l'enregistre avant de la dire terminée), il n'y a qu'à en accuser réception :
 * - `reread` : ids des écritures terminées dont le script est plus récent (`episode.scriptAt`) que celui de la lecture : elle a lu les
 *   épisodes juste avant l'enregistrement. Une relecture, une seule par écriture (`reread(id)` : déjà faite), l'accusé après ;
 * - `failures` : écritures ratées pas encore annoncées (`told(id)`) ; `ack` : ids des écritures terminées, hors `reread` ;
 * - `resume` : l'écriture en cours à suivre (elle dit son épisode, `ep`), ou null si une écriture est déjà suivie ici (`busy`) ou si
 *   cette page l'a déjà suivie jusqu'à son issue (`settled(id)` : lecture partie pendant l'écriture, arrivée après).
 */
export function scriptPlan(writes, episodes, { skip = null, busy = false, told = () => false, reread = () => false, settled = () => false } = {}) {
  const { finished, running } = writesOf(writes, 'script', { skip })
  const early = finished.filter((w) => w.status === 'done' && scriptAt(w.episode) > scriptAt(episodes?.[w.ep]) && !reread(w.id))
  return {
    reread: early.map((w) => w.id),
    failures: finished.filter((w) => w.status === 'failed' && !told(w.id)),
    ack: finished.filter((w) => !early.includes(w)).map((w) => w.id),
    resume: !busy && running && typeof running.ep === 'string' && running.ep && !settled(running.id) ? running : null,
  }
}

/**
 * Titres proposés avec les scripts des écritures terminées que `scriptPlan` accuse seulement (`ack`) : écrites pendant que la page
 * ne les suivait pas (page fermée, « Retour », rechargement), leur titre n'a été remis à personne. Rend [{ ep, title }] des écritures
 * réussies qui en portent un, sauf celles dont le titre a déjà été remis ici (`given(id)`) et celles dont l'épisode a déjà une
 * génération dans la même lecture (`episodes[ep].run` : changer le titre périmerait la vidéo). Une écriture qui a lancé elle-même la
 * vidéo (`launch.ok`) donne quand même le sien : la vidéo est faite avec ce titre (`launched` vrai).
 */
export function ackTitles(writes, ack, { episodes = {}, given = () => false } = {}) {
  const ids = new Set(Array.isArray(ack) ? ack : [])
  return (Array.isArray(writes) ? writes : [])
    .filter((w) => w && typeof w === 'object' && w.name === 'script' && ids.has(w.id) && w.status === 'done' && typeof w.ep === 'string' && w.ep
      && typeof w.title === 'string' && w.title.trim() && !given(w.id) && (w.launch?.ok || !episodes?.[w.ep]?.run))
    .map((w) => ({ ep: w.ep, title: w.title, ...(w.launch?.ok ? { launched: true } : {}) }))
}

/**
 * Épisode `ep` dont l'écriture du script est restée sans issue connue (demande restée sans réponse, attente abandonnée) : la page ne
 * sait pas si le serveur a réécrit le script, et le texte du champ reste retenu (`hold` : envoyé, il écraserait celui de l'IA). Ce
 * qu'en dit une lecture des épisodes partie après (`writes`) :
 * - { wait: true } : une écriture de cet épisode est en cours : elle sera reprise (`scriptPlan().resume`), le texte reste retenu ;
 * - { write } : une écriture terminée a enregistré son script depuis le clic, il est toujours celui du serveur et rien n'a changé
 *   ici depuis : c'est celui de l'IA, à poser dans le champ et à annoncer comme celui d'une écriture suivie jusqu'au bout (la plus
 *   récente s'il y en a plusieurs) ;
 * - { take: true } : le script de la lecture est plus récent que celui du clic sans qu'une écriture listée l'explique (elle a été
 *   accusée par une autre page, ou le script a encore changé ailleurs), et rien n'a changé ici depuis : il remplace le texte retenu ;
 * - { release: true } : échec, demande jamais arrivée, ou script repris ici depuis (`touched` : ce qui a été tapé après le clic est
 *   plus récent que la demande, le script de l'IA ne passe jamais par-dessus) : le texte du champ redevient envoyable.
 * `base` : `scriptAt` du script que la page connaissait au clic (une écriture terminée avant, restée sans accusé, n'est pas celle
 * qu'on attend) ; `scriptAt` : celui de l'épisode dans cette lecture ; `touched` : le champ a changé ici depuis (frappe, enregistrement).
 */
export function awaitedScript(writes, ep, { base = 0, scriptAt: read = 0, touched = false } = {}) {
  const mine = (Array.isArray(writes) ? writes : []).filter((w) => w && typeof w === 'object' && w.name === 'script' && w.ep === ep && typeof w.id === 'string' && w.id)
  if (mine.some((w) => !isFinished(w))) return { wait: true }
  const since = Number(base) || 0
  const now = Number(read) || 0
  // Sans date lisible sur le script de l'écriture, rien ne dit qu'elle est d'avant le clic, ni dépassée depuis : elle est prise.
  const fresh = mine.filter((w) => w.status === 'done' && !(scriptAt(w.episode) && scriptAt(w.episode) <= since))
    .sort((a, b) => startedAt(a) - startedAt(b))
  const last = fresh[fresh.length - 1]
  if (touched) return { release: true }
  if (last && !(scriptAt(last.episode) && scriptAt(last.episode) < now)) return { write: last }
  return now > since ? { take: true } : { release: true }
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
 * mémoire seule). `storage()` : rend le stockage (relu à chaque fois, un autre onglet a pu y écrire), ou null. L'ordre est celui du
 * stockage partagé : ce que seule cette page connaît encore (sorti du stockage depuis) passe pour le plus ancien, ses ajouts refusés
 * par le stockage pour les plus récents. Une page restée ouverte ne chasse donc pas les ajouts récents d'un autre onglet.
 * À part, la page retient ses propres ajouts (`own`, les `max` derniers) : elle ne les oublie pas si le stockage les perd.
 */
export function appliedStore({ storage = browserStorage, key = APPLIED_KEY, max = APPLIED_MAX } = {}) {
  let mem = [] // du plus ancien au plus récent
  let unsaved = [] // ajoutés ici, que le stockage n'a pas pris
  let own = [] // les derniers ajouts de cette page : elle les connaît quoi que devienne le stockage (vidé, réécrit par un autre onglet)
  const read = () => {
    let stored = []
    try {
      const v = JSON.parse(storage()?.getItem(key) ?? 'null')
      if (Array.isArray(v)) stored = v.filter((x) => typeof x === 'string' && x)
    } catch { /* illisible ou refusé : la mémoire */ }
    mem = [...mem.filter((x) => !stored.includes(x) && !unsaved.includes(x)), ...stored.filter((x) => !unsaved.includes(x)), ...unsaved].slice(-max)
    return mem
  }
  return {
    has: (id) => typeof id === 'string' && (read().includes(id) || own.includes(id)),
    add(id) {
      if (typeof id !== 'string' || !id) return
      mem = [...read().filter((x) => x !== id), id].slice(-max)
      own = [...own.filter((x) => x !== id), id].slice(-max)
      try { storage()?.setItem(key, JSON.stringify(mem)); unsaved = [] } catch { unsaved = [...unsaved.filter((x) => x !== id), id].slice(-max) } // plein ou refusé : en mémoire seulement
    },
  }
}
/** Celle de la page (les identifiants d'écriture sont uniques, toutes productions confondues). */
export const appliedWrites = appliedStore()

export const NEWEST_KEY = 'qv.writes.newest'

/**
 * Par production, l'âge (`startedAt`) de la saison la plus récente que ce navigateur a intégrée ou suivie jusqu'à son issue : le
 * `floor` de `seasonPlan`, en dessous duquel une écriture retrouvée dans `writes` est dépassée. Gardé comme `appliedStore` (mémoire et
 * stockage, `qv.writes.newest` : [production, startedAt] des `max` dernières productions, chaque accès protégé), pour qu'une page
 * rechargée juste après une saison ne se voie pas proposer une écriture plus ancienne restée sans accusé de réception. Même ordre
 * partagé et même mémoire propre à la page que `appliedStore`.
 * `get(production)` : l'âge retenu, ou null ; `raise(production, startedAt)` : le retient s'il est plus récent.
 */
export function newestStore({ storage = browserStorage, key = NEWEST_KEY, max = APPLIED_MAX } = {}) {
  let mem = [] // [production, startedAt], de la production notée le plus anciennement à la plus récente
  let unsaved = [] // productions notées ici, que le stockage n'a pas prises
  const own = new Map() // production → âge noté par cette page (les `max` dernières), gardé quoi que devienne le stockage
  const read = () => {
    let stored = []
    try {
      const v = JSON.parse(storage()?.getItem(key) ?? 'null')
      if (Array.isArray(v)) stored = v.filter((x) => Array.isArray(x) && typeof x[0] === 'string' && x[0] && Number.isFinite(x[1])).map(([p, at]) => [p, at])
    } catch { /* illisible ou refusé : la mémoire */ }
    const mine = new Map(mem)
    const theirs = new Map(stored)
    const newer = (p) => (mine.has(p) && !(theirs.get(p) >= mine.get(p)) ? mine.get(p) : theirs.get(p)) // un autre onglet a pu noter une saison plus récente
    // L'ordre du stockage partagé, comme `appliedStore` : ce que seule cette page connaît encore passe pour le plus ancien.
    const order = [...mem.map(([p]) => p).filter((p) => !theirs.has(p) && !unsaved.includes(p)), ...stored.map(([p]) => p).filter((p) => !unsaved.includes(p)), ...unsaved]
    mem = order.map((p) => [p, newer(p)]).slice(-max)
    return mem
  }
  const get = (production) => {
    if (production == null) return null
    const shared = read().find(([p]) => p === String(production))?.[1] ?? null
    const mine = own.get(String(production))
    return mine != null && !(shared >= mine) ? mine : shared
  }
  return {
    get,
    raise(production, startedAt) {
      const at = startedAt == null ? NaN : Number(startedAt) // âge absent (API d'avant, saison sans écriture) : rien à retenir
      if (production == null || !String(production) || !Number.isFinite(at)) return
      const prev = get(production)
      if (prev != null && prev >= at) return
      mem = [...mem.filter(([p]) => p !== String(production)), [String(production), at]].slice(-max)
      own.delete(String(production))
      own.set(String(production), at)
      if (own.size > max) own.delete(own.keys().next().value)
      try { storage()?.setItem(key, JSON.stringify(mem)); unsaved = [] } catch { unsaved = [...unsaved.filter((p) => p !== String(production)), String(production)].slice(-max) } // plein ou refusé : en mémoire seulement
    },
  }
}
/** Celui de la page. */
export const newestSeasons = newestStore()
/**
 * Par production, l'âge de la dernière écriture de saison dont cette page a dit l'issue, échec compris (le `quiet` de `seasonPlan`) :
 * en mémoire seulement. À part de `newestSeasons` : un échec fait taire l'échec d'une demande plus ancienne, il ne dépasse pas une
 * saison réussie restée à intégrer.
 */
export const lastOutcomes = newestStore({ storage: () => null })

/** Les `max` derniers ids retenus, en mémoire seulement (la page) : `has(id)`, `add(id)`. */
export function recentIds(max = 100) {
  const ids = new Set()
  return {
    has: (id) => ids.has(id),
    add(id) {
      if (typeof id !== 'string' || !id) return
      ids.delete(id)
      ids.add(id)
      if (ids.size > max) ids.delete(ids.values().next().value)
    },
  }
}
/**
 * Écritures (saison, script) que cette page a suivies jusqu'à leur issue, réussie ou ratée (`isOutcome` : pas une attente abandonnée,
 * un suivi arrêté ni une relecture refusée, session perdue par exemple : l'écriture court peut-être encore, elle sera reprise). Une lecture des épisodes partie pendant l'écriture et arrivée après la liste encore « en cours » : la reprendre rejouerait
 * son issue (script reposé sur ce qui a été tapé depuis, annonce de l'attente sans fin). Pour la page entière : la liste traverse
 * les panneaux (elle vient de lib/useEpisodes.js, que le panneau d'une saison peut ne pas partager).
 */
export const settledWrites = recentIds()

/** `age` (un `startedAt`) est plus ancien que `newest` (l'âge d'une saison déjà intégrée). Faux sans âge lisible (API d'avant). */
export function olderThan(age, newest) {
  const at = age == null ? NaN : Number(age)
  return Number.isFinite(at) && Number.isFinite(newest) && newest > at
}

export const WRITE_REFUSALS = 2
/**
 * Compte, par écriture, les suivis terminés par une relecture refusée qui ne dit rien d'elle (ni son échec ni sa disparition :
 * `isOutcome` faux, attente abandonnée à part). Une session perdue se retrouve et la reprise suivante aboutit ; un refus qui dure
 * ferait reprendre l'écriture et redire l'erreur à chaque lecture des épisodes. Passé `limit` refus, la page ne la reprend plus
 * (`spent(id)`) ; terminée, elle est encore intégrée ou annoncée depuis la liste. En mémoire seulement : `note(id)`, `spent(id)`.
 */
export function refusalCount({ limit = WRITE_REFUSALS, max = 100 } = {}) {
  const counts = new Map()
  return {
    spent: (id) => (counts.get(id) ?? 0) >= limit,
    note(id) {
      if (typeof id !== 'string' || !id) return
      const n = (counts.get(id) ?? 0) + 1
      counts.delete(id)
      counts.set(id, n)
      if (counts.size > max) counts.delete(counts.keys().next().value)
    },
  }
}
export const refusedWrites = refusalCount()

