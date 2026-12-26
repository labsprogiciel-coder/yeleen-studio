/**
 * Catalogue curé de modèles, avec leurs capacités (ce que le modèle accepte) et leur prix.
 * L'interface se construit à partir de ces descripteurs : durées, résolutions, formats, son, images de début et de fin,
 * multi-plans, références, paramètres de voix. Aucun contrôle n'est affiché s'il n'existe pas côté modèle.
 *
 * Source : schémas d'entrée et page de prix fal.ai. `verified: true` = schéma lu en entier ; `verified: false` =
 * prix lu mais capacités à confirmer. En production, générez ces descripteurs depuis l'OpenAPI de chaque endpoint
 * (les enums `duration`, `resolution`, `aspect_ratio`, la présence de `end_image_url`, `generate_audio`, etc.).
 *
 * Fournisseur : fal par défaut. `provider: 'runware'` + `air` (identifiant du modèle chez Runware) : la génération passe par
 * Runware (https://runware.ai/docs/models/…), moins cher pour ces modèles. `fal` garde alors le point d'accès et le prix fal,
 * pour les chaînes, qui s'exécutent en workflow fal (voir chainDefs.js). `provider: 'higgsfield'` : la génération passe par l'API
 * Higgsfield (apps/api/src/higgsfield.js) et `endpoint` est son chemin ; les modèles ainsi servis ne figurent pas dans les chaînes.
 *
 * Prix (`price`, en USD) : `usd` ou `byRes` (par résolution) ; `silentUsd` / `silentByRes` : tarif sans piste sonore, quand le
 * fournisseur le facture moins cher ; `videoByRes` : tarif quand une vidéo est fournie en entrée (référence, modification).
 */

// Conversion fournisseur (USD) → jetons : 1 jeton ≈ 33 FCFA (formule Pro) ≈ 0,0556 $, avec une marge ×2.
export const JETON_USD = 0.0556
export const MARGIN = 2
export const toJetons = (usd) => Math.max(0.1, Math.round(((usd * MARGIN) / JETON_USD) * 10) / 10)

