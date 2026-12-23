import { episodeHook, launchWritten } from './episodes.js'
import { STORING, SUBMIT_DEADLINE, advanceJob, deadlineOf, expireJob, isActive } from './jobs.js'
import { assetItems, jobItem, ledgerItem, topupItem, walletHistory, write } from './mirror.js'
import { applyPayment, isOpen } from './topups.js'
import { META_KEEP, emitMeta, metaFresh, topupEvent } from './meta.js'
import { credit, debit, emptyWallet, refund } from './wallet.js'
import { SIGNUP_RETRY, sendRegistration } from './clerk.js'
import { createWrites } from './writes.js'

const DEV_SEED = 240 // jetons offerts à un compte neuf, en développement seulement
const TOPUP_INDEX = 200 // recharges gardées dans l'historique du compte
const OPEN_WINDOW = 20 * 60_000 // une recharge ouverte depuis plus longtemps ne compte plus dans la limite
const OUTBOX_WARN = 5000 // au-delà, D1 est en panne depuis longtemps : on le signale (rien n'est jeté)
const ACCOUNT_ID = /^[\w-]{3,100}$/
const WAKE_EVERY = 60_000 // tant qu'une génération est active, le compte se réveille pour la faire avancer (voir alarm)
const WRITE_RETRY = 1000 // une écriture par l'IA encore à faire à la fin d'un réveil : le suivant arrive tout de suite (voir writes.js)
const WRITE_GUARD = 15_000 // réveil de secours programmé pendant qu'un réveil attend ses écritures : s'il meurt, celui-là les reprend
const TERMINAL = ['COMPLETED', 'FAILED', 'CANCELED'] // statuts définitifs d'une génération
const GET_MANY = 200 // générations lues au plus par `/job/get-many`
const BLOCKED = { ok: false, error: 'account_blocked' }
const withoutMeta = ({ meta, ...topup }) => topup // recharge sans son contexte publicitaire (voir meta.js)

/**
 * Générations d'épisode encore actives (`epjobs` : identifiant → date), plus celles qu'on ajoute : les terminées sont oubliées au
 * passage, la liste ne grandit pas.
 */
function episodeSlots(eps, active, ids) {
  const next = Object.fromEntries(Object.entries(eps).filter(([id]) => active[id]))
  for (const id of ids) next[id] = Date.now()
  return next
}

/** Clé d'une fusion d'épisode réservée d'avance (voir `/job/reserve-many`) : préfixe obligatoire, rien d'autre ne s'y confond. */
const HOLD_KEY = /^ephold\.[\w.-]{1,200}$/

/**
 * Durable Object : un compte = un portefeuille + ses générations + ses recharges. Les requêtes d'un même compte passent l'une
 * après l'autre, donc un débit et son remboursement ne peuvent pas se croiser.
 *
 * Chaque mouvement de jetons et chaque recharge est aussi copié dans D1 (voir mirror.js) : d'abord dans une file (`outbox`) gardée ici,
 * puis écrit dans D1. Si D1 ne répond pas, la file attend la requête suivante ; la réponse au client n'en dépend jamais.
 * Le Durable Object ne connaît pas son propre nom : le Worker l'envoie dans l'en-tête `x-account`.
 *
 * Tant qu'une génération est active, une alarme réveille le compte toutes les minutes pour la faire avancer (voir jobs.js) :
 * elle se termine, est copiée dans R2 ou remboursée même si personne n'interroge l'API (page fermée, webhook perdu, Runware).
 * Une génération est réservée (place, débit, enregistrement) par une seule requête (`/job/reserve`) : il n'y a jamais de débit sans
 * génération. Le réveil fait échouer et rembourse celle qui n'a jamais été envoyée ou que le fournisseur ne termine pas (voir jobs.js).
 * Le réveil efface aussi le contexte publicitaire (`topup.meta`, voir meta.js) des recharges ouvertes depuis plus de META_KEEP, et
 * envoie l'inscription mise en attente par le webhook de Clerk (`signup`, voir flushSignup et clerk.js).
 * Le réveil fait aussi les écritures par l'IA (saison, script d'épisode) : l'appel à fal, long, ne dépend plus de la requête du client
 * ni de sa connexion (`/write/…`, voir writes.js, qui tient les fiches, leurs quotas et leurs échéances).
 */
export class Account {
  constructor(state, env) {
    this.state = state
    this.env = env
    this.accountId = null
    this.flushing = null
    this.writes = createWrites({
      storage: state.storage, env,
      account: async () => this.accountId ?? (this.accountId = (await state.storage.get('account')) ?? null),
      wake: (at) => this.wakeBy(at),
      // « Générer la vidéo » en un clic : le script écrit, la vidéo est lancée d'ici, même si la page est fermée.
      launch: ({ uid, db, production, ep, body, title }) => {
        const acct = async (path, b) => (await this.fetch(new Request(`https://account${path}`, { method: 'POST', body: JSON.stringify(b ?? {}) }))).json()
        const read = async (path) => (await this.fetch(new Request(`https://account${path}`))).json()
        const { origin, admin, ...request } = body
        return launchWritten({ env, uid, origin, admin: admin === true, acct, read, waitUntil: (p) => state.waitUntil?.(p) }, db, production, ep, request, title)
      },
    })
  }

  /** Met des éléments dans la file vers D1, puis tente de la vider (en tâche de fond quand le runtime le permet). */
  async record(...items) {
    if (!this.env.DB) return
    const outbox = (await this.state.storage.get('outbox')) ?? []
    outbox.push(...items)
    await this.state.storage.put('outbox', outbox)
    const p = this.flush()
    if (this.state.waitUntil) this.state.waitUntil(p)
    else await p
  }

  /** À chaque requête : s'il reste des éléments en file (D1 était en panne) ou si l'historique n'est pas encore copié, on réessaie. */
  async retry() {
    if (!this.env.DB || this.flushing || !this.accountId) return
    const pending = ((await this.state.storage.get('outbox')) ?? []).length > 0 || !(await this.state.storage.get('mirrored'))
    if (!pending) return
    const p = this.flush()
    if (this.state.waitUntil) this.state.waitUntil(p)
    else await p
  }

  /** Écrit la file dans D1, dans l'ordre ; s'arrête à la première erreur. Une seule à la fois ; reprend l'historique au premier passage. */
  flush() {
    this.flushing ??= this.drain().catch((e) => console.error('copie D1', e.message)).finally(() => { this.flushing = null })
    return this.flushing
  }

