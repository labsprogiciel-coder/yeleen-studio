import { sentVideoText } from '@studio/catalog/text'

/**
 * Limite de texte du fournisseur (`caps.promptMax`, Happy Wan : 25 000 caractères), comptée sur le texte envoyé comme le fait l'API
 * (apps/api/src/pricing.js) : plans tels qu'ils partent (références réécrites), style choisi, style de la marque, citations « Image 1 ».
 * `req` : { plans: [{ text }], style, brandStyle, references: [{ kind }] }. Rend { max, length, over } ; sans limite, max vaut null.
 */
export function promptLimit(model, req) {
  const max = model?.caps?.promptMax
  if (!max) return { max: null, length: 0, over: false }
  const length = sentVideoText(model, req).length
  return { max, length, over: length > max }
}

/** Références envoyées avec une vidéo à refaire (comme templateFiles côté API) : fichiers fixes et entrées remplies, dans l'ordre. */
export const templateReferences = (inputs, given = {}) => inputs.filter((i) => i.slot === 'reference' && (i.mode === 'fixed' || given[i.idx]))