export const VIDEO_MODELS = [
  {
    id: 'kling-3-pro',
    input: 'image',
    provider: 'runware',
    air: 'klingai:kling-video@3-pro',
    name: 'Kling 3.0 Pro',
    tagline: 'Mouvement fluide, rendu cinéma 1080p, voix et sons intégrés',
    badge: 'TOP',
    tags: ['Audio natif', 'Multi-plans', 'Image de fin', 'Personnages'],
    // Runware : 0,168 $/s avec le son, 0,112 $/s sans (1080p). fal facture les mêmes tarifs ; le catalogue disait 0,14 $ dans les deux cas.
    price: { usd: 0.168, silentUsd: 0.112, per: 's' },
    fal: { endpoint: 'fal-ai/kling-video/v3/pro/image-to-video', price: { usd: 0.168, silentUsd: 0.112, per: 's' } },
    verified: true,
    caps: {
      duration: { min: 3, max: 15 },
      resolutions: null, // aucun paramètre : la résolution suit l'image de départ
      ratio: 'image', // le format suit l'image de départ
      audio: 'toggle', // providerSettings.klingai.sound
      startFrame: 'required', // inputs.frameImages : l'image de départ est obligatoire (les personnages n'existent qu'en image → vidéo)
      endFrame: true,
      audioRef: false,
      elements: true, // personnages et objets référencés par @Element1… (inputs.elements)
      maxElements: 3, // avec une image de départ, Runware en accepte 3
      multiShot: true, // providerSettings.klingai.multiPrompt : un prompt et une durée par plan
    },
  },
  {
    id: 'kling-3-std',
    input: 'image',
    provider: 'runware',
    air: 'klingai:kling-video@3-standard',
    name: 'Kling 3.0 Standard',
    tagline: 'Le même Kling 3.0 en 720p, un tiers moins cher',
    tags: ['Audio natif', 'Multi-plans', 'Image de fin', 'Personnages'],
    price: { usd: 0.126, silentUsd: 0.084, per: 's' }, // Runware, 720p
    verified: true,
    caps: {
      duration: { min: 3, max: 15 },
      resolutions: null,
      ratio: 'image',
      audio: 'toggle',
      startFrame: 'required',
      endFrame: true,
      audioRef: false,
      elements: true,
      maxElements: 3,
      multiShot: true,
    },
  },
  {
    id: 'seedance-2-5',
    input: 'both',
    provider: 'runware',
    air: 'bytedance:seedance@2.5',
    name: 'Seedance 2.5',
    tagline: 'Références d’images, de vidéos et d’audio, durées jusqu’à 30 s',
    badge: 'TOP',
    tags: ['Références', 'Audio natif', 'Jusqu’à 30 s', 'Prolonger et modifier une vidéo'],
    // Runware : 0,102 / 0,23 / 0,614 $ par seconde générée en 480p / 720p / 1080p ; avec une vidéo en entrée (référence, modification,
    // prolongation), 0,131 / 0,295 / 0,734 $ par seconde générée. Moitié moins que fal.
    price: { per: 's', byRes: { '480p': 0.102, '720p': 0.23, '1080p': 0.614 }, videoByRes: { '480p': 0.131, '720p': 0.295, '1080p': 0.734 } },
    // fal facture au jeton : 0,2205 / 0,473 / 1,164 $ par seconde ; avec des vidéos de référence, le tarif est multiplié par 0,6 et la
    // durée des vidéos fournies s'ajoute à celle de la sortie.
    fal: { endpoint: 'bytedance/seedance-2.5/us/image-to-video', price: { per: 's', byRes: { '480p': 0.2205, '720p': 0.473, '1080p': 1.164 }, videoInput: 0.6 } },
    verified: true,
    caps: {
      duration: { min: 4, max: 30, integer: true },
      resolutions: ['480p', '720p', '1080p'],
      ratios: ['auto', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'],
      audio: 'toggle',
      startFrame: 'optional',
      endFrame: true,
      audioRef: true,
      elements: false,
      multiShot: false,
      cameraMotion: false,
      references: { images: 30, videos: 10, audios: 10 }, // « @Image1 », « @Video1 », « @Audio1 » dans le prompt
      tasks: ['reference', 'editing', 'extension'], // avec une vidéo de référence : la prolonger ou la modifier
    },
  },
  {
    id: 'veo-3-1-lite',
    input: 'both',
    provider: 'runware',
    air: 'google:veo@3.1-lite',
    name: 'Veo 3.1 Lite',
    tagline: 'Google Veo à petit prix : idéal pour essayer une idée',
    badge: 'ÉCO',
    tags: ['Petit prix', 'Audio natif', 'Image de fin'],
    // Runware : 720p 0,05 $/s avec le son, 0,03 $/s sans ; 1080p 0,08 / 0,05 $/s.
    price: { per: 's', byRes: { '720p': 0.05, '1080p': 0.08 }, silentByRes: { '720p': 0.03, '1080p': 0.05 } },
    verified: true,
    caps: {
      duration: { values: [4, 6, 8] },
      resolutions: ['720p', '1080p'],
      ratios: ['16:9', '9:16'], // avec une image de départ, le format suit l'image
      audio: 'toggle', // providerSettings.google.generateAudio
      startFrame: 'optional',
      endFrame: true,
      audioRef: false,
      elements: false,
      multiShot: false,
      cameraMotion: false,
    },
  },
  {
    id: 'cinema-studio-4',
    input: 'text',
    provider: 'higgsfield', // API Higgsfield (apps/api/src/higgsfield.js) ; `endpoint` est son chemin
    endpoint: 'higgsfield/cinema-studio/4.0',
    name: 'Cinema Studio 4.0',
    tagline: 'Le réalisateur de Higgsfield : il choisit cadrage, lumière et rythme, jusqu’à 25 s',
    badge: 'NOUVEAU',
    tags: ['Rendu cinéma', 'Références', 'Audio natif', 'Jusqu’à 25 s'],
    // Higgsfield facture au jeton vidéo (description rendue par POST /estimate/higgsfield/cinema-studio/4.0) : jetons = durée produite
    // × largeur × hauteur × 24 / 1024, à 0,0214 $ les 1 000 jetons, même tarif en 480p et en 720p, avec ou sans son ; les images et
    // l'audio de référence ne comptent pas.
    // PRIX À CONFIRMER : la taille exacte de la sortie n'est pas documentée. En attendant une estimation authentifiée ou une première
    // facture, les tarifs à la seconde ci-dessous retiennent la plus grande taille plausible de chaque résolution : le petit côté à
    // 720 ou 480 px au format le plus large, 21:9 (720p : 1680 × 720 → 0,6067 $/s ; 480p : 1120 × 480 → 0,2696 $/s). La marge du
    // catalogue tient donc pour tous les formats ; avec les tailles de Seedance 2.5 (DIMS dans apps/api/src/inputs.js), le coût
    // serait de 0,4652 et 0,2150 $/s au plus : à baisser une fois la taille connue.
    // Les vidéos de référence (video_urls) ne sont pas proposées : le tarif change alors (0,6 ×, durée des vidéos fournies facturée).
    price: { per: 's', byRes: { '480p': 0.27, '720p': 0.607 } },
    verified: false, // schéma lu en entier dans la documentation de l'API, mais aucun appel réel n'a été fait et le prix est dérivé
    caps: {
      // duration : entier de 4 à 30 s chez Higgsfield (5 par défaut). Plafonné ici à 25 s : au tarif retenu, 30 s en 720p coûteraient
      // 655 cauris, plus que le plafond d'une génération (MAX_JOB_COST, 600 par défaut) ; l'application ne propose donc jamais une
      // durée que le serveur refuserait (25 s en 720p : 545,9 cauris). À relever si le prix confirmé le permet.
      duration: { min: 4, max: 25, integer: true },
      resolutions: ['480p', '720p'], // ni 1080p ni 4K (refusés par l'API)
      ratios: ['16:9', '4:3', '1:1', '3:4', '9:16', '21:9'], // aspect_ratio ; pas de « auto »
      audio: 'toggle', // generate_audio (vrai par défaut chez Higgsfield : on l'envoie toujours), même prix
      startFrame: 'none', // ni image de départ ni image de fin : une image jointe est une référence (image_urls)
      endFrame: false,
      audioRef: false,
      strictFiles: true, // une demande portant une image de départ, de fin ou une piste audio est refusée (voir apps/api/src/pricing.js)
      elements: false,
      multiShot: false,
      cameraMotion: false,
      // « @Image1 », « @Audio1 » dans le prompt, traduits en « <<<image_1>>> », « <<<audio_1>>> » (voir inputs.js). Sans `tasks` : le
      // modèle ne prolonge ni ne modifie une vidéo.
      references: { images: 30, videos: 0, audios: 10 },
      promptRequired: true, // `prompt` est obligatoire, même avec des références
    },
  },
  {
    id: 'kling-4-5',
    input: 'both',
    endpoint: 'kling/v4.5-preview/image-to-video', // avec une image de départ, de fin, ou les deux
    textEndpoint: 'kling/v4.5-preview/text-to-video', // sans image (voir endpointFor dans apps/api/src/inputs.js)
    refEndpoint: 'kling/v4.5-preview/reference-to-video', // avec des images de référence
    name: 'Kling 4.5',
    tagline: 'Jusqu’à 45 s en 1080p, son natif, 9 images de référence',
    badge: 'NOUVEAU',
    tags: ['Jusqu’à 45 s', 'Références', 'Son natif', 'Images clés'],
    // fal (https://fal.ai/models/kling/v4.5-preview/text-to-video/llms.txt), version « Preview » du 14/12/2026 : 0,066 $/s en 480p,
    // 0,246 $/s en 1080p, son compris, même tarif pour les trois points d'accès. Le 480p est le « Draft Mode » de Kling : fal sait le
    // convertir en 1080p sous 14 jours (draft-to-video, `draft_id`), pas proposé ici. Schémas lus en entier ; aucun appel réel encore.
    price: { per: 's', byRes: { '480p': 0.066, '1080p': 0.246 } },
    verified: true,
    caps: {
      duration: { min: 3, max: 45, integer: true },
      resolutions: ['480p', '1080p'], // pas de 720p
      ratios: ['auto', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'], // avec une image de départ ou de fin, le format suit l'image
      audio: 'always', // son toujours généré (dialogues, effets, ambiance) : aucun réglage chez fal
      startFrame: 'optional',
      endFrame: true, // aussi sans image de départ
      audioRef: false,
      elements: false,
      multiShot: false, // pas de multi_prompt : les plans s'écrivent dans le texte
      cameraMotion: false,
      // « @Image1 » dans le prompt, lu tel quel. Références et images de départ ou de fin ne se combinent pas : elles passent alors
      // après les références, comme images de référence (voir inputs.js), et comptent dans les 9.
      references: { images: 9, videos: 0, audios: 0 },
      promptRequired: true,
      promptMax: 22000, // fal : caractères anglais / 52 000 + autres caractères / 22 000 ≤ 1 ; 22 000 passe toujours
    },
  },
  {
    id: 'kling-4',
    input: 'both',
    endpoint: 'kling/v4/image-to-video', // avec une image de départ
    textEndpoint: 'kling/v4/text-to-video', // sans image (voir endpointFor dans apps/api/src/inputs.js)
    name: 'Kling 4.0',
    tagline: 'Jusqu’à 30 s en 1080p, son stéréo, plusieurs plans',
    badge: 'NOUVEAU',
    tags: ['Jusqu’à 30 s', 'Son stéréo', 'Multi-plans', 'Images clés'],
    // fal : 0,157 $/s en 720p, 0,235 $/s en 1080p (son compris). Schéma lu : start_image_url, end_image_url, prompt ou multi_prompt
    // (plans de 1 à 30 s, la durée est leur somme), duration 3 à 30 s, resolution 720p ou 1080p, aspect_ratio en texte seul.
    price: { per: 's', byRes: { '720p': 0.157, '1080p': 0.235 } },
    verified: true,
    caps: {
      duration: { min: 3, max: 30, integer: true },
      resolutions: ['720p', '1080p'],
      ratios: ['16:9', '9:16', '1:1', '21:9'], // en texte seul ; avec une image de départ, le format suit l'image
      audio: 'always', // son stéréo toujours généré (dialogues, effets, ambiance)
      startFrame: 'optional',
      endFrame: 'withStart', // seulement avec une image de départ (vérifié par l'API)
      audioRef: false,
      elements: false,
      multiShot: true, // multi_prompt : un prompt et une durée par plan
      cameraMotion: false,
    },
  },
  {
    id: 'wan-3',
    input: 'both',
    endpoint: 'alibaba/wan-3.0/image-to-video',
    textEndpoint: 'alibaba/wan-3.0/text-to-video',
    name: 'Wan 3.0',
    tagline: 'Jusqu’à 30 s avec le son, le moins cher du catalogue',
    badge: 'ÉCO',
    tags: ['Petit prix', 'Jusqu’à 30 s', 'Audio natif', 'Image de fin'],
    // fal : 0,05 / 0,10 / 0,20 $ la seconde en 480p / 720p / 1080p, son compris (prix « susceptible de changer » selon fal).
    price: { per: 's', byRes: { '480p': 0.05, '720p': 0.1, '1080p': 0.2 } },
    verified: true,
    caps: {
      duration: { min: 2, max: 30, integer: true },
      resolutions: ['480p', '720p', '1080p'],
      ratios: ['auto', '16:9', '4:3', '1:1', '3:4', '9:16'], // auto : « adaptive », le modèle choisit (ou suit l'image)
      audio: 'toggle', // audio: true|false, même prix
      startFrame: 'optional',
      endFrame: 'withStart', // seulement avec une image de départ (vérifié par l'API)
      audioRef: false,
      elements: false,
      multiShot: false,
      cameraMotion: false,
    },
  },
  {
    id: 'happy-wan',
    input: 'text',
    endpoint: 'alibaba/happy-wan/reference-to-video', // avec au moins une image ou un audio de référence
    textEndpoint: 'alibaba/happy-wan/text-to-video', // sans référence (voir endpointFor dans apps/api/src/inputs.js)
    name: 'Happy Wan',
    tagline: 'Récits jusqu’à 45 s, audio natif, moins de la moitié du prix de Seedance',
    badge: 'NOUVEAU',
    tags: ['Jusqu’à 45 s', 'Références', 'Audio natif', 'Multi-plans'],
    // fal (https://fal.ai/models/alibaba/happy-wan/reference-to-video/llms.txt) : 0,05 / 0,10 / 0,20 $ la seconde en 480p / 720p /
    // 1080p, son compris ; images et audio de référence gratuits ; vidéos d'entrée facturées en plus au tarif de la sortie
    // (`videoInput`, pas encore proposées). fal fait −50 % jusqu'au 14/01/2027 : on garde le tarif normal (comme Flux 3 Max).
    // Appels réels du 11/12/2026 : champs prompt, duration, resolution, aspect_ratio, audio, reference_image_urls et
    // reference_audio_urls acceptés, références citées « Image 1 » ; 6 à 14 min de rendu pour 20 à 45 s.
    price: { per: 's', byRes: { '480p': 0.05, '720p': 0.1 }, videoInput: 1 },
    // Essais réels du 11/12/2026 : 5 vidéos de 20 à 45 s avec références, dialogue en français synchronisé aux lèvres, texte seul
    // (sans référence), fan-cam de 10 s en 9:16 avec 2 références. Pas encore exercés : remboursement après un refus de fal, annulation.
    verified: true,
    renderMins: [5, 15], // rendu annoncé sous le bouton Générer (« Rendu : 5 à 15 min environ ») : bien plus long que les autres
    caps: {
      duration: { min: 2, max: 45, integer: true }, // entier de 2 à 45 s chez fal
      resolutions: ['480p', '720p'], // 1080p (défaut chez fal, d'où l'envoi systématique de `resolution`) : pas en v1
      ratios: ['auto', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'], // auto : « adaptive », le modèle choisit
      audio: 'toggle', // audio: true|false, même prix ; toujours envoyé (vrai par défaut chez fal)
      startFrame: 'none', // pas d'image de départ ni de fin : une image jointe est une référence (reference_image_urls)
      endFrame: false,
      audioRef: false,
      strictFiles: true, // une image de départ, de fin ou une piste audio est refusée (voir apps/api/src/pricing.js)
      elements: false,
      multiShot: false, // les plans s'écrivent dans le texte (« Shot 1 (0-5s): … ») : un seul prompt
      cameraMotion: false,
      // « @Image1 », « @Audio1 » dans le prompt, traduits en « Image 1 », « Audio 1 » (voir inputs.js). Vidéos de référence, edit et
      // extend : plus tard (elles changent le tarif).
      references: { images: 50, videos: 0, audios: 10 },
      promptRequired: true,
      promptMax: 25000, // `maxLength` du schéma fal : un prompt plus long est refusé à l'envoi (et remboursé)
    },
  },
  {
    id: 'flux-3-max',
    input: 'both',
    endpoint: 'blackforestlabs/flux-3-max/image-to-video',
    textEndpoint: 'blackforestlabs/flux-3-max/text-to-video',
    name: 'Flux 3 Max',
    tagline: 'Très fidèle au prompt, rendu soigné, son natif',
    badge: 'NOUVEAU',
    tags: ['Fidèle au prompt', 'Jusqu’à 20 s', 'Audio natif', 'Image de fin'],
    // fal : 0,17 $/s en 720p, 0,29 $/s en 1080p. fal fait 75 % de remise jusqu'au 7 novembre 2026 ; on compte le tarif normal
    // pour ne pas vendre à perte ensuite. Schéma lu : image_url, end_image_url, duration 5 à 20 s, resolution 720p ou 1080p,
    // aspect_ratio (auto : 16:9 sans image, sinon le format de l'image), generate_audio.
    price: { per: 's', byRes: { '720p': 0.17, '1080p': 0.29 } },
    verified: true,
    caps: {
      duration: { min: 5, max: 20, integer: true },
      resolutions: ['720p', '1080p'],
      ratios: ['auto', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'],
      audio: 'toggle', // generate_audio, même prix
      startFrame: 'optional',
      endFrame: 'withStart', // seulement avec une image de départ (vérifié par l'API)
      audioRef: false,
      elements: false,
      multiShot: false,
      cameraMotion: false,
    },
  },
  {
    id: 'h3-max',
    input: 'both',
    endpoint: 'minimax/h3-max/image-to-video',
    name: 'MiniMax H3 Max',
    tagline: 'Fidèle au prompt, texte seul ou image de départ',
    tags: ['Texte seul possible', 'Image de fin', 'Piste audio importable', '1080p'],
    // fal : 0,0325 / 0,052 / 0,104 $ la seconde en 480p / 768p / 1080p (le catalogue comptait 0,0325 partout, donc vendait le 1080p
    // sous son coût). Chaque image fournie (départ, fin) ajoute environ 0,02 $ de jetons de référence, couverts par la marge.
    price: { per: 's', byRes: { '480p': 0.0325, '768p': 0.052, '1080p': 0.104 } },
    verified: true,
    caps: {
      duration: { min: 2, max: 10 }, // durée libre ; plafond non documenté : borne prudente
      resolutions: ['480p', '768p', '1080p'],
      ratio: 'image', // suit l'image ; 16:9 en texte seul
      audio: 'always', // la piste sonore est toujours générée (ou fournie via target_audio_url)
      startFrame: 'optional', // sans image : routage texte → vidéo
      endFrame: true,
      audioRef: true, // target_audio_url
      elements: false,
      multiShot: false,
    },
  },
  {
    id: 'h3-max-turbo',
    input: 'both',
    endpoint: 'minimax/h3-max-turbo/image-to-video',
    name: 'MiniMax H3 Max Turbo',
    tagline: 'La version rapide et économique pour itérer',
    tags: ['Rapide', 'Économique', 'Texte seul possible'],
    price: { per: 's', byRes: { '480p': 0.01625, '768p': 0.026, '1080p': 0.052 } }, // fal, par résolution (comme H3 Max)
    verified: false, // prix lu ; capacités supposées identiques à H3 Max
    caps: {
      duration: { min: 2, max: 10 },
      resolutions: ['480p', '768p', '1080p'],
      ratio: 'image',
      audio: 'always',
      startFrame: 'optional',
      endFrame: true,
      audioRef: true,
      elements: false,
      multiShot: false,
    },
  },
  {
    id: 'ltx-2-3-pro',
    input: 'image',
    endpoint: 'fal-ai/ltx-2.3/image-to-video',
    name: 'LTX 2.3 Pro',
    tagline: 'Open source, 4K avec audio natif',
    tags: ['Open source', '4K', 'Audio natif', 'Image de fin', '48 i/s'],
    // Prix lu sur la page du modèle : 0,08 $/s en 1080p, 0,16 $/s en 1440p, 0,32 $/s en 2160p.
    // (Un tableau de la même page affiche 0,06 / 0,12 / 0,24 : on retient la valeur la plus haute.)
    price: { per: 's', byRes: { '1080p': 0.08, '1440p': 0.16, '2160p': 0.32 } },
    verified: true,
    caps: {
      duration: { values: [6, 8, 10] },
      resolutions: ['1080p', '1440p', '2160p'],
      ratios: ['auto', '16:9', '9:16'], // auto : suit l'image de départ
      fps: [24, 25, 48, 50],
      audio: 'toggle',
      startFrame: 'required',
      endFrame: true,
      audioRef: false, // l'audio en entrée passe par un autre endpoint (audio-to-video)
      elements: false,
      multiShot: false,
      cameraMotion: false,
    },
  },
  {
    id: 'ltx-2-5-fast',
    input: 'image',
    endpoint: 'lightricks/ltx-2.5/image-to-video/fast',
    name: 'LTX 2.5 Fast',
    tagline: 'Itérations rapides, jusqu’à 20 s',
    tags: ['Open source', 'Rapide', 'Jusqu’à 20 s', 'Mouvement de caméra'],
    price: { per: 's', byRes: { '720p': 0.09, '1080p': 0.13, '1440p': 0.19, '2160p': 0.3 } },
    verified: true,
    caps: {
      // 720p et 1080p : jusqu'à 20 s à 24/25 i/s, 10 s à 48/50 i/s ; 1440p et 2160p : 10 s maximum.
      duration: { values: [6, 8, 10, 12, 14, 16, 18, 20], limit: (res, fps) => (['720p', '1080p'].includes(res) && fps <= 25 ? 20 : 10) },
      resolutions: ['720p', '1080p', '1440p', '2160p'],
      ratios: ['auto', '16:9', '9:16'],
      fps: [24, 25, 48, 50],
      audio: 'toggle',
      startFrame: 'required',
      endFrame: true,
      audioRef: false,
      elements: false,
      multiShot: false,
      cameraMotion: true,
    },
  },
  {
    id: 'ltx-2-5-pro',
    input: 'image',
    endpoint: 'lightricks/ltx-2.5/image-to-video/pro',
    name: 'LTX 2.5 Pro',
    tagline: 'La qualité LTX 2.5, en 720p ou 1080p',
    tags: ['Open source', 'Audio natif', 'Image de fin', 'Mouvement de caméra'],
    // Page du modèle : 0,12 $/s en 720p, 0,17 $/s en 1080p. Schéma lu : duration 6, 8 ou 10 s, fps 24, 25 ou 50 (pas 48).
    price: { per: 's', byRes: { '720p': 0.12, '1080p': 0.17 } },
    verified: true,
    caps: {
      duration: { values: [6, 8, 10] },
      resolutions: ['720p', '1080p'],
      ratios: ['auto', '16:9', '9:16'],
      fps: [24, 25, 50],
      audio: 'toggle',
      startFrame: 'required',
      endFrame: true,
      audioRef: false,
      elements: false,
      multiShot: false,
      cameraMotion: true,
    },
  },
  {
    id: 'ltx-2-3-pro-t2v',
    input: 'text',
    endpoint: 'fal-ai/ltx-2.3/text-to-video',
    name: 'LTX 2.3 Pro · texte',
    tags: ['Open source', '4K', 'Audio natif', '48 i/s'],
    price: { per: 's', byRes: { '1080p': 0.08, '1440p': 0.16, '2160p': 0.32 } }, // même écart de prix que l'image → vidéo : voir la note ci-dessus
    verified: true,
    caps: {
      duration: { values: [6, 8, 10] },
      resolutions: ['1080p', '1440p', '2160p'],
      ratios: ['16:9', '9:16'], // pas d'image : le format est choisi
      fps: [24, 25, 48, 50],
      audio: 'toggle',
      startFrame: 'none', // texte seul
      endFrame: false,
      audioRef: false,
      elements: false,
      multiShot: false,
      cameraMotion: false,
    },
  },
  {
    id: 'ltx-2-3-fast-t2v',
    input: 'text',
    endpoint: 'fal-ai/ltx-2.3/text-to-video/fast',
    name: 'LTX 2.3 Fast · texte',
    tags: ['Open source', 'Rapide', 'Jusqu’à 20 s', 'Audio natif'],
    price: { per: 's', byRes: { '1080p': 0.06, '1440p': 0.12, '2160p': 0.24 } },
    verified: true,
    caps: {
      // Au-delà de 10 s (12 à 20 s) : uniquement à 25 i/s et en 1080p.
      duration: { values: [6, 8, 10, 12, 14, 16, 18, 20], limit: (res, fps) => (res === '1080p' && fps === 25 ? 20 : 10) },
      resolutions: ['1080p', '1440p', '2160p'],
      ratios: ['16:9', '9:16'],
      fps: [24, 25, 48, 50],
      audio: 'toggle',
      startFrame: 'none',
      endFrame: false,
      audioRef: false,
      elements: false,
      multiShot: false,
      cameraMotion: false,
    },
  },
  {
    id: 'ltx-2-5-pro-t2v',
    input: 'text',
    endpoint: 'lightricks/ltx-2.5/text-to-video/pro',
    name: 'LTX 2.5 Pro · texte',
    tags: ['Open source', 'Audio natif', 'Mouvement de caméra'],
    price: { per: 's', byRes: { '720p': 0.12, '1080p': 0.17 } }, // page du modèle : 0,12 $/s en 720p, 0,17 $/s en 1080p
    verified: true,
    caps: {
      duration: { values: [6, 8, 10] },
      resolutions: ['720p', '1080p'],
      ratios: ['16:9', '9:16'],
      fps: [24, 25, 50],
      audio: 'toggle',
      startFrame: 'none',
      endFrame: false,
      audioRef: false,
      elements: false,
      multiShot: false,
      cameraMotion: true,
    },
  },
  {
    id: 'ltx-2-5-fast-t2v',
    input: 'text',
    endpoint: 'lightricks/ltx-2.5/text-to-video/fast',
    name: 'LTX 2.5 Fast · texte',
    tags: ['Open source', 'Rapide', 'Jusqu’à 20 s', 'Mouvement de caméra'],
    price: { per: 's', byRes: { '720p': 0.09, '1080p': 0.13, '1440p': 0.19, '2160p': 0.3 } }, // même grille que l'image → vidéo Fast
    verified: true,
    caps: {
      // Comme l'image → vidéo Fast : 20 s en 720p et 1080p à 24/25 i/s, sinon 10 s.
      duration: { values: [6, 8, 10, 12, 14, 16, 18, 20], limit: (res, fps) => (['720p', '1080p'].includes(res) && fps <= 25 ? 20 : 10) },
      resolutions: ['720p', '1080p', '1440p', '2160p'],
      ratios: ['16:9', '9:16'],
      fps: [24, 25, 48, 50],
      audio: 'toggle',
      startFrame: 'none',
      endFrame: false,
      audioRef: false,
      elements: false,
      multiShot: false,
      cameraMotion: true,
    },
  },
  {
    id: 'ltx-2-3-a2v',
    input: 'audio',
    endpoint: 'fal-ai/ltx-2.3/audio-to-video',
    name: 'LTX 2.3 · Audio → vidéo',
    tags: ['Open source', 'Synchronisé sur l’audio', 'Image de départ facultative'],
    price: { usd: 0.1, per: 's' }, // par seconde de vidéo générée (= durée de l'audio)
    verified: true,
    caps: {
      duration: { fromAudio: { min: 2, max: 10 } }, // la durée est celle de l'audio ; 10 s max pour l'endpoint Pro
      resolutions: null, // pas de paramètre de résolution
      ratios: ['auto', '16:9', '9:16'], // auto : suit l'image, sinon 16:9
      audio: 'provided', // la piste est celle de l'utilisateur
      startFrame: 'optional', // sans image, le prompt devient obligatoire
      endFrame: false,
      audioRef: 'required', // audio_url
      elements: false,
      multiShot: false,
      cameraMotion: false,
    },
  },
  {
    id: 'ltx-2-5-a2v',
    input: 'audio',
    endpoint: 'lightricks/ltx-2.5/audio-to-video/pro',
    name: 'LTX 2.5 Pro · Audio → vidéo',
    tags: ['Open source', 'Synchronisé sur l’audio', 'Image de départ facultative'],
    price: { usd: 0.17, per: 's' }, // par seconde d'audio en entrée (rendu 1080p)
    verified: true,
    caps: {
      duration: { fromAudio: { min: 2, max: 10 } }, // Pro : 10 s d'audio maximum
      resolutions: null,
      ratios: ['auto', '16:9', '9:16'],
      audio: 'provided',
      startFrame: 'optional',
      endFrame: false,
      audioRef: 'required',
      elements: false,
      multiShot: false,
      cameraMotion: false,
    },
  },
  {
    id: 'ltx-2-5-fast-a2v',
    input: 'audio',
    endpoint: 'lightricks/ltx-2.5/audio-to-video/fast',
    name: 'LTX 2.5 Fast · Audio → vidéo',
    tags: ['Open source', 'Rapide', 'Jusqu’à 20 s', 'Synchronisé sur l’audio'],
    price: { usd: 0.13, per: 's' }, // par seconde d'audio en entrée (rendu 1080p)
    verified: true,
    caps: {
      duration: { fromAudio: { min: 2, max: 20 } }, // Fast : de 2 à 20 s d'audio
      resolutions: null,
      ratios: ['auto', '16:9', '9:16'],
      audio: 'provided',
      startFrame: 'optional',
      endFrame: false,
      audioRef: 'required',
      elements: false,
      multiShot: false,
      cameraMotion: false,
    },
  },
]

/**
 * Prolonger une vidéo (Modifier → Étendre la vidéo) : entrée = un clip, sortie = la suite (ou le début).
 * Pas de résolution, de format, de fréquence ni de son : tout est hérité du clip d'origine.
 */
export const EXTEND_MODEL = {
  id: 'ltx-2-3-extend',
  endpoint: 'fal-ai/ltx-2.3/extend-video',
  name: 'LTX 2.3 · Prolonger',
  tags: ['Open source', 'Début ou fin du clip'],
  price: { usd: 0.1, per: 's' }, // par seconde de vidéo générée
  verified: true,
  caps: {
    duration: { min: 2, max: 20 },
    directions: [{ id: 'end', title: 'Suite', desc: 'Prolonge le clip après sa dernière image.' }, { id: 'start', title: 'Avant', desc: 'Ajoute une scène avant le début du clip.' }],
    context: [0, 2, 5, 10, 20], // secondes du clip utilisées comme contexte ; 0 = automatique (maximum possible)
    videoRequired: true,
  },
}

const RATIOS_IMG = ['Auto', '1:1', '16:9', '9:16', '4:3', '3:4', '21:9']
const RATIOS_SOUL = ['9:16', '16:9', '4:3', '3:4', '1:1', '2:3', '3:2'] // aspect_ratio des modèles Soul de Higgsfield ; pas de « auto »

export const IMAGE_MODELS = [
  {
    id: 'nano-banana-pro',
    endpoint: 'fal-ai/nano-banana-pro',
    name: 'Nano Banana Pro',
    tagline: 'Réalisme, texte lisible dans l’image, jusqu’en 4K',
    badge: 'TOP',
    tags: ['Texte lisible', '4K', 'Références'],
    price: { usd: 0.15, per: 'image' },
    verified: false,
    caps: { ratios: RATIOS_IMG, resolutions: ['1K', '2K', '4K'], resUnits: { '1K': 1, '2K': 1, '4K': 2 }, maxImages: 4 },
  },
  {
    id: 'nano-banana-2',
    endpoint: 'fal-ai/nano-banana-2',
    name: 'Nano Banana 2',
    tagline: 'Rapide et abordable pour explorer des idées',
    tags: ['Rapide', 'Économique'],
    price: { usd: 0.08, per: 'image' },
    verified: false,
    // 2K facturé ×1,5 par fal (0,12 $ l'image), comme dans editModels.js : à 1, chaque image 2K était vendue à perte.
    caps: { ratios: RATIOS_IMG, resolutions: ['1K', '2K'], resUnits: { '1K': 1, '2K': 1.5 }, maxImages: 4 },
  },
  {
    id: 'flux-3',
    endpoint: 'blackforestlabs/flux-3/text-to-image', // schéma lu : une image par appel, pas de num_images
    name: 'Flux 3',
    tagline: 'Facturé au mégapixel : très bon marché en petit format',
    tags: ['Ultra économique', 'Facturation au mégapixel'],
    price: { usd: 0.048, per: 'Mpx' }, // fal : 0,048 $/mégapixel (le catalogue disait 0,024 : on vendait au prix coûtant)
    verified: false,
    caps: { ratios: RATIOS_IMG, resolutions: ['1K', '2K'], resUnits: { '1K': 1, '2K': 4 }, maxImages: 1 },
  },
  {
    id: 'soul-2',
    provider: 'higgsfield', // API Higgsfield (apps/api/src/higgsfield.js) ; `endpoint` est son chemin
    endpoint: 'higgsfield-ai/soul/v2/standard',
    name: 'Soul 2',
    tagline: 'Portraits, mode et éditorial au rendu photo, très bon marché',
    tags: ['Portraits', 'Mode', 'Économique'],
    price: { usd: 0.004, per: 'image' }, // estimation de l'API Higgsfield : 0,004 $ en 720p, 0,006 $ en 1080p
    verified: false,
    caps: { ratios: RATIOS_SOUL, resolutions: ['720p', '1080p'], resUnits: { '720p': 1, '1080p': 1.5 }, maxImages: 1 },
  },
  {
    id: 'soul-cinema',
    provider: 'higgsfield',
    endpoint: 'higgsfield-ai/soul/cinema', // absent de GET /models, mais documenté et reconnu par POST /estimate ; accès de la clé à confirmer
    name: 'Soul Cinema',
    tagline: 'Images au rendu de film, lumière et grain de cinéma, très bon marché',
    tags: ['Rendu cinéma', 'Style fixe', 'Économique'],
    // Estimation de l'API Higgsfield, quel que soit le format : 0,004 $ en 720p (0,050 crédit), 0,006 $ en 1080p (0,088 crédit). Le prix
    // suit les montants en dollars de l'estimation (arrondis au-dessus des crédits à 0,0625 $), d'où 1,5 pour le 1080p.
    // À 0,1 cauri en 720p (0,2 en 1080p), la marge est d'environ 1,4 × et non 2 ×, comme pour Soul 2 : arrondi au dixième de cauri.
    price: { usd: 0.004, per: 'image' },
    verified: false, // schéma et prix lus (documentation, POST /estimate), aucun appel réel
    caps: { ratios: RATIOS_SOUL, resolutions: ['720p', '1080p'], resUnits: { '720p': 1, '1080p': 1.5 }, maxImages: 1 }, // pas de style_id : style fixe
  },
  {
    id: 'soul-standard',
    provider: 'higgsfield',
    endpoint: 'higgsfield-ai/soul/standard',
    name: 'Soul Standard',
    tagline: 'Le premier Soul : portraits et mode au rendu photo, bien plus cher que Soul 2',
    tags: ['Portraits', 'Mode', 'Rendu photo'],
    price: { usd: 0.094, per: 'image' }, // estimation de l'API Higgsfield : 0,094 $ en 720p, 0,188 $ en 1080p, quel que soit le format
    verified: false,
    // Le style par défaut de Higgsfield s'applique (style_id non envoyé) ; image_reference_url (aide à la réécriture du prompt) non proposé.
    // D'après la documentation, un prompt court au style général peut être enrichi automatiquement même avec enhance_prompt à faux
    // (non envoyé) : l'image peut s'écarter du texte tapé ; l'estimation ne montre aucun effet sur le prix.
    caps: { ratios: RATIOS_SOUL, resolutions: ['720p', '1080p'], resUnits: { '720p': 1, '1080p': 2 }, maxImages: 1 },
  },
  {
    id: 'krea-3',
    endpoint: 'krea/v3/text-to-image', // une image par appel ; taille exacte envoyée (voir editModels.js, `dims`)
    name: 'Krea 3',
    tagline: 'Rendu photo naturel, facturé à la surface',
    tags: ['Photoréaliste', 'Facturation au mégapixel'],
    price: { usd: 0.025, per: 'Mpx' }, // fal : 0,025 $ le mégapixel produit (prix provisoire)
    verified: false,
    // Pas de format « Auto » : Krea le choisirait, et le prix (à la surface) ne serait plus connu d'avance.
    caps: { ratios: RATIOS_IMG.filter((r) => r !== 'Auto'), resolutions: ['1K', '2K'], resUnits: { '1K': 1.05, '2K': 2.1 }, maxImages: 1 },
  },
]

export const AUDIO_MODELS = [
  {
    id: 'eleven-v3',
    endpoint: 'fal-ai/elevenlabs/tts/eleven-v3',
    name: 'ElevenLabs v3',
    tagline: 'Le plus expressif, pour les voix de personnage et les récits',
    badge: 'TOP',
    tags: ['Expressif', 'Multilingue', 'Mot à mot'],
    price: { usd: 0.1, per: '1 000 caractères' },
    verified: true,
    // Paramètres réellement exposés : voice, stability (0–1), language_code, apply_text_normalization, timestamps.
    // Pas de vitesse, de hauteur ni de volume.
    caps: { params: ['stability', 'language', 'normalization', 'timestamps'] },
  },
  {
    id: 'eleven-multilingual-v2',
    endpoint: 'fal-ai/elevenlabs/tts/multilingual-v2',
    name: 'ElevenLabs Multilingual v2',
    tagline: 'Stable et naturel dans de nombreuses langues',
    tags: ['Multilingue', 'Stable'],
    price: { usd: 0.1, per: '1 000 caractères' },
    verified: false,
    caps: { params: ['stability', 'language', 'normalization', 'timestamps'] },
  },
  {
    id: 'eleven-turbo-v2-5',
    endpoint: 'fal-ai/elevenlabs/tts/turbo-v2.5',
    name: 'ElevenLabs Turbo v2.5',
    tagline: 'Faible latence, deux fois moins cher',
    tags: ['Rapide', 'Économique'],
    price: { usd: 0.05, per: '1 000 caractères' },
    verified: false,
    caps: { params: ['stability', 'language', 'normalization', 'timestamps'] },
  },
]

export const findModel = (list, id) => list.find((m) => m.id === id) ?? list[0]

const DURATION_PICKS = [2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 35, 40, 45] // 35 à 45 s : Happy Wan

/** Durées proposées : une liste fixe (éventuellement limitée selon résolution et fréquence) ou une plage. */
export const durationOptions = (caps, res, fps) => {
  const d = caps.duration
  if (d.fromAudio) return [] // durée imposée par le fichier audio
  if (d.values) return d.values.filter((v) => v <= (d.limit ? d.limit(res, fps) : Infinity))
  return DURATION_PICKS.filter((v) => v >= d.min && v <= d.max)
}

/**
 * Prix par seconde en USD : fixe, ou selon la résolution ; sans le son (`sound: false`) quand le fournisseur le facture moins cher,
 * et avec une vidéo en entrée (`video: true`) quand il a un tarif à part. Sans précision, le son compte : c'est le tarif le plus haut.
 */
export const usdPerSecond = (model, res, { sound = true, video = false } = {}) => {
  const p = model.price
  const table = (video && p.videoByRes) || (!sound && p.silentByRes) || p.byRes
  if (table) return table[res] ?? Math.min(...Object.values(table))
  return !sound && p.silentUsd != null ? p.silentUsd : p.usd
}
/**
 * Coût d'une vidéo en jetons. `inputSecs` : durée totale des vidéos fournies en entrée. Runware applique alors son tarif « vidéo en
 * entrée » (`price.videoByRes`) à la seule durée produite ; fal (`price.videoInput`) facture aussi la durée des vidéos fournies, à
 * un tarif multiplié par `videoInput`.
 */
export const videoCost = (model, seconds, res, { inputSecs = 0, sound = true } = {}) => {
  const p = model.price
  const video = inputSecs > 0
  if (video && p.videoInput) return toJetons(usdPerSecond(model, res, { sound }) * p.videoInput * (seconds + inputSecs))
  return toJetons(usdPerSecond(model, res, { sound, video }) * seconds)
}

/**
 * Secondes facturées d'une vidéo dont la durée est celle de l'audio (`range` : caps.duration.fromAudio) : la durée mesurée, arrondie
 * à la seconde au-dessus (comme les outils facturés à la seconde), dans les limites du modèle.
 */
export const audioBilledSecs = (range, secs) => Math.min(Math.max(Math.ceil(secs - 0.05), range.min), range.max)
/**
 * Secondes facturées d'une vidéo modifiée (`range` : caps.duration) : la sortie dure autant que la source, arrondie à la seconde
 * au-dessus dans les limites du modèle. Même règle à l'écran et au serveur : le prix affiché est le prix débité. Une vidéo générée de
 * « 5 s » en dure souvent 5,1 (dernière image, fin du son) : jusqu'à un quart de seconde n'en ajoute pas une. Durée inconnue : le maximum.
 */
export const editBilledSecs = (range, secs) => (secs > 0 ? Math.min(Math.max(Math.ceil(Math.round(secs * 10) / 10 - 0.25), range.min), range.max) : range.max)
/** Vidéo trop longue pour être modifiée : une demi-seconde de tolérance, comme les autres fichiers mesurés. */
export const editTooLong = (range, secs) => secs > range.max + 0.5

// Mouvements de caméra (camera_motion) : « auto » n'envoie rien.
export const CAMERA_MOTIONS = [
  { id: 'none', title: 'Caméra : auto' }, { id: 'dolly_in', title: 'Travelling avant' }, { id: 'dolly_out', title: 'Travelling arrière' },
  { id: 'dolly_left', title: 'Travelling à gauche' }, { id: 'dolly_right', title: 'Travelling à droite' },
  { id: 'jib_up', title: 'Grue vers le haut' }, { id: 'jib_down', title: 'Grue vers le bas' },
  { id: 'static', title: 'Plan fixe' }, { id: 'focus_shift', title: 'Changement de point' },
]
export const imageCost = (model, res, count) => Math.round(toJetons(model.price.usd * (model.caps.resUnits[res] ?? 1)) * count * 10) / 10
/**
 * Images de référence créées par l'IA (« Créer les références avec l’IA ») : Nano Banana 2 en 1K, une image par référence, au plus
 * MAX_REFS par proposition. Le prix vient du catalogue (2,9 cauris aujourd'hui) : il suit celui du modèle.
 */
export const REF_MODEL = 'nano-banana-2'
export const REF_RES = '1K'
export const MAX_REFS = 6
export const REF_COST = imageCost(findModel(IMAGE_MODELS, REF_MODEL), REF_RES, 1)
export { REFS_CHARS, REF_IMAGE_RULES } from './text.js' // aussi dans `@studio/catalog/text` : tout le lot vient d'un seul import
/** Essayage virtuel : une photo de personne et une photo de vêtement donnent la personne habillée (fal-ai/fashn/tryon/v1.6, 0,075 $ la génération). */
export const TRYON_MODEL = { id: 'fashn-tryon-v1-6', endpoint: 'fal-ai/fashn/tryon/v1.6', name: 'FASHN Essayage', price: { usd: 0.075, per: 'image' }, verified: true }
export const tryonCost = () => toJetons(TRYON_MODEL.price.usd)
export const voiceCost = (model, chars) => toJetons(model.price.usd * Math.max(1, Math.ceil(chars / 1000)))

/** Tarif le plus bas d'un modèle en USD (selon la résolution et le son), et s'il en a plusieurs (« dès … »). */
export const lowestRate = (model) => {
  const p = model.price
  const rates = [...Object.values(p.byRes ?? {}), ...Object.values(p.silentByRes ?? {}), p.usd, p.silentUsd].filter((v) => typeof v === 'number')
  return { usd: Math.min(...rates), from: rates.length > 1 }
}

/** Prix affiché dans le sélecteur : « ≈ 2,5 jetons / s », « ≈ 5,4 jetons / image »… */
export const priceLabel = (model) => {
  const unit = { s: 's', image: 'image', Mpx: 'Mpx', '1 000 caractères': '1 000 car.' }[model.price.per]
  const low = lowestRate(model)
  const n = toJetons(low.usd)
  return `${low.from ? 'dès ' : ''}≈ ${n.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} cauri${n >= 2 ? 's' : ''} / ${unit}`
}
