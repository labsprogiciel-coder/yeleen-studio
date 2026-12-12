/**
 * Idée tapée sur l'accueil (barre de création ou champ du menu flottant) : même envoi vers le studio, ou l'inscription.
 */
import { cleanPrompt, startLink } from './promptLink.js'
import { track } from './posthog.js'

/**
 * Mode de la barre de création de l'accueil : celui choisi, sinon celui de la copie animée visible ; null sans barre (vidéo par défaut).
 * Lu dans la page : le menu n'a pas accès à l'état de Home.
 */
export function heroMode(doc = globalThis.document) {
  const form = doc?.querySelector?.('form.hc-wrap')
  if (!form) return null
  const picked = form.querySelector('input[name="hc-mode"]:checked')
  if (picked) return picked.value
  const copy = [...form.querySelectorAll('.hc-mode .swap')].find((el) => Number(getComputedStyle(el).opacity) > 0.5)
  if (!copy) return null
  return copy.lastElementChild?.classList.contains('on') ? 'video' : 'image'
}

/** Envoie l'idée comme « Créer » : mesure (jamais le texte), puis le studio ou l'inscription. Rien sans texte ; true si elle est partie. */
export function sendIdea(navigate, idea, mode, signedIn) {
  const text = cleanPrompt(idea)
  if (!text) return false
  track('landing_prompt', { mode, length: text.length })
  navigate(startLink(text, mode, signedIn))
  return true
}