  async drain() {
    const storage = this.state.storage
    const account = this.accountId ?? (this.accountId = (await storage.get('account')) ?? null)
    if (!account || !this.env.DB) return
    if (!(await storage.get('mirrored'))) {
      // Premier passage : tout ce qui existait avant D1 (lignes sans solde), après la file : une ligne déjà en file (avec son solde)
      // passe la première, la même ligne reprise de l'historique est alors ignorée. Rejoué, cela ne change rien.
      const w = await storage.get('wallet')
      const refs = (await storage.get('topups')) ?? []
      const topups = (await Promise.all(refs.map((r) => storage.get(`topup:${r}`)))).filter(Boolean)
      const outbox = (await storage.get('outbox')) ?? []
      await storage.put('outbox', [...outbox, ...(w ? walletHistory(w) : []), ...topups.map(topupItem)])
      await storage.put('mirrored', true)
    }
    // Jusqu'à ce que la file soit vide : d'autres requêtes peuvent y ajouter des éléments pendant qu'on écrit.
    for (let items; (items = (await storage.get('outbox')) ?? []).length;) {
      if (items.length > OUTBOX_WARN) console.error('copie D1 : file de', items.length, 'éléments pour', account)
      let done = 0
      try {
        for (const item of items) { await write(this.env.DB, account, item); done++ }
      } finally {
        // On retire seulement les éléments écrits, au début de la file : ceux ajoutés entre-temps restent.
        if (done) await storage.put('outbox', ((await storage.get('outbox')) ?? []).slice(done))
      }
    }
  }

  async wallet() {
    let w = await this.state.storage.get('wallet')
    if (!w) {
      w = emptyWallet()
      if (this.env.ENV === 'dev') credit(w, { paymentId: 'dev-seed', amount: DEV_SEED })
      await this.state.storage.put('wallet', w)
      if (w.balance && (await this.state.storage.get('mirrored'))) await this.record(ledgerItem('credit', 'dev-seed', DEV_SEED, w.balance))
    }
    return w
  }

  /**
   * Tient la liste des générations actives du compte. Une réservation ne quitte la liste que terminée, échouée, annulée ou rendue ;
   * le réveil s'en charge (jamais d'oubli silencieux).
   */
  async track(jobId, active) {
    const map = (await this.state.storage.get('active')) ?? {}
    if (active) map[jobId] = map[jobId] ?? Date.now()
    else if (jobId) delete map[jobId]
    await this.state.storage.put('active', map)
    return Object.keys(map)
  }

  /** Programme le prochain réveil dans la minute, s'il n'y en a pas déjà un plus tôt. */
  async wake() {
    await this.wakeBy(Date.now() + WAKE_EVERY)
  }

  /**
   * Réveil au plus tard à `at` : un réveil déjà prévu plus tôt est gardé, un plus tardif (contexte publicitaire à effacer dans 24 h)
   * est avancé. Le runtime de test n'a pas d'alarmes.
   */
  async wakeBy(at) {
    const storage = this.state.storage
    if (!storage.setAlarm) return
    const current = await storage.getAlarm()
    if (current == null || current > at) await storage.setAlarm(at)
  }

  /**
   * Mesure publicitaire (Meta) : recharges qui gardent un contexte (`topup.meta` : adresse IP, navigateur, cookies du pixel), avec
   * la date de ce contexte (`metaHeld` : référence → date). Une recharge payée, échouée ou expirée l'efface elle-même (`dropMeta`) ;
   * le réveil efface ceux qui ont dépassé META_KEEP (recharge abandonnée, code jamais tapé), et `all` les efface tous (accord retiré).
   * Rend la date du prochain effacement, ou null s'il n'en reste aucun.
   */
  async sweepMeta({ now = Date.now(), all = false } = {}) {
    const storage = this.state.storage
    const held = (await storage.get('metaHeld')) ?? {}
    let next = null
    let swept = false
    for (const [reference, at] of Object.entries(held)) {
      if (!all && now - at < META_KEEP) { next = Math.min(next ?? Infinity, at + META_KEEP); continue }
      const t = await storage.get(`topup:${reference}`)
      if (t?.meta) await storage.put(`topup:${reference}`, withoutMeta(t)) // rien à copier dans D1 : `meta` n'y va jamais
      delete held[reference]
      swept = true
    }
    if (swept) await storage.put('metaHeld', held) // le réveil d'une génération, chaque minute, n'écrit rien pour rien
    return next
  }

  /** La recharge n'a plus de contexte publicitaire : elle sort de `metaHeld`. */
  async dropMeta(reference) {
    const held = (await this.state.storage.get('metaHeld')) ?? {}
    if (!(reference in held)) return
    delete held[reference]
    await this.state.storage.put('metaHeld', held)
  }

  /**
   * Inscription mise en attente par le webhook `user.created` de Clerk (`signup` : { ctx, createdAt, sendAt, tries }, voir clerk.js) :
   * envoyée à Meta une fois `sendAt` passé, sauf si l'accord a été retiré entre-temps (`signupWithdrawn`, POST /me/ads-consent, relu
   * juste avant l'envoi puis après). Après un échec passager (Meta sans réponse, 429, 5xx, ou D1 en panne), nouvel essai plus tard
   * (SIGNUP_RETRY), puis abandon : le contexte ne reste jamais au-delà. Une fois l'attente terminée (envoyée, déjà signalée, refusée,
   * abandonnée ou retirée), `signupDone` empêche un message rejoué par Svix de la recréer. Rend la date du prochain réveil, ou null.
   */
  async flushSignup({ now = Date.now() } = {}) {
    const storage = this.state.storage
    const withdrawn = async () => Boolean(await storage.get('signupWithdrawn'))
    const done = async () => { await storage.put('signup', null); await storage.put('signupDone', true); return null }
    const p = await storage.get('signup')
    if (!p) return null
    if (await withdrawn()) return done()
    if (now < p.sendAt) return p.sendAt
    const uid = this.accountId ?? (this.accountId = (await storage.get('account')) ?? null)
    if (!uid || !this.env.DB) return done()
    let out
    try {
      out = await sendRegistration(this.env, this.env.DB, uid, p.ctx, { now, createdAt: p.createdAt, wanted: async () => !(await withdrawn()) })
    } catch (e) {
      console.error('inscription en attente (D1)', e?.message ?? 'erreur')
      out = { retry: true }
    }
    // L'envoi attend le réseau : un retrait a pu arriver pendant ce temps et effacer l'attente, qui ne doit pas revenir.
    if (await withdrawn() || !(await storage.get('signup'))) return done()
    const wait = out.retry ? SIGNUP_RETRY[p.tries ?? 0] : undefined
    if (wait == null) return done()
    const sendAt = now + wait
    await storage.put('signup', { ...p, sendAt, tries: (p.tries ?? 0) + 1 })
    return sendAt
  }

