import { keptBrief, readBrief, scriptMax } from '@studio/catalog/episodes'
import { ENHANCE_ENDPOINT, textInput } from './enhance.js'
import { askedTitle, episodeOf, getEpisode, parseScript, savedScript, scriptTitleMax } from './episodes.js'
import { falClient } from './fal.js'
import { isBlocked } from './moderation.js'
import { getProduction } from './productions.js'
import { SEASON_WRITERS, parseSeason } from './season.js'

/**
 * Écritures par l'IA (« Écrire la saison avec l’IA », « Écrire le script avec l'IA ») qui ne dépendent plus de la connexion du client.
 * L'appel à fal dure 90 à 150 s ; une requête du Worker ne survit pas à une coupure du réseau mobile (30 s de sursis au plus), et avec
 * elle se perdaient le résultat, le quota du jour, l'échec compté d'avance et la place « en cours ». Chaque écriture est donc une fiche
 * gardée dans le Durable Object du compte (`write:<id>`, liste `writes` des identifiants, les plus récents d'abord) :
 *
 * - `start` l'enregistre avec ses quotas, d'un bloc (une seule écriture à plusieurs clés : jamais de quota compté sans fiche), et
 *   programme le réveil du compte ; la route répond aussitôt ;
 * - le réveil (`flush`, appelé par `alarm()`) fait l'appel à fal, inchangé (même point d'accès, même entrée, même délai), range le
 *   résultat dans la fiche (et le script dans D1) et règle les quotas ; le client interroge la fiche (`get`) ou la retrouve en rouvrant
 *   le projet (`list`) ;
 * - « en cours » (`busy`) se lit sur les fiches non terminées, qui ont toutes une échéance : une place ne peut plus rester prise.
 *
 * Fiche : { id, name: 'season'|'script', production, ep, status: 'queued'|'running'|'done'|'failed', day, max, failures, task, createdAt,
 * startedAt, deadline, attempts, settled, result, remaining, error, endedAt, seenAt }. `task` : ce qu'il faut pour l'appel ({ input,
 * timeout, kind, n } et `engine` pour un script), effacé une fois la fiche terminée ; `result` : { season } ou { episode, script } ;
 * `error` : { error, status, …détails }.
 *
 * Comptes (`quota:<name>:<jour>` et `quota:<name>-fail:<jour>`, les clés d'avant : les compteurs du jour continuent). Au départ les
 * deux sont pris, l'échec d'avance. Le règlement (`settle`) est écrit d'un bloc avec la fiche et ne se fait qu'une fois (`settled`),
 * toujours sur le jour de la fiche :
 * - succès : l'échec compté d'avance est rendu, l'écriture du jour reste comptée ;
 * - échec après l'appel à fal (panne, délai, réponse illisible, refus, modération de la sortie, échéance dépassée) : l'écriture du jour
 *   est rendue, l'échec reste compté (fal facture l'appel même quand la réponse est inutilisable) ;
 * - texte déjà là (`task.direct`, la demande d'une vidéo en un seul clip) : rien n'est appelé, rien n'est compté (`free`) ;
 * - échec avant l'appel (production ou épisode disparu, pas de clé fal, D1 en panne) : les deux sont rendus, sauf à la reprise d'une
 *   fiche dont le réveil est mort en route : la première tentative a pu atteindre fal, l'échec reste compté (comme à l'échéance, où
 *   l'appel est tenu pour fait dès qu'une tentative a commencé).
 *
 * Où le processus peut mourir, et ce qui s'ensuit :
 * - après `start` : la fiche attend (`queued`) ; le réveil la lance, et sans réveil elle échoue au bout de WRITE_QUEUED_MAX (rien
 *   n'a été appelé : tout est rendu) ;
 * - pendant l'appel, ou après la réponse de fal mais avant l'écriture de la fiche (mise à jour du runtime, éviction) : la fiche reste
 *   `running`. Un seul réveil tourne à la fois : la voir `running` au début d'un réveil veut dire que le précédent est mort, elle est
 *   relancée une fois (WRITE_MAX_ATTEMPTS), puis échoue ; sans réveil, elle échoue à son échéance (`deadline`) ;
 * - après l'enregistrement du script dans D1 mais avant le règlement : même cas (relancée une fois, le script est réécrit ; ou échec
 *   à l'échéance, l'écriture du jour rendue alors que le script est là : à l'avantage de l'utilisateur, jamais compté deux fois).
 * L'échéance est constatée par `start`, `get`, `list` et le réveil : les comptes se réparent d'eux-mêmes dès que quelque chose
 * touche aux écritures du compte (sans réveil ni lecture, une fiche reste « en cours » jusque-là : rien d'autre n'est bloqué).
 *
 * Durée d'un réveil. Un seul tourne à la fois par compte : il prend les fiches à écrire, et celles demandées pendant qu'il attend
 * (`kick`), sans les faire attendre le réveil suivant ; il dure donc tant que des écritures se chevauchent, FLUSH_MAX au plus pour
 * en prendre de nouvelles (le runtime lui laisse 15 min). Ses autres tâches (suivi des générations, inscription, contexte
 * publicitaire) n'attendent pas pour autant : le réveil les refait chaque minute pendant cette attente (`alarm` dans account-do.js).
 */
