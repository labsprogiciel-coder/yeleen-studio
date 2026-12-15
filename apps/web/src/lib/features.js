/**
 * Fonctionnalités masquées aux utilisateurs (drapeaux). Le MVP est le studio Cinéma (avec la bibliothèque) : les autres écrans
 * sont éteints par défaut. On en allume en construisant avec `VITE_FEATURES`, liste séparée par des virgules :
 *
 *   VITE_FEATURES=image,video            allume Image et Vidéo ; `all` allume tout
 *
 * Écrans concernés : image, video, audio, spot (Spot pub), brand (Marque) ; catalog : la Bibliothèque Qreativ (personnages, objets, vidéos)
 * dans la fenêtre de choix des références, éteinte tant que ses contenus ne sont pas prêts ; tools : tous les outils de Cinéma (éteint : une sélection dans Image, Vidéo et Audio, l'onglet Modèles reste complet ;
 * voir SHOWN dans components/cinema/tools.js) ; home : la page d'accueil (éteinte : « / » mène au studio, donc à la connexion Clerk) ;
 * projects : les formats de projet du menu Vidéo de Cinéma (Podcast YouTube, Série courte, Faceless : panneaux à étapes du kit
 * components/project/),
 * en tête de la liste même sans `tools` ; éteint : ils n'apparaissent pas. Leurs réglages sont gardés (productions de l'API, repli local
 * sans API : lib/productions.js) et la saison s'écrit avec l'IA, mais rien n'est encore généré (voir PROJECTS dans lib/cinemaTools.js) ;
 * refsai : le bouton « Créer les références avec l’IA » des modèles à références (éteint : il n'apparaît pas). Pour un essai réservé à
 * quelques comptes, c'est l'API qui choisit (`REFS_ALLOW`, apps/api/wrangler.jsonc) : sinon, refus `refs_not_allowed`.
 * C'est un choix de présentation, pas une protection : l'API reste la même (la garde de l'accès, c'est Clerk). En développement,
 * `.env.development` allume tout.
 */
export const FEATURE_NAMES = ['image', 'video', 'audio', 'spot', 'brand', 'catalog', 'tools', 'home', 'refsai', 'projects']

export function parseFeatures(value) {
  const list = String(value ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)
  const all = list.includes('all')
  return Object.fromEntries(FEATURE_NAMES.map((n) => [n, all || list.includes(n)]))
}

export const features = parseFeatures(import.meta.env?.VITE_FEATURES)
