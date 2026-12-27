import { useRef, useState } from 'react'
import { ENHANCE_CHARS, enhanceMax } from '@studio/catalog/text'
import Icon from '../lib/icons.jsx'
import { api, apiEnabled } from '../lib/api.js'
import { rememberEnglish } from '../lib/english.js'
import { useToast } from '../lib/toasts.jsx'
import '../styles/edit-panel.css' // .ep-ai

const ENHANCE_ERRORS = {
  account_blocked: () => 'Votre compte est suspendu. Contactez le support.',
  daily_limit: (e) => `Limite du jour atteinte : ${e.body.max} améliorations. Revenez demain.`,
  moderation: () => 'Ce texte ne peut pas être amélioré.',
  invalid_text: () => 'Écrivez d’abord quelques mots.',
  not_enhanceable: () => 'Ce modèle ne génère qu’un seul plan : choisissez Kling 3.0 pour découper une idée.',
}
/** Les mêmes, pour les écrans qui tutoient (Projets). */
const ENHANCE_ERRORS_TU = {
  account_blocked: () => 'Ton compte est suspendu. Contacte le support.',
  daily_limit: (e) => `Limite du jour atteinte : ${e.body.max} améliorations. Reviens demain.`,
  invalid_text: () => 'Écris d’abord quelques mots.',
  brief_full: () => 'Ton texte est trop proche de la limite pour être amélioré. Raccourcis-le un peu, puis réessaie.',
}

/**
 * Bouton étincelle « Améliorer » : réécrit le texte pour le modèle choisi (voir apps/api/src/enhance.js), écrit le script d'une
 * voix off à partir de l'idée tapée (`kind: 'voice'`, dans `language`), ou précise le texte d'un champ de la page Modèles
 * (`kind: 'template'`, `workflowId` et `field`), ou découpe l'idée en plans (`kind: 'shots'`, `modelId` multi-plans) : la réponse
 * va alors à `onPlans(plans)`, qui rend de quoi l'annuler. Annuler dans le message de confirmation.
 * `onChange` rend `false` quand le texte ne peut plus changer (vidéo lancée entre-temps). `text` : mot affiché à côté de l'étincelle.
 * `tu` : les messages tutoient. `enhance` : { value, onChange, onPlans, kind, …ce que l'API attend pour ce kind }. Absent sans l'API (moteur simulé).
 */
export default function EnhanceButton({ value, onChange, onPlans, kind, text: word, tu = false, ...spec }) {
  const [busy, setBusy] = useState(false)
  const toast = useToast()
  const current = useRef(value) // le texte au retour de l'appel : une saisie faite entre-temps n'est pas écrasée
  current.current = value
  if (!apiEnabled) return null
  // Mêmes bornes que l'API (POST /enhance) : hors d'elles, l'étincelle s'éteint et dit pourquoi, au lieu d'un refus mal expliqué.
  const short = value.trim().length < ENHANCE_CHARS.min
  const max = enhanceMax(kind)
  const long = value.trim().length > max
  const voice = kind === 'voice'
  const label = voice ? 'Écrire le script à partir de cette idée' : kind === 'shots' ? 'Découper cette idée en plans' : 'Améliorer le texte'
  const why = short ? `${tu ? 'Écris' : 'Écrivez'} d’abord quelques mots` : long ? `Améliorer : ${max.toLocaleString('fr-FR')} caractères au plus` : label
  const kept = () => toast('Le texte a changé pendant l’amélioration : il est gardé tel quel.')
  const run = async () => {
    const before = value
    setBusy(true)
    try {
      const { text, english, plans } = await api.enhance({ text: before, kind, ...spec })
      if (current.current !== before) return kept()
      if (plans) {
        for (const p of plans) rememberEnglish(p.text, p.english)
        return toast(`Idée découpée en ${plans.length} plans.`, { label: 'Annuler', onClick: onPlans(plans.map(({ english: _, ...p }) => p)) })
      }
      rememberEnglish(text, english) // le texte affiché reste le sien ; l'anglais part au modèle (lib/english.js)
      if (onChange(text) === false) return kept()
      toast(voice ? 'Script écrit.' : 'Texte amélioré.', { label: 'Annuler', onClick: () => { if (current.current === text) onChange(before) } })
    } catch (e) {
      toast(((tu && ENHANCE_ERRORS_TU[e.body?.error]) || ENHANCE_ERRORS[e.body?.error])?.(e) ?? `Amélioration indisponible : ${tu ? 'réessaie' : 'réessayez'} dans un instant.`)
    } finally { setBusy(false) }
  }
  return (
    <button type="button" className={`ep-ai${word ? ' word' : ''}`} aria-label={label} title={why} aria-busy={busy} disabled={busy || short || long} onClick={run}>
      <Icon name="sparkle" size={16} />{word}
    </button>
  )
}