export const WRITE_KEEP = 24 * 3_600_000 // une fiche terminée est gardée ce temps (le projet rouvert le lendemain la retrouve)
export const WRITE_SEEN_KEEP = 10 * 60_000 // puis ce temps seulement une fois vue par le client (un second onglet la lit encore)
export const WRITE_MARGIN = 30_000 // ajouté au délai de fal pour l'échéance d'une fiche : la lecture de la réponse et l'enregistrement
export const WRITE_MAX_ATTEMPTS = 2 // appels à fal au plus par fiche : le premier, et une reprise si le réveil est mort en route
export const WRITE_MAX_RECORDS = 20 // fiches gardées au plus par compte (les terminées les plus anciennes partent d'abord)
export const WRITE_QUEUED_MAX = 5 * 60_000 // une fiche jamais lancée au bout de ce temps (réveil perdu) échoue, tout est rendu
const FLUSH_MAX = 10 * 60_000 // un réveil ne prend plus de nouvelle fiche après ce temps (il a 15 min au plus) : le suivant s'en charge
const LEASE_MAX_TTL = 10 * 60_000
const LEASES_KEPT = 100
const NAMES = ['season', 'script']
const LABELS = { season: 'saison', script: 'script' } // pour les journaux, comme avant

const keyOf = (id) => `write:${id}`
const quotaKeys = (rec) => ({ day: `quota:${rec.name}:${rec.day}`, fail: `quota:${rec.name}-fail:${rec.day}` })
const finished = (rec) => rec.status === 'done' || rec.status === 'failed'
const overdue = (rec, now) => (rec.status === 'running' ? now > rec.deadline : now - rec.createdAt > WRITE_QUEUED_MAX)
const failure = (error, status, { called, ...extra }) => ({ ok: false, called, error: { error, status, ...extra } })
// Fiche abandonnée (échéance dépassée, ou réveil mort deux fois) : `provider` ; fal a été appelé dès qu'une tentative a commencé.
const lost = (rec) => failure('provider', 502, { called: rec.attempts > 0 })

/** Temps laissé en plus à une écriture suivie du lancement de la vidéo (`task.launch`) : réservation et envoi des générations. */
export const WRITE_LAUNCH_EXTRA = 60_000
const briefsOf = (production) => `briefs:${production}`

/**
 * Ce que l'API rend d'une fiche : { id, name, ep, status: 'running'|'done'|'failed', startedAt, …résultat et `remaining` (terminée),
 * `error` (en échec) }. En attente (`queued`), elle est montrée `running` : pour le client, l'écriture est en cours dès la demande.
 */
export function writeView(rec) {
  return {
    id: rec.id, name: rec.name, ep: rec.ep, status: finished(rec) ? rec.status : 'running', startedAt: rec.createdAt,
    ...(rec.status === 'done' ? { ...rec.result, remaining: rec.remaining } : {}),
    ...(rec.status === 'failed' ? { error: rec.error } : {}),
  }
}

