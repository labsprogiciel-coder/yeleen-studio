/** Mise en page du filigrane (sans DOM : testée sous Node). Voir lib/watermark.js. */
export const MARK_TEXT = 'Fait avec Qreativ'
export const KEEP = new Set(['image/png', 'image/jpeg', 'image/webp'])

/** Place de la pastille dans une image de w × h pixels (sans DOM : testée seule). `textWidth` : largeur du texte à la taille 1. */
export function markLayout(w, h, textWidth = 7.6) {
  const short = Math.min(w, h)
  const size = Math.max(12, Math.round(short * 0.032)) // taille du texte
  const pad = Math.round(size * 0.55)
  const icon = Math.round(size * 1.25)
  const height = icon + pad * 2 - Math.round(size * 0.3)
  const width = pad + icon + Math.round(size * 0.45) + Math.ceil(textWidth * size) + pad
  const margin = Math.max(8, Math.round(short * 0.025))
  return { x: w - width - margin, y: h - height - margin, width, height, size, pad, icon, radius: Math.round(height / 2) }
}

/** Nom du fichier exporté : même nom, extension du format de sortie. */
export const markedName = (name, type) => (KEEP.has(type) ? name : `${String(name).replace(/\.[^.]+$/, '')}.png`)

