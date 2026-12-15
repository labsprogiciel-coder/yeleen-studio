# @studio/catalog

Source unique des modèles, de leurs capacités et de leurs prix en jetons.

- `@studio/catalog` : modèles image, vidéo, audio, `toJetons`, `imageCost`, `videoCost`, `voiceCost`, `priceLabel`, `durationOptions` ; images de référence créées par l’IA : `REF_MODEL`, `REF_RES`, `MAX_REFS`, `REF_COST`, `REFS_CHARS`, `REF_IMAGE_RULES`.
- `@studio/catalog/recipes` : modèles de la galerie Cinéma (workflows fal : photos + quelques mots), prix = somme des plans.
- `@studio/catalog/packs` : packs de jetons achetés en FCFA (Mobile Money), pays et opérateurs de recharge, `toE164`.
- `@studio/catalog/chains` : chaînes de modèles et leur export en workflow fal (`workflowJson`).
- `@studio/catalog/stills` : vidéo faceless « Images + voix off » (moteur `stills`) : devis (`stillsPlan`, `stillsQuote`), identifiant `stills:<voix>`, découpage d’une partie en narration et lignes d’images, textes des images, chronologie et entrée de l’assemblage `faceless-compose`.

JavaScript pur, sans dépendance. Pas d'icônes ni de libellés d'interface : ceux-ci sont dans `apps/web`.
