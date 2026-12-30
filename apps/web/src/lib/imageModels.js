import { IMAGE_MODELS, findModel, imageCost } from '@studio/catalog'
import { findTool, toolCost } from '@studio/catalog/tools'

/**
 * Onglet Modèles, côté Image : des images à refaire, rangées par thème. Chacune ouvre un outil du studio déjà rempli : l'Éditeur
 * d'images (`editor`) quand il faut une photo, le Générateur d'images (`image`) sinon (il n'en prend pas). Données pures, sans React.
 *
 * `text` : le texte montré dans le formulaire ; `en` : le même en anglais, celui que reçoit le modèle tant que le texte n'est pas modifié
 * (lib/english.js). `need` : ce qu'il faut fournir ('' : rien) ; `photos` : combien, pour le prix affiché.
 */
export const IMAGE_GROUPS = [
  { id: 'portraits', name: 'Portraits' },
  { id: 'pubs', name: 'Pubs et produits' },
  { id: 'dessins', name: 'Dessins et animation' },
  { id: 'decors', name: 'Décors' },
]

const PHOTO = 'Votre photo'
const PRODUIT = 'Une photo de votre produit'
const FACE = 'Garde exactement le visage, la coiffure et la couleur de peau de la personne de la photo.'
const FACE_EN = 'Keep the exact face, hairstyle and skin tone of the person in the photo.'
const ITEM = 'Garde exactement le produit de la photo : sa forme, ses couleurs, son étiquette et son texte.'
const ITEM_EN = 'Keep the exact product from the photo: its shape, colours, label and text.'

/** Réglages de chaque thème : le modèle, sa taille et le format. */
const SET = {
  portraits: { tool: 'editor', model: 'nano-banana-2', res: '2K', ratio: '4:5' },
  pubs: { tool: 'editor', model: 'nano-banana-2', res: '2K', ratio: '4:5' },
  dessins: { tool: 'editor', model: 'nano-banana-2', res: '1K', ratio: '1:1' },
  decors: { tool: 'image', model: 'flux-3', res: '1K', ratio: '16:9' },
}

