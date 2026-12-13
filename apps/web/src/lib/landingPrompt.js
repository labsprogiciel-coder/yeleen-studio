/**
 * Idée tapée dans la barre de création de l'accueil : envoi vers le studio, ou l'inscription.
 */
import { cleanPrompt, startLink } from './promptLink.js'
import { track } from './posthog.js'

/** Envoie l'idée comme « Créer » : mesure (jamais le texte), puis le studio ou l'inscription. Rien sans texte ; true si elle est partie. */
export function sendIdea(navigate, idea, mode, signedIn) {
  const text = cleanPrompt(idea)
  if (!text) return false
  track('landing_prompt', { mode, length: text.length })
  navigate(startLink(text, mode, signedIn))
  return true
}
