# Qreativ

Studio de création par IA (image, vidéo, audio, spots publicitaires) pour créateurs et studios en Afrique francophone. Facturation en cauris, rechargés en FCFA par Mobile Money.

Le dépôt garde son nom d'origine, `yeleen-studio`, ainsi que quelques identifiants techniques (base D1 `yeleen`, portée de favoris et source `yeleen`, clés de stockage du navigateur) : les renommer casserait les données existantes.

```
apps/
  web/        Application React + Vite (aujourd'hui avec un moteur de génération simulé)
  api/        API Cloudflare Worker : tarification serveur, portefeuille de jetons (Durable Object), webhooks fal
  montage/    Worker de montage ffmpeg (Railway)
packages/
  catalog/    Modèles, capacités et prix en jetons, chaînes (workflows fal)
  spot/       Spot pub : script, estimation, plan de montage, commande ffmpeg
docs/
  architecture.html   Architecture de production, outils recommandés et plan de construction
```

## Règles de dépendance

- Les `apps` dépendent des `packages`. Un `package` ne dépend jamais d'une `app`.
- Les `apps` ne s'importent pas entre elles : elles se parlent par HTTP (l'application appelle l'API, l'API appelle le worker).
- `packages/*` sont du JavaScript pur : pas de React, pas d'accès au navigateur ni à Cloudflare. C'est ce qui permet à l'application et aux serveurs de partager le même prix et le même plan de montage.
- Tout ce qui est présentation (icônes, libellés de menus, mise en page) reste dans `apps/web`.
- Le prix qui compte est celui calculé par `apps/api` à partir de `packages/catalog` ; celui de l'application n'est qu'un aperçu.

## Démarrer

