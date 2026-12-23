/**
 * Choix des réglages compacts (Segmented) : ce qui est écrit, l'icône et le nom lu. Fonctions pures, testées
 * (test/settingsChoices.test.js) : les noms lus (« 16:9 · YouTube ») sont le contrat d'accessibilité.
 */

/** Icône d'un cadre (lib/icons.jsx), dessinée à ses proportions : verticale pour « 9:16 », horizontale sinon. */
export const frameIcon = (ratio) => (ratio === '9:16' ? 'frame916' : 'frame169')

/**
 * Choix du cadre : l'icône du cadre à ses proportions, « 16:9 » écrit et sa destination à côté (« YouTube », tirée de `labels`, voir
 * lib/podcastData.js `RATIO_LABELS` : « 16:9 · YouTube ») ; l'étiquette entière en infobulle et dans le nom lu.
 */
export const ratioChoices = (ratios, labels = {}) => ratios.map((r) => {
  const full = labels[r] ?? r
  const sub = full.startsWith(`${r} · `) ? full.slice(r.length + 3) : null
  return { id: r, icon: frameIcon(r), label: r, sub, title: full, aria: full }
})