  /**
   * Réveil : fait avancer chaque génération active, fait échouer (et rembourse) celle qui a dépassé son délai, puis se reprogramme
   * tant qu'il en reste. Chaque génération est traitée à part : une erreur sur l'une n'empêche ni les autres ni le prochain réveil.
   * Une génération d'épisode terminée ici (modèles sans webhook : Runware, Higgsfield ; webhook fal perdu ; délai dépassé) fait
   * ensuite avancer son épisode, exactement comme le webhook de fal (episodeHook : fusion suivante, vidéo prête ou échec) : sans
   * cela, l'épisode n'avancerait qu'à la prochaine lecture du site. L'avancement est rejouable (écritures conditionnées, tentatives
   * en INSERT OR IGNORE) : un webhook ou une lecture simultanés ne lancent rien deux fois.
   * Les écritures par l'IA en attente (writes.js) partent dès le début du réveil, pour que l'utilisateur n'attende pas derrière la
   * boucle des générations, et le réveil ne se termine qu'après elles : c'est lui qui les garde en vie (15 min au plus, bien au-delà
   * des 30 s laissées à une requête coupée). Une demande arrivée pendant qu'il écrit est prise tout de suite par le même réveil. Un seul
   * réveil tourne à la fois : pour que le suivi des générations (une fois par minute), l'inscription et le contexte publicitaire
   * n'attendent pas la fin des écritures, ces autres tâches (`duties`) repassent ici toutes les WAKE_EVERY tant qu'il attend, même
   * quand des écritures se chevauchent pendant des minutes. Les générations avancent aussi par le webhook et par les lectures du site.
   * Un passage de ces tâches qui lève (stockage en panne) n'arrête ni l'attente ni les passages suivants ; si c'est le dernier qui a
   * levé, le réveil échoue après ses écritures, pour être rejoué par le runtime.
   * `flush` ne rejette jamais. Pendant l'attente, le réveil suivant est programmé à WRITE_GUARD : si celui-ci est tué pendant un
   * appel (mise à jour du runtime), c'est lui qui reprend l'écriture restée `running` ; à la fin, s'il reste une écriture à faire
   * (demandée trop tard, issue pas écrite), le suivant arrive dans la seconde. Le réveil de secours passe une fois de plus après une
   * écriture terminée : il ne trouve rien à écrire et ne se reprogramme pas.
   */
  async alarm() {
    const writing = this.writes.flush()
    let over = false
    const end = writing.then(() => { over = true })
    let failed = null // ce qu'a levé le dernier passage des autres tâches
    try {
      for (;;) {
        failed = null
        try { await this.duties() } catch (e) { failed = e }
        if (over) break
        let timer = null
        await Promise.race([end, new Promise((resolve) => { timer = setTimeout(resolve, WAKE_EVERY); timer?.unref?.() })]) // (tests sous Node : ne retient pas le processus)
        clearTimeout(timer)
        if (over) break
      }
    } finally {
      await writing
      await this.wakeForWrites(WRITE_RETRY) // demandée pendant ce réveil et pas prise, ou issue pas écrite (stockage en panne)
    }
    if (failed) throw failed
  }

  /** Une écriture par l'IA n'est pas terminée : réveil dans `delay` ms au plus tard. */
  async wakeForWrites(delay) {
    if (await this.writes.pending().catch(() => true)) await this.wakeBy(Date.now() + delay)
  }

  /**
   * Les tâches du réveil hors écritures par l'IA (voir `alarm`) : contexte publicitaire, inscription en attente, suivi des générations
   * actives et avancement de leurs épisodes ; puis le prochain réveil est programmé. Rejouable : `alarm` y repasse chaque minute
   * tant qu'il attend une écriture.
   */
  async duties() {
    const storage = this.state.storage
    const acct = async (path, body) => (await this.fetch(new Request(`https://account${path}`, { method: 'POST', body: JSON.stringify(body) }))).json()
    let metaNext = null
    let signupNext = null
    try {
      try {
        metaNext = await this.sweepMeta() // contexte publicitaire trop ancien : effacé, que la recharge ait abouti ou non
      } catch (e) {
        console.error('réveil du compte (mesure publicitaire)', e.message)
        metaNext = Date.now() + WAKE_EVERY // nouvel essai au prochain réveil
      }
      try {
        signupNext = await this.flushSignup() // inscription en attente (webhook de Clerk) : envoyée à son heure
      } catch (e) {
        console.error('réveil du compte (inscription)', e.message)
        signupNext = (await storage.get('signup')) ? Date.now() + WAKE_EVERY : null
      }
      const account = this.accountId ?? (this.accountId = (await storage.get('account')) ?? null)
      const ended = new Map() // épisodes dont une génération vient de se terminer : `production/ep/run` → la génération
      const note = async (id) => {
        const after = await storage.get(`job:${id}`)
        const e = after?.episode
        if (e && !isActive(after)) ended.set(`${e.production}/${e.ep}/${e.run}`, after)
      }
      for (const [id, at] of Object.entries((await storage.get('active')) ?? {})) {
        try {
          const job = await storage.get(`job:${id}`)
          const now = Date.now()
          if (!job) {
            // Place prise par l'ancien code (réservation puis débit, sans génération) : sa route a pu s'arrêter en chemin.
            // Passé le délai d'envoi, le débit éventuel est rendu (sans débit : rien) et la place libérée.
            if (now - at > SUBMIT_DEADLINE) { await acct('/refund', { jobId: id }); await acct('/job/release', { jobId: id }) }
            continue
          }
          if (!isActive(job)) { await this.track(id, false); await note(id); continue } // terminée mais encore listée
          if (job.submitting) {
            // En cours d'envoi par la route ; passé le délai, la route est morte : échec remboursé.
            if (now > deadlineOf(job)) { await expireJob({ env: this.env, acct, job }); await note(id) }
            continue
          }
          let seen = job
          // Sans compte connu ou d'avant ce réveil (sans `origin` pour ses adresses /files) : on ne peut pas la suivre, seulement la borner.
          if (account && (job.origin || !this.env.FILES)) {
            try {
              seen = (await advanceJob({ env: this.env, acct, accountId: account, origin: job.origin, job })).job
            } catch (e) {
              console.error('réveil du compte', job.provider ?? 'fal', e.message) // erreur passagère : au prochain réveil
            }
          }
          // Jamais terminée chez le fournisseur : échec remboursé (`timeout`). Fichiers en cours de copie : refusé, au prochain réveil.
          if (isActive(seen) && now > deadlineOf(job)) await expireJob({ env: this.env, acct, job })
          await note(id)
        } catch (e) {
          console.error('réveil du compte', id, e.message)
        }
      }
      // Puis chaque épisode concerné avance une fois, toutes ses générations relues (deux clips terminés au même réveil : une fusion).
      if (account && this.env.DB) {
        const read = async (path) => (await this.fetch(new Request(`https://account${path}`))).json()
        for (const job of ended.values()) {
          try {
            const ctx = { env: this.env, uid: account, origin: job.origin, admin: false, acct, read, waitUntil: (p) => this.state.waitUntil?.(p) }
            await episodeHook(ctx, this.env.DB, job)
          } catch (e) {
            console.error('réveil du compte : épisode', job.episode?.ep, e.message) // au prochain webhook, réveil ou lecture
          }
        }
      }
    } finally {
      // Toujours reprogrammé tant qu'il reste une génération : un réveil qui échoue à répétition serait abandonné par le runtime.
      if (Object.keys((await storage.get('active')) ?? {}).length) await this.wake()
      if (metaNext != null) await this.wakeBy(metaNext) // puis au prochain contexte publicitaire à effacer
      if (signupNext != null) await this.wakeBy(signupNext) // et à l'heure de l'inscription en attente
      // Tout est reprogrammé AVANT d'attendre les écritures : si ce réveil est tué pendant un appel (mise à jour du runtime), le
      // suivant est déjà prévu, et c'est lui qui reprend l'écriture restée `running`.
      await this.wakeForWrites(WRITE_GUARD)
    }
  }