Prérequis : Node 20 ou plus (22.13 ou plus pour lancer les tests), [pnpm](https://pnpm.io) 10.

```bash
pnpm install
pnpm dev            # application web sur http://localhost:5173
pnpm test           # tests des packages et des serveurs
pnpm build          # build de l'application web
pnpm dev:api        # API en local (wrangler)
pnpm dev:montage    # worker de montage en local
```

Chaque PR et chaque poussée sur `main` passent par GitHub Actions (`.github/workflows/ci.yml`) : les tests de tous les paquets, la construction du site (sans clé Clerk, `VITE_ALLOW_NO_AUTH=1`) et celle de l'API (`wrangler deploy --dry-run`). Rien n'y est publié : le déploiement reste celui de Cloudflare.

## État

| Partie | État |
|---|---|
| `apps/web` | Complète côté interface. Image, voix et vidéo (onglet Créer) passent par l'API quand `VITE_API_URL` est défini ; l'édition vidéo et le Spot restent simulés. La bibliothèque est dans le navigateur. |
| `packages/catalog`, `packages/spot` | Utilisés par l'application, testés. |
| `apps/api` | Image, voix et vidéo (onglet Créer) réelles via fal : téléversement des entrées, prix serveur, débit, envoi, suivi, remboursement, annulation, testés. Fichiers générés conservés dans R2. À écrire : édition vidéo, montage du Spot, webhooks, D1, authentification, suppression des fichiers. |
| `apps/montage` | Gabarit : valide un plan et prépare la commande ffmpeg. Le téléchargement, l'exécution et le rappel de l'API restent à écrire. |

Ordre de construction conseillé : voir `docs/architecture.html`.

## Contexte produit

`PRODUCT.md` décrit le positionnement et les principes de design (registre, ton, accessibilité).

## Écrans masqués (MVP : studio Cinéma)

Le MVP est le studio Cinéma, avec la bibliothèque. Image, Vidéo, Audio, Spot pub et Marque sont **éteints par défaut** dans la version construite : absents de la navigation, de « Envoyer vers » et de la barre latérale, et leurs adresses (`/image`, `/video`, `/audio`, `/spot`, `/brand`) renvoient au studio.

- Pour en allumer, construire avec `VITE_FEATURES` (liste séparée par des virgules, ou `all`) : `VITE_FEATURES=image,video pnpm build`. Dans Cloudflare : variable de **build**, comme `VITE_CLERK_PUBLISHABLE_KEY`.
- En développement, `apps/web/.env.development` allume tout. Pour voir ce que voient les utilisateurs : `VITE_FEATURES= pnpm dev`.
- Drapeaux : `image`, `video`, `audio`, `spot`, `brand`, `catalog` (la Bibliothèque Qreativ, voir plus bas) et `tools` (tous les outils de Cinéma ; éteint, les onglets Image, Outils et Audio n'en montrent qu'une sélection (cinq, six en Image, sept en Outils) et l'onglet Modèles reste complet ; la liste `SHOWN` de `apps/web/src/components/cinema/tools.js`), dans `apps/web/src/lib/features.js`.
- Les formats de projet de l'onglet Vidéo de Cinéma (Série et short drama, Vidéo faceless, Podcast YouTube, Conte animé, et les formats « Bientôt disponible » grisés : `apps/web/src/lib/videoFormats.js`) ne sont derrière aucun drapeau : tout le monde les voit. Les outils vidéo sont dans l'onglet Outils. C'est de la présentation, pas une protection : l'API accepte toujours les mêmes demandes (la garde d'accès, c'est Clerk).

## Fenêtre de choix des références (Cinéma)

Trois entrées dans la barre latérale : **Ma bibliothèque** (tout ce qui est à moi, importé ou généré ; filtre par origine et par type), **Bibliothèque Qreativ** (personnages, objets et vidéos proposés à tous) et **Favoris** (les éléments marqués d'une étoile, de l'une ou l'autre bibliothèque).

- La Bibliothèque Qreativ est derrière le drapeau `catalog` (éteint par défaut en production). Son contenu est `apps/web/public/catalog/yeleen.json` (ou l'adresse `VITE_CATALOG_URL` : un bucket R2 derrière le CDN). Les entrées actuelles sont des **exemples** fabriqués par l'application (`placeholder: true`, étiquetés « Exemple ») : pour de vrais contenus, ajoutez `url` (png, jpg, webp ou mp4) et, pour une vidéo, `secs`, puis retirez `placeholder`.
- Les **objets 3D** sont des images (rendus sur fond transparent) ou de courtes vidéos : aucun de nos modèles n'accepte un fichier 3D.
- Jointe à un prompt, une entrée de la Bibliothèque Qreativ se comporte comme n'importe quelle référence (`@`, rôles par modèle) mais n'entre pas dans Ma bibliothèque. Les favoris de la Bibliothèque Qreativ sont gardés dans le navigateur (`studio.catalog.favs.v1`), comme le reste de la bibliothèque.
- Avant d'y mettre de vrais contenus : droits d'utilisation et de redistribution, et pas de photos de personnes réelles sans autorisation écrite.

## Connexion (Clerk)

Les écrans de création et toute l'API exigent une session Clerk ; un compte = un portefeuille de jetons et ses générations (`sub` du jeton).

- **Créer l'application Clerk** (tableau de bord Clerk) : notez la *clé publique* (`pk_…`) et l'*adresse de l'instance* (« Frontend API URL », `https://xxx.clerk.accounts.dev`). La clé secrète (`sk_…`) n'est pas utilisée : l'API vérifie les jetons avec les clés publiques de l'instance.
- **Site** : variable de build `VITE_CLERK_PUBLISHABLE_KEY`. Sans elle, le site se construit sans connexion (pas de garde) : en local c'est permis (avertissement), mais en intégration continue (Cloudflare, `CI`) la construction échoue avec la marche à suivre ; `VITE_ALLOW_NO_AUTH=1` pour le vouloir. Dans Cloudflare, c'est une variable de **build** (Paramètres → Build → Variables et secrets), pas une variable d'exécution du Worker : celle-ci n'est pas visible à la construction.
- **API** : variable `CLERK_ISSUER` (l'adresse de l'instance) et `ALLOWED_ORIGINS` (les origines du site : le champ `azp` du jeton doit en faire partie). En production sans `CLERK_ISSUER`, l'API refuse tout (503) : elle ne retombe jamais sur un compte par défaut.
- **Développement** : avec `ENV=dev` et sans `CLERK_ISSUER` dans `.dev.vars`, l'API sert un compte `demo` unique ; avec les deux sites configurés, toute la chaîne est testée pour de vrai. `WEBHOOK_SECRET` (n'importe quelle valeur en local) active les tickets de dépôt des fichiers de modèle ; sans lui, l'éditeur dépose directement.
- Ouvert sans connexion : `/health`, `/files/*` (adresses non devinables, lues par `<img>` et `<video>`), les webhooks et `/template-uploads/*` (dépôt d'un fichier de modèle : un ticket de dépôt tient lieu de jeton de session, voir Modèles).
- À la déconnexion ou au changement de compte, la bibliothèque et la marque gardées dans le navigateur sont effacées (ordinateur partagé).
- Les nouveaux comptes n'ont pas de jetons en production (le crédit de bienvenue n'existe qu'en `ENV=dev`) : il faut un paiement ou un crédit offert avant d'ouvrir au public.

## Recharges (Mobile Money, paygate)

Les jetons s'achètent par packs (`packages/catalog/src/packs.js`) sur la page **Recharger** (`/recharge`), accessible depuis le solde, l'en-tête, la barre latérale de Cinéma, les formules de l'accueil et le message « solde insuffisant ».

- Parcours : pack → numéro et opérateur → validation propre à l'opérateur (consignes rendues par paygate) → attente, la page interroge `/topups/:reference` jusqu'au résultat. Orange Burkina demande d'abord un code à usage unique obtenu par USSD ; Wave renvoie sur `/recharge/retour`.
- Le navigateur n'envoie que le pack : le prix et les jetons viennent de l'API, qui crédite au webhook de paygate. Historique des recharges en bas de la page.
- Pays proposés : `VITE_TOPUP_COUNTRIES` (variable de **build**, « BF » par défaut), à garder égale à `TOPUP_COUNTRIES` de l'API.

## Administration

Une page **Admin** (`/admin`, lien visible des seuls administrateurs) sert au support : retrouver un utilisateur, corriger son solde, rembourser ou annuler une génération, revérifier une recharge, bloquer un compte. Le code de l'API est dans `apps/api/src/admin.js`.

- **Qui est administrateur** : les comptes Clerk listés dans la variable `ADMIN_USER_IDS` de l'API (identifiants `user_…` séparés par des virgules), à régler dans le tableau de bord Cloudflare (Variables et secrets), **jamais dans `wrangler.jsonc`** (elle serait dans git et l'emporterait sur le tableau de bord ; `keep_vars` la garde d'un déploiement à l'autre). Vide ou absente : personne. En local sans Clerk, le compte `demo` ne l'est que s'il est listé (`ADMIN_USER_IDS=demo` dans `.dev.vars`). Les autres reçoivent 403 `{ error: 'forbidden' }` sur tout `/admin/*`.
- **Où vit l'argent** : chaque action se décide dans le Durable Object du compte **visé** (une requête : lecture, calcul, écriture), jamais dans celui de l'administrateur. D1 sert aux listes et à la recherche, et garde le journal `admin_actions` (qui, quand, quel compte, quoi, montant, motif, résultat ; migration `0008_admin.sql`). Une panne de D1 après l'action ne la défait pas : elle est journalisée.
- **Chaque action** porte une clé envoyée par l'interface (`adm_<uuid>`, une par ouverture de la fenêtre de confirmation) et un **motif obligatoire** (3 à 300 caractères). La même clé rejouée rend le premier résultat (`replayed: true`) ; la même clé pour une autre action ou un autre montant : 409 `key_conflict`. Montants en jetons : positifs, une décimale au plus, `ADMIN_MAX_ADJUST` au plus (10 000 par défaut). Le compte visé doit exister dans D1 (sinon 404).

| Route | Effet |
| --- | --- |
| `GET /admin/me` | `{ admin: true, uid }` (403 sinon) : l'interface s'en sert pour afficher la page. |
| `POST /admin/users/search` | `{ q }` (dans le corps : un e-mail ou un numéro ne va pas dans l'adresse, gardée par les journaux ; `GET /admin/users?q=` reste accepté jusqu'au 31 décembre 2026, `LEGACY_UNTIL` dans `apps/api/src/legacy.js`, puis 410). 50 comptes au plus : identifiant exact, e-mail (morceau, sans casse), numéro ou référence d'une recharge, identifiant d'une génération ; sans `q`, les plus récents. |
| `GET /admin/users/:uid` | Fiche : profil, solde et blocage (Durable Object), recharges, 100 dernières générations, 200 dernières lignes du grand livre, actions d'administration. |
| `POST /admin/users/:uid/adjust` | `{ key, direction: 'credit' \| 'debit', amount, reason }` : crédit ou débit à la main (jamais sous 0 : 402 `insufficient`). Dans le grand livre, une ligne `credit` ou `debit` dont la référence est la clé `adm_…`. |
| `POST /admin/users/:uid/jobs/:jobId/refund` | `{ key, amount?, reason }` : rembourse une génération terminée, tout ou une partie (au plus son débit), **une seule fois** (409 `already_refunded` ensuite). Une génération active s'annule (409 `job_active`). |
| `POST /admin/users/:uid/jobs/:jobId/cancel` | `{ key, reason }` : génération encore active (bloquée). On la fait d'abord avancer comme le webhook : terminée chez le fournisseur, elle se termine avec ses fichiers (`outcome: 'completed'`, ou `'failed'` et remboursée) ; sinon elle est annulée chez le fournisseur (sans garantie), passe `CANCELED` (`failure: 'admin_cancel'`), libère sa place, et ce qui reste du débit est rendu (`outcome: 'canceled'`). Terminée : 409 `not_active`. |
| `POST /admin/users/:uid/block` | `{ key, blocked: true \| false, reason }` : bloque ou débloque le compte. |
| `GET /admin/topups?status=&stuck=1&limit=` | Recharges de tous les comptes (200 au plus), les plus récentes d'abord ; `stuck=1` : encore ouvertes 10 min après leur création. |
| `POST /admin/users/:uid/topups/:reference/recheck` | `{ key }` : relit le paiement chez paygate et l'applique par le chemin habituel (crédit idempotent par référence, jamais un statut venu du navigateur ; un montant différent n'est pas crédité). Permis pour tout statut sauf `completed` (409 `already_completed`) ; une recharge échouée ou expirée payée en retard est créditée. Paygate absent : 503 ; paygate sans réponse : 502, rien n'est noté. |
| `GET /admin/jobs?scope=active\|stuck` | Générations en file ou en cours de tous les comptes (200 au plus), avec leur âge ; `stuck` : lancées depuis plus de 30 min (le réveil du compte fait échouer et rembourse, `failure: 'timeout'`, une génération jamais envoyée au bout de 3 min, ou jamais terminée au bout de 1 h pour une image, un audio ou un essayage et de 2 h pour le reste). |

- **Compte bloqué** : le blocage fait foi dans le Durable Object du compte (copie dans D1, table `user_blocks`, pour les listes). Un compte bloqué ne peut plus lancer de génération (`POST /jobs`), ouvrir ou relancer une recharge (`POST /topups`, `POST /topups/options`), importer un fichier (`POST /uploads`, `POST /assets`) ni utiliser « Améliorer » : 403 `{ error: 'account_blocked' }`. Ses générations en cours se terminent, ses webhooks de paiement sont crédités, il peut suivre et annuler ses générations et voir son solde ; `GET /me` renvoie `blocked: true`. La session Clerk n'est pas coupée : pour cela, bannir aussi l'utilisateur dans Clerk.
- Une génération dans un état définitif (`COMPLETED`, `FAILED`, `CANCELED`) ne change plus de statut : un webhook ou un réveil en retard n'écrase pas une annulation.

### Modèles

L'onglet **Modèles** de la page Admin gère les vidéos à refaire de la page Modèles (Cinéma) : création, réglages, entrées, fichiers, publication, ordre, suppression. Code de l'API : `apps/api/src/adminTemplates.js` (monté sous `/admin`, même garde). D1 fait foi : `templates`, `template_genjutsu`, et depuis la migration `0010_template_admin.sql` les **entrées** (`template_inputs`, une ligne par entrée, voir `packages/catalog/src/templateSlots.js`) et le **journal** (`template_events` : qui, quand, `create`, `update`, `publish`, `unpublish`, `order`, `upload`, `delete`). Aucune clé `adm_…` ni motif : un enregistrement est complet et se rejoue sans effet de bord.

| Route | Effet |
| --- | --- |
| `GET /admin/templates` | Tous les modèles, publiés ou non, dans l'ordre (`sort`, puis date) : `{ templates }`, avec les données réservées au serveur (consigne et source Genjutsu, clés R2) et leurs problèmes (`issues`). |
| `GET /admin/templates/:id` | `{ template }` (404 `not_found`). |
| `POST /admin/templates` | `{ name }` : nouveau brouillon (identifiant tiré du nom + 4 caractères aléatoires ; Seedance 2.5, un plan vide de 5 s, catégorie `autres`, non publié, à la fin de la liste). |
| `PUT /admin/templates/:id` | Enregistrement complet : `{ name, blurb, category, videoKey, photoKey?, modelId, plans, resolution, ratio, sound, inputs, genjutsu }` (`genjutsu: null` pour le générateur de vidéos, sinon `{ tool, sourceKey, secs, prompt, roles }` ; `photoKey` : image d'exemple d'un modèle Genjutsu, facultative, ignorée pour le générateur). |
| `POST /admin/templates/:id/publish` | `{ published: true \| false }`. |
| `POST /admin/templates/order` | `{ ids }` : chaque identifiant doit exister (400 `unknown_template` sinon) ; la position devient l'ordre. |
| `DELETE /admin/templates/:id` | Suppression définitive. |
| `POST /admin/templates/:id/files?role=video\|source\|photo\|input&name=` | Dépôt d'un fichier (corps brut, `content-type` et `content-length` obligatoires) : `{ key, url, size, contentType, secs? }`. Le jeton de session doit encore être valable quand le corps arrive : route gardée pour un ancien site, l'éditeur passe par un ticket (ci-dessous). |
| `POST /admin/templates/:id/uploads` | Ticket de dépôt : `{ role, type, size, name }`, contrôlés comme le dépôt (400 `invalid_role`, 404, 415, 411, 413) ; 201 `{ url, ticket, expires }` (30 minutes, ou le temps d'envoyer la taille à 20 Ko/s, 4 heures au plus : 100 Mo, environ 85 minutes). 503 `uploads_not_configured` sans `WEBHOOK_SECRET` : l'éditeur retombe alors sur le dépôt direct `/files`. |
| `POST /template-uploads/:id` | Dépôt avec le ticket dans l'en-tête `authorization: Ticket <ticket>` (jamais dans l'adresse, gardée par les journaux du Worker), **sans** jeton de session (hors garde Clerk, CORS du site) : même corps, mêmes contrôles et même réponse que `/files`. `content-type` égal à celui du ticket (415), `content-length` au plus la taille du ticket et le plafond du type (413). 403 `invalid_ticket` (faux, retouché, autre modèle), 403 `ticket_expired`, 403 `forbidden` (l'administrateur n'est plus dans `ADMIN_USER_IDS`), 409 `ticket_used`. |
| `GET /admin/templates/:id/preview` | `{ template }` tel que `GET /templates` le rendra, publié ou non. |

- **Règles d'enregistrement** (400 `{ error: 'invalid_template', issues }`) : nom 1 à 80 caractères, accroche 160 au plus, catégorie `^[a-z0-9-]{1,30}$`, vidéo d'exemple vide ou sous `templates/` ; générateur : modèle du catalogue, 1 à 4 plans (plusieurs seulement si le modèle enchaîne des plans), résolution et format parmi ceux du modèle (ou `auto`), entrées lisibles (index, emplacement, type, fichier fixe sous `templates/`) ; Genjutsu : outil `motion-transfer` ou `object-swap`, source sous `templates/`, consigne 10 000 caractères au plus, 8 rôles au plus. Un champ illisible est signalé `{ code: 'invalid_field', field }`. Les problèmes de capacité (image de début obligatoire, trop d'éléments, images de début et de fin avec des références Seedance, source Genjutsu incomplète…) n'empêchent pas d'enregistrer un **brouillon** : ils sont rendus dans `issues`. Un modèle **publié** ne s'enregistre qu'avec zéro problème (422). Les entrées sont remplacées à chaque enregistrement et font foi : les anciennes colonnes `image` et `photo` sont vidées. Passer d'une forme à l'autre retire les données de l'autre (entrées ou source Genjutsu).
- **Publication** : zéro problème et une vidéo d'exemple (422 `{ error: 'invalid_template', issues }` sinon) ; le retrait est toujours permis. `GET /templates` est gardé 5 minutes en cache : un changement met jusque-là à apparaître chez les utilisateurs.
- **Fichiers** : écrits tels quels dans R2 sous `templates/<id>/<12 caractères aléatoires>.<ext>`, jamais réécrits (ils sont servis avec un cache d'un an) : remplacer un fichier, c'est en déposer un autre. Types : aperçu (`video`) et source Genjutsu (`source`) en MP4, WebM ou MOV ; image d'exemple Genjutsu (`photo`) en PNG, JPEG ou WebP ; entrée fixe (`input`) en PNG, JPEG, WebP, MP4, WebM, MP3, WAV, M4A ou OGG. Tailles : image 10 Mo, audio 15 Mo, aperçu 20 Mo (déposer une vidéo déjà légère : rien n'est converti), source ou vidéo d'entrée 100 Mo. 415 `unsupported_type`, 411 `length_required`, 413 `too_large`. La durée d'une source MP4 ou MOV de 25 Mo au plus est mesurée (`secs`) ; sinon l'éditeur la demande.
- **Ticket de dépôt** : un fichier de 100 Mo sur une connexion lente met des minutes à arriver, bien plus que la vie du jeton de session Clerk (environ 60 s), vérifié à l'arrivée de la requête. L'éditeur demande donc un ticket avec son jeton, puis envoie le fichier à l'adresse du ticket. Le ticket est chiffré et authentifié (AES-256-GCM, clé tirée de `WEBHOOK_SECRET` par HKDF avec l'usage `yeleen template upload ticket v1`, distincte de celle du webhook fal) : modèle, rôle, type, taille maximale (contrôlée sur l'en-tête puis sur l'objet écrit), administrateur, échéance, nonce. Il ne sert qu'à un dépôt réussi : la ligne `upload` du journal a pour identifiant `ticket:<nonce>` (vérifiée avant de lire le corps, puis écrite de façon atomique après l'écriture R2 : un envoi simultané du même ticket voit son fichier effacé, 409). Un dépôt refusé ou en échec (415, 503 `storage_error`) ne le consomme pas ; l'éditeur demande de toute façon un nouveau ticket pour son unique nouvel essai. L'éditeur montre l'avancement de l'envoi (pourcentage) à côté du fichier.
- **Image d'exemple** (Genjutsu) : la photo qui a servi à fabriquer la vidéo résultat, gardée avec le modèle et montrée dans l'éditeur ; elle n'est pas encore affichée dans Cinéma (table `template_photos`, migration 0012). Facultative : la publication ne l'exige pas, mais si elle est donnée, un modèle publié doit la trouver dans le stockage, et ce doit être une image. L'administration la reçoit en `photoKey` et `photo` (adresse) ; `GET /templates` en `examplePhoto` (`photo` y est déjà le libellé de la photo demandée, pour les anciennes applications). Enregistrer un modèle du générateur vidéo la retire.
- **Suppression** : lignes D1 (modèle, entrées, source Genjutsu, image d'exemple), puis les fichiers R2 du dossier `templates/<id>/` seulement (un fichier ailleurs peut être partagé par d'anciens modèles).
- **Lancement** : `POST /jobs` avec `template` charge le modèle depuis D1. Vidéo : `{ kind: 'video', modelId, template, templateInputs: [{ idx, url }], plans, secs, … }` ; le modèle vidéo doit être celui du modèle (400 `template_model_mismatch`), chaque entrée obligatoire fournie (400 `{ error: 'template_input_missing', idx }`) ; les fichiers fixes sont ceux du serveur, les fichiers d'entrée envoyés à part (`startImageUrl`, `elements`, `references`…) sont ignorés. Un modèle non publié ne se lance que pour un administrateur (400 `unknown_template` sinon), facturé normalement : c'est « Essayer sur mon compte », qui ouvre Cinéma sur `/cinema?tpl=<id>` (aperçu par `GET /admin/templates/:id/preview`).

## Déploiement (Cloudflare)

Un seul script déploie l'API (Worker, Durable Object, R2) puis le site (fichiers statiques) : `scripts/deploy.mjs`.

```bash
pnpm exec wrangler login            # une fois (ou CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID en intégration continue)
pnpm deploy:dry                     # simulation : construit et valide les deux configurations, ne change rien
CLERK_ISSUER=https://xxx.clerk.accounts.dev VITE_CLERK_PUBLISHABLE_KEY=pk_… FAL_KEY=… pnpm deploy   # premier déploiement : bucket R2, secret, API puis site
pnpm deploy                         # ensuite : tests, API, site, autorisation du site dans l'API (CORS), vérifications
```

- `pnpm deploy:check` vérifie l'environnement et lance les tests ; `pnpm deploy:api` et `pnpm deploy:web` déploient une moitié seulement.
- Le site est construit avec l'adresse de l'API (`VITE_API_URL`) ; sans elle, il garde le moteur de génération simulé. Les dernières adresses déployées sont retenues dans `.deploy-state.json` (ignoré par git) ; `--api-url=…` et `--web-origin=…` les remplacent (domaines personnalisés).
- La clé fal n'est lue que dans la variable d'environnement `FAL_KEY` au moment de l'enregistrer comme secret Cloudflare ; elle n'est ni affichée ni écrite sur disque.
- Les configurations : `wrangler.jsonc` (site, à la racine) et `apps/api/wrangler.jsonc` (API). Les deux sont en `.jsonc` à dessein : wrangler 4 prend le fichier `.jsonc` le plus proche et ignorerait un `wrangler.toml` dans `apps/api` au profit de celui de la racine (le site serait alors publié à la place de l'API). Les scripts passent aussi `-c` explicitement.
- Le site a un petit Worker (`apps/web/worker.js`), appelé seulement pour un fichier introuvable hors navigation : 404 pour `/assets/…` (fichier d'une ancienne version demandé par un onglet ouvert avant le déploiement), au lieu d'`index.html` en 200. Si un écran échoue ainsi et qu'une nouvelle version est en ligne, l'onglet se recharge une fois (`apps/web/src/lib/staleBuild.js`).
- Le script refuse de déployer sans les réglages Clerk (`--no-auth` pour passer outre, à vos risques : l'API refusera tout).
- Le site peut aussi se déployer depuis Git (Workers Builds) : la commande de déploiement `npx wrangler deploy` suffit, car `wrangler.jsonc` construit le site lui-même (`pnpm build`). Pour que le site appelle l'API, définissez la variable de build `VITE_API_URL` dans Cloudflare ; sans elle, il garde le moteur simulé.


## Erreurs (Sentry)

Facultatif : sans DSN, rien n'est chargé ni envoyé.
- **Site** : variable de build `VITE_SENTRY_DSN` (et `VITE_SENTRY_RELEASE`, sinon le commit de la construction Cloudflare). Le SDK est chargé à part, après le premier affichage ; une erreur de l'interface affiche « Une erreur est survenue » avec un bouton pour recharger.
- **API** : secret `SENTRY_DSN` (et variable `SENTRY_RELEASE` facultative). Le Worker et le Durable Object sont enveloppés dans `apps/api/src/worker.js` (drapeau `nodejs_compat`).
- Rien de personnel : ni adresse IP, ni en-têtes, ni corps de requête, ni paramètres d'adresse, ni journaux de la console ; l'utilisateur n'est connu que par l'identifiant de son compte.

## Mesure d'audience (PostHog)

Le site envoie ses pages vues, ses clics et quelques événements à PostHog (projet « Default project », région UE).
- **Réglage** : `apps/web/.env.production` porte la clé publique du projet (`VITE_POSTHOG_KEY`, `phc_…`, faite pour être dans le navigateur) et `VITE_POSTHOG_HOST`. Sans clé, rien n'est chargé. Le SDK est chargé à part, après le premier affichage (`apps/web/src/lib/posthog.js`).
- **Événements nommés** : `generation_submitted` (type, modèle ou outil, mode, modèle de vidéo, style, style de la marque, chaîne ou modèle à étapes, prix, nombre), `generation_completed` (durée), `generation_failed` (raison, étape, remboursement), `tool_opened` (outil et onglet de Cinéma : `outils` pour un outil vidéo, `video` pour un format de projet), `template_used` (vidéo à refaire, Genjutsu ou non), `recharge_opened` (pack).
- **Rien de personnel** : les clics ne portent ni le texte ni les attributs de l'élément (`mask_all_text`, `mask_all_element_attributes` : ni consigne en `alt` ou `aria-label`, ni lien), jamais la valeur d'un champ ni le texte copié ; aucun clic relevé sur `/admin` ; pas d'enregistrement de session ; adresses sans paramètres ; IP anonymisées par le projet. Un compte n'est connu que par son identifiant Clerk ; les visiteurs non connectés n'ont pas de profil. Le détail est en tête de `apps/web/src/lib/posthog.js`, les règles dans `apps/web/src/lib/telemetry.js` ; `optOut` / `optIn` y sont prêts pour un futur réglage.

## Mesure publicitaire (Meta)

Facultative et soumise à l'accord : sans réglage, rien n'est chargé, montré ni envoyé.
- **Site** : variable de build `VITE_META_PIXEL_ID` (identifiant public du pixel, voir `apps/web/.env.production`). Le bandeau « Mesure publicitaire » (« Accepter » / « Refuser », même poids) s'affiche tant que le navigateur n'a pas choisi ; sans accord, le pixel n'est pas chargé et rien ne part chez Meta. Le choix se change par « Gérer les cookies » (pied de page) ou « Mesure publicitaire » (menu du compte). Après accord, le pixel (chargé après le premier affichage, jamais en économie de données) envoie `PageView` (pas sur `/admin`, `/sign-in`, `/sign-up` ni `/recharge`), `InitiateCheckout`, `Purchase` et `CompleteRegistration`, sans correspondance avancée ni réglage automatique, et rien tant que l'adresse porte d'autres paramètres que `fbclid` et `utm_*` (`apps/web/src/lib/metaPixel.js`, choix dans `consent.js`). La « correspondance avancée automatique » se règle chez Meta (Gestionnaire d'événements, réglages du pixel) et doit y rester **désactivée**. « Refuser », connecté, efface aussi côté API le contexte des recharges en cours (`POST /me/ads-consent`).
- **API** : `META_PIXEL_ID` (variable) et `META_CAPI_TOKEN` (secret), `META_TEST_EVENT_CODE` facultative. L'API Conversions envoie les mêmes événements (sauf `PageView`) avec le même identifiant, pour que Meta n'en compte qu'un ; `Purchase` part du crédit de la recharge, une seule fois. Détail dans `apps/api/README.md`.
- **Données** : identifiant de compte, e-mail et numéro Mobile Money hachés (SHA-256), adresse IP, navigateur, cookies `_fbp` / `_fbc`, adresse de la page sans paramètres (côté serveur), montant en FCFA. La politique de confidentialité (`apps/web/src/content/legal/privacy.md`) le décrit. PostHog ne dépend pas de ce choix.

## Base de données (D1)

D1 tient les **utilisateurs** : une ligne par compte Clerk (`users` : identifiant `sub`, date d'arrivée, dernière activité, pays d'après Cloudflare, e-mail et nom si le jeton les porte). Elle est créée à la première requête authentifiée ; la date d'activité n'est écrite qu'au plus toutes les 10 minutes. Le **portefeuille et les générations restent dans le Durable Object** du compte (un seul écrivain pour l'argent) : D1 sert au profil, à l'analyse et aux rapports. Une panne de D1 n'empêche jamais une requête.

- `GET /me` : profil (D1) et solde (Durable Object) de l'utilisateur connecté.
- `WELCOME_JETONS` (variable de l'API, 0 par défaut) : crédit offert une seule fois à chaque nouvel utilisateur, enregistré dans `users.welcomed_at`.
- E-mail, nom et photo : Clerk ne les met pas dans le jeton de session par défaut ; pour les enregistrer, ajoutez `{"email": "{{user.primary_email_address}}", "name": "{{user.full_name}}", "picture": "{{user.image_url}}"}` dans « Customize session token » (tableau de bord Clerk). Sans cela, ces colonnes restent vides. La photo (`picture`, sinon `image_url`) n'est gardée que si c'est une adresse https de 500 caractères au plus, dans la table `user_avatars` (migration `0009_user_avatars.sql`) ; un jeton sans photo n'efface jamais celle qui est connue. L'administration l'affiche (sinon les initiales).
- **Local** : `pnpm dev:api` applique les migrations à la base locale (simulée) avant de démarrer ; `pnpm --filter @studio/api db:migrate:local` le fait seul.
- **Déploiement** : `scripts/deploy.mjs` crée la base `yeleen` si besoin, écrit son identifiant dans `apps/api/wrangler.jsonc` (à valider dans git), applique les migrations (`migrations/*.sql`), puis déploie l'API. Les tests exécutent les vraies migrations sur SQLite (le moteur de D1) : Node 22.13 ou plus.
- Pour une nouvelle table : ajouter `apps/api/migrations/0002_….sql` (jamais modifier une migration déjà appliquée).

### Construction Git de l'API dans Cloudflare

Projet Workers Builds distinct de celui du site : dossier racine `apps/api`, commande de build `pnpm run build` (valide la configuration et regroupe le code), commande de déploiement `npx wrangler d1 migrations apply DB --remote && npx wrangler deploy` (les migrations D1 avant le code). À préparer dans Cloudflare avant le premier déploiement :

- le bucket R2 `studio-files` (`pnpm exec wrangler r2 bucket create studio-files`) : sans lui, le déploiement échoue sur la liaison ;
- la base D1 : `pnpm exec wrangler d1 create yeleen`, puis son identifiant à la place du modèle `00000000-…` dans `apps/api/wrangler.jsonc`, validé dans git ;
- les variables (Paramètres → Variables et secrets) : `CLERK_ISSUER`, et le secret `FAL_KEY`. Elles sont conservées d'un déploiement à l'autre (`keep_vars`). `ALLOWED_ORIGINS` (adresse du site) est dans `apps/api/wrangler.jsonc` : une valeur du tableau de bord serait écrasée au déploiement suivant, donc un nouveau domaine du site s'ajoute dans ce fichier.