// `direct` : le texte est déjà là (la demande d'une vidéo en un seul clip), aucune IA n'est appelée ; ni quota du jour, ni échec compté.
const isDirect = (t) => typeof t?.direct === 'string' && Boolean(t.direct.trim())
const validTask = (t) => Boolean(t) && typeof t === 'object' && (isDirect(t) || (Boolean(t.input) && typeof t.input === 'object')) && Number.isFinite(t.timeout) && t.timeout > 0
const validStart = (b) => Boolean(b) && NAMES.includes(b.name) && typeof b.production === 'string' && Boolean(b.production) && (b.ep == null || typeof b.ep === 'string')
  && typeof b.day === 'string' && Number.isFinite(b.max) && Number.isFinite(b.failures) && validTask(b.task)

/**
 * Les écritures d'un compte, sur le stockage de son Durable Object. `env` : celui du Durable Object (FAL_KEY, DB) ; `account()` : le nom
 * du compte ; `wake(at)` : programme le réveil du compte au plus tard à `at` (wakeBy). Tout ce qui lit puis écrit le fait sans rien
 * attendre d'autre que le stockage : le runtime n'y intercale aucune autre requête. Le verrou (`lock`) dit la même chose pour un
 * stockage qui n'a pas cette garantie (celui des tests).
 */