const LIST = [
  // ── Portraits ──
  ['im-cinema', 'portraits', 'Portrait cinéma', PHOTO, '/modeles/cinema.webp',
    `La personne de la photo sourit au milieu d’un marché animé de grande ville ouest-africaine, en tenue de wax colorée. Lumière douce de fin de journée, taxis jaunes et passants flous derrière elle. Portrait à mi-corps, rendu de film de cinéma, faible profondeur de champ, léger grain. ${FACE}`,
    `The person in the photo smiles in the middle of a busy West African city market, wearing a colourful wax-print outfit. Soft late-afternoon light, blurred yellow taxis and passers-by behind them. Waist-up portrait, cinematic film look, shallow depth of field, subtle grain. ${FACE_EN}`],
  ['im-neon', 'portraits', 'Nuit néon', PHOTO, '/modeles/neon.webp',
    `La personne de la photo sourit dans une rue commerçante d’Afrique de l’Ouest, la nuit, après la pluie. Enseignes au néon roses et bleues, reflets sur le sol mouillé, passants flous. Portrait à mi-corps, couleurs vives, ombres profondes. ${FACE}`,
    `The person in the photo smiles in a West African shopping street at night, after the rain. Pink and blue neon signs, reflections on the wet ground, blurred passers-by. Waist-up portrait, vivid colours, deep shadows. ${FACE_EN}`],
  ['im-noir-et-blanc', 'portraits', 'Noir et blanc', PHOTO, '/modeles/noir-et-blanc.webp',
    `Portrait en noir et blanc de la personne de la photo, souriante, dans une rue de marché pleine de vie, en tenue à motifs. Pellicule argentique, contraste fort, noirs profonds, grain fin, arrière-plan flou. ${FACE}`,
    `Black and white portrait of the person in the photo, smiling, in a lively market street, wearing a patterned outfit. Silver film stock, high contrast, deep blacks, fine grain, blurred background. ${FACE_EN}`],
  ['im-studio', 'portraits', 'Portrait de studio', PHOTO, '/modeles/studio.webp',
    `Portrait serré de la personne de la photo en studio, regard intense posé hors champ, visage sérieux. Fond violet sombre, lumière douce sur le visage et fin reflet rose sur le contour, haut vert foncé, peau détaillée et naturelle. ${FACE}`,
    `Tight studio portrait of the person in the photo, intense gaze off camera, serious expression. Dark purple backdrop, soft key light on the face and a thin pink rim light, dark green top, natural detailed skin. ${FACE_EN}`],
  ['im-epoque', 'portraits', 'Photo d’époque', PHOTO, '/modeles/epoque.webp',
    `La personne de la photo sourit, bras croisés, dans une rue ouest-africaine des années 1970, en tenue dashiki. Minibus et immeubles pastel derrière elle, soleil franc. Vieille photo couleur : teintes chaudes un peu passées, grain, légère fuite de lumière. ${FACE}`,
    `The person in the photo smiles with arms crossed in a 1970s West African street, wearing a dashiki outfit. Minibus and pastel buildings behind them, bright sun. Vintage colour photograph: warm faded tones, grain, slight light leak. ${FACE_EN}`],
  ['im-duo-mode', 'portraits', 'Duo de mode', '2 photos', '/modeles/duo-mode.webp',
    'Les deux personnes des photos posent côte à côte pour un magazine de mode, l’une debout, l’autre assise. Tenues noires élégantes et simples, mur beige clair, lumière naturelle douce, attitudes calmes et assurées. Garde exactement le visage, la coiffure et la couleur de peau de chacune.',
    'The two people in the photos pose side by side for a fashion magazine, one standing, the other seated. Simple elegant black outfits, light beige wall, soft natural light, calm confident attitudes. Keep the exact face, hairstyle and skin tone of each person.', { photos: 2 }],
  ['im-trio-mode', 'portraits', 'Trio de mode', '3 photos', '/modeles/trio-mode.webp',
    'Les trois personnes des photos posent en studio pour une campagne de mode, à des distances différentes de l’appareil, chacune regardant dans une autre direction. Tenues noires sobres, dont une veste en cuir, fond gris clair, lumière douce et froide. Garde exactement le visage, la coiffure et la couleur de peau de chacune.',
    'The three people in the photos pose in a studio for a fashion campaign, at different distances from the camera, each looking in a different direction. Sober black outfits, one leather jacket, light grey backdrop, soft cool light. Keep the exact face, hairstyle and skin tone of each person.', { photos: 3, ratio: '16:9' }],

  // ── Pubs et produits ──
  ['im-eclats', 'pubs', 'Boisson en éclats', PRODUIT, '/styles/pub-spot.webp',
    `Le produit de la photo, debout au centre, entouré d’éclaboussures figées et de glaçons qui volent. Fond de la couleur du produit, reflets sur une surface mouillée, lumière de studio brillante, photo publicitaire haut de gamme. ${ITEM}`,
    `The product from the photo standing in the centre, surrounded by frozen splashes and flying ice cubes. Backdrop in the colour of the product, reflections on a wet surface, glossy studio lighting, high-end advertising photograph. ${ITEM_EN}`],
  ['im-selfie-produit', 'pubs', 'Selfie avec le produit', PRODUIT, '/styles/pub-ugc.webp',
    `Une jeune femme ouest-africaine, longues tresses et haut en wax, sourit en selfie dans sa cuisine et montre le produit de la photo à côté de son visage. Lumière naturelle, rendu simple de téléphone, comme une vraie cliente. ${ITEM}`,
    `A young West African woman with long braids and a wax-print top smiles in a selfie in her kitchen, holding the product from the photo next to her face. Natural light, simple phone-camera look, like a real customer. ${ITEM_EN}`],
  ['im-avant-apres', 'pubs', 'Avant, après', PRODUIT, '/styles/pub-demo.webp',
    `Image coupée en deux par une ligne blanche verticale. À gauche, un tee-shirt taché de boue ; à droite, le même tee-shirt parfaitement blanc, avec le produit de la photo posé à côté. Fond gris clair, lumière de studio nette, aucun texte ajouté. ${ITEM}`,
    `Image split in two by a vertical white line. On the left, a mud-stained T-shirt; on the right, the same T-shirt perfectly white, with the product from the photo placed next to it. Light grey background, clean studio lighting, no added text. ${ITEM_EN}`, { ratio: '1:1' }],
  ['im-produit-en-main', 'pubs', 'Produit en main', PRODUIT, '/modeles/produit-en-main.webp',
    `Un jeune homme ouest-africain souriant, en tee-shirt jaune, tient le produit de la photo tout près de son visage et regarde l’objectif. Fond bleu uni, lumière de studio éclatante, couleurs franches, photo de publicité. ${ITEM}`,
    `A smiling young West African man in a yellow T-shirt holds the product from the photo close to his face and looks at the camera. Plain blue backdrop, bright studio lighting, bold colours, advertising photograph. ${ITEM_EN}`, { ratio: '1:1' }],
  ['im-appli', 'pubs', 'Votre appli en vedette', 'Votre logo', '/styles/pub-motion.webp',
    'Illustration à plat : un grand téléphone vertical au centre, avec le logo de la photo sur son écran clair. Autour, des pièces, des étoiles et des lignes courbes orange et blanches en mouvement, sur un fond bleu vif. Dessin net et moderne, aucun texte ajouté. Garde le logo exactement tel qu’il est.',
    'Flat illustration: a large upright phone in the centre with the logo from the photo on its light screen. Around it, coins, stars and curved orange and white motion lines on a vivid blue background. Clean modern drawing, no added text. Keep the logo exactly as it is.', { ratio: '1:1' }],
  ['im-atelier', 'pubs', 'Dans l’atelier', PHOTO, '/styles/pub-coulisses.webp',
    `La personne de la photo travaille dans son atelier artisanal : elle verse avec soin une huile dorée dans des bocaux en verre, sur une table en bois. Tablier clair, vapeur légère, lumière naturelle de côté, une collègue floue au fond. Photo de reportage chaleureuse. ${FACE}`,
    `The person in the photo works in their craft workshop, carefully pouring golden oil into glass jars on a wooden table. Light apron, faint steam, natural side light, a blurred colleague in the background. Warm documentary photograph. ${FACE_EN}`],
  ['im-artisan', 'pubs', 'Chez l’artisan', PHOTO, '/styles/pub-temoin.webp',
    `La personne de la photo raconte son métier, assise dans son atelier de couture, et parle avec les mains en souriant, le regard à côté de l’objectif. Chemise bleue, rouleaux de wax et machine à coudre flous derrière elle, lumière de fenêtre. Image de témoignage client. ${FACE}`,
    `The person in the photo talks about their craft, seated in their sewing workshop, smiling and gesturing, looking just past the camera. Blue shirt, blurred rolls of wax fabric and a sewing machine behind them, window light. Customer testimonial still. ${FACE_EN}`],

  // ── Dessins et animation ──
  ['im-animation-3d', 'dessins', 'Animation 3D', PHOTO, '/modeles/animation-3d.webp',
    'Transforme la personne de la photo en personnage de film d’animation 3D : grands yeux expressifs, traits doux, sourire. Elle porte une tenue en wax colorée, dans une rue de marché ensoleillée. Lumière douce, rendu soigné de studio d’animation. On doit la reconnaître : même coiffure, même teint, mêmes traits.',
    'Turn the person in the photo into a 3D animated film character: big expressive eyes, soft features, a smile. They wear a colourful wax-print outfit in a sunny market street. Soft light, polished animation studio render. They must stay recognisable: same hairstyle, skin tone and features.'],
  ['im-manga', 'dessins', 'Manga', PHOTO, '/styles/anime.webp',
    'Dessine la personne de la photo en personnage de dessin animé japonais, de face, en buste : grands yeux brillants, contours nets, aplats de couleur. Ciel violet, lune et baobab derrière elle. On doit la reconnaître : même coiffure, même teint, mêmes traits.',
    'Draw the person in the photo as a Japanese anime character, facing the viewer, bust shot: big shining eyes, clean outlines, cel-shaded flat colours. Purple sky, moon and baobab behind them. They must stay recognisable: same hairstyle, skin tone and features.'],
  ['im-bande-dessinee', 'dessins', 'Bande dessinée', PHOTO, '/styles/bd.webp',
    'Dessine la personne de la photo en héroïne ou héros de bande dessinée, de face, en buste : contours noirs épais, ombres en points, couleurs franches rouge, jaune et bleu. Rayons jaunes derrière elle, aucun texte. On doit la reconnaître : même coiffure, même teint, mêmes traits.',
    'Draw the person in the photo as a comic book hero, facing the viewer, bust shot: thick black outlines, halftone dot shading, bold red, yellow and blue. Yellow sunburst behind them, no text. They must stay recognisable: same hairstyle, skin tone and features.'],
  ['im-aquarelle', 'dessins', 'Aquarelle', PHOTO, '/modeles/aquarelle.webp',
    'Peins la personne de la photo à l’aquarelle, souriante, à mi-corps, en tenue de wax colorée, dans une rue de marché à peine esquissée. Papier blanc, lavis légers, taches et coulures de couleur, contours fins au crayon. On doit la reconnaître : même coiffure, même teint, mêmes traits.',
    'Paint the person in the photo in watercolour, smiling, waist-up, wearing a colourful wax-print outfit in a loosely sketched market street. White paper, light washes, colour splashes and drips, fine pencil lines. They must stay recognisable: same hairstyle, skin tone and features.'],
  ['im-pate', 'dessins', 'Pâte à modeler', PHOTO, '/styles/pate.webp',
    'Transforme la personne de la photo en figurine de pâte à modeler, de face, en buste : gros yeux ronds, traces de doigts visibles, formes simples. Décor en pâte à modeler lui aussi : ciel bleu, soleil jaune, arbre vert. On doit la reconnaître : même coiffure, même teint.',
    'Turn the person in the photo into a modelling clay figure, facing the viewer, bust shot: big round eyes, visible fingerprints, simple shapes. The set is clay too: blue sky, yellow sun, green tree. They must stay recognisable: same hairstyle and skin tone.'],
  ['im-papier', 'dessins', 'Papier découpé', PHOTO, '/styles/decoupage.webp',
    'Représente la personne de la photo en papier découpé, de face, en buste : couches de papier de couleur, bords nets, petites ombres entre les couches, vêtement à motifs wax. Collines orange, soleil pâle et arbre en papier derrière elle. On doit la reconnaître : même coiffure, même teint.',
    'Show the person in the photo as layered cut paper art, facing the viewer, bust shot: coloured paper layers, crisp edges, small shadows between layers, wax-print pattern on the clothes. Orange hills, pale sun and a paper tree behind them. They must stay recognisable: same hairstyle and skin tone.'],
  ['im-ombres', 'dessins', 'Ombres chinoises', PHOTO, '/styles/ombres.webp',
    'La silhouette noire de la personne de la photo, de profil, devant un immense soleil couchant orange. Même coiffure et même profil que sur la photo, bijoux découpés en lumière. Baobab, collines et oiseaux en ombres, image très simple, aucun détail dans le noir.',
    'The black silhouette of the person in the photo, in profile, in front of a huge orange setting sun. Same hairstyle and profile as in the photo, jewellery cut out in light. Baobab, hills and birds as shadows, very simple image, no detail inside the black.'],
  ['im-mini', 'dessins', 'Mini personnage', PHOTO, '/styles/chibi.webp',
    'Dessine la personne de la photo en petit personnage mignon, debout, une main levée pour saluer : très grosse tête, petit corps, yeux brillants, joues roses. Contours épais, couleurs douces, fond rose pâle avec des étoiles. On doit la reconnaître : même coiffure, même teint.',
    'Draw the person in the photo as a cute chibi character, standing with one hand raised to wave: very large head, small body, shiny eyes, pink cheeks. Thick outlines, soft colours, pale pink background with stars. They must stay recognisable: same hairstyle and skin tone.'],

  // ── Décors (rien à fournir) ──
  ['im-maquis', 'decors', 'Maquis le soir', '', '/plateaux/maquis.webp',
    'La terrasse d’un maquis ivoirien à la tombée de la nuit, sans personne. Table couverte d’une nappe en wax, chaises en plastique jaunes et bleues, guirlandes d’ampoules chaudes, plantes, toit de tôle. Photo réaliste, ambiance chaleureuse.',
    'The terrace of an Ivorian maquis restaurant at nightfall, with nobody in it. Table with a wax-print tablecloth, yellow and blue plastic chairs, strings of warm bulbs, plants, corrugated iron roof. Realistic photograph, warm atmosphere.'],
  ['im-salon', 'decors', 'Salon chaleureux', '', '/plateaux/salon.webp',
    'Un salon chaleureux, sans personne : fauteuils en cuir et en velours vert, table basse en bois sculpté, grande plante, paniers tressés au mur, tapis berbère. Lumière douce du soir, photo réaliste de magazine de décoration.',
    'A cosy living room with nobody in it: leather and green velvet armchairs, carved wooden coffee table, large plant, woven baskets on the wall, Berber rug. Soft evening light, realistic interior magazine photograph.'],
  ['im-radio', 'decors', 'Studio radio', '', '/plateaux/radio.webp',
    'Un studio de radio moderne, sans personne : grande table en bois, micros sur bras articulés, table de mixage, casques, vitre de la régie au fond. Murs acoustiques en bois, fines lignes de lumière bleue, ambiance sombre et professionnelle, photo réaliste.',
    'A modern radio studio with nobody in it: large wooden table, microphones on boom arms, mixing desk, headphones, control room window in the back. Wooden acoustic walls, thin blue light strips, dark professional mood, realistic photograph.'],
  ['im-scene', 'decors', 'Grande scène', '', '/plateaux/scene.webp',
    'Une grande scène de conférence, sans personne : tapis rond rouge, deux fauteuils caramel et une petite table, écran géant aux couleurs violet et orange au fond, panneaux de bois sculpté, projecteurs. Vue depuis le public, photo réaliste.',
    'A large conference stage with nobody on it: round red carpet, two caramel armchairs and a small table, giant screen in purple and orange behind, carved wood panels, spotlights. Seen from the audience, realistic photograph.'],
  ['im-tele', 'decors', 'Plateau télé', '', '/plateaux/tv.webp',
    'Un plateau de journal télévisé, sans personne : long bureau noir courbé souligné d’une ligne de lumière, deux chaises, mur d’écrans violet et orange, sol brillant, projecteurs au plafond. Photo réaliste, vue de face.',
    'A TV news set with nobody in it: long curved black desk with a light strip, two chairs, purple and orange video wall, glossy floor, ceiling spotlights. Realistic photograph, front view.'],
  ['im-bureau', 'decors', 'Bureau lumineux', '', '/plateaux/bureau.webp',
    'Un bureau clair et moderne, sans personne : table en bois, chaises vertes, plantes, grande baie vitrée avec vue sur une ville africaine et ses palmiers. Lumière naturelle du matin, tons doux, photo réaliste.',
    'A bright modern office with nobody in it: wooden table, green chairs, plants, large window overlooking an African city with palm trees. Natural morning light, soft tones, realistic photograph.'],
]

const costOf = (m) => (m.tool === 'editor'
  ? toolCost(findTool('editor'), { model: m.model, resolution: m.res, ratio: m.ratio, prompt: m.text, images: Array(m.photos).fill('fichier') })
  : imageCost(findModel(IMAGE_MODELS, m.model), m.res, 1))

/** Tuiles des images à refaire : { id, name, group, need, cost, img, kind: 'image', tool, model, res, ratio, text, en, photos } ; `values` : les champs de l'Éditeur. */
export const IMAGE_STARTS = LIST.map(([id, group, name, need, img, text, en, more]) => {
  const m = { id, name, group, need, img, text, en, kind: 'image', words: '', photos: need ? 1 : 0, ...SET[group], ...more }
  return { ...m, cost: costOf(m), ...(m.tool === 'editor' ? { values: { model: m.model, prompt: text, resolution: m.res, ratio: m.ratio } } : {}) }
})
