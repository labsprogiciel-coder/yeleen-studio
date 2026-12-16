import { onAdsConsent } from './consent.js'
import { signupMetadata } from './metaPixel.js'

const RETRY = [2000, 5000, 15000, 30000, 60000, 120000] // ms : nouveaux essais d'un choix que Clerk n'a pas pu enregistrer

/**
 * Choix du bandeau fait pendant une inscription (e-mail saisi, lien pas encore ouvert) : recopié dans la tentative d'inscription de
 * Clerk (`unsafeMetadata.meta`), seule chose que relit le webhook `user.created`. « Refuser » doit y arriver, sinon l'accord rangé à la
 * saisie de l'e-mail vaudrait encore : le choix reste en attente tant que Clerk ne l'a pas enregistré. Il est appliqué dès que la
 * tentative a un identifiant (choix fait pendant sa création), redemandé en cas d'échec (jusqu'à environ 4 min, et au retour du
 * réseau), et à chaque changement de la tentative. Un choix plus récent remplace celui en attente. Rend le désabonnement.
 */
export function syncSignupConsent(clerk, { retry = RETRY, win = typeof window === 'undefined' ? null : window } = {}) {
  let want = null // `meta` à enregistrer, ou null
  let busy = false
  let tries = 0
  let timer = null
  const flush = () => {
    const su = clerk.client?.signUp
    if (!want || busy || !su?.id || su.status === 'complete' || su.createdUserId) return
    const meta = want
    busy = true
    Promise.resolve()
      .then(() => su.update({ unsafeMetadata: { ...(su.unsafeMetadata ?? {}), meta } }))
      .then(() => { if (want === meta) { want = null; tries = 0 } }, () => {
        if (want !== meta || tries >= retry.length) return
        clearTimeout(timer)
        timer = setTimeout(flush, retry[tries++])
      })
      .finally(() => { busy = false; if (want && want !== meta) flush() })
  }
  const offConsent = onAdsConsent((e) => {
    if (e.type !== 'change' || e.remote) return
    const meta = e.choice === 'granted' ? signupMetadata().meta : { consent: false }
    if (!meta) return
    want = meta
    tries = 0
    clearTimeout(timer)
    flush()
  })
  const offClerk = typeof clerk.addListener === 'function' ? clerk.addListener(() => flush()) : null
  win?.addEventListener?.('online', flush)
  return () => {
    offConsent()
    if (typeof offClerk === 'function') offClerk()
    win?.removeEventListener?.('online', flush)
    clearTimeout(timer)
  }
}
