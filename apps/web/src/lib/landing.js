/**
 * Accueil public : ce que la page montre (carrousel, mosaïque, tarifs, questions), tiré du catalogue. Aucun prix ni aucune
 * promesse écrits à la main : coûts des modèles, packs et opérateurs viennent des mêmes sources que l'API.
 * Sans React ni navigateur (testé par node --test) : les vignettes (PREVIEW, des imports d'images) sont jointes dans la page.
 */
import { PACKS } from '@studio/catalog/packs'
import { RECIPES, recipeById, recipeCost } from '@studio/catalog/recipes'

export const fcfa = (n) => n.toLocaleString('fr-FR')
// Même écriture que jetons() de lib/jobs.jsx (un fichier .jsx, que node --test ne lit pas) : « 45,7 », « 5,4 ».
const num = (n) => n.toLocaleString('fr-FR', { maximumFractionDigits: 1 })
export const cauris = (n) => `${num(n)} cauri${n >= 2 ? 's' : ''}`

// Les deux modèles qui donnent une image ; tous les autres donnent une vidéo.
const IMAGE_IDS = ['wf-logo_maker', 'wf-replace-anything']
export const isVideo = (id) => !IMAGE_IDS.includes(id)
export const VIDEOS = RECIPES.filter((r) => isVideo(r.id))

const ref = { video: recipeCost('wf-photo-to-video'), logo: recipeCost('wf-logo_maker') }
/** Ce que vaut un pack, en lancements de vrais modèles (pas en moyennes) : le plus petit ne couvre pas une vidéo. */
export const usage = (n) => {
  const videos = Math.floor(n / ref.video)
  const logos = Math.floor(n / ref.logo)
  return videos ? `≈ ${fcfa(videos)} vidéo${videos > 1 ? 's' : ''} ou ${fcfa(logos)} logos` : `≈ ${fcfa(logos)} logos ou retouches, pas assez pour une vidéo`
}
/** Le plus petit pack qui paie ce modèle d'un coup (undefined si aucun n'y suffit). */
export const packFor = (cost) => PACKS.find((p) => p.jetons >= cost)
/** Prix d'un cauri dans ce pack, arrondi au franc. */
export const perCauri = (pack) => Math.round(pack.fcfa / pack.jetons)

// Packs de cauris : paiement ponctuel par Mobile Money, sans abonnement. Le prix affiché est celui que l'API encaisse.
// « Meilleur prix » : le cauri y est le moins cher (vérifié par les tests), pas une popularité qu'on ne mesure pas.
export const PACK_INFO = {
  decouverte: { name: 'Découverte', sub: 'Pour essayer un logo ou une retouche' },
  createur: { name: 'Créateur', sub: 'Pour vos vidéos de la semaine' },
  studio: { name: 'Studio', sub: 'Pour créer tous les jours', tag: 'Meilleur prix' },
}
export const PERKS = ['Tous les modèles du studio', 'Cauris sans date d’expiration', 'Remboursés si une génération échoue']

/** Phrase du crédit offert, ou null tant qu'il est à 0 (la page n'en parle pas). */
export const welcomeText = (n) => (n > 0 ? `${cauris(n)} offert${n >= 2 ? 's' : ''} à l’inscription` : null)

/**
 * Carrousel de la première image : six modèles qui ont une vignette, chacun avec son usage (étiquette), une demande
 * d'exemple et le mot de l'emplacement d'envoi, d'après ses vraies entrées (photo du lieu, deux personnes, un vêtement…).
 * Un modèle sans champ texte (Retrouvailles, Essayage) : la demande dit ce que donnent les photos, sans détail qu'on ne peut pas régler.
 * Position de départ = rang dans la liste (classes k0 à k5) : la carte k2 est au centre, et c'est elle que montre la page
 * quand les animations ne tournent pas.
 */
