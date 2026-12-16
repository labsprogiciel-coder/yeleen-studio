/**
 * Scripts des épisodes en cours d'écriture (champ « Script de l'épisode N ») : chaque frappe attend `delay` ms de calme, puis le texte
 * part au serveur (PUT /productions/:id/episodes/:ep/script) ; un seul envoi à la fois par épisode, et ce qui a été tapé pendant un
 * envoi part juste après. Sans React ni DOM (testé sous Node, test/episodeScripts.test.js) ; lib/useEpisodes.js l'enveloppe.
 *
 * États d'un épisode : `saved` (le serveur a ce texte), `pending` (modifié, envoi à venir), `saving` (envoi en route), `error`
 * (l'envoi a échoué : `error` garde l'erreur ; une nouvelle frappe, `flush`, `flushAll` ou `stop` réessaie, sauf pendant `hold`).
 * `save(ep, text)` : l'envoi (rend une promesse) ; `onChange(ep, { text, state, error })` : chaque changement, pour l'affichage.
 * `setTimer`/`clearTimer` : horloge (tests).
 */
export const SCRIPT_SAVE_DELAY = 800

export function scriptSaver({ save, onChange = () => {}, delay = SCRIPT_SAVE_DELAY, setTimer = setTimeout, clearTimer = clearTimeout }) {
  const eps = new Map() // ep → { text, sent, state, error, timer, inflight, held, touched }
  // Horloge des changements faits ici (frappe, enregistrement réussi, script de l'IA) : `touched` d'un épisode est sa dernière valeur.
  // Une lecture du serveur partie avant (`mark()` pris à son départ) est plus ancienne que ce changement : elle ne le remplace pas.
  let clock = 0
  const of = (ep) => {
    if (!eps.has(ep)) eps.set(ep, { text: '', sent: null, state: 'saved', error: null, timer: null, inflight: null, held: false, touched: 0 })
    return eps.get(ep)
  }
  const emit = (ep) => {
    const s = of(ep)
    onChange(ep, { text: s.text, state: s.state, error: s.error })
  }
  const stopTimer = (s) => {
    if (s.timer != null) clearTimer(s.timer)
    s.timer = null
  }

  async function send(ep) {
    const s = of(ep)
    stopTimer(s)
    if (s.inflight) return s.inflight // la suite part à la fin de cet envoi
    if (s.sent === s.text && s.state !== 'error') {
      s.state = 'saved'
      emit(ep)
      return
    }
    const text = s.text
    s.state = 'saving'
    s.error = null
    emit(ep)
    s.inflight = (async () => {
      try {
        await save(ep, text)
        s.sent = text
        s.touched = ++clock // le serveur a ce texte depuis maintenant : une lecture partie avant ne le connaît pas
        s.state = s.text === text ? 'saved' : 'pending'
      } catch (e) {
        s.error = e
        s.state = 'error'
      } finally {
        s.inflight = null
      }
      emit(ep)
      if (s.state === 'pending') await send(ep) // tapé pendant l'envoi : il part tout de suite
    })()
    return s.inflight
  }

  /** Envoie tout de suite ce qui attend et attend la fin des envois ; rend l'état final ({ state, error }). */
  async function flush(ep) {
    const s = of(ep)
    if (s.state === 'pending' || s.state === 'error') await send(ep)
    while (s.inflight) await s.inflight
    return { state: s.state, error: s.error }
  }

  return {
    /** Texte tapé : affiché tout de suite, envoyé après `delay` ms sans nouvelle frappe. */
    edit(ep, text) {
      const s = of(ep)
      s.text = text
      s.touched = ++clock
      s.state = s.inflight ? 'pending' : s.sent === text && s.state !== 'error' ? 'saved' : 'pending'
      stopTimer(s)
      if (s.state === 'pending' && !s.inflight) s.timer = setTimer(() => { s.timer = null; send(ep) }, delay)
      emit(ep)
    },
    flush,
    /**
     * Arrête l'envoi prévu (sans l'envoyer) et attend celui en route : avant que le serveur réécrive le script lui-même (IA). Jusqu'à
     * `server(…)` ou `release`, ni `flushAll` ni `stop` ne renvoient ce texte (il écraserait celui de l'IA).
     */
    async hold(ep) {
      const s = of(ep)
      s.held = true
      stopTimer(s)
      while (s.inflight) await s.inflight
    },
    /** La réécriture a échoué : le texte tapé redevient envoyable (il reste tel quel, sans nouvel envoi immédiat). */
    release(ep) {
      of(ep).held = false
    },
    /** Repère à prendre au départ d'une lecture du serveur, à rendre à `server(…, { since })` et `changedSince` à son arrivée. */
    mark: () => clock,
    /** Cet épisode a-t-il changé ici (frappe, enregistrement réussi, script de l'IA) depuis le repère `since` ? */
    changedSince(ep, since) {
      const s = eps.get(ep)
      return Boolean(s) && since != null && s.touched > since
    },
    /**
     * Texte connu du serveur (lecture, script écrit par l'IA) : remplace celui du champ, sauf s'il y a une saisie pas encore envoyée,
     * ou si l'épisode a changé ici depuis le départ de cette lecture (`since` : le repère de `mark()`) : une réponse lente porte
     * l'ancien script, et l'afficher ferait enregistrer cet ancien texte à la frappe suivante. `force` (script de l'IA) : remplace
     * quand même, l'envoi prévu est abandonné. Rend vrai si le texte a été pris.
     */
    server(ep, text, { force = false, since = null } = {}) {
      const s = of(ep)
      if (!force && (s.state === 'pending' || s.state === 'saving' || s.state === 'error')) return false
      if (!force && since != null && s.touched > since) return false
      stopTimer(s)
      s.held = false
      s.text = text
      s.sent = text
      s.state = 'saved'
      s.error = null
      if (force) s.touched = ++clock
      emit(ep)
      return true
    },
    /** { text, state, error } d'un épisode (texte vide et `saved` s'il n'a jamais été vu). */
    get(ep) {
      const s = eps.get(ep)
      return s ? { text: s.text, state: s.state, error: s.error } : { text: '', state: 'saved', error: null }
    },
    /**
     * Avant de quitter le projet : envoie tout ce qui n'est pas enregistré (modifié, en route ou en échec) et attend la fin, y compris ce
     * qui a été tapé pendant l'attente (chaque échec n'est retenté qu'une fois) ; rend les épisodes en échec à la fin (leur texte reste
     * là, rien n'est remplacé par celui du serveur). Un épisode retenu par `hold` (réécriture par l'IA en cours) n'est pas renvoyé.
     */
    async flushAll() {
      const tried = new Set()
      for (;;) {
        const todo = [...eps].filter(([ep, s]) => !s.held && (s.state === 'pending' || s.state === 'saving' || (s.state === 'error' && !tried.has(ep))))
          .map(([ep]) => ep)
        if (!todo.length) break
        for (const ep of todo) tried.add(ep)
        await Promise.all(todo.map(flush))
      }
      return [...eps].filter(([, s]) => !s.held && s.state === 'error').map(([ep]) => ep)
    },
    /**
     * Démontage : les envois prévus partent tout de suite, et ceux qui avaient échoué sont retentés (rien de tapé n'est abandonné),
     * sauf un épisode retenu par `hold`.
     */
    stop() {
      for (const [ep, s] of eps) if (!s.held && (s.timer != null || (s.state === 'error' && !s.inflight))) send(ep)
    },
  }
}

