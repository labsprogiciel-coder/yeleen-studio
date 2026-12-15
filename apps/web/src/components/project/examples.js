/**
 * Données d'exemple du kit projet (components/project/), reprises des maquettes du panneau de création : podcast « Le Grin »,
 * série courte « Feu Ami », faceless « Empires d’Afrique », conte animé « Contes de la savane », pub « Bissap Mariam » en trois versions A/B/C, clip « Soleil de minuit » en sept scènes. JS pur, sans asset ni React :
 * à réutiliser pour brancher les écrans, écrire des tests ou un aperçu. Les couleurs ici sont du contenu (pastilles de style,
 * couleurs des personnages, décors du lecteur), pas de l'interface : elles restent fixes dans les deux thèmes.
 * Les prix ne sont pas fixés ici (`price: null`) : ils viennent du catalogue au branchement.
 * Les modèles sont donnés par identifiant ; le logo s'obtient avec `logoFor(id)` (lib/modelLogos.js).
 */

/** Étapes : quatre clés communes à tous les outils, libellés propres à chacun. */
export const STEP_KEYS = ['concept', 'cast', 'units', 'edit']
const steps = (labels) => STEP_KEYS.map((key, i) => ({ key, label: labels[i] }))

/** Musiques de fond communes (podcast exclu) ; « Sans musique » sur fond neutre. */
const MUSIC = [
  { id: 'afrobeat', name: 'Afrobeat', desc: 'Entraînant, tendance', swatch: 'linear-gradient(135deg, #ff5a1f, #ffd84d)' },
  { id: 'mbalax', name: 'Mbalax', desc: 'Sabar et énergie de Dakar', swatch: 'linear-gradient(135deg, #1d7a4f, #ffd84d)' },
  { id: 'coupe-decale', name: 'Coupé-décalé', desc: 'Festif, pour les promos', swatch: 'linear-gradient(135deg, #2b3bff, #ff5a1f)' },
  { id: 'none', name: 'Sans musique', desc: 'La voix off seule', swatch: '#e3e7ef' },
]

/* ------------------------------------------------------------------------------------------------------------------ */
/* Podcast YouTube « Le Grin »                                                                                         */
/* ------------------------------------------------------------------------------------------------------------------ */