export const CAROUSEL = [
  { id: 'wf-weather', tag: 'Météo', slot: 'Lieu', prompt: 'Mon quartier sous une forte pluie, avec l’orage au loin' },
  { id: 'wf-photo-to-video', tag: 'Retrouvailles', slot: 'Photos', prompt: 'Deux photos de proches qui se retrouvent et s’étreignent' },
  { id: 'wf-replace-anything', tag: 'Retouche', slot: 'Photo', prompt: 'Remplacez le sac sur la table par un sac en cuir rouge' },
  { id: 'wf-fan-cam', tag: 'Fan-cam', slot: 'Selfie', prompt: 'Moi sur scène, filmé depuis la foule d’un concert en plein air' },
  { id: 'wf-fal-vton', tag: 'Essayage', slot: 'Vêtement', prompt: 'Ma robe en wax portée par une cliente' },
  { id: 'wf-city-journey', tag: 'Voyage', slot: 'Portrait', prompt: 'Moi à Dakar, Abidjan, Marrakech puis Paris, en une seule vidéo' },
]
export const CENTER = 2
/** Les cartes du carrousel : nom, coût et sortie (image ou vidéo) réels du modèle, et la classe de leur position de départ. */
export const carouselCards = () => CAROUSEL.map((c, i) => ({ ...c, name: recipeById(c.id).name, cost: recipeCost(c.id), video: isVideo(c.id), step: `k${i}`, center: i === CENTER }))
/**
 * Téléphone : l'éventail devient une bande qui défile au doigt, et la demande suit la carte retenue : celle que la bande
 * centrerait avec le moins de défilement. Le défilement est borné (before : ce qu'il reste vers le début, after : vers la fin),
 * donc une carte qu'il ne peut pas centrer est retenue au bout où elle s'arrête. Si plusieurs s'arrêtent au même bout
 * (bande large), la plus près du milieu, qui est bien celle qu'on y voit au centre ; sinon, à égalité, la première.
 * centers : milieux des cartes dans l'ordre de CAROUSEL, mesurés à l'écran (k2 y passe en tête). -1 sans carte.
 */
export const nearestIndex = (centers, mid, before = Infinity, after = Infinity) => {
  const move = (c) => Math.abs(Math.min(Math.max(c - mid, -before), after))
  const off = (c) => Math.abs(c - mid)
  return centers.reduce((best, c, i) => {
    if (best < 0) return i
    const m = move(c), b = move(centers[best])
    return m < b || (m === b && off(c) < off(centers[best])) ? i : best
  }, -1)
}


/** Mosaïque des modèles : quatre colonnes de deux tuiles (une haute, une basse), toutes avec une vignette et leur prix. */
export const MOSAIC = [
  ['wf-photo-to-video', 'wf-fan-cam'],
  ['wf-replace-anything', 'wf-fal-vton'],
  ['wf-weather', 'wf-logo_maker'],
  ['wf-kling-multi-shot-creator', 'wf-city-journey'],
]
export const mosaicColumns = () => MOSAIC.map((col) => col.map((id) => ({ id, name: recipeById(id).name, cost: recipeCost(id) })))

/** « Ce que coûte une création » : du moins cher au plus cher, avec le plus petit pack qui le paie. */
const COST_IDS = ['wf-logo_maker', 'wf-replace-anything', 'wf-fal-vton', 'wf-kling-multi-shot-creator', 'wf-documentary']
export const costRows = () => COST_IDS
  .map((id) => ({ id, name: recipeById(id).name, kind: isVideo(id) ? 'Vidéo' : 'Image', cost: recipeCost(id), pack: packFor(recipeCost(id)) }))
  .sort((a, b) => a.cost - b.cost)

/** Questions fréquentes : chaque réponse repose sur ce que fait l'application (prix, remboursement, paiement), sans promesse en plus. */
export const faq = (pay) => [
  ['Qu’est-ce qu’un cauri ?', 'C’est le crédit du studio. Vous rechargez des cauris en FCFA, et chaque création en consomme un nombre fixe, affiché avant de la lancer.'],
  ['Comment est-ce que je paie ?', `Par Mobile Money, avec ${pay}. Trois packs, de ${fcfa(PACKS[0].fcfa)} à ${fcfa(PACKS.at(-1).fcfa)} FCFA, payés une fois : pas d’abonnement, pas de carte bancaire.`],
  ['Mes cauris expirent-ils ?', 'Non. Vos cauris restent sur votre compte jusqu’à ce que vous les utilisiez.'],
  ['Combien coûte une création ?', `Le prix est affiché avant de lancer, jamais après. Un logo coûte ${cauris(ref.logo)}, une vidéo à partir de ${cauris(Math.min(...VIDEOS.map((r) => recipeCost(r.id))))}.`],
  ['Et si la génération échoue ?', 'Les cauris vous sont rendus. Vous ne payez que ce qui a abouti.'],
  ['Combien de temps faut-il attendre ?', 'Une vidéo peut prendre plusieurs minutes, et un modèle long davantage. L’avancement s’affiche pendant l’attente.'],
  ['Ai-je besoin d’un compte ?', 'Oui, un compte gratuit, sans abonnement. Il suffit pour parcourir le studio ; vous rechargez des cauris au moment de lancer un modèle.'],
]
