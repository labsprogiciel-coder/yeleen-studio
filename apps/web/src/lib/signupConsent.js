import { adsConsent, onAdsConsent } from './consent.js'
import { signupMetadata } from './metaPixel.js'

const RETRY = [2000, 5000, 15000, 30000, 60000, 120000] // ms : nouveaux essais d'un choix que Clerk n'a pas pu enregistrer

/** `meta` à ranger dans la tentative d'inscription selon le choix actuel : l'accord et ses champs, `{ consent: false }`, ou null. */
function currentMeta() {
  const choice = adsConsent()
  if (choice === 'denied') return { consent: false }
  if (choice === 'granted') return signupMetadata().meta ?? null
  return null
}

/** La tentative porte déjà ce choix (refus : pas d'accord rangé ; accord : `consent: true`). */
const already = (su, meta) => (meta.consent === true ? su.unsafeMetadata?.meta?.consent === true : su.unsafeMetadata?.meta?.consent !== true)

/**
 * Choix du bandeau fait pendant une inscription (e-mail saisi, lien pas encore ouvert) : recopié dans la tentative d'inscription de
 * Clerk (`unsafeMetadata.meta`), seule chose que relit le webhook `user.created`. « Refuser » doit y arriver, sinon l'accord rangé à la
 * saisie de l'e-mail vaudrait encore. Ce qui est écrit est toujours tiré du choix actuel au moment de l'écrire (jamais un choix plus
 * ancien), et seulement si la tentative ne le porte pas déjà. Un choix fait dans un autre onglet compte aussi : l'onglet où se trouve
 * l'inscription l'applique. Tant que Clerk ne l'a pas enregistré, il est redemandé : dès que la tentative a un identifiant (choix fait
 * pendant sa création), à chaque changement de la tentative, en cas d'échec (jusqu'à environ 4 min) et au retour du réseau. Un refus
 * fait dans un onglet qui ne connaît pas l'inscription en cours relit d'abord la tentative chez Clerk. Rend le désabonnement.
 */
export function syncSignupConsent(clerk, { retry = RETRY, win = typeof window === 'undefined' ? null : window } = {}) {
  let dirty = false // un choix reste à recopier
  let busy = false
  let stopped = false
  let tries = 0
  let timer = null
  const later = () => {
    if (stopped || tries >= retry.length) return
    clearTimeout(timer)
    timer = setTimeout(flush, retry[tries++])
  }
  function flush() {
    if (stopped || !dirty || busy) return
    const su = clerk.client?.signUp
    const meta = currentMeta()
    if (!meta || !su?.id || su.status === 'complete' || su.createdUserId || already(su, meta)) {
      if (meta && su?.id) { dirty = false; tries = 0 } // rien à corriger sur cette tentative
      return
    }
    busy = true
    Promise.resolve()
      .then(() => su.update({ unsafeMetadata: { ...(su.unsafeMetadata ?? {}), meta } }))
      .then(() => { tries = 0; busy = false; flush() }, () => { busy = false; later() }) // relu : le choix a pu changer entre-temps
  }
  const offConsent = onAdsConsent((e) => {
    if (e.type !== 'change') return
    dirty = true
    tries = 0
    clearTimeout(timer)
    const su = clerk.client?.signUp
    // Onglet ouvert avant l'inscription : sa copie de la tentative est vide. On la relit chez Clerk avant de conclure.
    if (e.choice === 'denied' && !su?.id && typeof clerk.client?.reload === 'function') {
      Promise.resolve().then(() => clerk.client.reload()).catch(() => {}).finally(flush)
    } else flush()
  })
  const offClerk = typeof clerk.addListener === 'function' ? clerk.addListener(() => flush()) : null
  win?.addEventListener?.('online', flush)
  return () => {
    stopped = true
    offConsent()
    if (typeof offClerk === 'function') offClerk()
    win?.removeEventListener?.('online', flush)
    clearTimeout(timer)
  }
}
