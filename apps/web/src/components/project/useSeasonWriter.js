import { useEffect, useRef, useState } from 'react'
import { ApiError } from '../../lib/api.js'
import { writeSeason } from '../../lib/productions.js'
import { REWRITE_CONFIRM_TEXT, applySeason, confirmable, lateSeasons, seasonBlocker, seasonErrorText, writingText } from '../../lib/seasonWriter.js'

/**
 * « Écrire la saison avec l’IA » (gratuit, voir lib/seasonWriter.js) : enregistre d'abord ce qui attend (l'API lit la production
 * enregistrée), demande la saison, puis l'intègre au document (la sauvegarde automatique l'écrit). Une saison déjà écrite n'est
 * remplacée qu'au second clic (`confirming`, oublié au changement d'étape ; un double clic ne confirme pas, voir CONFIRM_DELAY).
 * Rend { write, writing, confirming }.
 * `onDone(n, remaining, from)` : saison reçue, `from` étant l'étape d'où l'écriture est partie (null : saison arrivée après le départ
 * d'un panneau précédent) ; `say(texte)` : messages (attente, confirmation, échec).
 * `kind` : celui de la production ('podcast' par défaut, 'drama', 'faceless' ou 'conte') : normalisation de la saison reçue, textes de
 * l'attente et des échecs.
 * Panneau démonté pendant l'écriture : sa sauvegarde est arrêtée et une autre a pu enregistrer depuis ; la saison n'y est donc pas
 * appliquée mais confiée à `lateSeasons`, que le prochain panneau ouvert sur la même production intègre à son propre document.
 * Chaque demande est numérotée (`lateSeasons.ticket()`) : la réponse d'une demande plus ancienne que la dernière saison intégrée à la
 * production (panneau rouvert et saison réécrite entre-temps) est ignorée, sur les deux chemins.
 *
 * const { write, writing, confirming } = useSeasonWriter({ prod, step, say: setNotice, kind: 'drama', onDone })
 */
export default function useSeasonWriter({ prod, step, say, onDone, kind = 'podcast' }) {
  const [writing, setWriting] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const busy = useRef(false) // double clic : un seul envoi
  const armed = useRef(0) // heure du premier clic de la réécriture
  const alive = useRef(true)
  const done = useRef(onDone)
  done.current = onDone
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  useEffect(() => { setConfirming(false) }, [step])

  // Saison reçue après le départ d'un panneau précédent : intégrée ici dès que cette production est chargée.
  const { load, id, update } = prod
  const [arrivals, setArrivals] = useState(0)
  useEffect(() => lateSeasons.listen(() => setArrivals((k) => k + 1)), [])
  useEffect(() => {
    if (load !== 'ready' || id == null) return
    const late = lateSeasons.take(id)
    if (!late) return
    update((x) => ({ ...x, data: applySeason(x.data, late.season, kind) }))
    done.current(late.season.length, late.remaining, null)
  }, [load, id, update, arrivals, kind])

  async function write() {
    if (busy.current || prod.load !== 'ready') return
    const d = prod.doc.data
    const blocked = seasonBlocker(d)
    if (blocked) { setConfirming(false); say(seasonErrorText(blocked, kind)); return }
    if (d.season.length > 0) {
      if (!confirming) { armed.current = Date.now(); setConfirming(true); say(REWRITE_CONFIRM_TEXT); return }
      if (!confirmable(armed.current, Date.now())) return // second clic d'un double clic : la mise en garde reste affichée
    }
    const from = step
    const token = lateSeasons.ticket()
    busy.current = true
    setConfirming(false)
    setWriting(true)
    say(writingText(kind))
    try {
      const pid = await prod.sync()
      if (!pid) throw new ApiError(0, { error: 'not_saved' })
      const r = await writeSeason(pid)
      const season = Array.isArray(r?.season) ? r.season : []
      if (!season.length) throw new ApiError(502, { error: 'provider' })
      if (!alive.current) { lateSeasons.put(pid, { season, remaining: r.remaining, token }); return }
      if (!lateSeasons.claim(pid, token)) return // une demande plus récente a déjà été intégrée
      prod.update((x) => ({ ...x, data: applySeason(x.data, season, kind) }))
      done.current(season.length, r.remaining, from)
    } catch (e) {
      if (alive.current) say(seasonErrorText(e, kind))
    } finally {
      busy.current = false
      if (alive.current) setWriting(false)
    }
  }
  return { write, writing, confirming }
}