export const PODCAST = {
  id: 'podcast',
  title: 'Podcast YouTube',
  crumb: 'Podcast', // le format dans le fil d'Ariane de la barre du haut (« Projet personnel / Le Grin · Podcast »)
  icon: { brand: 'youtube' },
  project: 'Le Grin',
  steps: steps(['Émission', 'Animateurs', 'Épisodes', 'Montage']),
  stepsLabel: 'Étapes du podcast',
  unit: { noun: 'épisode', feminine: false, plural: 'Épisodes', todo: 'À écrire' },
  concept: {
    text: 'Deux amis, un thé, et les questions d’argent qu’on n’ose pas poser : Mobile Money, tontines, business, salaires.',
    format: ['12 épisodes', '≈ 5 min', '16:9'],
    outlineTitle: 'Déroulé de chaque épisode',
    outline: [
      { title: 'Le thé', meta: '0:40' },
      { title: 'Le sujet', meta: '≈ 3 min' },
      { title: 'La question des auditeurs', meta: '1 min' },
      { title: 'Le mot de la fin', meta: '30 s' },
    ],
    aiLabel: 'Écrire les 12 épisodes avec l’IA',
  },
  cast: [
    { id: 'aminata', name: 'Aminata', initials: 'A', role: 'Intervieweuse', voice: 'posée, rire facile', color: '#ff5a1f', ink: '#3a1456' },
    { id: 'koffi', name: 'Koffi', initials: 'K', role: 'Co-animateur', voice: 'grave, débit rapide', color: '#2b3bff', ink: '#ffffff' },
  ],
  castMeta: '2 animateurs',
  castAdd: 'Invité',
  castAiLabel: 'Créer les animateurs avec l’IA',
  voiceModel: 'eleven',
  studios: [
    { id: 'salon', name: 'Salon', desc: 'Table basse, deux micros, thé à la menthe', swatch: 'linear-gradient(135deg, #5b2a85, #ff5a1f)', stage: 'radial-gradient(circle at 50% 35%, #5b2a85 0%, #2a1240 55%, #160d20 100%)' },
    { id: 'radio', name: 'Studio radio', desc: 'Micros sur bras, néons bleus, insonorisation', swatch: 'linear-gradient(135deg, #2b3bff, #1f0a30)', stage: 'radial-gradient(circle at 50% 35%, #2b3bff 0%, #1a1f6b 55%, #0d0f2a 100%)' },
    { id: 'maquis', name: 'Maquis le soir', desc: 'Terrasse, guirlandes, chaises en plastique', swatch: 'linear-gradient(135deg, #ffb347, #8a2b0c)', stage: 'radial-gradient(circle at 50% 35%, #c9620f 0%, #5a1f08 55%, #1f0a04 100%)' },
    { id: 'bureau', name: 'Bureau moderne', desc: 'Bois clair, plantes, grande fenêtre', swatch: 'linear-gradient(135deg, #e3e7ef, #6b8a6b)', stage: 'radial-gradient(circle at 50% 35%, #7f9c7f 0%, #3f5a45 55%, #1c2a20 100%)' },
    { id: 'tv', name: 'Plateau TV', desc: 'Fond LED, bureau en arc, deux caméras', swatch: 'linear-gradient(135deg, #1f0a30, #ff5a1f 140%)', stage: 'radial-gradient(circle at 50% 35%, #3a1456 0%, #1f0a30 60%, #0b0410 100%)' },
  ],
  studioPrefix: '@Studio · ',
  studioCustom: 'Décrire mon propre plateau',
  units: [
    { id: 'ep1', title: 'Mobile Money : qui gagne vraiment ?', idea: 'Le calcul des frais, opérateur par opérateur.', status: 'ready', duration: 312 },
    { id: 'ep2', title: 'Lancer son business avec 50 000 FCFA', idea: 'Trois idées testées, une seule rentable.', status: 'todo' },
    { id: 'ep3', title: 'La tontine à l’ère du téléphone', idea: 'Ce qui change quand le groupe est sur WhatsApp.', status: 'todo' },
    { id: 'ep4', title: 'Travailler pour l’étranger depuis chez soi', idea: 'Être payé en euros, vivre en FCFA.', status: 'todo' },
    { id: 'ep5', title: 'L’IA va-t-elle prendre nos jobs ?', idea: 'Aminata y croit, Koffi pas du tout.', status: 'todo' },
    { id: 'ep6', title: 'Dakar, Ouaga, Abidjan : où entreprendre ?', idea: 'Le match des trois villes.', status: 'todo' },
  ],
  unitsTotal: 12,
  unitsFootnote: 'Épisodes 7 à 12 : à écrire dans l’onglet Émission',
  prompts: {
    ep1: 'Podcast vidéo, plateau @Studio, lumière chaude. @Aminata et @Koffi, face à face autour d’un thé. Le thé : ils se chambrent sur le prix du sucre. Le sujet : qui gagne vraiment quand tu envoies 10 000 FCFA par Mobile Money ? @Koffi défend les opérateurs, @Aminata fait le calcul des frais à voix haute. La question des auditeurs : « Faut-il garder son épargne sur son téléphone ? » Le mot de la fin : un conseil chacun. Ton complice, rires, français d’Abidjan.',
  },
  models: [
    { id: 'happy-wan', name: 'Happy Wan', detail: 'vidéo' },
    { id: 'eleven', name: 'ElevenLabs', detail: '2 voix' },
  ],
  specs: ['720p', '≈ 5 min', '16:9'],
  subtitles: { options: [{ id: 'outline', label: 'Blanc contour' }, { id: 'bold', label: 'Jaune gras' }, { id: 'none', label: 'Aucun' }], value: 'none' },
  finishTitle: 'Habillage',
  finishes: [
    { id: 'intro', label: 'Générique « Le Grin » (5 s)', checked: true },
    { id: 'names', label: 'Noms des animateurs à l’écran', checked: true },
    { id: 'chapters', label: 'Chapitres YouTube', checked: true },
    { id: 'logo', label: 'Retirer le Filigrane', pro: true },
  ],
  exports: [
    { id: 'youtube', label: 'YouTube', meta: '1920 × 1080' },
    { id: 'shorts', label: '3 extraits Shorts', meta: '9:16' },
    { id: 'mp3', label: 'Audio seul', meta: 'MP3' },
  ],
  chapters: [{ t: 0, label: 'Le thé' }, { t: 40, label: 'Le sujet' }, { t: 220, label: 'La question des auditeurs' }, { t: 282, label: 'Le mot de la fin' }],
  // `wave` : hauteurs de 0 à 1 de l'onde entre les deux animateurs (composition du lecteur).
  player: { aspect: '16:9', noun: 'l’épisode', meta: '5 min 12 · prêt · 2 voix', wave: [0.26, 0.49, 0.74, 0.4, 0.91, 0.57, 0.31, 0.8, 1, 0.51, 0.69, 0.37, 0.6, 0.29] },
  cta: { concept: 'Écrire la saison', cast: 'Créer les 2 animateurs', unitsReady: 'Régénérer l’épisode {n}', unitsTodo: 'Écrire et générer l’épisode {n}', edit: 'Monter l’épisode 1' },
  price: null,
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Série courte « Feu Ami » : short drama vertical 9:16 (ou série en épisodes 16:9)                                    */
/* ------------------------------------------------------------------------------------------------------------------ */

// Exports d'une série selon le cadre : le premier gratuit, les suivants PRO (ExportList).
const TALL_EXPORTS = [
  { id: 'tiktok', label: 'TikTok', meta: '1080 × 1920' },
  { id: 'reels', label: 'Instagram Reels', meta: '1080 × 1920' },
  { id: 'shorts', label: 'YouTube Shorts', meta: '1080 × 1920' },
]
const WIDE_EXPORTS = [
  { id: 'youtube', label: 'YouTube', meta: '1920 × 1080' },
  { id: 'facebook', label: 'Facebook', meta: '1920 × 1080' },
  { id: 'mp4', label: 'Fichier MP4', meta: '1920 × 1080' },
]

export const DRAMA = {
  id: 'drama',
  title: 'Série et short drama',
  icon: null, // en-tête sans icône, teinté (`tone`)
  tone: 'accent',
  project: 'Feu Ami',
  steps: steps(['Bible', 'Casting', 'Épisodes', 'Montage']),
  stepsLabel: 'Étapes de la série',
  unit: { noun: 'épisode', feminine: false, plural: 'Épisodes', todo: 'À écrire' },
  // Les deux cadres, dans l'ordre de la bascule « Format » en haut du panneau, et ce qui en dépend. Par défaut : le short drama (9:16).
  // `genre` et `lead` : début du prompt d'un épisode ; `subtitles` : sous-titres incrustés par défaut ; `castNote` : note sous le casting (16:9 seulement).
  formats: [
    {
      id: '16:9', label: 'Épisodes · 16:9', name: 'Épisodes 16:9', genre: 'Série', lead: 'cinéma 16:9', res: '1920 × 1080', subtitles: 'none',
      castNote: 'Chaque personnage garde le même visage et la même tenue dans tous les épisodes.', exports: WIDE_EXPORTS,
    },
    {
      id: '9:16', label: 'Short drama · 9:16', name: 'Short drama', genre: 'Short drama', lead: 'vertical 9:16, gros plans', res: '1080 × 1920', subtitles: 'outline',
      exports: TALL_EXPORTS,
    },
  ],
  concept: {
    title: 'Pitch',
    text: 'Le capitaine Karim comprend que sa mission est un piège : quelqu’un, tout en haut, veut que son unité ne revienne jamais.',
    format: ['30 épisodes', '≈ 60 s chacun', '9:16'],
    aiLabel: 'Écrire les 30 épisodes avec l’IA',
    // Arc de la saison (présent dans les données de la maquette, pas affiché).
    arc: [
      { title: 'Le piège', meta: 'Épisodes 1 à 10' },
      { title: 'La traque', meta: 'Épisodes 11 à 20' },
      { title: 'La riposte', meta: 'Épisodes 21 à 30' },
    ],
  },
  // Personnages : `role` est la ligne courte de la fiche, `full` le nom complet (title, fiche détaillée).
  cast: [
    { id: 'karim', name: 'Karim', full: 'Capitaine Karim Sidibé', role: 'Le chef' },
    { id: 'mama', name: 'Mama', full: 'Sgt-chef « Mama »', role: 'L’infirmière de combat' },
    { id: 'awa', name: 'Awa', full: 'Sergent Awa Keïta', role: 'La tireuse d’élite' },
    { id: 'petit', name: 'Petit', full: 'Caporal « Petit »', role: 'Le plus jeune' },
    { id: 'fofana', name: 'Fofana', full: 'Sergent Fofana', role: 'L’opérateur radio' },
    { id: 'diop', name: 'Diop', full: 'Soldat Ismaël Diop', role: 'La recrue' },
    { id: 'doumbia', name: 'Doumbia', full: 'Colonel Doumbia', role: 'Celui qui donne l’ordre' },
    { id: 'president', name: 'Président', full: 'Le Président', role: 'Jamais vu en entier' },
  ],
  // Couleurs des tuiles de personnages, dans l'ordre (initiales sur couleur, pas d'image) : deux voisins n'ont jamais la même.
  castColors: [
    { color: '#ff5a1f', ink: '#3a1456' }, { color: '#2b3bff', ink: '#ffffff' }, { color: '#1d7a4f', ink: '#ffffff' }, { color: '#ffd84d', ink: '#3a1456' },
    { color: '#5b2a85', ink: '#ffffff' }, { color: '#0e7c86', ink: '#ffffff' }, { color: '#8a1030', ink: '#ffffff' }, { color: '#b0540c', ink: '#ffffff' },
  ],
  castMeta: '8',
  castAdd: 'Personnage',
  castAiLabel: 'Créer le casting avec l’IA',
  // Décors : dégradés à la place des photos (pas d'image inventée), texte blanc.
  sets: [
    { id: 'tente', name: 'Tente', desc: 'La tente de briefing, la nuit', swatch: 'linear-gradient(160deg, #6a4a26 0%, #2a1a0c 60%, #120a04 100%)' },
    { id: 'piste', name: 'Piste', desc: 'Le tarmac et l’hélicoptère, à l’aube', swatch: 'linear-gradient(160deg, #ffb347 0%, #8a4a6a 55%, #2a1d38 100%)' },
  ],
  setSwatches: [
    'linear-gradient(160deg, #6a4a26 0%, #2a1a0c 60%, #120a04 100%)', 'linear-gradient(160deg, #ffb347 0%, #8a4a6a 55%, #2a1d38 100%)',
    'linear-gradient(160deg, #2b8ab0 0%, #1a3f5a 55%, #0b1a26 100%)', 'linear-gradient(160deg, #7f9c7f 0%, #3f5a45 55%, #1c2a20 100%)',
    'linear-gradient(160deg, #c9a36a 0%, #5a3f22 55%, #1e140b 100%)', 'linear-gradient(160deg, #5b2a85 0%, #2a1240 55%, #160d20 100%)',
  ],
  setAdd: 'Décor',
  // L'épisode 1 dure 48 s dans la maquette (données de la version 16:9), alors que le format annonce ≈ 60 s : gardé tel quel.
  units: [
    { id: 'ep1', title: 'L’Ordre', idea: 'La nuit, le colonel Doumbia confie à Karim une mission de sauvetage d’otages. L’unité embarque à l’aube. Doumbia passe alors un appel : « Qu’aucun ne revienne. »', status: 'ready', duration: 48 },
    { id: 'ep2', title: 'Nyéla', idea: 'l’unité arrive au village. Il est vide, pas d’otages.', status: 'todo' },
    { id: 'ep3', title: 'Silence radio', idea: 'la radio de Fofana ne répond plus, l’unité est coupée du monde.', status: 'todo' },
    { id: 'ep4', title: 'Beaucoup plus haut', idea: 'Karim découvre d’où vient vraiment l’ordre.', status: 'todo' },
    { id: 'ep5', title: 'Le traître', idea: 'Diop est démasqué.', status: 'todo' },
    { id: 'ep6', title: 'Feu ami', idea: 'l’unité doit choisir son camp.', status: 'todo' },
  ],
  unitsTotal: 30,
  unitsFootnote: 'Épisodes 7 à 30 : à écrire dans la Bible',
  more: '+ 24 épisodes à écrire',
  prompts: {
    ep1: 'Thriller militaire, vertical 9:16, gros plans. La nuit, dans la @Tente, @Doumbia tape un cercle rouge sur la carte et confie la mission à @Karim : « Douze otages. Le village de Nyéla. » @Karim doute : l’ordre ne vient pas de l’état-major. Il briefe ensuite son unité, @Mama, @Awa, @Petit, @Fofana et @Diop. @Petit plaisante : « Et si c’est un piège ? » À l’aube, sur la @Piste, l’unité embarque ; @Diop cache vite son téléphone. @Doumbia regarde l’hélicoptère partir et appelle le @Président, dont on ne voit que la chevalière : « Qu’aucun ne revienne. » Noir.',
  },
  models: [{ id: 'happy-wan', name: 'Happy Wan', detail: 'références · son natif' }],
  specs: ['720p', '≈ 60 s', '9:16', 'Son ON'],
  subtitles: { options: [{ id: 'outline', label: 'Blanc contour' }, { id: 'bold', label: 'Jaune gras' }, { id: 'none', label: 'Aucun' }], value: 'outline' },
  finishTitle: 'Ouverture et fin',
  // « Rappel » : désactivé à l'épisode 1 (rien à rappeler) ; `hint` en donne la raison (infobulle, lue par les lecteurs d'écran).
  finishes: [
    { id: 'title', label: 'Titre « Feu Ami » en ouverture', checked: true },
    { id: 'recap', label: 'Rappel de l’épisode précédent', hint: 'Dès l’épisode 2', disabled: true, checked: false },
    { id: 'end', label: 'Carton « À suivre » à la fin', checked: true },
    { id: 'logo', label: 'Retirer le Filigrane', pro: true },
  ],
  exportsTitle: 'Exporter pour',
  exports: TALL_EXPORTS,
  // Décor du lecteur et des vignettes sans image (la nuit, couleurs du thriller).
  stage: 'radial-gradient(circle at 50% 30%, #5b2a85 0%, #2a1240 50%, #160d20 100%)',
  player: { aspect: '9:16', frame: 'phone', width: 338, noun: 'l’épisode', meta: '48 s · prêt · généré avec Happy Wan', subtitle: 'Il vient de plus haut, Capitaine.' },
  cta: { concept: 'Écrire la saison', cast: 'Créer les 8 fiches', unitsReady: 'Régénérer l’épisode {n}', unitsTodo: 'Écrire et générer l’épisode {n}', edit: 'Monter l’épisode 1' },
  price: null,
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Faceless « Empires d’Afrique » : une série de vidéos en voix off, sans visage à l'écran                             */
/* ------------------------------------------------------------------------------------------------------------------ */

// Pas de `models` ici : l'étape Vidéos montre le vrai modèle choisi. « Images + voix off » y est présenté comme la maquette, en
// deux lignes « Nano Banana · images » et « ElevenLabs · voix off » (`stillsRows`, lib/episodeRun.js, dans EpisodeStep.jsx) ;
// les autres moteurs, le modèle vidéo.
// `title` : nom accessible du panneau (« Vidéo faceless », comme la liste des formats) ; `panelTitle` : le titre affiché, court.
// `crumb` : le format dans le fil d'Ariane de la barre du haut (« Projet personnel / Empires d’Afrique · Faceless »).
export const FACELESS = {
  id: 'faceless',
  title: 'Vidéo faceless',
  panelTitle: 'Faceless',
  crumb: 'Faceless',
  icon: { brand: 'youtube' },
  project: 'Empires d’Afrique',
  steps: steps(['Chaîne', 'Style', 'Vidéos', 'Montage']),
  stepsLabel: 'Étapes de la chaîne',
  unit: { noun: 'vidéo', feminine: true, plural: 'Vidéos', todo: 'À écrire' },
  concept: {
    title: 'Concept',
    text: 'L’histoire des grands empires d’Afrique racontée comme un film : une voix off, des images d’époque, aucun visage à l’écran.',
    format: ['20 vidéos', '≈ 8 min', '16:9'],
    // Déroulé de chaque vidéo : 8 min en tout (chapitres 0:00, 0:30, 2:00, 7:00).
    outline: [
      { title: 'L’accroche', meta: '30 s' },
      { title: 'Le contexte', meta: '1 min 30' },
      { title: 'Le récit', meta: '≈ 5 min' },
      { title: 'La leçon et la suite', meta: '1 min' },
    ],
    aiLabel: 'Écrire les 20 vidéos avec l’IA',
  },
  // `voice` : la description, sans le mot « Voix » (VoiceList l'ajoute).
  narrator: { name: 'Ibrahim', voice: 'grave de conteur, accent d’Afrique de l’Ouest' },
  // Styles visuels : `swatch` pour la pastille, `stage` pour le décor du lecteur tant que la vidéo n'est pas générée.
  styles: [
    { id: 'peinture', name: 'Peinture historique', desc: 'Tableaux animés, lumière dorée', swatch: 'linear-gradient(135deg, #c98a2b, #3a1456)', stage: 'linear-gradient(160deg, #8a5a1f 0%, #4a2a10 45%, #160d20 100%)' },
    { id: 'gravure', name: 'Gravure ancienne', desc: 'Encre et papier jauni, traits fins', swatch: 'linear-gradient(135deg, #e8dcc0, #6b5a3a)', stage: 'linear-gradient(160deg, #6b5a3a 0%, #3a2f1f 50%, #15110a 100%)' },
    { id: 'cinema', name: 'Cinéma réaliste', desc: 'Images de film, désert et foules', swatch: 'linear-gradient(135deg, #ff9a3c, #1f0a30)', stage: 'linear-gradient(160deg, #b0561a 0%, #4a1f10 50%, #120808 100%)' },
    { id: 'anim2d', name: 'Animation 2D', desc: 'Aplats de couleurs, personnages de dos', swatch: 'linear-gradient(135deg, #2b3bff, #ff5a1f)', stage: 'linear-gradient(160deg, #2b3bff 0%, #3a1456 55%, #160d20 100%)' },
    { id: 'papier', name: 'Papier découpé', desc: 'Collages en couches, motifs bogolan', swatch: 'linear-gradient(135deg, #b33a0c, #e8dcc0)', stage: 'linear-gradient(160deg, #7a2a0c 0%, #3a1a0a 55%, #140804 100%)' },
  ],
  music: [
    { id: 'kora', name: 'Kora et percussions', desc: 'Calme, épique sur les moments forts', swatch: 'linear-gradient(135deg, #5b2a85, #c98a2b)' },
    { id: 'orchestre', name: 'Orchestre épique', desc: 'Cordes et tambours, style film', swatch: 'linear-gradient(135deg, #1f0a30, #2b3bff)' },
    { id: 'balafon', name: 'Balafon doux', desc: 'Léger, pour les passages calmes', swatch: 'linear-gradient(135deg, #6b8a6b, #e3e7ef)' },
    { id: 'none', name: 'Sans musique', desc: 'La voix off seule', swatch: '#e3e7ef' },
  ],
  styleAiLabel: 'Créer le style avec l’IA',
  // Les six vidéos de la maquette ; la première est prête (8 min 04).
  units: [
    { id: 'ep1', title: 'Mansa Musa, l’homme le plus riche de l’histoire', idea: 'le pèlerinage de 1324 et les 12 tonnes d’or.', status: 'ready', duration: 484 },
    { id: 'ep2', title: 'Soundiata Keïta, le roi lion du Mandé', idea: 'de l’enfant infirme au fondateur de l’empire du Mali.', status: 'todo' },
    { id: 'ep3', title: 'Le Mogho Naba et le royaume mossi', idea: 'mille ans de royauté à Ouagadougou.', status: 'todo' },
    { id: 'ep4', title: 'Kong, la ville des marchands', idea: 'la grande cité commerçante du nord ivoirien.', status: 'todo' },
    { id: 'ep5', title: 'Tombouctou et ses manuscrits', idea: 'les bibliothèques sauvées du sable.', status: 'todo' },
    { id: 'ep6', title: 'Les amazones du Dahomey', idea: 'les guerrières du roi Ghézo.', status: 'todo' },
  ],
  unitsTotal: 20,
  unitsFootnote: 'Vidéos 7 à 20 : à écrire dans l’onglet Chaîne',
  // Plus affiché (la grille de la maquette s'arrête aux six vignettes) : gardé pour la parité avec `seasonEpisodes` (test).
  more: '+ 14 vidéos à écrire',
  prompts: {
    ep1: 'Vidéo faceless, aucun visage. @Narrateur raconte, ton de conteur. Style @Peinture : tableaux animés, lumière dorée. 0:00 Accroche : une caravane dans le désert, de l’or qui brille. « En 1324, un roi traverse le Sahara avec 12 tonnes d’or. » Le contexte : l’empire du Mali, carte animée de Niani à Tombouctou. Le récit : le pèlerinage vers La Mecque, l’or distribué au Caire, le prix de l’or qui s’effondre. La leçon : Tombouctou devient une ville de savoir. Fin : « Abonne-toi pour la suite : Soundiata, le roi lion. »',
  },
  subtitles: { options: [{ id: 'outline', label: 'Blanc contour' }, { id: 'bold', label: 'Jaune gras' }, { id: 'none', label: 'Aucun' }], value: 'bold' }, // « Jaune gras » par défaut, comme la maquette
  finishTitle: 'Habillage',
  // `on` : coché tant que l'utilisateur n'y a pas touché.
  finishes: [
    { id: 'title', label: 'Titre animé en ouverture', on: true },
    { id: 'maps', label: 'Dates et cartes à l’écran', on: true },
    { id: 'chapters', label: 'Chapitres YouTube', on: true },
    { id: 'logo', label: 'Retirer le Filigrane', pro: true },
  ],
  exportsTitle: 'Exporter',
  // `still` : une image, pas la vidéo (sa taille ne suit pas la résolution de la vidéo).
  exports: [
    { id: 'youtube', label: 'YouTube', meta: '1920 × 1080' },
    { id: 'shorts', label: '3 extraits Shorts', meta: '9:16' },
    { id: 'thumb', label: 'Miniature YouTube', meta: '1280 × 720', still: true },
  ],
  chapters: [{ t: 0, label: 'L’accroche' }, { t: 30, label: 'L’empire du Mali' }, { t: 120, label: 'Le pèlerinage de 1324' }, { t: 424, label: 'Tombouctou, la ville du savoir' }],
  player: { aspect: '16:9', noun: 'la vidéo', badge: { label: 'Voix off', wave: [6, 12, 18, 10, 20, 14, 8, 16, 22, 12, 18, 9, 14, 7] }, meta: '8 min 04 · prête · voix d’Ibrahim', subtitle: 'En 1324, Mansa Musa quitte Niani avec 60 000 hommes… et 12 tonnes d’or.' },
  cta: { concept: 'Écrire les 20 vidéos', cast: 'Créer la voix et le style', unitsReady: 'Régénérer la vidéo {n}', unitsTodo: 'Écrire et générer la vidéo {n}', edit: 'Monter la vidéo 1' },
  ui: {
    soon: 'La création du style avec l’IA arrive bientôt\u00a0: rien n’est lancé ni facturé. Ta série et tes réglages, eux, sont gardés.',
    voiceSoon: 'L’écoute d’un extrait arrive bientôt\u00a0; la voix choisie est bien celle de ta vidéo.',
    voiceSoonClips: 'L’écoute d’un extrait arrive bientôt\u00a0; avec les clips vidéo animés, la voix off suit ta description (champ «\u00a0Voix\u00a0»).',
    loading: 'Chargement de ta série…',
    loadFailed: 'Ta série n’a pas pu être chargée.',
    failedTitle: 'Série',
    failedText: 'Ta série n’a pas pu être chargée. Vérifie ta connexion, puis réessaie.',
    nameLabel: 'Nom de la série',
    namePlaceholder: 'Ex. Empires d’Afrique',
    conceptPlaceholder: 'De quoi parlent tes vidéos, sur quel ton ? Ex. L’histoire des grands empires d’Afrique racontée comme un film.',
    episodesLabel: 'Vidéos par série',
    durationLabel: 'Durée d’une vidéo',
    outlineTitle: 'Déroulé de chaque vidéo',
    writing: 'Écriture des vidéos…',
    voiceTitle: 'Voix off',
    voiceListLabel: 'Choisir la voix du narrateur',
    narratorNameLabel: 'Prénom du narrateur',
    narratorNamePlaceholder: 'Ex. Ibrahim',
    narratorVoiceLabel: 'Voix',
    narratorVoicePlaceholder: 'Ex. grave de conteur, accent d’Afrique de l’Ouest',
    narratorVoiceHint: 'Pour les clips vidéo animés seulement.',
    styleTitle: 'Style visuel',
    styleListLabel: 'Choisir un style visuel',
    musicTitle: 'Musique de fond',
    musicListLabel: 'Choisir une musique de fond',
    pickerTitle: 'Vidéo',
    pickerListLabel: 'Choisir une vidéo',
    gridTitle: 'Vidéos',
    chaptersTitle: 'Chapitres YouTube',
    file: '{name} · Vidéo {n}.mp4',
    playerLabel: '{name}, vidéo {n} sur {total}',
    eyebrow: '{name} · Vidéo {n} sur {total}',
    writtenMeta: 'écrite, pas encore générée',
    todoMeta: 'Pas encore écrite',
    emptyTitle: 'Vidéo {n} pas encore écrite.',
    emptyRewrite: 'Réécris les vidéos dans l’onglet Chaîne (toute la série est réécrite), puis génère-la.',
    emptyWrite: 'Écris les vidéos dans l’onglet Chaîne, puis génère-la.',
  },
  price: null,
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Conte animé « Contes de la savane » : des contes d’Afrique de l’Ouest racontés par un conteur, sur des illustrations */
/* ------------------------------------------------------------------------------------------------------------------ */

// Même forme que FACELESS (même éditeur, mêmes moteurs : « Images + voix off » par défaut, ou clips animés) ; l'unité est « le conte »,
// la série « le recueil », le narrateur « le conteur ». Pas d'abonnement YouTube à pousser : des contes pour les enfants et les familles.
export const CONTE = {
  id: 'conte',
  title: 'Conte animé',
  panelTitle: 'Conte',
  crumb: 'Conte',
  icon: { name: 'book', bg: '#ff5a1f', ink: '#ffffff' },
  project: 'Contes de la savane',
  steps: steps(['Recueil', 'Style', 'Contes', 'Montage']),
  stepsLabel: 'Étapes du recueil',
  unit: { noun: 'conte', feminine: false, plural: 'Contes', todo: 'À écrire' },
  concept: {
    title: 'Concept',
    text: 'Les contes de la savane racontés aux enfants comme à la veillée : la voix d’un conteur, des illustrations douces, une morale au bout de chaque histoire.',
    format: ['10 contes', '≈ 5 min', '16:9'],
    // Déroulé de chaque conte : 5 min en tout (chapitres 0:00, 0:20, 1:20, 3:50, 4:50).
    outline: [
      { title: 'Il était une fois', meta: '20 s' },
      { title: 'Les personnages', meta: '1 min' },
      { title: 'L’épreuve', meta: '≈ 2 min' },
      { title: 'Le dénouement', meta: '1 min' },
      { title: 'La morale', meta: '20 s' },
    ],
    aiLabel: 'Écrire les 10 contes avec l’IA',
  },
  // `voice` : la description, sans le mot « Voix » (VoiceList l'ajoute).
  narrator: { name: 'Vieux Moussa', voice: 'chaleureuse de conteur, accent d’Afrique de l’Ouest' },
  // Styles des illustrations : `swatch` pour la pastille, `stage` pour le décor du lecteur tant que le conte n'est pas généré.
  styles: [
    { id: 'aquarelle', name: 'Aquarelle', desc: 'Livre illustré, couleurs chaudes', swatch: 'linear-gradient(135deg, #ffb26b, #5b8ac9)', stage: 'linear-gradient(160deg, #c9774a 0%, #6a4a6b 50%, #1d1a2e 100%)' },
    { id: 'album', name: 'Album jeunesse', desc: 'Traits ronds, couleurs vives', swatch: 'linear-gradient(135deg, #ffd84d, #1d7a4f)', stage: 'linear-gradient(160deg, #c9a21f 0%, #3a6a3a 50%, #102016 100%)' },
    { id: 'decoupage', name: 'Papier découpé', desc: 'Collages en couches, motifs wax', swatch: 'linear-gradient(135deg, #ff5a1f, #2b3bff)', stage: 'linear-gradient(160deg, #a8401a 0%, #3a2a6b 55%, #120d24 100%)' },
    { id: 'pastel', name: 'Pastel doux', desc: 'Craies poudrées, lumière du soir', swatch: 'linear-gradient(135deg, #f7b2c4, #b9a3e3)', stage: 'linear-gradient(160deg, #a86a7a 0%, #5a4a7a 55%, #1a1428 100%)' },
    { id: 'ombres', name: 'Ombres chinoises', desc: 'Silhouettes sur un ciel orangé', swatch: 'linear-gradient(135deg, #ff9a3c, #1a0d08)', stage: 'linear-gradient(160deg, #c9601a 0%, #5a240c 50%, #0d0604 100%)' },
  ],
  music: [
    { id: 'kora', name: 'Kora de veillée', desc: 'Douce, comme au coin du feu', swatch: 'linear-gradient(135deg, #5b2a85, #c98a2b)' },
    { id: 'balafon', name: 'Balafon doux', desc: 'Léger, pour les passages calmes', swatch: 'linear-gradient(135deg, #6b8a6b, #e3e7ef)' },
    { id: 'djembe', name: 'Djembé léger', desc: 'Rythme doux et chants', swatch: 'linear-gradient(135deg, #b33a0c, #ffd84d)' },
    { id: 'none', name: 'Sans musique', desc: 'La voix du conteur seule', swatch: '#e3e7ef' },
  ],
  styleAiLabel: 'Créer le style avec l’IA',
  // Six contes d'exemple ; le premier est prêt (5 min 02).
  units: [
    { id: 'ep1', title: 'Leuk et le puits magique', idea: 'le lièvre malin rend l’eau à tous les animaux de la savane.', status: 'ready', duration: 302 },
    { id: 'ep2', title: 'Bouki et le panier de mangues', idea: 'l’hyène gourmande apprend à partager.', status: 'todo' },
    { id: 'ep3', title: 'Kacou Ananzè et la sagesse du monde', idea: 'l’araignée qui voulait garder toute la sagesse pour elle.', status: 'todo' },
    { id: 'ep4', title: 'Le vieux baobab qui parlait', idea: 'l’arbre qui garde les secrets du village.', status: 'todo' },
    { id: 'ep5', title: 'La tortue et l’éléphant', idea: 'la patience l’emporte sur la force.', status: 'todo' },
    { id: 'ep6', title: 'Le griot et le tambour d’or', idea: 'la parole vaut plus que l’or.', status: 'todo' },
  ],
  unitsTotal: 10,
  unitsFootnote: 'Contes 7 à 10 : à écrire dans l’onglet Recueil',
  more: '+ 4 contes à écrire',
  prompts: {
    ep1: 'Conte animé pour enfants. @Conteur raconte, voix chaleureuse. Style @Aquarelle : livre illustré, couleurs chaudes. 0:00 Il était une fois : la savane sèche, les animaux assoiffés autour d’un puits vide. « Écoutez, enfants, l’histoire de Leuk le lièvre. » Les personnages : Leuk, petit et malin ; le lion, fort mais têtu. L’épreuve : Leuk découvre le secret du puits et doit convaincre les autres. Le dénouement : l’eau revient pour tous. La morale : « La ruse au service de tous vaut mieux que la force. »',
  },
  subtitles: { options: [{ id: 'outline', label: 'Blanc contour' }, { id: 'bold', label: 'Jaune gras' }, { id: 'none', label: 'Aucun' }], value: 'bold' },
  finishTitle: 'Habillage',
  // `on` : coché tant que l'utilisateur n'y a pas touché.
  finishes: [
    { id: 'title', label: 'Titre animé en ouverture', on: true },
    { id: 'morale', label: 'Morale à l’écran', on: true },
    { id: 'chapters', label: 'Chapitres YouTube', on: true },
    { id: 'logo', label: 'Retirer le Filigrane', pro: true },
  ],
  exportsTitle: 'Exporter',
  // `still` : une image, pas la vidéo (sa taille ne suit pas la résolution de la vidéo).
  exports: [
    { id: 'youtube', label: 'YouTube', meta: '1920 × 1080' },
    { id: 'shorts', label: '3 extraits Shorts', meta: '9:16' },
    { id: 'thumb', label: 'Miniature YouTube', meta: '1280 × 720', still: true },
  ],
  chapters: [{ t: 0, label: 'Il était une fois' }, { t: 20, label: 'Leuk et le lion' }, { t: 80, label: 'Le secret du puits' }, { t: 230, label: 'L’eau pour tous' }, { t: 290, label: 'La morale' }],
  player: { aspect: '16:9', noun: 'le conte', badge: { label: 'Voix du conteur', wave: [6, 12, 18, 10, 20, 14, 8, 16, 22, 12, 18, 9, 14, 7] }, meta: '5 min 02 · prêt · voix de Vieux Moussa', subtitle: 'Il était une fois, au bord de la grande savane, un petit lièvre que tout le monde appelait Leuk…' },
  cta: { concept: 'Écrire les 10 contes', cast: 'Créer la voix et le style', unitsReady: 'Régénérer le conte {n}', unitsTodo: 'Écrire et générer le conte {n}', edit: 'Monter le conte 1' },
  ui: {
    soon: 'La création du style avec l’IA arrive bientôt\u00a0: rien n’est lancé ni facturé. Ton recueil et tes réglages, eux, sont gardés.',
    voiceSoon: 'L’écoute d’un extrait arrive bientôt\u00a0; la voix choisie est bien celle de ton conte.',
    voiceSoonClips: 'L’écoute d’un extrait arrive bientôt\u00a0; avec les clips vidéo animés, la voix du conteur suit ta description (champ «\u00a0Voix\u00a0»).',
    loading: 'Chargement de ton recueil…',
    loadFailed: 'Ton recueil n’a pas pu être chargé.',
    failedTitle: 'Recueil',
    failedText: 'Ton recueil n’a pas pu être chargé. Vérifie ta connexion, puis réessaie.',
    nameLabel: 'Nom du recueil',
    namePlaceholder: 'Ex. Contes de la savane',
    conceptPlaceholder: 'Quels contes, pour quels enfants, sur quel ton ? Ex. Les contes de la savane racontés comme à la veillée, avec une morale.',
    episodesLabel: 'Contes par recueil',
    durationLabel: 'Durée d’un conte',
    outlineTitle: 'Déroulé de chaque conte',
    writing: 'Écriture des contes…',
    voiceTitle: 'Voix du conteur',
    voiceListLabel: 'Choisir la voix du conteur',
    narratorNameLabel: 'Prénom du conteur',
    narratorNamePlaceholder: 'Ex. Vieux Moussa',
    narratorVoiceLabel: 'Voix',
    narratorVoicePlaceholder: 'Ex. chaleureuse de conteur, accent d’Afrique de l’Ouest',
    narratorVoiceHint: 'Pour les clips vidéo animés seulement.',
    styleTitle: 'Style des illustrations',
    styleListLabel: 'Choisir un style d’illustration',
    musicTitle: 'Musique de fond',
    musicListLabel: 'Choisir une musique de fond',
    pickerTitle: 'Conte',
    pickerListLabel: 'Choisir un conte',
    gridTitle: 'Contes',
    chaptersTitle: 'Chapitres YouTube',
    file: '{name} · Conte {n}.mp4',
    playerLabel: '{name}, conte {n} sur {total}',
    eyebrow: '{name} · Conte {n} sur {total}',
    writtenMeta: 'écrit, pas encore généré',
    todoMeta: 'Pas encore écrit',
    emptyTitle: 'Conte {n} pas encore écrit.',
    emptyRewrite: 'Réécris les contes dans l’onglet Recueil (tout le recueil est réécrit), puis génère-le.',
    emptyWrite: 'Écris les contes dans l’onglet Recueil, puis génère-le.',
  },
  price: null,
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Pub « Bissap Mariam » : trois versions A/B/C en 9:16                                                                */
/* ------------------------------------------------------------------------------------------------------------------ */

export const PUB = {
  id: 'pub',
  title: 'Pub',
  icon: { name: 'speak', bg: '#2b3bff', ink: '#ffffff' },
  project: 'Bissap Mariam',
  steps: steps(['Produit', 'Style', 'Versions', 'Montage']),
  stepsLabel: 'Étapes de la pub',
  unit: { noun: 'version', feminine: true, plural: 'Versions à tester', todo: 'À écrire' },
  scheme: 'letter',
  photos: [
    { id: 'face', name: 'Bouteille de face', color: 'linear-gradient(160deg, #ffe9df, #ffb38f)' },
    { id: 'glaciere', name: 'Bouteille dans la glacière', color: 'linear-gradient(160deg, #cfe3f5, #7aa6d3)' },
    { id: 'trio', name: 'Trois bouteilles', color: 'linear-gradient(160deg, #fff3c4, #e0b44a)' },
  ],
  product: 'Bissap Mariam · jus de bissap fait maison, bouteille de 50 cl. 500 F la bouteille, livré à Dakar.',
  offer: '3 bouteilles achetées, la 4e offerte.',
  actions: { options: [{ id: 'whatsapp', label: 'Écrire sur WhatsApp' }, { id: 'call', label: 'Appeler' }, { id: 'visit', label: 'Venir' }], value: 'whatsapp' },
  format: ['15 s', '9:16', '3 versions'],
  voices: [{ id: 'voix', name: 'Voix', role: 'Khady', voice: 'joyeuse, accent de Dakar' }],
  styles: [
    { id: 'ugc', name: 'UGC', desc: 'Filmé au téléphone, comme un vrai client', swatch: 'linear-gradient(135deg, #ffb347, #e0602a)', stage: 'linear-gradient(170deg, #f0a050 0%, #c0502a 50%, #4a1a10 100%)' },
    { id: 'tele', name: 'Pub télé', desc: 'Image léchée, lumière de studio', swatch: 'linear-gradient(135deg, #2b3bff, #3a1456)', stage: 'linear-gradient(170deg, #3a4ad0 0%, #3a1456 60%, #12081c 100%)' },
    { id: 'studio', name: 'Produit en studio', desc: 'Le produit seul, fond uni, gros plans', swatch: 'linear-gradient(135deg, #ffe9df, #ff5a1f)', stage: 'linear-gradient(170deg, #ffd8c4 0%, #ff8a5a 55%, #8a2a10 100%)' },
    { id: 'rue', name: 'Ambiance de rue', desc: 'Marché, klaxons, vie du quartier', swatch: 'linear-gradient(135deg, #c9a36a, #3a2a18)', stage: 'linear-gradient(170deg, #b08a55 0%, #5a3f22 55%, #1e140b 100%)' },
    { id: 'anim', name: 'Animation', desc: 'Formes et textes qui bougent, très coloré', swatch: 'linear-gradient(135deg, #7ad36b, #2b3bff)', stage: 'linear-gradient(170deg, #4ac06b 0%, #2b3bff 60%, #1a1060 100%)' },
  ],
  music: MUSIC,
  units: [
    { id: 'A', title: 'La soif de midi', sub: 'Accroche : « Il fait chaud ? »', status: 'ready', duration: 15, thumb: 'linear-gradient(160deg, #e0602a, #8a1030)' },
    { id: 'B', title: 'Le prix choc', sub: 'Accroche : « 500 F, et la 4e est offerte »', status: 'todo' },
    { id: 'C', title: 'Le goût de chez nous', sub: 'Accroche : « Comme le bissap de grand-mère »', status: 'todo' },
  ],
  prompts: {
    A: 'Pub vidéo verticale, 15 s, rythme rapide. Style @UGC, filmé au téléphone dans une rue de Dakar à midi. 0:00 Un jeune s’essuie le front sous le soleil : « Il fait chaud ? » 0:03 Gros plan sur la bouteille de @BissapMariam qui sort d’une glacière, gouttes d’eau. 0:07 Il boit, sourire. Texte : 500 F, 3 achetées = la 4e offerte. 0:11 Bouton vert « Commander sur WhatsApp ». @Voix joyeuse, accent de Dakar.',
  },
  models: [
    { id: 'happy-wan', name: 'Happy Wan', detail: 'vidéo à partir des photos' },
    { id: 'eleven', name: 'ElevenLabs', detail: 'voix off' },
  ],
  specs: ['1080p', '15 s', '9:16'],
  subtitles: { options: [{ id: 'outline', label: 'Blanc contour' }, { id: 'word', label: 'Mot par mot' }, { id: 'none', label: 'Aucun' }], value: 'word' },
  finishTitle: 'Habillage',
  finishes: [
    { id: 'price', label: 'Prix et offre à l’écran', checked: true },
    { id: 'order', label: 'Bouton « Commander » animé à la fin', checked: true },
    { id: 'number', label: 'Numéro WhatsApp à l’écran', checked: true },
    { id: 'logo', label: 'Retirer le Filigrane', pro: true },
  ],
  exports: [
    { id: 'tiktok', label: 'TikTok et Reels', meta: '9:16 · 1080 × 1920' },
    { id: 'status', label: 'Statut WhatsApp', meta: '9:16' },
    { id: 'square', label: 'Facebook carré', meta: '1:1' },
  ],
  post: {
    text: 'Il fait chaud ? Le vrai bissap de Mariam, glacé et livré chez toi à Dakar. 500 F la bouteille, et la 4e est offerte pour 3 achetées. Écris-nous sur WhatsApp pour commander !',
    targets: ['TikTok', 'Reels Instagram', 'Statut WhatsApp'],
  },
  player: { aspect: '9:16', width: 300, noun: 'la version', toolsColumn: true },
  cta: { concept: 'Écrire les 3 versions', cast: 'Créer le style', unitsReady: 'Régénérer la version {n}', unitsTodo: 'Écrire et générer la version {n}', edit: 'Monter la version A' },
  price: null,
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Clip « Soleil de minuit » (Nayah) : sept scènes sur 3:20                                                            */
/* ------------------------------------------------------------------------------------------------------------------ */

export const CLIP = {
  id: 'clip',
  title: 'Clip',
  icon: { name: 'music', bg: '#ff5a1f', ink: '#3a1456' },
  project: 'Soleil de minuit',
  steps: steps(['Chanson', 'Artiste', 'Scènes', 'Montage']),
  stepsLabel: 'Étapes du clip',
  unit: { noun: 'scène', feminine: true, plural: 'Scènes du clip', todo: 'À générer' },
  song: { file: 'soleil-de-minuit.mp3', duration: 200 },
  detected: ['Afropop', '104 BPM', '16:9'],
  units: [
    { id: 's1', title: 'Intro', start: 0, end: 12, status: 'ready', lyrics: ['(guitare seule, la ville s’allume)'] },
    { id: 's2', title: 'Couplet 1', start: 12, end: 44, status: 'ready', lyrics: ['Les klaxons se taisent, la lune se lève', 'Je t’ai vu passer comme dans un rêve'] },
    { id: 's3', title: 'Refrain', start: 44, end: 68, status: 'ready', lyrics: ['Soleil de minuit, tu brilles dans ma nuit', 'Danse avec moi jusqu’au matin', 'La ville peut dormir, nous on reste ici…'] },
    { id: 's4', title: 'Couplet 2', start: 68, end: 100, status: 'todo', lyrics: ['On a marché jusqu’à la mer', 'Tes mots comme du sable dans mes mains'] },
    { id: 's5', title: 'Refrain', start: 100, end: 124, status: 'todo', lyrics: ['Soleil de minuit, tu brilles dans ma nuit', 'Danse avec moi jusqu’au matin'] },
    { id: 's6', title: 'Pont', start: 124, end: 150, status: 'todo', lyrics: ['Et si demain ne venait jamais…'] },
    { id: 's7', title: 'Refrain final', start: 150, end: 200, status: 'todo', lyrics: ['Soleil de minuit, tu brilles dans ma nuit', 'Danse avec moi, danse avec moi'] },
  ],
  prompts: {
    s3: 'Clip afropop, refrain, 24 s, coupes sur le temps (104 BPM). @Nayah chante face caméra sur un toit de Dakar, la nuit, robe orange, lumières de la ville derrière. Style @NeonsDeNuit. Sur « Soleil de minuit », elle lève les bras, flash de lumière. @Danseurs entrent sur « Danse avec moi », chorégraphie synchronisée. Plan large final : la ville illuminée, le vent dans les tissus.',
  },
  cast: [
    { id: 'nayah', name: 'Nayah', initials: 'N', color: '#ff5a1f', ink: '#3a1456' },
    { id: 'danseurs', name: 'Danseurs', initials: '×3', color: '#2b3bff', ink: '#ffffff' },
  ],
  castMeta: '12 photos de référence',
  castAdd: 'Figurant',
  styles: [
    { id: 'neons', name: 'Néons de nuit', desc: 'Lumières de la ville, couleurs saturées', swatch: 'linear-gradient(135deg, #ff2d8a, #2b3bff)', stage: 'linear-gradient(160deg, #3a1456 0%, #1a0a3a 50%, #06041a 100%)' },
    { id: 'afro', name: 'Afro tendance', desc: 'Couleurs chaudes, tissus wax, soleil', swatch: 'linear-gradient(135deg, #ffb347, #ff5a1f)', stage: 'linear-gradient(160deg, #e0802a 0%, #a03a1a 55%, #3a1208 100%)' },
    { id: 'nb', name: 'Noir et blanc', desc: 'Contraste fort, élégant, intime', swatch: 'linear-gradient(135deg, #ffffff, #1a1a1a)', stage: 'linear-gradient(160deg, #6a6a6a 0%, #2a2a2a 55%, #0a0a0a 100%)' },
    { id: 'retro', name: 'Rétro années 70', desc: 'Grain de film, couleurs passées', swatch: 'linear-gradient(135deg, #e0b44a, #8a4a2a)', stage: 'linear-gradient(160deg, #b08a45 0%, #7a4a2a 55%, #2a160a 100%)' },
    { id: 'anim', name: 'Animation', desc: 'Clip dessiné, formes qui dansent sur le rythme', swatch: 'linear-gradient(135deg, #7ad36b, #2b3bff)', stage: 'linear-gradient(160deg, #2b3bff 0%, #5b2a85 55%, #1a0a30 100%)' },
  ],
  places: [
    { id: 'toit', name: 'Toit de Dakar', desc: 'La ville illuminée derrière', swatch: 'linear-gradient(135deg, #1a0a3a, #ff5a1f)' },
    { id: 'plage', name: 'Plage au coucher du soleil', desc: 'Sable, vagues, ciel orange', swatch: 'linear-gradient(135deg, #ffb347, #2b8ab0)' },
    { id: 'maquis', name: 'Maquis de nuit', desc: 'Guirlandes, tables, ambiance de fête', swatch: 'linear-gradient(135deg, #ffd84d, #3a1456)' },
    { id: 'studio', name: 'Studio coloré', desc: 'Fonds unis qui changent à chaque refrain', swatch: 'linear-gradient(135deg, #ff2d8a, #7ad36b)' },
  ],
  models: [{ id: 'happy-wan', name: 'Happy Wan', detail: 'vidéo · calée sur le rythme' }],
  specs: ['1080p', '24 s', '16:9'],
  subtitles: null, // le clip n'a pas de sous-titres incrustés
  finishTitle: 'Habillage',
  finishes: [
    { id: 'title', label: 'Titre et nom de l’artiste au début', checked: true },
    { id: 'flash', label: 'Flash de lumière sur les basses', checked: true },
    { id: 'slow', label: 'Ralenti sur les pas de danse', checked: true },
    { id: 'logo', label: 'Retirer le Filigrane', pro: true },
  ],
  exports: [
    { id: 'youtube', label: 'YouTube', meta: '1920 × 1080' },
    { id: 'chorus', label: 'Extrait du refrain', meta: '9:16 · 30 s' },
    { id: 'status', label: 'Statut WhatsApp', meta: '9:16' },
  ],
  // Onde décorative de la frise : 60 barres, hauteurs de 0 à 1.
  waveform: Array.from({ length: 60 }, (_, k) => Number(((6 + Math.round(Math.abs(Math.sin(k * 0.7) * 16 + Math.sin(k * 0.23) * 10))) / 34).toFixed(2))),
  player: { aspect: '16:9', noun: 'le clip', badge: { icon: 'music', label: '104 BPM' } },
  cta: { concept: 'Découper en 7 scènes', cast: 'Créer l’artiste et les lieux', unitsReady: 'Régénérer la scène {n}', unitsTodo: 'Générer la scène {n}', edit: 'Monter le clip' },
  price: null,
}

/** Libellé du bouton d'action d'une étape (`{n}` : repère de l'unité courante). */
export function ctaFor(tool, step, unit) {
  const c = tool.cta
  if (step !== 'units') return c[step] ?? ''
  const tpl = unit?.status === 'ready' ? c.unitsReady : c.unitsTodo
  return tpl.replace('{n}', unit?.badge ?? '')
}