  async fetch(request) {
    const url = new URL(request.url)
    const { pathname } = url
    const who = request.headers.get('x-account')
    if (who && who !== this.accountId && ACCOUNT_ID.test(who)) {
      this.accountId = who
      if ((await this.state.storage.get('account')) !== who) await this.state.storage.put('account', who)
    }
    await this.retry()

    // Compte bloqué par un administrateur : `blocked` = { at, actor, reason } ou null (jamais effacé : le stockage de test n'a que get et put).
    // Bloqué, il ne peut plus lancer de génération ni ouvrir de recharge ; ses générations en cours, ses webhooks et ses remboursements continuent.
    const blocked = async () => (await this.state.storage.get('blocked')) ?? null
    if (pathname === '/blocked') return Response.json({ blocked: await blocked() })
    // Lecture pour l'administration : sans créer de portefeuille (ni crédit de développement) pour un compte qui n'en a pas.
    if (pathname === '/admin/state') return Response.json({ balance: (await this.state.storage.get('wallet'))?.balance ?? 0, blocked: await blocked() })
    // Résultat d'une action de l'administration gardé sous `adm:<clé>` (voir /admin/adjust) : D1 peut ne pas l'avoir noté.
    // `/admin/kept` le lit, ou le garde s'il est donné (`entry`) et que la clé est encore libre ; rend ce qui est gardé ou null.
    const kept = (key) => (key ? this.state.storage.get(`adm:${key}`) : null)
    const keep = (key, entry) => (key ? this.state.storage.put(`adm:${key}`, { ...entry, at: Date.now() }) : null)
    if (pathname === '/admin/kept') {
      const { key, entry } = await request.json()
      const prev = (await kept(key)) ?? null
      if (!prev && entry) await keep(key, entry)
      return Response.json(prev)
    }
    if (pathname === '/admin/block') {
      const { blocked: on, reason, actor, key } = await request.json()
      const action = on ? 'block' : 'unblock'
      const prev = await kept(key)
      if (prev) return prev.action === action ? Response.json({ ...prev.result, replayed: true }) : Response.json({ ok: false, error: 'key_conflict' }, { status: 409 })
      const next = on ? { at: Date.now(), actor, reason } : null
      await this.state.storage.put('blocked', next)
      await keep(key, { action, result: { ok: true, blocked: next } })
      return Response.json({ ok: true, blocked: next })
    }

    if (pathname === '/job/get') return Response.json((await this.state.storage.get(`job:${url.searchParams.get('id')}`)) ?? null)
    // Plusieurs générations d'un coup (`ids`, GET_MANY au plus), dans l'ordre demandé, null pour une inconnue : le suivi d'un épisode
    // « Images + voix off » (jusqu'à 70 générations) en une requête au compte au lieu d'une par génération.
    if (pathname === '/job/get-many') {
      const { ids } = await request.json().catch(() => ({}))
      if (!Array.isArray(ids) || ids.length > GET_MANY) return Response.json({ error: 'invalid_ids', max: GET_MANY }, { status: 400 })
      const jobs = await Promise.all(ids.map(async (id) => (typeof id === 'string' && id ? (await this.state.storage.get(`job:${id}`)) ?? null : null)))
      return Response.json({ jobs })
    }
    if (pathname === '/job/put') {
      const job = await request.json()
      // Un statut définitif ne change plus : un webhook ou un réveil en retard n'écrase pas une annulation (ni l'inverse) ;
      // le refus rend la génération enregistrée, pour que l'appelant réponde avec elle. Remettre le même statut reste permis
      // (sortie enregistrée), mais sans perdre ce que l'administration ou un remboursement y a noté (copie faite d'un état plus ancien).
      const prev = await this.state.storage.get(`job:${job.id}`)
      // Prise de la copie dans R2 (`storingAt` avec son jeton `storingBy`) : un seul suivi à la fois. Deux suivis partis de la même
      // copie de la génération voient tous deux le fournisseur terminé ; le second est refusé et rend la génération enregistrée.
      if (prev && job.storingAt && prev.storingAt && Date.now() - prev.storingAt < STORING && prev.storingBy !== job.storingBy && !TERMINAL.includes(prev.status)) {
        return Response.json({ ok: false, error: 'storing', job: prev }, { status: 409 })
      }
      // Copie d'un état plus ancien (encore active, sans `storingAt`) pendant qu'un autre suivi copie les fichiers : la marque reste,
      // sinon une annulation passerait pendant la copie et l'enregistrement final serait refusé.
      if (prev && !TERMINAL.includes(job.status) && !job.storingAt && prev.storingAt && Date.now() - prev.storingAt < STORING) Object.assign(job, { storingAt: prev.storingAt, storingBy: prev.storingBy })
      if (prev && TERMINAL.includes(prev.status) && job.status !== prev.status) return Response.json({ ok: false, error: 'terminal', status: prev.status, job: prev }, { status: 409 })
      if (prev && TERMINAL.includes(prev.status)) {
        job.refund = Math.max(prev.refund ?? 0, job.refund ?? 0)
        for (const k of ['failure', 'adminCancel', 'adminRefund']) if (prev[k] !== undefined) job[k] = prev[k]
      }
      await this.state.storage.put(`job:${job.id}`, job)
      await this.track(job.id, isActive(job)) // une génération terminée libère sa place
      if (isActive(job)) await this.wake()
      if (!job.storingAt) await this.record(jobItem(job), ...assetItems(job)) // l'étape « enregistrement en cours » n'est pas copiée
      return Response.json({ ok: true })
    }
    // Réservation d'une génération : même clé de demande → même génération (pas de second débit) ; sinon une place parmi
    // les générations actives du compte (au plus `max`), réservée tout de suite pour que deux envois simultanés ne la dépassent pas.
    // (Ancien protocole, gardé pour les routes encore en cours au déploiement : voir `/job/reserve`.)
    if (pathname === '/job/claim') {
      const { key, jobId, max } = await request.json()
      if (await blocked()) return Response.json(BLOCKED, { status: 403 }) // avant le dédoublonnage : un compte bloqué ne relance rien
      const seen = key ? await this.state.storage.get(`idem:${key}`) : null
      if (seen) return Response.json({ ok: true, existing: seen })
      const active = Object.keys((await this.state.storage.get('active')) ?? {})
      if (active.length >= max) return Response.json({ ok: false, error: 'too_many_active', max }, { status: 429 })
      if (key) await this.state.storage.put(`idem:${key}`, jobId)
      await this.track(jobId, true)
      return Response.json({ ok: true })
    }
    if (pathname === '/job/release') {
      await this.track((await request.json()).jobId, false)
      return Response.json({ ok: true })
    }

    // Quota du jour d'une fonction gratuite (ex. `enhance`) : `quota:<nom>:<AAAA-MM-JJ>`. `undo` rend une utilisation qui a échoué.
    if (pathname === '/quota/use') {
      const { name, day, max, undo = false } = await request.json()
      const key = `quota:${name}:${day}`
      const used = (await this.state.storage.get(key)) ?? 0
      if (undo) { await this.state.storage.put(key, Math.max(0, used - 1)); return Response.json({ ok: true }) }
      if (used >= max) return Response.json({ ok: false, error: 'daily_limit', max }, { status: 429 })
      await this.state.storage.put(key, used + 1)
      return Response.json({ ok: true, remaining: max - used - 1 })
    }

    // Écritures par l'IA (saison, script d'épisode), voir writes.js : la route les demande (`start` : quotas et fiche d'un bloc, 429
    // rendu tel quel), le réveil les fait, le client les suit (`get`, `list` à la réouverture du projet) puis dit les avoir vues (`seen`).
    // `production` (facultatif) : une fiche d'une autre production est rendue comme inconnue.
    if (pathname === '/write/start') {
      const out = await this.writes.start(await request.json().catch(() => null))
      return Response.json(out, { status: out.ok ? 200 : out.status })
    }
    if (pathname === '/write/get') return Response.json(await this.writes.get(url.searchParams.get('id'), { production: url.searchParams.get('production') }))
    if (pathname === '/write/list') return Response.json(await this.writes.list(url.searchParams.get('production')))
    if (pathname === '/write/briefs' && request.method === 'POST') {
      const { production, assumed } = await request.json()
      return Response.json(await this.writes.assume(production, assumed))
    }
    if (pathname === '/write/briefs') return Response.json(await this.writes.briefs(url.searchParams.get('production')))
    if (pathname === '/write/seen') {
      const { id, production = null } = (await request.json().catch(() => null)) ?? {}
      return Response.json(await this.writes.seen(id, { production }))
    }
    // Appels en cours d'une fonction limitée qui répond dans sa requête (`refs`) : baux qui expirent, à la place d'un compteur qu'une
    // requête interrompue ne rendait jamais (voir writes.js et limitedValue dans index.js).
    if (pathname === '/lease/take') return Response.json(await this.writes.takeLease((await request.json().catch(() => null)) ?? {}))
    if (pathname === '/lease/drop') return Response.json(await this.writes.dropLease((await request.json().catch(() => null)) ?? {}))

    // Fichiers téléversés mesurés (durée, plus petit côté) : `media:<adresse fal>`, lus avant le débit d'un outil limité.
    if (pathname === '/media/put') {
      const { url: file, secs, short, unsure } = await request.json()
      await this.state.storage.put(`media:${file}`, { secs, short: short ?? null, unsure: Boolean(unsure) }) // `unsure` absent : mesure d'avant ce contrôle (voir createJob.js)
      return Response.json({ ok: true })
    }
    if (pathname === '/media/get') return Response.json((await this.state.storage.get(`media:${url.searchParams.get('url')}`)) ?? null)

    // Recharges Mobile Money : `topup:<référence>`, plus la liste des références (les plus récentes d'abord) pour l'historique.
    if (pathname === '/topup/get') return Response.json((await this.state.storage.get(`topup:${url.searchParams.get('ref')}`)) ?? null)
    if (pathname === '/topup/list') {
      const refs = ((await this.state.storage.get('topups')) ?? []).slice(0, Number(url.searchParams.get('limit') ?? 50))
      const found = await Promise.all(refs.map((r) => this.state.storage.get(`topup:${r}`)))
      return Response.json(found.filter(Boolean))
    }
    // Ouverture : au plus `max` recharges ouvertes à la fois (chacune envoie une demande sur un téléphone), vérifié et réservé d'un coup.
    if (pathname === '/topup/open') {
      const { topup, max } = await request.json()
      if (await blocked()) return Response.json(BLOCKED, { status: 403 })
      const refs = (await this.state.storage.get('topups')) ?? []
      const recent = await Promise.all(refs.slice(0, 20).map((r) => this.state.storage.get(`topup:${r}`)))
      const open = recent.filter((t) => t && isOpen(t) && topup.createdAt - t.createdAt < OPEN_WINDOW).length
      if (open >= max) return Response.json({ ok: false, error: 'too_many_open', max }, { status: 429 })
      await this.state.storage.put(`topup:${topup.reference}`, topup)
      await this.state.storage.put('topups', [topup.reference, ...refs].slice(0, TOPUP_INDEX))
      if (topup.meta) {
        // Contexte publicitaire : effacé au plus tard META_KEEP après, même si la recharge n'aboutit jamais (voir sweepMeta).
        const at = Number.isFinite(topup.meta.at) ? topup.meta.at : topup.createdAt
        await this.state.storage.put('metaHeld', { ...((await this.state.storage.get('metaHeld')) ?? {}), [topup.reference]: at })
        await this.wakeBy(at + META_KEEP)
      }
      await this.record(topupItem(topup))
      return Response.json({ ok: true })
    }
    // Mise à jour partielle, seulement si la recharge est encore dans l'un des statuts `from` (jamais après un paiement abouti).
    if (pathname === '/topup/patch') {
      const { reference, from, ...fields } = await request.json()
      const t = await this.state.storage.get(`topup:${reference}`)
      if (!t || !from.includes(t.status)) return Response.json({ ok: false, topup: t ?? null })
      let next = { ...t, ...fields, updatedAt: Date.now() }
      // Échouée ici (refus de paygate, jamais créée chez lui) ou contexte trop ancien : le contexte publicitaire est effacé, comme dans
      // `/topup/apply` ; un paiement tardif sera crédité sans achat signalé.
      if (next.meta && (next.status === 'failed' || next.status === 'expired' || !metaFresh(next.meta))) {
        next = withoutMeta(next)
        await this.dropMeta(reference)
      }
      await this.state.storage.put(`topup:${reference}`, next)
      await this.record(topupItem(next))
      return Response.json({ ok: true, topup: next })
    }
    // Accord retiré dans le site (POST /me/ads-consent) : le contexte publicitaire de chaque recharge est effacé, plus aucun achat signalé ;
    // l'inscription en attente (webhook de Clerk) est effacée, et celle d'un webhook encore à venir ne sera pas gardée.
    if (pathname === '/topup/forget-meta') {
      await this.sweepMeta({ all: true })
      if (!(await this.state.storage.get('signupWithdrawn'))) await this.state.storage.put('signupWithdrawn', true)
      if (await this.state.storage.get('signup')) { await this.state.storage.put('signup', null); await this.state.storage.put('signupDone', true) }
      return Response.json({ ok: true })
    }
    // Inscription signalée par le webhook de Clerk, à envoyer plus tard (voir flushSignup) : { ctx, createdAt, sendAt }. Rejouée par
    // Svix, l'attente déjà gardée reste telle quelle, et une attente terminée n'est pas recréée ; accord déjà retiré : rien n'est gardé.
    if (pathname === '/signup/defer') {
      const p = await request.json().catch(() => null)
      if (!p?.ctx || typeof p.ctx !== 'object' || !Number.isFinite(p.sendAt)) return Response.json({ error: 'invalid_signup' }, { status: 400 })
      const storage = this.state.storage
      if (await storage.get('signupWithdrawn')) return Response.json({ ok: true, cancelled: true })
      if (await storage.get('signupDone')) return Response.json({ ok: true, done: true }) // déjà envoyée ou abandonnée : rien n'est gardé
      const kept = await storage.get('signup')
      if (!kept) await storage.put('signup', { ctx: p.ctx, createdAt: Number.isFinite(p.createdAt) ? p.createdAt : null, sendAt: p.sendAt, tries: 0 })
      await this.wakeBy(kept?.sendAt ?? p.sendAt)
      return Response.json({ ok: true, deferred: true })
    }

    // Le corps est lu AVANT le portefeuille : attendre le corps n'est pas une opération de stockage, une autre requête pourrait
    // écrire le portefeuille pendant ce temps et la nôtre réécrirait une copie périmée. Entre la lecture et l'écriture du portefeuille,
    // il n'y a ensuite que des opérations de stockage (rien ne s'intercale).
    const input = pathname === '/balance' ? null : await request.json()
    const w = await this.wallet()
    if (pathname === '/balance') return Response.json({ balance: w.balance })
    // État d'un paiement paygate (webhook ou lecture) : mise à jour de la recharge et crédit dans la même requête, donc sans croisement.
    // Le crédit est idempotent par référence : un webhook rejoué ou une lecture après le webhook ne crédite pas deux fois.
    if (pathname === '/topup/apply') {
      const { reference, payment, late } = input
      const t = await this.state.storage.get(`topup:${reference}`)
      if (!t) return Response.json({ ok: false, error: 'not_found' }, { status: 404 })
      const out = applyPayment(t, payment, { late })
      let credited = 0
      const items = []
      if (out.credit > 0) {
        const r = credit(w, { paymentId: reference, amount: out.credit })
        if (r.ok && !r.replay) { await this.state.storage.put('wallet', w); credited = out.credit; items.push(ledgerItem('credit', reference, out.credit, w.balance)) }
      }
      // Mesure publicitaire (Meta) : `meta` (accord, adresse IP, navigateur, cookies du pixel) n'est gardé que le temps de la recharge,
      // META_KEEP au plus. Payée, il sert une fois à l'achat (`Purchase`, ici seulement : le crédit n'a lieu qu'une fois par référence) ;
      // payée, échouée, expirée ou trop ancienne, elle l'efface (un paiement tardif après un échec est crédité, sans événement).
      let next = out.topup
      let purchase = null
      if (next?.meta && (credited > 0 || ['completed', 'failed', 'expired'].includes(next.status) || !metaFresh(next.meta))) {
        if (credited > 0 && metaFresh(next.meta)) purchase = next
        next = withoutMeta(next)
        await this.dropMeta(reference)
      }
      if (next !== t) { await this.state.storage.put(`topup:${reference}`, next); items.push(topupItem(next)) }
      if (items.length) await this.record(...items)
      if (purchase) {
        const p = emitMeta(this.env, async () => [await topupEvent('Purchase', { uid: this.accountId, topup: purchase, ctx: purchase.meta })])
        if (p && this.state.waitUntil) this.state.waitUntil(p)
        else if (p) await p
      }
      return Response.json({ ok: true, topup: next, credited, mismatch: out.mismatch ?? false, balance: w.balance })
    }

    // Réservation d'une génération, en une requête : même clé de demande → même génération, rendue telle qu'elle est (pas de second
    // débit, pas de second envoi) ; sinon une place parmi les générations actives (au plus `max`), le débit et la génération
    // (`submitting` : pas encore envoyée au fournisseur) écrits ensemble. Toutes les lectures sont faites avant la première écriture, et
    // les écritures se suivent sans rien entre elles (ni D1 ni réseau) : le runtime les valide d'un bloc. Le portefeuille est écrit en
    // dernier : même coupée en route, la suite ne laisse jamais un débit sans génération.
    if (pathname === '/job/reserve') {
      const { key, max, job, hold } = input
      const storage = this.state.storage
      if (await blocked()) return Response.json(BLOCKED, { status: 403 }) // avant le dédoublonnage : un compte bloqué ne relance rien
      const active = (await storage.get('active')) ?? {}
      const seen = key ? await storage.get(`idem:${key}`) : null
      if (seen) {
        const prev = await storage.get(`job:${seen}`)
        if (prev) return Response.json({ ok: true, existing: seen, job: prev, balance: w.balance })
        // Clé prise par l'ancien code, sans génération : sa route est peut-être encore en cours ; sinon la clé est reprise.
        if (active[seen] && Date.now() - active[seen] < SUBMIT_DEADLINE) return Response.json({ ok: true, existing: seen, job: null, balance: w.balance })
      }
      // Places comptées à part : les clips et fusions d'un épisode (`job.episode`) entre eux, le reste du studio entre lui (voir
      // `/job/reserve-many`) ; un épisode en cours ne bloque donc pas les autres générations du compte.
      const eps = (await storage.get('epjobs')) ?? {}
      // Fusion d'épisode réservée au lancement de l'épisode (`hold`, voir `/job/reserve-many`) : la réservation passe à la génération
      // (remboursement de la réservation et débit de la génération, montant égal, dans cette requête) au lieu d'un nouveau débit. Jamais
      // de débit ordinaire à la place : réservation pas encore faite (la reprise qui l'a annoncée ne l'a pas encore écrite) → 409
      // `hold_pending`, le passage réessaiera ; déjà prise, rendue ou d'un autre montant → 409 `hold_unusable`. Rien n'est écrit.
      const holds = typeof hold === 'string' && job.episode ? (await storage.get('epholds')) ?? {} : null
      const held = holds && Object.hasOwn(holds, hold) ? holds[hold] : null
      const usable = Boolean(held) && Math.abs(held.amount - job.cost) < 0.05 && Boolean(w.ops[`debit:${hold}`]) && !w.ops[`refund:${hold}`]
      if (holds && !usable) {
        const error = !held && !w.ops[`debit:${hold}`] ? 'hold_pending' : 'hold_unusable'
        return Response.json({ ok: false, error }, { status: 409 })
      }
      if (Object.keys(active).filter((id) => Boolean(eps[id]) === Boolean(job.episode)).length >= max) {
        await this.wake() // les places perdues sont rendues par le réveil, même si une alarme s'était perdue
        return Response.json({ ok: false, error: 'too_many_active', max }, { status: 429 })
      }
      const ledger = []
      if (usable) {
        const back = refund(w, { jobId: hold })
        ledger.push(ledgerItem('refund', hold, back.refunded, w.balance))
      }
      const r = debit(w, { jobId: job.id, amount: job.cost })
      if (!r.ok) return Response.json(r, { status: 402 }) // rien n'est écrit (portefeuille relu à la requête suivante) : pas de place à rendre
      ledger.push(ledgerItem('debit', job.id, job.cost, w.balance))
      active[job.id] = Date.now()
      await storage.put(`job:${job.id}`, job)
      await storage.put('active', active)
      if (job.episode) await storage.put('epjobs', episodeSlots(eps, active, [job.id]))
      if (usable) { delete holds[hold]; await storage.put('epholds', holds) }
      if (key) await storage.put(`idem:${key}`, job.id)
      await storage.put('wallet', w)
      await this.wake()
      await this.record(...ledger, jobItem(job))
      return Response.json({ ok: true, balance: w.balance, ...(usable ? { held: true } : {}) })
    }

    // Réservation groupée, tout ou rien : les clips d'un épisode (apps/api/src/episodes.js) et ses fusions. `items` : [{ key, job }]
    // (clé de demande et génération `submitting`, chacune marquée `episode`) ; `holds` : [{ key, amount, run, request }], les fusions
    // de l'exécution, débitées dès maintenant sous leur clé « ephold.… » et gardées dans `epholds` : la fusion lancée plus tard prend sa
    // réservation (`/job/reserve` avec `hold`) ; celle qui ne part jamais (épisode en échec, production supprimée) est remboursée par
    // `/job/hold-release`. En une requête : clés déjà vues → les générations existantes, rien de plus (la réservation d'un groupe est
    // atomique : rejouée, elle l'a eu en entier) ; sinon place pour tous les clips parmi les clips d'épisode actifs (au plus `max`),
    // solde d'au moins la somme des clips et des fusions (et de `need`, le devis vu par la route) ; puis un débit par clip et par fusion,
    // tout écrit, le portefeuille en dernier. Aucune lecture ni attente réseau entre la première écriture et la dernière : jamais une
    // partie des débits sans les autres.
    if (pathname === '/job/reserve-many') {
      const { items = [], holds = [], max, need = 0 } = input
      const storage = this.state.storage
      if (await blocked()) return Response.json(BLOCKED, { status: 403 })
      if (!Array.isArray(items) || !Array.isArray(holds) || !(items.length + holds.length) || items.some((it) => !it?.job?.id || !it.job.episode || !(it.job.cost > 0))
        || holds.some((h) => typeof h?.key !== 'string' || !HOLD_KEY.test(h.key) || !(h.amount > 0) || typeof h.run !== 'string' || typeof h.request !== 'string'
          || (h.episode != null && (typeof h.episode !== 'string' || h.episode.length > 200)))
        || new Set(holds.map((h) => h.key)).size !== holds.length) {
        return Response.json({ ok: false, error: 'invalid_items' }, { status: 400 })
      }
      const seen = await Promise.all(items.map((it) => (it.key ? storage.get(`idem:${it.key}`) : null)))
      if (seen.some(Boolean) || holds.some((h) => w.ops[`debit:${h.key}`])) {
        const jobs = await Promise.all(seen.map((id) => (id ? storage.get(`job:${id}`) : null)))
        return Response.json({ ok: true, existing: true, jobs: jobs.map((j) => j ?? null), balance: w.balance })
      }
      const active = (await storage.get('active')) ?? {}
      const eps = (await storage.get('epjobs')) ?? {}
      const held = holds.length ? (await storage.get('epholds')) ?? {} : null
      const mark = holds.find((h) => typeof h.episode === 'string')
      const lasts = mark ? (await storage.get('eplast')) ?? {} : null
      const prevLast = mark ? lasts[mark.episode] : null
      const last = mark && !(prevLast && Number(prevLast.since) > Number(mark.since))
        ? { ...lasts, [mark.episode]: { run: mark.run, request: mark.request, since: Number(mark.since) || 0 } } : null
      const busy = Object.keys(active).filter((id) => eps[id]).length
      if (items.length && busy + items.length > max) {
        await this.wake()
        return Response.json({ ok: false, error: 'too_many_active', max }, { status: 429 })
      }
      const total = Math.round((items.reduce((n, it) => n + it.job.cost, 0) + holds.reduce((n, h) => n + h.amount, 0)) * 10) / 10
      const required = Math.max(total, Number(need) || 0)
      if (w.balance < required) return Response.json({ ok: false, error: 'insufficient', missing: Math.round((required - w.balance) * 10) / 10, balance: w.balance }, { status: 402 })
      const ledger = []
      for (const { id, cost } of [...items.map((it) => it.job), ...holds.map((h) => ({ id: h.key, cost: h.amount }))]) {
        const r = debit(w, { jobId: id, amount: cost })
        if (!r.ok || r.replay) return Response.json({ ok: false, error: 'invalid_items' }, { status: 400 }) // portefeuille relu à la requête suivante : rien n'est écrit
        ledger.push(ledgerItem('debit', id, cost, w.balance))
      }
      const now = Date.now()
      for (const { job } of items) { active[job.id] = now; await storage.put(`job:${job.id}`, job) }
      if (items.length) {
        await storage.put('active', active)
        await storage.put('epjobs', episodeSlots(eps, active, items.map((it) => it.job.id)))
      }
      if (held) {
        for (const h of holds) held[h.key] = { amount: h.amount, run: h.run, request: h.request, at: now, ...(h.episode ? { episode: h.episode } : {}) }
        await storage.put('epholds', held)
      }
      // Dernière demande qui a réservé pour cet épisode (la plus récente prise de l'épisode, `since`) : ses réservations ne sont rendues
      // que si on la nomme ; celles des demandes précédentes, arrêtées, le sont par tout `/job/hold-release` de l'épisode.
      if (last) await storage.put('eplast', last)
      for (const { key, job } of items) if (key) await storage.put(`idem:${key}`, job.id)
      await storage.put('wallet', w)
      if (items.length) await this.wake()
      await this.record(...ledger, ...items.map((it) => jobItem(it.job)))
      return Response.json({ ok: true, balance: w.balance })
    }

    // Fusions réservées d'une exécution d'épisode jamais lancées (épisode en échec, prêt, production supprimée) : remboursées et
    // oubliées, en une requête. `run` + `request` : celles de cette demande, arrêtée (une reprise a les siennes). `episode` : aussi
    // celles de toutes les autres demandes de l'épisode encore détentrices, sauf la dernière qui a réservé (`eplast`, peut-être en
    // cours : jamais rendue sans être nommée) ; `all` (production supprimée) : toutes celles de l'épisode. Rejouée : rien de plus.
    if (pathname === '/job/hold-release') {
      const { run, request: req, episode, all = false } = input
      const storage = this.state.storage
      const held = (await storage.get('epholds')) ?? {}
      const last = typeof episode === 'string' ? ((await storage.get('eplast')) ?? {})[episode] ?? null : null
      const ledger = []
      let released = 0
      let changed = false
      for (const [k, h] of Object.entries(held)) {
        const named = typeof run === 'string' && h.run === run && (req == null || h.request === req)
        const stale = typeof episode === 'string' && h.episode === episode && (all === true || !(last && h.run === last.run && h.request === last.request))
        if (!named && !stale) continue
        const r = refund(w, { jobId: k })
        if (r.ok && !r.replay) { released += r.refunded; ledger.push(ledgerItem('refund', k, r.refunded, w.balance)) }
        delete held[k]
        changed = true
      }
      if (changed) {
        await storage.put('epholds', held)
        await storage.put('wallet', w)
        if (ledger.length) await this.record(...ledger)
      }
      return Response.json({ ok: true, released: Math.round(released * 10) / 10, balance: w.balance })
    }

    // ── Administration : chaque action d'argent se décide ici, en une requête (lecture, calcul, écriture) ──
    // Ajustement à la main : la clé de l'administrateur (« adm_… ») sert de référence au crédit ou au débit (types du grand livre
    // inchangés) ; le résultat est gardé sous `adm:<clé>`. Rejouée, la même clé rend ce résultat ; avec un autre montant : conflit.
    if (pathname === '/admin/adjust') {
      const { key, direction, amount, reason, actor } = input
      const prev = await this.state.storage.get(`adm:${key}`)
      if (prev) {
        if (prev.direction !== direction || prev.amount !== amount) return Response.json({ ok: false, error: 'key_conflict' }, { status: 409 })
        return Response.json({ ok: true, replayed: true, direction, amount, balance: w.balance })
      }
      const r = direction === 'credit' ? credit(w, { paymentId: key, amount }) : debit(w, { jobId: key, amount }) // jamais sous 0
      if (!r.ok) return Response.json(r, { status: 402 })
      await this.state.storage.put('wallet', w)
      await this.state.storage.put(`adm:${key}`, { direction, amount, reason, actor, at: Date.now() })
      if (!r.replay) await this.record(ledgerItem(direction, key, amount, w.balance))
      return Response.json({ ok: true, direction, amount, balance: w.balance })
    }
    // Remboursement d'une génération terminée : une seule fois par génération, au plus son débit ; noté sur la génération.
    if (pathname === '/job/refund') {
      const { jobId, amount, reason, actor, key } = input
      const seen = await kept(key) // même clé : le premier résultat, même si D1 ne l'a pas noté
      if (seen) {
        const same = seen.action === 'refund_job' && seen.ref === jobId && (seen.amount ?? null) === (amount ?? null)
        return same ? Response.json({ ...seen.result, replayed: true }) : Response.json({ ok: false, error: 'key_conflict' }, { status: 409 })
      }
      const job = await this.state.storage.get(`job:${jobId}`)
      if (!job) return Response.json({ ok: false, error: 'not_found' }, { status: 404 })
      if (!TERMINAL.includes(job.status)) return Response.json({ ok: false, error: 'job_active', status: job.status }, { status: 409 }) // voir /job/cancel
      if (!w.ops[`debit:${jobId}`]) return Response.json({ ok: false, error: 'no_debit' }, { status: 409 })
      const done = w.ops[`refund:${jobId}`]
      if (done) return Response.json({ ok: false, error: 'already_refunded', refunded: done.amount }, { status: 409 })
      const r = refund(w, { jobId, amount })
      await this.state.storage.put('wallet', w)
      const next = { ...job, refund: r.refunded, adminRefund: { at: Date.now(), actor, reason } }
      await this.state.storage.put(`job:${jobId}`, next)
      const result = { ok: true, refunded: r.refunded, balance: w.balance, job: next }
      await keep(key, { action: 'refund_job', ref: jobId, amount: amount ?? null, result })
      await this.record(ledgerItem('refund', jobId, r.refunded, w.balance), jobItem(next))
      return Response.json(result)
    }
    // Annulation d'une génération encore active, vérifiée, remboursée et notée en une requête (jamais une génération déjà terminée).
    // Par l'administration (bloquée chez le fournisseur, oubliée) : ce qui reste du débit est rendu. Par l'utilisateur (`user: true`) :
    // remboursée seulement si elle n'avait pas commencé, ce que la route affirme (`refundable` : état relu chez le fournisseur, encore
    // en file, annulation confirmée) ; l'état enregistré seul ne suffit pas, il peut dater. Elle passe CANCELED et libère sa place ; l'annulation chez le fournisseur
    // se fait avant, dans le Worker. Pendant la copie de ses fichiers dans R2 (`storingAt` récent), elle est en fait terminée : refusée.
    if (pathname === '/job/cancel') {
      const { jobId, reason, actor, user = false, refundable = false, key } = input
      const job = await this.state.storage.get(`job:${jobId}`)
      if (!job) return Response.json({ ok: false, error: 'not_found' }, { status: 404 })
      if (TERMINAL.includes(job.status)) return Response.json({ ok: false, error: 'not_active', status: job.status, job, balance: w.balance }, { status: 409 })
      if (job.storingAt && Date.now() - job.storingAt < STORING) return Response.json({ ok: false, error: 'storing', status: job.status, job, balance: w.balance }, { status: 409 })
      const owed = !user || (refundable === true && job.status === 'IN_QUEUE')
      const r = owed && w.ops[`debit:${jobId}`] && !w.ops[`refund:${jobId}`] ? refund(w, { jobId }) : null
      if (r) await this.state.storage.put('wallet', w)
      const refunded = r?.refunded ?? 0
      const now = Date.now()
      const note = user ? {} : { failure: 'admin_cancel', adminCancel: { at: now, actor, reason } }
      const next = { ...job, status: 'CANCELED', refund: w.ops[`refund:${jobId}`]?.amount ?? 0, finishedAt: now, storingAt: undefined, storingBy: undefined, ...note }
      await this.state.storage.put(`job:${jobId}`, next)
      await this.track(jobId, false)
      if (!user) await keep(key, { action: 'cancel_job', ref: jobId, result: { outcome: 'canceled', job: next, refunded, balance: w.balance } }) // résultat rendu par la route
      await this.record(...(r ? [ledgerItem('refund', jobId, refunded, w.balance)] : []), jobItem(next))
      return Response.json({ ok: true, refunded, balance: w.balance, job: next })
    }

    // Échec d'une génération constaté chez le fournisseur : remboursée et passée FAILED en une requête, seulement si elle est encore
    // active (une génération annulée ou terminée entre-temps n'est ni remboursée ni réécrite : 409 avec la génération enregistrée).
    if (pathname === '/job/fail') {
      const { jobId, failure, submitting = false } = input
      const job = await this.state.storage.get(`job:${jobId}`)
      if (!job) return Response.json({ ok: false, error: 'not_found' }, { status: 404 })
      if (TERMINAL.includes(job.status)) return Response.json({ ok: false, error: 'terminal', status: job.status, job, balance: w.balance }, { status: 409 })
      // Échec d'une réservation jamais envoyée (`submitting`, voir expireJob) : la route l'a envoyée et enregistrée entre-temps, elle continue.
      if (submitting && !job.submitting) return Response.json({ ok: false, error: 'sent', status: job.status, job, balance: w.balance }, { status: 409 })
      // Fichiers en cours de copie (un autre suivi a vu la génération terminée) : c'est lui qui décide de l'issue.
      if (job.storingAt && Date.now() - job.storingAt < STORING) return Response.json({ ok: false, error: 'storing', status: job.status, job, balance: w.balance }, { status: 409 })
      const r = refund(w, { jobId })
      if (r.ok && !r.replay) await this.state.storage.put('wallet', w)
      const next = { ...job, status: 'FAILED', failure, refund: w.ops[`refund:${jobId}`]?.amount ?? job.cost, finishedAt: Date.now(), storingAt: undefined, storingBy: undefined }
      await this.state.storage.put(`job:${jobId}`, next)
      await this.track(jobId, false)
      await this.record(...(r.ok && !r.replay ? [ledgerItem('refund', jobId, r.refunded, w.balance)] : []), jobItem(next))
      return Response.json({ ok: true, refunded: r.refunded ?? 0, balance: w.balance, job: next })
    }

    const body = input
    const run = { '/debit': debit, '/refund': refund, '/credit': credit }[pathname]
    if (!run) return new Response('not found', { status: 404 })
    const result = run(w, body)
    if (result.ok && !result.replay) {
      await this.state.storage.put('wallet', w)
      const kind = pathname.slice(1)
      await this.record(ledgerItem(kind, body.jobId ?? body.paymentId, kind === 'refund' ? result.refunded : body.amount, w.balance))
    }
    return Response.json(result, { status: result.ok ? 200 : 402 })
  }
}