export function createWrites({ storage, env, account, wake, launch = null }) {
  const alarms = Boolean(storage.setAlarm) // sans alarme (certains stockages de test), `start` fait l'appel sur place
  const live = new Map() // fiches qu'un appel de cette instance est en train d'écrire : identifiant → échéance
  let tail = Promise.resolve()
  let flushing = null
  let dirty = false
  let kicked = null

  const lock = (fn) => {
    const p = tail.then(fn, fn)
    tail = p.catch(() => {})
    return p
  }
  // « En cours ici » ne vaut que jusqu'à l'échéance plus la marge : un appel resté bloqué au-delà ne retient plus la fiche.
  const isLive = (id, now) => live.has(id) && now <= live.get(id) + WRITE_MARGIN
  const kick = () => { dirty = true; kicked?.() }
  const remove = async (keys) => { if (keys.length) await storage.delete(keys) }

  /** Les fiches de la liste, dans son ordre (les plus récentes d'abord) ; `stale` : la liste nomme une fiche qui n'existe plus. */
  async function load() {
    const ids = (await storage.get('writes')) ?? []
    const recs = (await Promise.all(ids.map((id) => storage.get(keyOf(id))))).filter(Boolean)
    return { recs, stale: recs.length !== ids.length }
  }

  /**
   * Règlement d'une fiche : son état final et ses compteurs, écrits ensemble. Rejoué (`settled`), il ne change rien : rien n'est rendu
   * ni compté deux fois.
   */
  async function settle(rec, outcome, now) {
    if (rec.settled) return rec
    const keys = quotaKeys(rec)
    const used = (await storage.get(keys.day)) ?? 0
    const fails = (await storage.get(keys.fail)) ?? 0
    const base = { ...rec, task: null, settled: true, endedAt: now }
    const next = outcome.ok
      ? { ...base, status: 'done', result: outcome.result, remaining: Math.max(0, rec.max - used) }
      : { ...base, status: 'failed', error: outcome.error }
    const counters = rec.free ? {} : outcome.ok
      ? { [keys.fail]: Math.max(0, fails - 1) }
      : { [keys.day]: Math.max(0, used - 1), ...(outcome.called ? {} : { [keys.fail]: Math.max(0, fails - 1) }) }
    await storage.put({ ...counters, [keyOf(rec.id)]: next })
    return next
  }

  /** Au plus WRITE_MAX_RECORDS fiches : les terminées les plus anciennes partent d'abord, jamais une fiche en cours. */
  function capped(recs) {
    const keep = [...recs]
    const dropped = []
    for (let i = keep.length - 1; i >= 0 && keep.length > WRITE_MAX_RECORDS; i--) if (finished(keep[i])) dropped.push(...keep.splice(i, 1))
    return { keep, dropped }
  }

  /**
   * Échéances et ménage : une fiche non terminée dont l'échéance est passée (ou jamais lancée depuis WRITE_QUEUED_MAX), que rien n'écrit
   * ici, échoue et rend ses comptes ; les fiches terminées trop anciennes, ou vues depuis WRITE_SEEN_KEEP, sont effacées. Rend les
   * fiches restantes. Les fiches sont effacées avant la liste : coupé entre les deux, la liste nomme une fiche absente, ignorée ensuite.
   */
  async function sweep(now) {
    const { recs, stale } = await load()
    for (let i = 0; i < recs.length; i++) {
      const rec = recs[i]
      if (!finished(rec) && !isLive(rec.id, now) && overdue(rec, now)) recs[i] = await settle(rec, lost(rec), now)
    }
    const old = (rec) => finished(rec) && (now - rec.endedAt > WRITE_KEEP || (rec.seenAt != null && now - rec.seenAt > WRITE_SEEN_KEEP))
    const { keep, dropped } = capped(recs.filter((rec) => !old(rec)))
    const gone = [...recs.filter(old), ...dropped]
    if (gone.length || stale) {
      await remove(gone.map((rec) => keyOf(rec.id)))
      await storage.put('writes', keep.map((rec) => rec.id))
    }
    return keep
  }

  /** Prise d'une fiche par l'appel qui va l'écrire : `running`, une tentative de plus, une nouvelle échéance. */
  async function claim(rec, now) {
    const next = { ...rec, status: 'running', attempts: rec.attempts + 1, startedAt: now, deadline: now + rec.task.timeout + WRITE_MARGIN + (rec.task.launch ? WRITE_LAUNCH_EXTRA : 0) }
    live.set(rec.id, next.deadline)
    try {
      await storage.put(keyOf(rec.id), next)
    } catch (e) {
      live.delete(rec.id)
      throw e
    }
    return next
  }

  /**
   * Les fiches à écrire maintenant, prises. En attente : lancée. Déjà `running` sans que rien ne l'écrive ici : le réveil précédent est
   * mort pendant l'appel (un seul réveil tourne à la fois) ; relancée s'il reste une tentative, sinon en échec. `tried` : celles que ce
   * réveil a déjà lancées. Il n'y revient pas : si leur issue n'a pas pu être écrite (stockage en panne), c'est le réveil suivant qui
   * les reprend, pas une seconde tentative dans la foulée.
   */
  async function claimAll(now, tried) {
    const out = []
    for (const rec of await sweep(now)) {
      if (finished(rec) || isLive(rec.id, now) || tried.has(rec.id)) continue
      try {
        if (rec.status === 'running' && rec.attempts >= WRITE_MAX_ATTEMPTS) await settle(rec, lost(rec), now)
        else out.push(await claim(rec, now))
      } catch (e) {
        console.error('écriture IA', rec.id, e?.message) // stockage en panne pour celle-ci : au prochain réveil
      }
    }
    return out
  }

  /** Empreinte à rendre pour un script déjà enregistré par une première tentative : celle gardée alors, sinon la sienne seule. */
  async function briefAgain(rec, script) {
    const kept = (await storage.get(briefsOf(rec.production)).catch(() => null))?.[rec.ep]
    const read = readBrief(kept, script)
    return read?.brief === rec.task.brief && !read.edited ? kept : keptBrief(rec.task.brief, script)
  }

  /**
   * L'appel à fal et la lecture de sa réponse, exactement comme la route le faisait : rend { ok: true, result } ou un échec
   * ({ ok: false, called, error }), `called` disant si fal a été appelé. Ne rejette jamais.
   */
  async function execute(rec) {
    const label = LABELS[rec.name]
    const { task } = rec
    const db = env.DB
    let uid
    let client
    try {
      uid = await account()
      if (!isDirect(task)) client = falClient({ key: env.FAL_KEY })
      if (!uid || !db) throw new Error('compte ou D1 absent')
      // La production (ou l'épisode) a pu disparaître depuis la demande : rien n'est appelé, tout est rendu.
      const production = await getProduction(db, uid, rec.production)
      if (!production) return failure('not_found', 404, { called: false })
      const gone = rec.name === 'script' ? episodeOf(production, rec.ep).error : null
      if (gone) return failure(gone.body.error, gone.status, { called: false })
      // Reprise d'un réveil mort après le lancement de la vidéo : son script est celui de la vidéo, rien n'est réécrit ni relancé.
      if (task.launch && rec.attempts > 1) {
        const row = await getEpisode(db, uid, rec.production, rec.ep)
        if (row?.request_id === task.launch.requestId) return { ok: true, result: { script: row.script ?? '', ...(rec.title ? { title: rec.title } : {}), brief: task.brief ? await briefAgain(rec, row.script) : null, launch: { ok: true, cost: null, mode: 'fresh', balance: null } } }
      }
    } catch (e) {
      console.error(label, e?.message)
      return failure('provider', 502, { called: false })
    }
    try {
      const r = isDirect(task) ? { output: '' } : await client.run(ENHANCE_ENDPOINT, textInput(task.input), { timeout: task.timeout })
      if (r.error) throw new Error(String(r.error))
      if (rec.name === 'season') {
        const writer = Object.hasOwn(SEASON_WRITERS, task.kind) ? SEASON_WRITERS[task.kind] : {}
        const season = parseSeason(r.output, { n: task.n, partial: r.partial === true, limits: writer.limits, numbered: writer.numbered })
        if (!season) return failure('provider', 502, { called: true })
        if (isBlocked(season.flatMap((e) => [e.title, e.summary]).join('\n'))) return failure('moderation', 422, { called: true })
        return { ok: true, result: { season } }
      }
      const writer = Object.hasOwn(SEASON_WRITERS, task.kind) ? SEASON_WRITERS[task.kind] : {}
      const out = isDirect(task) ? { script: task.direct, title: askedTitle(task.direct, Object.hasOwn(SEASON_WRITERS, task.kind) ? SEASON_WRITERS[task.kind].numbered : undefined) } : parseScript(r.output, { n: task.n, partial: r.partial === true, max: scriptMax(task.kind), numbered: writer.numbered, titleMax: scriptTitleMax(task.kind) })
      if (!out) return failure('provider', 502, { called: true })
      if (out.refused) return failure('refused', 422, { called: true, reason: out.refused })
      if (isBlocked(out.script)) return failure('moderation', 422, { called: true })
      // Relue après l'appel (90 à 150 s) : supprimée entre-temps, le script n'est pas enregistré ; fal a été appelé, l'échec compte.
      const production = await getProduction(db, uid, rec.production)
      if (!production) return failure('not_found', 404, { called: true })
      // Épisode retiré de la saison entre-temps : rien à enregistrer pour lui.
      const left = episodeOf(production, rec.ep).error
      if (left) return failure(left.body.error, left.status, { called: true })
      // Fiche close pendant l'appel (échéance constatée par une lecture) ou reprise par un autre réveil : cette tentative n'enregistre
      // plus rien, son issue serait abandonnée de toute façon (`run`). Fiche illisible à cet instant : rien à en conclure, le script
      // reçu est enregistré comme avant. Reste le cas où l'échéance est constatée pendant l'enregistrement lui-même (D1 lent de plus
      // d'une minute) : le script est alors dans D1 malgré l'échec annoncé.
      const mine = await storage.get(keyOf(rec.id)).catch(() => rec)
      if (!mine || finished(mine) || mine.attempts !== rec.attempts) return failure('provider', 502, { called: true })
      // Le titre proposé avec le script part dans le résultat (jamais dans la production). Un titre que la modération refuserait n'est
      // pas rendu : le script, lui, est bon.
      const title = out.title && !isBlocked(out.title) ? out.title : ''
      // Le script remplacé, lu avant : son empreinte reste gardée, pour qu'il retrouve sa demande si on le remet en place.
      const before = task.brief ? (await getEpisode(db, uid, rec.production, rec.ep).catch(() => null))?.script : null
      const result = await savedScript({ uid }, db, production, rec.ep, out.script, title)
      if (!task.brief) return { ok: true, result }
      result.brief = keptBrief(task.brief, result.script)
      await lock(async () => {
        const all = (await storage.get(briefsOf(rec.production))) ?? {}
        result.brief = keptBrief(task.brief, result.script, { past: all[rec.ep], before })
        await storage.put(briefsOf(rec.production), { ...all, [rec.ep]: result.brief })
      }).catch((e) => console.error(label, e?.message))
      if (task.launch && launch) {
        // Titre gardé avant le lancement : une reprise (réveil mort en route) le rend aussi, sinon la vidéo faite avec lui serait « à régénérer ».
        if (title) {
          await lock(async () => {
            const cur = await storage.get(keyOf(rec.id))
            if (cur && !finished(cur) && cur.attempts === rec.attempts) await storage.put(keyOf(rec.id), { ...cur, title })
          }).catch((e) => console.error(label, e?.message))
        }
        // Un refus (solde, prix changé, modération…) ou une panne ne perd pas le script : l'issue du lancement est rendue avec lui.
        try {
          result.launch = await launch({ uid, db, production, ep: rec.ep, body: task.launch, title })
        } catch (e) {
          console.error('épisode : lancement après le script', e?.message)
          result.launch = { ok: false, status: 502, error: 'provider' }
        }
      }
      return { ok: true, result }
    } catch (e) {
      console.error(label, e?.message)
      return failure('provider', 502, { called: true })
    }
  }

  /**
   * Écrit une fiche prise, puis range l'issue. La fiche est relue avant : pendant l'appel le compte a servi d'autres requêtes, elle a pu
   * échouer à son échéance (ou être reprise) ; l'issue d'un appel qui n'est plus le sien est abandonnée. Ne rejette jamais.
   * Reprise (seconde tentative, le réveil de la première est mort en route) qui échoue avant d'appeler fal (production supprimée
   * entre-temps, D1 en panne) : la première tentative, elle, a pu atteindre fal, qui facture l'appel. L'échec reste donc compté, comme
   * le fait `lost` à l'échéance (appel tenu pour fait dès qu'une tentative a commencé) ; sans cela, il ne serait compté nulle part.
   */
  async function run(rec) {
    try {
      const outcome = await execute(rec)
      await lock(async () => {
        const cur = await storage.get(keyOf(rec.id))
        if (!cur || finished(cur) || cur.attempts !== rec.attempts) return
        await settle(cur, outcome.ok ? outcome : { ...outcome, called: outcome.called || cur.attempts > 1 }, Date.now())
      })
    } catch (e) {
      console.error('écriture IA', rec.id, e?.message) // fiche restée `running` : reprise ou mise en échec par le prochain réveil
    } finally {
      live.delete(rec.id)
    }
  }

  /**
   * Un passage du réveil : lance toutes les fiches à écrire, ensemble, et attend la dernière. Une demande arrivée entre-temps (`kick`)
   * est prise tout de suite, sans attendre le réveil suivant, qui ne viendrait qu'après la fin de celui-ci (pendant FLUSH_MAX au
   * plus : ensuite ce passage ne fait plus qu'attendre ses appels en cours ; voir « Durée d'un réveil » en tête de fichier).
   */
  async function pump() {
    const began = Date.now()
    const runs = new Set()
    const tried = new Set()
    for (;;) {
      dirty = false
      let claimed = []
      if (Date.now() - began < FLUSH_MAX) {
        try {
          claimed = await lock(() => claimAll(Date.now(), tried))
        } catch (e) {
          console.error('écritures IA', e?.message)
        }
      }
      for (const rec of claimed) {
        tried.add(rec.id)
        const p = run(rec)
        runs.add(p)
        p.then(() => runs.delete(p))
      }
      if (dirty) continue
      if (!runs.size) return
      await Promise.race([Promise.allSettled([...runs]), new Promise((resolve) => { kicked = resolve })])
      kicked = null
    }
  }

  // Le réveil n'a pas pu être programmé : la demande est enregistrée, l'échéance de la fiche fera le reste.
  const wakeNow = async () => {
    try { await wake(Date.now()) } catch (e) { console.error('écriture IA : réveil', e?.message) }
  }

  return {
    /**
     * Demande d'écriture : { name, production, ep, day, max, failures, task, now? }. Dans l'ordre : échéances constatées ; même cible
     * (`name`, `production`, `ep`) déjà en cours → la même fiche, rien n'est compté (second clic, requête rejouée après une réponse
     * perdue, second onglet) ; plafond des échecs atteint → 429 `busy` si d'autres écritures du même nom sont en cours (elles l'occupent
     * d'avance), sinon `daily_failures` ; quota du jour atteint → 429 `daily_limit` ; sinon les deux compteurs, la fiche et la liste sont
     * écrits d'un bloc et le réveil programmé. Rend { ok: true, write, attached? } ou { ok: false, status, error, max? }.
     */
    async start(body) {
      if (!validStart(body)) return { ok: false, status: 400, error: 'invalid_write' }
      const { name, production, day, max, failures, task } = body
      const ep = body.ep ?? null
      const now = Number.isFinite(body.now) ? body.now : Date.now()
      const out = await lock(async () => {
        const recs = await sweep(now)
        const open = recs.filter((rec) => !finished(rec))
        const same = open.find((rec) => rec.name === name && rec.production === production && rec.ep === ep)
        // Écriture qui lance une vidéo : seule la même demande s'y rattache. Une autre (modèle, texte, prix changés) serait annoncée comme
        // faite alors que c'est la première qui part et se paie : refusée, l'écriture en cours est montrée au client.
        if (same && task.launch && task.launch.requestId !== same.task.launch?.requestId) return { ok: false, status: 409, error: 'running' }
        if (same) return { ok: true, write: writeView(same), attached: true }
        const rec = {
          id: crypto.randomUUID(), name, production, ep, status: 'queued', day, max, failures, task, createdAt: now, startedAt: null, deadline: null,
          ...(isDirect(task) ? { free: true } : {}), attempts: 0, settled: false, result: null, remaining: null, error: null, endedAt: null, seenAt: null,
        }
        const keys = quotaKeys(rec)
        const others = open.filter((r) => r.name === name && !r.free).length
        const fails = (await storage.get(keys.fail)) ?? 0
        if (!rec.free && fails >= failures) return others > 0 ? { ok: false, status: 429, error: 'busy' } : { ok: false, status: 429, error: 'daily_failures', max: failures }
        const used = (await storage.get(keys.day)) ?? 0
        if (!rec.free && used >= max) return { ok: false, status: 429, error: 'daily_limit', max }
        const { keep, dropped } = capped([rec, ...recs])
        await remove(dropped.map((r) => keyOf(r.id)))
        await storage.put({ ...(rec.free ? {} : { [keys.fail]: fails + 1, [keys.day]: used + 1 }), [keyOf(rec.id)]: rec, writes: keep.map((r) => r.id) })
        return { ok: true, write: writeView(rec) }
      })
      if (!out.ok) return out
      if (alarms) {
        kick() // un réveil en train d'écrire la prend sans attendre
        await wakeNow()
        return out
      }
      if (out.attached) return out
      // Stockage sans alarme : l'appel est fait ici, avant de répondre.
      const claimed = await lock(async () => {
        const rec = await storage.get(keyOf(out.write.id))
        return rec && rec.status === 'queued' && !isLive(rec.id, Date.now()) ? claim(rec, Date.now()) : null
      })
      if (claimed) await run(claimed)
      const rec = await storage.get(keyOf(out.write.id))
      return rec ? { ...out, write: writeView(rec) } : out
    },

    /**
     * Une fiche (vue), ou null : inconnue, effacée, ou d'une autre production que `production`. Son échéance est constatée au passage ;
     * encore en cours sans que rien ne l'écrive ici, le réveil est reprogrammé (il a pu se perdre).
     */
    async get(id, { production = null, now = Date.now() } = {}) {
      if (typeof id !== 'string' || !id) return null
      const rec = await lock(async () => {
        const cur = await storage.get(keyOf(id))
        if (!cur || (production != null && cur.production !== production)) return null
        return !finished(cur) && !isLive(cur.id, now) && overdue(cur, now) ? settle(cur, lost(cur), now) : cur
      })
      if (rec && !finished(rec) && !isLive(rec.id, now) && alarms) await wakeNow()
      return rec ? writeView(rec) : null
    },

    /** Les écritures d'une production à montrer en la rouvrant : en cours, ou terminées et pas encore vues (les plus récentes d'abord). */
    async list(production, { now = Date.now() } = {}) {
      const recs = (await lock(() => sweep(now))).filter((rec) => rec.production === production && (!finished(rec) || rec.seenAt == null))
      if (alarms && recs.some((rec) => !finished(rec) && !isLive(rec.id, now))) await wakeNow()
      return recs.map(writeView)
    },

    /** Demandes dont viennent les scripts de cette production ({ épisode: empreinte }, voir scriptBrief dans @studio/catalog/episodes). */
    async briefs(production) {
      return (await storage.get(briefsOf(production))) ?? {}
    },
    /** Empreintes à garder pour des scripts qui n'en ont pas (`assumed` : { épisode: empreinte }) ; celles déjà gardées restent. Rend tout. */
    async assume(production, assumed) {
      return lock(async () => {
        const all = { ...assumed, ...((await storage.get(briefsOf(production))) ?? {}) }
        await storage.put(briefsOf(production), all)
        return all
      })
    },

    /** Le client a vu l'issue : la fiche terminée ne sera plus listée, puis sera effacée (WRITE_SEEN_KEEP). Rejoué ou inconnue : rien. */
    async seen(id, { production = null, now = Date.now() } = {}) {
      if (typeof id !== 'string' || !id) return { ok: true }
      await lock(async () => {
        const rec = await storage.get(keyOf(id))
        if (rec && finished(rec) && rec.seenAt == null && (production == null || rec.production === production)) await storage.put(keyOf(id), { ...rec, seenAt: now })
      })
      return { ok: true }
    },

    /** Écrit tout ce qui attend (voir `pump`). Un seul passage à la fois ; ne rejette jamais. */
    flush() {
      if (flushing) { kick(); return flushing }
      flushing = pump().catch((e) => console.error('écritures IA', e?.message)).finally(() => { flushing = null })
      return flushing
    },

    /** Reste-t-il une fiche non terminée ? (Le réveil se reprogramme tant que oui.) */
    async pending() {
      return (await load()).recs.some((rec) => !finished(rec))
    },

    /**
     * Appels en cours d'une fonction limitée qui répond dans sa requête (`refs`) : des baux qui expirent (`lease:<name>` : [{ id, until }]).
     * `takeLease` compte les autres baux encore valables (`others`) et prend le sien pour `ttl` ms ; `dropLease` le rend. Une requête
     * interrompue ne rend pas le sien : il expire, et ne fait plus répondre « en cours » aux suivantes.
     */
    async takeLease({ name, ttl, now = Date.now() } = {}) {
      if (typeof name !== 'string' || !name || !(ttl > 0)) return { ok: false, error: 'invalid_lease' }
      return lock(async () => {
        const held = ((await storage.get(`lease:${name}`)) ?? []).filter((l) => l.until > now)
        const id = crypto.randomUUID()
        await storage.put(`lease:${name}`, [...held, { id, until: now + Math.min(ttl, LEASE_MAX_TTL) }].slice(-LEASES_KEPT))
        return { ok: true, id, others: held.length }
      })
    },
    async dropLease({ name, id, now = Date.now() } = {}) {
      if (typeof name !== 'string' || !name) return { ok: true }
      await lock(async () => {
        const all = (await storage.get(`lease:${name}`)) ?? []
        const held = all.filter((l) => l.id !== id && l.until > now)
        if (held.length !== all.length) await storage.put(`lease:${name}`, held)
      })
      return { ok: true }
    },
  }
}
