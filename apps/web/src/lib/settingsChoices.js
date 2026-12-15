/**
 * Choix et pastilles des réglages compacts (Segmented, SpecPills) : ce qui est écrit, l'icône et le nom lu. Fonctions pures, testées
 * (test/settingsChoices.test.js) : les noms lus (« Cadre 9:16 », « Son activé », « 16:9 · YouTube ») sont le contrat d'accessibilité.
 */

/** Icône d'un cadre (lib/icons.jsx), dessinée à ses proportions : verticale pour « 9:16 », horizontale sinon. */
export const frameIcon = (ratio) => (ratio === '9:16' ? 'frame916' : 'frame169')

/**
 * Pastille d'une précision de l'épisode (lib/dramaData.js `dramaSpecs`) : un cadre (« 9:16 », lu « Cadre 9:16 ») ou le son natif
 * (« Son ON », lu « Son activé ») ; toute autre précision est écrite telle quelle, sans icône.
 */
export function specPill(x) {
  if (/^\d+:\d+$/.test(x)) return { id: x, icon: frameIcon(x), label: x, aria: `Cadre ${x}` }
  if (/^son\b/i.test(x)) return { id: x, icon: 'sound', label: x, aria: 'Son activé' }
  return { id: x, label: x }
}

/**
 * Choix du cadre : l'icône du cadre à ses proportions, « 16:9 » écrit et sa destination à côté (« YouTube », tirée de `labels`, voir
 * lib/podcastData.js `RATIO_LABELS` : « 16:9 · YouTube ») ; l'étiquette entière en infobulle et dans le nom lu.
 */
export const ratioChoices = (ratios, labels = {}) => ratios.map((r) => {
  const full = labels[r] ?? r
  const sub = full.startsWith(`${r} · `) ? full.slice(r.length + 3) : null
  return { id: r, icon: frameIcon(r), label: r, sub, title: full, aria: full }
})
