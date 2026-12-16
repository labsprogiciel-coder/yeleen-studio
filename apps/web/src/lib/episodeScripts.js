/**
 * Scripts des épisodes en cours d'écriture (champ « Script de l'épisode N ») : chaque frappe attend `delay` ms de calme, puis le texte
 * part au serveur (PUT /productions/:id/episodes/:ep/script) ; un seul envoi à la fois par épisode, et ce qui a été tapé pendant un
 * envoi part juste après. Sans React ni DOM (testé sous Node, test/episodeScripts.test.js) ; lib/useEpisodes.js l'enveloppe.
 *
 * États d'un épisode : `saved` (le serveur a ce texte), `pending` (modifié, envoi à venir), `saving` (envoi en route), `error`
 * (l'envoi a échoué : `error` garde l'erreur ; une nouvelle frappe, `flush`, `flushAll` ou `stop` réessaie).
 * `save(ep, text)` : l'envoi (rend une promesse) ; `onChange(ep, { text, state, error })` : chaque changement, pour l'affichage.
 * `setTimer`/`clearTimer` : horloge (tests).
 */
export const SCRIPT_SAVE_DELAY = 800

export function scriptSaver({ save, onChange = () => {}, delay = SCRIPT_SAVE_DELAY, setTimer = setTimeout, clearTimer = clearTimeout }) {
  const eps = new Map() // ep → { text, sent, state, error, timer, inflight }
  const of = (ep) => {
    if (!eps.has(ep)) eps.set(ep, { text: '', sent: null, state: 'saved', error: null, timer: null, inflight: null })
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
      s.state = s.inflight ? 'pending' : s.sent === text && s.state !== 'error' ? 'saved' : 'pending'
      stopTimer(s)
      if (s.state === 'pending' && !s.inflight) s.timer = setTimer(() => { s.timer = null; send(ep) }, delay)
      emit(ep)
    },
    flush,
    /** Arrête l'envoi prévu (sans l'envoyer) et attend celui en route : avant que le serveur réécrive le script lui-même (IA). */
    async hold(ep) {
      const s = of(ep)
      stopTimer(s)
      while (s.inflight) await s.inflight
    },
    /**
     * Texte connu du serveur (lecture, script écrit par l'IA) : remplace celui du champ, sauf s'il y a une saisie pas encore envoyée
     * (`force` : remplace quand même, l'envoi prévu est abandonné).
     */
    server(ep, text, { force = false } = {}) {
      const s = of(ep)
      if (!force && (s.state === 'pending' || s.state === 'saving' || s.state === 'error')) return
      stopTimer(s)
      s.text = text
      s.sent = text
      s.state = 'saved'
      s.error = null
      emit(ep)
    },
    /** { text, state, error } d'un épisode (texte vide et `saved` s'il n'a jamais été vu). */
    get(ep) {
      const s = eps.get(ep)
      return s ? { text: s.text, state: s.state, error: s.error } : { text: '', state: 'saved', error: null }
    },
    /**
     * Avant de quitter le projet : envoie tout ce qui n'est pas enregistré (modifié, en route ou en échec) et attend la fin ; rend les
     * épisodes dont l'envoi a encore échoué (leur texte reste là, rien n'est remplacé par celui du serveur).
     */
    async flushAll() {
      const left = [...eps].filter(([, s]) => s.state !== 'saved').map(([ep]) => ep)
      const done = await Promise.all(left.map(flush))
      return left.filter((_, i) => done[i].state === 'error')
    },
    /** Démontage : les envois prévus partent tout de suite, et ceux qui avaient échoué sont retentés (rien de tapé n'est abandonné). */
    stop() {
      for (const [ep, s] of eps) if (s.timer != null || (s.state === 'error' && !s.inflight)) send(ep)
    },
  }
}