/** Au-delà, « Retour » n'attend plus l'enregistrement des scripts (requête bloquée) : il le compte comme un échec. */
export const LEAVE_WAIT = 10_000

/**
 * Décision de « Retour » (useEpisodes.leave) : `flushAll()` (scriptSaver) envoie les scripts pas encore enregistrés. La fonction rendue
 * résout `true` (on peut quitter), `false` (premier échec : rester, le texte est toujours dans son champ) ou `null` (un « Retour » est déjà
 * en cours : ce clic est ignoré). Après un avertissement, le « Retour » suivant réessaie puis quitte même en cas d'échec ; un essai réussi
 * efface l'avertissement. Un envoi qui dure plus de `wait` ms compte comme un échec (il continue en arrière-plan).
 */
export function leaveGate(flushAll, { wait = LEAVE_WAIT, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  let warned = false
  let busy = false
  return async function leave() {
    if (busy) return null
    busy = true
    let timer = null
    try {
      const late = new Promise((resolve) => { timer = setTimer(() => resolve(['…']), wait) })
      const failed = await Promise.race([flushAll().catch(() => ['…']), late])
      if (!failed.length || warned) {
        warned = false
        return true
      }
      warned = true
      return false
    } finally {
      clearTimer(timer)
      busy = false
    }
  }
}
