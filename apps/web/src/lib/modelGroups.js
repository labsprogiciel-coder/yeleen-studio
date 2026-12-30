import { RECIPES, recipeCost } from '@studio/catalog/recipes'
import { categoryLabel, templateCost } from './templates.js'
import { needsShort } from './templateRun.js'

/**
 * Onglet Modèles : les vidéos à refaire (API) et les workflows (catalogue) dans une même liste, rangés par usage. Fonctions pures, sans React.
 */

/** Les quatre thèmes, dans l'ordre d'affichage. */
export const GROUPS = [
  { id: 'reseaux', name: 'Réseaux sociaux' },
  { id: 'pubs', name: 'Pubs et produits' },
  { id: 'mode', name: 'Mode' },
  { id: 'cinema', name: 'Cinéma et histoires' },
]
export const ROW = 8 // tuiles d'une rangée : quatre visibles sur grand écran, les huit au défilement sur téléphone

/** Thème d'une vidéo à refaire d'après sa catégorie ; les autres (danse, lifestyle, voyage… ou une nouvelle) vont dans Réseaux sociaux. */
const BY_CATEGORY = { pub: 'pubs', produit: 'pubs', immobilier: 'pubs', food: 'pubs', cuisine: 'pubs', mode: 'mode', cinema: 'cinema', explication: 'cinema' }
export const groupOf = (category) => (Object.hasOwn(BY_CATEGORY, category ?? '') ? BY_CATEGORY[category] : 'reseaux')

/** Thème de chaque workflow et ce qu'il faut fournir, en mots courts. */
const RECIPE = {
  'wf-weather': ['reseaux', '1 photo et 1 météo'],
  'wf-photo-to-video': ['reseaux', '2 photos'],
  'wf-fan-cam': ['reseaux', 'Votre photo'],
  'wf-city-journey': ['reseaux', '1 photo et vos villes'],
  'wf-replace-anything': ['pubs', '1 photo et votre texte'],
  'wf-logo_maker': ['pubs', 'Une phrase'],
  'wf-fal-vton': ['mode', '2 photos'],
  'wf-kling-multi-shot-creator': ['cinema', 'Votre idée'],
  'wf-documentary': ['cinema', 'Votre sujet'],
}

/** Instant (en secondes) de l'image montrée au repos : plus tard que le début pour les vidéos qui s'ouvrent sur un décor vide ou une image noire. */
const STILL = {
  'look-du-jour': 3, 'sortie-sportive': 3, 'scene-de-film': 4, 'histoire-papier': 4, 'mythologie-affiches': 4, architecture: 4, 'produit-en-main': 3,
  'defile-parking': 8, 'produit-en-main-genjutsu': 2, 'explainer-produit': 1, 'lookbook-rue': 5, 'arrivee-en-rolls': 8, 'gangster-annees-20': 10, 'bouteille-de-fete': 1,
}

/** Tuile d'une vidéo à refaire : { id, name, cost, need, group, words, video, still, src } (`src` : la vidéo telle que reçue). */
export const fromTemplate = (t) => ({
  id: t.id, name: t.name, cost: templateCost(t), need: needsShort(t).join(' · ') || 'Rien à fournir', group: groupOf(t.category),
  words: t.category ? categoryLabel(t.category) : '', video: t.video, still: STILL[t.id] ?? 0.1, src: t,
})

/** Tuile d'un workflow (sans vidéo : sa vignette) ; `recipe` : il s'ouvre par son identifiant. */
export const fromRecipe = (r) => ({
  id: r.id, name: r.name, cost: recipeCost(r.id), group: RECIPE[r.id]?.[0] ?? 'reseaux',
  need: RECIPE[r.id]?.[1] ?? ([...r.photos, ...r.texts.filter((x) => x.min)].map((x) => x.label).join(' · ') || 'Rien à fournir'),
  words: [...r.photos, ...r.texts].map((x) => x.label).join(' '), recipe: true, // l'intitulé complet des entrées : cherché, pas montré
})

/** Tous les modèles, du moins cher au plus cher (sans prix connu : à la fin). */
export const allModels = (templates, recipes = RECIPES) => [...recipes.map(fromRecipe), ...templates.map(fromTemplate)]
  .sort((a, b) => (a.cost ?? Infinity) - (b.cost ?? Infinity) || 0)

const plain = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, ' ')
/**
 * Modèles dont le nom, la catégorie, le thème ou ce qu'il faut fournir contient chaque mot cherché (sans tenir compte des accents).
 * `groups` : les thèmes de ces modèles (ceux des vidéos ; IMAGE_GROUPS et AUDIO_GROUPS ailleurs).
 */
export function searchModels(models, query, groups = GROUPS) {
  const words = plain(query).split(/\s+/).filter(Boolean)
  return models.filter((m) => { const hay = plain([m.name, m.need, m.words, groups.find((g) => g.id === m.group)?.name].join(' ')); return words.every((w) => hay.includes(w)) })
}
