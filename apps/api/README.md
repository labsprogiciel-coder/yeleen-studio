# @studio/api

Cloudflare Worker (Hono). Point d'entrée unique pour tout ce qui coûte de l'argent.

- `src/pricing.js` : prix d'une génération à partir de `@studio/catalog`, validation des options.
- `src/inputs.js` : entrée envoyée à fal pour chaque modèle (champs lus dans les schémas OpenAPI de fal), tâche envoyée à Runware (`runwareInput`, règles lues dans https://runware.ai/docs/models/…) et format commun des sorties.
- `src/fal.js` : client de la file fal (submit, status, result, cancel), sans dépendance.
- `src/runware.js` : client de Runware (lancement d'une vidéo, puis `getResponse` jusqu'au résultat), sans dépendance. Pas d'annulation chez Runware.
- `src/wallet.js` : règles des jetons (débit, remboursement, crédit), idempotentes. Sans dépendance, testées.
- `src/storage.js` : copie des sorties dans R2 et lecture par plage.
- `src/paygate.js` : client de paygate (moyens, encaissement, lecture) et vérification de la signature des webhooks.
- `src/meta.js` : API Conversions de Meta (inscription, début de recharge, recharge payée), avec l'accord donné dans le site seulement ; sans dépendance, testée.
- `src/topups.js` : règles des recharges (statuts, crédit au montant enregistré, paiements tardifs), sans dépendance, testées.
- `src/mirror.js` : copie dans D1 du grand livre des jetons (`ledger`), des recharges (`topups`), des générations (`jobs`) et des fichiers générés (`assets`), idempotente.
- `src/library.js` : lectures de D1 pour Ma bibliothèque, les favoris et la Bibliothèque Yeleen (`catalog_items`).
- `src/account-do.js` : Durable Object, un compte = portefeuille + générations + recharges.
- `src/index.js` : routes `GET /wallet`, `POST /jobs`, `GET /jobs/:id`, `POST /jobs/:id/cancel`, `POST /topups/options`, `GET|POST /topups`, `GET /topups/:reference`, `POST /webhooks/payments`, `POST /webhooks/fal`, `POST /enhance`, `GET /ledger`, `GET|POST /assets`, `DELETE /assets/:id`, `GET|PUT|DELETE /favorites`, `GET|POST /productions`, `GET|PATCH|DELETE /productions/:id`, `POST /productions/:id/season`, `GET /catalog` (publique), `POST /me/registration` et `POST /me/ads-consent` (mesure publicitaire).
- `src/worker.js` : point d'entrée du Worker (`main`), l'API et le Durable Object enveloppés par Sentry si `SENTRY_DSN` est réglé (`src/sentry.js`).
- `src/jobs.js` : suivi d'une génération (état chez fal ou Runware, copie dans R2, remboursement d'un échec), partagé par `GET /jobs/:id`, `/webhooks/fal` et le réveil du compte.
- `wrangler.jsonc` : liaisons (D1, R2, Queues en commentaire jusqu'à création des ressources).

## Générations réelles

Seedance 2.5 (texte, image de départ et de fin, ou références d'images, de vidéos et d'audio, avec prolongation et modification d'une vidéo), Kling 3.0 Pro et Standard, et Veo 3.1 Lite passent par Runware (`RUNWARE_KEY`), moitié moins cher que fal pour Seedance ; le catalogue (`provider: 'runware'`) en décide, et le prix tient compte du son quand Runware le facture à part. Soul 2, Soul Cinema et Soul Standard (image ; prix lus sur l'estimation de l'API, à confirmer sur facture), Cinema Studio 4.0 (vidéo : texte seul ou références d'images et d'audio, 4 à 25 s, 480p ou 720p ; prix dérivé du tarif au jeton sur la plus grande taille de sortie plausible, à confirmer) et les outils Genjutsu et Genjutsu Light (transfert de mouvement, remplacement d'objet) passent par l'API Higgsfield (`HIGGSFIELD_KEY`, au format `KEY_ID:KEY_SECRET` ; `provider: 'higgsfield'`), suivie par interrogation comme Runware. Image (Nano Banana Pro et 2, Flux 3), voix (ElevenLabs v3, multilingue v2, turbo v2.5), MiniMax H3 Max et Turbo, LTX 2.3 et 2.5 et l'audio vers vidéo passent par fal, comme les chaînes (workflows fal : Seedance et Kling Pro y gardent leur prix fal). Happy Wan passe aussi par fal (`FAL_KEY`) : texte seul (`alibaba/happy-wan/text-to-video`) ou texte et références (`alibaba/happy-wan/reference-to-video`, jusqu'à 50 images et 10 audios, cités « Image 1 », « Audio 1 » : l'API traduit les « @Image1 » de l'application), 2 à 45 s, 480p ou 720p, son au choix ; `resolution` et `audio` sont toujours envoyés (fal mettrait sinon 1080p et le son). Son rendu prend de 5 à 15 minutes : il passe, comme tout le reste, par la file `queue.fal.run` (jamais par un appel direct `fal.run`, coupé à 300 s) et se termine par le webhook ou le réveil du compte, sous le délai de 2 h d'une vidéo (`deadlineOf`, src/jobs.js). Les images et l'audio d'entrée sont d'abord déposés via `POST /uploads`. Restent simulés dans l'application : l'onglet Modifier de la vidéo (prolonger, modifier…) et le montage du Spot.

1. `cp .dev.vars.example .dev.vars` puis renseignez `FAL_KEY`, `RUNWARE_KEY` et `HIGGSFIELD_KEY` (jamais dans `apps/web`).
2. `pnpm dev:api` (http://localhost:8787), puis `pnpm dev`. L'application active le mode réel quand `VITE_API_URL` est défini (`apps/web/.env.development`).
3. En développement, un compte neuf reçoit 240 jetons.

Chaque génération réelle est facturée par son fournisseur (fal, Runware ou Higgsfield). `MAX_JOB_COST` (600 cauris par défaut : une vidéo Genjutsu de 20 s en 720p passe) refuse une demande unique trop chère tant qu'il n'y a pas de plafond par compte. Une génération avance de trois façons, toutes par `advanceJob` (src/jobs.js) :
- l'interface interroge `GET /jobs/:id` (toutes les 1,5 s) tant que la page est ouverte ;
- fal appelle `POST /webhooks/fal` à la fin, si le secret `WEBHOOK_SECRET` est réglé : l'adresse ne porte qu'un jeton opaque `k` (compte et génération chiffrés et authentifiés en AES-GCM, clé tirée de `WEBHOOK_SECRET`), ni le compte ni la génération en clair ; l'ancienne forme `a`, `j`, `t` (HMAC) reste acceptée pour les générations envoyées avant, jusqu'à `LEGACY_UNTIL` (31 décembre 2026, `src/legacy.js`) ; le corps n'est pas lu, l'état et le résultat sont relus chez fal ;
- le Durable Object du compte se réveille toutes les minutes (alarme) tant qu'il a une génération active, pour fal comme pour Runware.

Ainsi une génération se termine, est copiée dans R2 ou remboursée même si l'utilisateur a fermé la page. Le remboursement est idempotent, et une seule copie dans R2 se fait à la fois.

## Recharges Mobile Money (paygate)

Les jetons s'achètent par packs en FCFA (`@studio/catalog/packs`), par Orange, Moov ou Wave, via paygate (`PAYGATE_URL`, `PAYGATE_KEY`, `PAYGATE_WEBHOOK_SECRET`).

1. `POST /topups/options` avec `{ country: 'BF', operator: 'orange', phone: '…', pack: '…' }` (le numéro dans le corps, jamais dans l'adresse, gardée par les journaux du Worker ; l'ancien `GET` avec paramètres reste accepté jusqu'à `LEGACY_UNTIL`, 31 décembre 2026, puis 410 ; le site ne s'en sert qu'en repli si l'API répond 404 ou 405 au `POST`) : disponibilité, limites et `authType` (à demander avant d'afficher le bouton).
2. `POST /topups { pack, country, operator, phone }` : le prix vient du catalogue. Selon `authType` : `PROVIDER_AUTH` (valider sur le téléphone, `instructions`), `REDIRECT_AUTH` (Wave : aller sur `authUrl`), `PREAUTH` (Orange Burkina : la recharge revient en `awaiting_code` avec `codeInstructions` ; renvoyer la même demande avec `reference` et `preAuthCode`).
3. `GET /topups/:reference` toutes les 3–4 s jusqu'à `completed`, `failed` ou `expired` (un paiement échoué ou expiré peut encore aboutir en retard : il est crédité).

paygate confirme par `POST /webhooks/payments` (signature HMAC sur le corps brut, 5 min de tolérance). Le crédit se fait dans le Durable Object, une seule fois par référence, du nombre de jetons enregistré à la création ; un montant différent n'est pas crédité. Si le webhook tarde plus de 30 s, `GET /topups/:reference` lit le paiement chez paygate. Au plus 3 recharges ouvertes par compte (`MAX_OPEN_TOPUPS`).

## Mesure publicitaire (API Conversions de Meta)

Facultative : sans `META_PIXEL_ID` (variable) et `META_CAPI_TOKEN` (secret), rien n'est gardé ni envoyé. `META_TEST_EVENT_CODE` range les événements dans l'outil de test de Meta. Rien ne part sans l'accord donné dans le site : le navigateur joint `meta: { consent: true, fbp, fbc, url }` au corps des demandes concernées (jamais dans un en-tête : CORS), et seulement après « Accepter » (`apps/web/src/lib/metaPixel.js`).

- `CompleteRegistration` : `POST /me/registration`, une fois par compte (table `meta_events`, migration `0014`) et dans les 24 h qui suivent sa création ; la réponse rend l'identifiant d'événement, que le pixel du site reprend.
- `InitiateCheckout` : `POST /topups`, pour une nouvelle recharge ; identifiant = référence de la recharge.
- `Purchase` : au crédit des cauris dans le Durable Object (`/topup/apply`), donc une seule fois par référence, quel que soit le chemin (webhook, suivi, revérification de l'administration) ; montant en FCFA, devise `XOF`. L'accord, l'adresse IP, le navigateur et les cookies du pixel sont gardés avec la recharge à son ouverture (`topup.meta`, jamais rendu à l'interface ni copié dans D1), puis effacés quand elle est payée, échouée ou expirée, quel que soit le chemin (`/topup/apply` comme `/topup/patch`) : un paiement tardif après un échec est crédité sans événement. Au plus tard 24 h après l'ouverture (`META_KEEP`), le réveil du compte les efface même si la recharge n'aboutit jamais (code Orange jamais tapé, recharge abandonnée), et un paiement plus tardif est crédité sans événement.
- Retrait de l'accord : « Refuser » dans le site, connecté, appelle `POST /me/ads-consent` (`{ consent: false }`), qui efface tout de suite le contexte de toutes les recharges du compte.

Sans configuration, `POST /me/registration` répond `registered: false` (`not_configured`) sans rien écrire dans `meta_events`.

Dans le Gestionnaire d'événements de Meta, la « correspondance avancée automatique » du pixel doit rester **désactivée** : elle ferait lire au pixel les champs e-mail et téléphone de la page (recharge, connexion), ce que le site ne règle pas lui-même.

Envoi : `POST https://graph.facebook.com/v25.0/<pixel>/events`, jeton dans le corps, après la réponse (`waitUntil`), 5 s au plus ; une panne de Meta est journalisée (sans jeton ni donnée en clair) et ne bloque jamais la demande. Identifiant de compte, e-mail (minuscules) et numéro (chiffres avec l'indicatif) partent hachés en SHA-256 ; adresse IP et navigateur en clair, comme Meta l'exige.

## Fichiers (R2)

À la fin d'une génération, chaque sortie est copiée dans le bucket `FILES` et servie par `GET /files/outputs/<compte>/<génération>/<n>.<ext>` (cache d'un an, requêtes par plage pour avancer dans une vidéo, CORS). Si la copie échoue, la sortie garde l'adresse temporaire de fal : la génération payée n'est pas perdue. En local, `wrangler dev` simule le bucket (données dans `.wrangler/state`). En production : `wrangler r2 bucket create studio-files`. L'accès se fait par adresse non devinable tant qu'il n'y a pas de comptes ; les fichiers d'entrée (images, audio) restent chez fal le temps de la génération.

```bash
pnpm --filter @studio/api test
pnpm --filter @studio/api dev
```

## Grand livre (D1)

Le Durable Object du compte reste le seul juge du solde. Chaque débit, remboursement et crédit (recharge, bienvenue) est copié dans la table `ledger` de D1 avec le solde qui en résulte, et chaque recharge dans `topups` (migrations `0002` et `0003`). La copie passe par une file gardée dans le Durable Object : si D1 ne répond pas, la requête du client réussit quand même et la file est réécrite à la requête suivante. Au premier passage d'un compte, son historique antérieur est repris (lignes sans solde). Chaque écriture est idempotente. `GET /ledger?limit=&before=` rend l'historique du compte connecté.

## Bibliothèques (D1)

Chaque génération est aussi copiée dans `jobs` (texte, réglages, état, sorties), et chaque sortie gardée dans R2 dans `assets` (migration `0004`), par la même file que le grand livre. `GET /assets?kind=&before=&limit=` rend Ma bibliothèque (adresses `/files/…`), `DELETE /assets/:id` la retire : la ligne est marquée (`deleted_at`) et le fichier effacé de R2 (si R2 échoue, la demande réussit quand même et une nouvelle demande réessaie). Les copies hors de R2 (cache des navigateurs et du CDN, un an ; fichiers déposés chez un fournisseur) ne sont pas effacées. Les favoris (`favorites`, portées `mine` et `yeleen`) se lisent par `GET /favorites` et se règlent par `PUT|DELETE /favorites/:portée/:id`. La Bibliothèque Yeleen vient de `catalog_items` (migration `0005`) : `GET /catalog`, sans connexion, au format de `public/catalog/yeleen.json` ; le site la lit en réglant `VITE_CATALOG_URL` sur `<API>/catalog`. Les fichiers importés passent par `POST /assets` (corps = le fichier, `name`, `secs`, `width`, `height` en paramètres ; images et audio jusqu'à 25 Mo, vidéos jusqu'à 100 Mo) : écrits dans R2 sous `uploads/<compte>/`, ils entrent dans `assets` (source `upload`) et suivent l'utilisateur sur tous ses appareils. `POST /uploads` reste l'envoi des fichiers d'entrée d'une génération chez fal.

Les productions (`kind` : `podcast`, `drama` pour la série courte ; plus tard une pub, un clip) gardent l'état du panneau de création d'un appareil à l'autre (table `productions`, migration `0015`, voir `src/productions.js`) : `GET /productions?kind=podcast|drama` (les miennes, plus récentes d'abord, 50 au plus, sans `data`), `POST /productions { kind, title?, data? }` (201 ; 409 `too_many` au-delà de 50 par compte), `GET /productions/:id`, `PATCH /productions/:id { rev, title?, data? }` (`rev` + 1 ; 409 `conflict` avec la version courante si `rev` n'est plus la version stockée), `DELETE /productions/:id`. `data` est normalisé côté serveur (champs inconnus retirés, longueurs bornées, 32 Ko au plus, sinon 413 `too_large` ; corps de requête de 64 Ko au plus) ; la production d'un autre compte rend 404, jamais 403. Le podcast garde sa saison écrite dans `data.season` : `[{ id, title, summary }]`, 24 épisodes au plus, titre de 70 caractères et résumé de 220 au plus, sur une ligne (absente : `[]`, saison pas encore écrite). La série courte (`normalizeDrama`) : pitch (`concept`), format `{ ratio: '9:16'|'16:9', episodes: 6|10|20|30, seconds: 30|45|60|90 }` (défaut 9:16, 30 épisodes d'une minute), personnages `cast: [{ id, name, role }]` (12 au plus), décors `sets: [{ id, name, desc }]` (6 au plus), sous-titres, options et exports, et sa saison : 30 épisodes au plus, titre de 60 caractères et résumé de 200.

`POST /productions/:id/season` (« Écrire la saison avec l’IA », voir `src/season.js`) : à partir de la production enregistrée (podcast : nom, concept, format, déroulé, animateurs ; série courte, avec son propre prompt : nom, pitch, format, personnages, décors), le modèle de texte de « Améliorer » (`openrouter/router`, ENHANCE_MODEL, délai de 90 s) propose un titre et un résumé pour chacun des `format.episodes` épisodes. Réponse `{ season: [{ id: 'ep1'…, title, summary }], remaining }` ; la saison n'est **pas** enregistrée par cette route : le site l'intègre à son document et l'écrit par `PATCH`. Gratuit (aucun débit), quotas communs au podcast et à la série : MAX_SEASON_PER_DAY écritures par jour et par compte (5 par défaut, 429 `daily_limit`), MAX_SEASON_FAILURES_PER_DAY échecs (5 par défaut, comptés d'avance et rendus au succès : 429 `daily_failures`, ou 429 `busy` si d'autres écritures du compte sont en cours). Erreurs : 404 `not_found` (absente ou d'un autre compte), 400 `not_writable` (ni podcast ni série courte), 400 `concept_too_short` `{ min: 20 }`, 422 `moderation` (nom, concept, déroulé ou animateurs ; nom, pitch, personnages ou décors d'une série, avant tout quota ; ou réponse du modèle, l'échec reste compté), 502 `provider` (panne de fal, réponse coupée, illisible ou avec moins d'épisodes que demandé).
