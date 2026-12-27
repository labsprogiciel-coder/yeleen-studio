import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { findTool, toolCost, toolInput, toolCheck } from '../src/tools.js'
import { VOICES, CONTE_VOICE_DEFAULT, FACELESS_VOICE_DEFAULT, voiceDefaultFor } from '../src/voices.js'
import {
  CONTE_STILLS_STYLE_TEXT, CONTE_STYLE_TEXT, clipStyleText, isVolumeStyle, stillsStyleText, PUB_STYLES, PUB_STYLE_TEXT, pubStyleId,
  FACELESS_STYLE_TEXT, STILLS_ENGINE, STILLS_GAP_MS, STILLS_IMAGES_PER_PART, STILLS_MIN_IMAGE_MS, STILLS_NARRATION_MAX, STILLS_SECONDS,
  STILLS_SHOTS, STILLS_STYLE_TEXT, STILLS_TAIL_MS, composeCost, composeInputs, composePayload, imagePrompt, imageSlots, imageSubstitutes, legacyImagePrompt, legacyStillsScene,
  isStills, narrationLength, narrationOf, parseStillsModel, partBlocks, stillsImageCost, stillsImageJob, stillsModelId, stillsModelView,
  stillsPartsIssue, stillsPlan, stillsQuote, stillsQuotes, stillsScene, stillsSeed, stillsTimeline, stillsVoice, stillsVoiceCost,
  stillsVoiceJob, timelineIssue,
} from '../src/stills.js'

const sum = (xs) => xs.reduce((a, b) => a + b, 0)

test('devis : le tableau du design à 1K et 2K, 16:9 comme 9:16, sans dépendre du script', () => {
  const want = { 180: [64.9, 90.1], 300: [108.2, 150.2], 480: [173.2, 240.4], 600: [216.5, 300.5] }
  for (const [secs, [k1, k2]] of Object.entries(want)) {
    assert.equal(stillsPlan({ seconds: Number(secs), resolution: '1K' }).cost, k1, `${secs} 1K`)
    assert.equal(stillsPlan({ seconds: Number(secs), resolution: '2K' }).cost, k2, `${secs} 2K`)
  }
  assert.equal(stillsImageCost('1K'), 2.9)
  assert.equal(stillsImageCost('2K'), 4.3)
  assert.equal(stillsVoiceCost(), 3.6) // toujours un bloc de 1 000 caractères
  assert.deepEqual([180, 300, 480, 600].map(composeCost), [1.9, 3.2, 5.2, 6.5])
  for (const s of STILLS_SECONDS) assert.equal(composeCost(s), toolCost(findTool(STILLS_ENGINE.compose), { seconds: s }), String(s))
})

test('plan : P parties de 60 s, K images et une voix chacune, un assemblage ; items = P × (K + 1)', () => {
  const p = stillsPlan({ seconds: 480, resolution: '1K' })
  assert.equal(p.ok, true)
  assert.equal(p.engine, 'stills')
  assert.equal(p.parts.length, 8)
  assert.equal(p.items, 8 * (STILLS_IMAGES_PER_PART + 1))
  assert.equal(p.images, 48)
  assert.equal(p.voices, 8)
  for (const part of p.parts) {
    assert.equal(part.secs, 60)
    assert.deepEqual(part.voice, { cost: 3.6 })
    assert.equal(part.images.length, STILLS_IMAGES_PER_PART)
    assert.ok(part.images.every((i) => i.cost === 2.9))
  }
  assert.deepEqual(p.compose, { cost: 5.2 })
  assert.equal(stillsPlan({ seconds: 600, resolution: '2K' }).items, 70)
  assert.deepEqual(stillsPlan({ seconds: 300, resolution: '4K' }), { ok: false, error: 'unsupported_resolution' })
  assert.deepEqual(stillsPlan({ seconds: 120, resolution: '1K' }), { ok: false, error: 'invalid_duration' })
  assert.deepEqual(stillsPlan({ seconds: 900, resolution: '1K' }), { ok: false, error: 'invalid_duration' })
  assert.deepEqual(stillsPlan(), { ok: false, error: 'unsupported_resolution' })
})

test('devis résumé, par résolution', () => {
  assert.deepEqual(stillsQuote({ seconds: 180, resolution: '1K' }), { ok: true, cost: 64.9, parts: 3, images: 18, voices: 3, items: 21 })
  assert.deepEqual(stillsQuote({ seconds: 240, resolution: '1K' }), { ok: false, error: 'invalid_duration', cost: null, parts: 0, images: 0, voices: 0, items: 0 })
  const q = stillsQuotes(600)
  assert.deepEqual(Object.keys(q), ['1K', '2K'])
  assert.equal(q['1K'].cost, 216.5)
  assert.equal(q['2K'].cost, 300.5)
})

test('identifiant de modèle : « stills » seul ou « stills:<voix> », voix connue seulement', () => {
  assert.equal(isStills('stills'), true) // choix du site (« Écrire le script avec l'IA »)
  assert.equal(isStills('stills:Brian'), true)
  assert.equal(isStills('stills:Inconnu'), true) // le moteur, même si la voix est refusée au lancement
  for (const id of ['happy-wan', 'stillsBrian', 'stills2', '', null, undefined, 42]) assert.equal(isStills(id), false, String(id))
  for (const v of VOICES) {
    assert.equal(stillsModelId(v.id), `stills:${v.id}`)
    assert.deepEqual(parseStillsModel(stillsModelId(v.id)), { id: 'stills', voice: v.id })
  }
  assert.deepEqual(parseStillsModel('stills'), { id: 'stills', voice: null })
  assert.equal(parseStillsModel('stills:Inconnu'), null)
  assert.equal(parseStillsModel('stills:brian'), null) // la casse compte
  assert.equal(parseStillsModel('happy-wan'), null)
  assert.equal(FACELESS_VOICE_DEFAULT, 'Brian')
  assert.equal(stillsModelId(''), 'stills:Brian') // narrateur sans voix choisie
  assert.equal(stillsModelId('Inconnu'), 'stills:Brian')
  assert.equal(stillsVoice('George'), 'George')
  assert.equal(stillsVoice(undefined), 'Brian')
})

test('voix par défaut du conte animé : George ; la vidéo faceless garde Brian', () => {
  assert.equal(CONTE_VOICE_DEFAULT, 'George')
  assert.ok(VOICES.some((v) => v.id === CONTE_VOICE_DEFAULT))
  assert.equal(voiceDefaultFor('conte'), 'George')
  for (const kind of ['faceless', 'podcast', undefined]) assert.equal(voiceDefaultFor(kind), 'Brian', String(kind))
  assert.equal(stillsVoice('', 'conte'), 'George')
  assert.equal(stillsVoice('Inconnu', 'conte'), 'George')
  assert.equal(stillsVoice('Sarah', 'conte'), 'Sarah') // voix connue : celle de la production
  assert.equal(stillsVoice('', 'faceless'), 'Brian')
  assert.equal(stillsModelId('', 'conte'), 'stills:George')
  assert.equal(stillsModelId('Rachel', 'conte'), 'stills:Rachel')
})

test('vue du choix « Images + voix off »', () => {
  const v = stillsModelView()
  assert.deepEqual(v, {
    id: 'stills', engine: 'stills', name: 'Images + voix off', tagline: 'Nano Banana 2 + ElevenLabs', provider: 'fal',
    resolutions: ['1K', '2K'], resolutionLabels: { '1K': 'Standard', '2K': 'HD' }, defaultResolution: '1K',
    perPart: { images: 6, secs: 60 }, seconds: [180, 300, 480, 600], voices: VOICES.map((x) => x.id), voiceDefault: 'Brian',
  })
  v.resolutions.push('4K')
  assert.deepEqual(stillsModelView().resolutions, ['1K', '2K']) // une copie à chaque appel
  assert.deepEqual(stillsModelView('faceless'), stillsModelView())
})

test('vue du choix « Images + voix off » pour un conte animé : 3 et 5 min, George par défaut', () => {
  const v = stillsModelView('conte')
  assert.deepEqual(v, { ...stillsModelView(), seconds: [180, 300], voiceDefault: 'George' })
  v.seconds.push(600)
  assert.deepEqual(stillsModelView('conte').seconds, [180, 300]) // une copie à chaque appel
  assert.deepEqual(stillsModelView('podcast').seconds, [])
})

test('graine : entier signé 32 bits positif, stable pour une exécution', () => {
  assert.equal(stillsSeed('ffffffff-1111-2222-3333-444444444444'), 0x7fffffff)
  assert.equal(stillsSeed('0000002a-aaaa'), 42)
  const s = stillsSeed('run-pas-hexa')
  assert.ok(Number.isInteger(s) && s >= 0 && s <= 0x7fffffff)
  assert.equal(stillsSeed('run-pas-hexa'), s)
  assert.notEqual(stillsSeed('autre-run'), s)
  assert.ok(stillsSeed('') >= 0)
})

const PART = `[Partie 3]
(Caravane de dromadaires dans le désert au coucher du soleil, vue de loin)
Narrateur : En 1324, une caravane quitte Niani.
Narrateur : Elle emporte des tonnes d'or. [chuchote]
(Carte ancienne du Sahel, routes tracées à l'encre)

Narrateur : Le voyage durera des mois.
Awa : Une seule voix lit tout.
Une question : laquelle ?`

test('blocs d’une partie : lignes d’images, narration sans orateur ni crochets, marqueurs ignorés', () => {
  assert.deepEqual(partBlocks(PART), [
    { image: 'Caravane de dromadaires dans le désert au coucher du soleil, vue de loin', narration: 'En 1324, une caravane quitte Niani.\nElle emporte des tonnes d\'or.' },
    { image: 'Carte ancienne du Sahel, routes tracées à l\'encre', narration: 'Le voyage durera des mois.\nUne seule voix lit tout.\nUne question : laquelle ?' },
  ])
  assert.equal(narrationOf(PART), 'En 1324, une caravane quitte Niani.\nElle emporte des tonnes d\'or.\nLe voyage durera des mois.\nUne seule voix lit tout.\nUne question : laquelle ?')
  assert.equal(narrationLength(PART), [...narrationOf(PART)].length)
  // Narration avant toute image ; image et texte sur la même ligne ; parenthèses imbriquées ; image vide ; crochets seuls.
  assert.deepEqual(partBlocks('Narrateur : Il était une fois.\n(Plan (large) du fleuve)\n(Marché) Narrateur : Le marché s’éveille.\n()\n[musique]\n## Partie 2'), [
    { image: null, narration: 'Il était une fois.' },
    { image: 'Plan (large) du fleuve', narration: '' },
    { image: 'Marché', narration: 'Le marché s’éveille.' },
  ])
  assert.deepEqual(partBlocks(''), [])
  assert.deepEqual(partBlocks(null), [])
  assert.equal(narrationOf('(Seulement une image)'), '')
  assert.equal(narrationOf('Narrateur : un [rire] deux ] trois ['), 'un deux trois')
  assert.equal(narrationOf('narratrice : bonjour\nVoix off : au revoir'), 'bonjour\nau revoir')
})

test('parties à lancer : narration vide ou plus longue que 1 000 caractères refusée', () => {
  const ok = `(Image)\nNarrateur : ${'a'.repeat(STILLS_NARRATION_MAX)}`
  assert.equal(stillsPartsIssue([ok, '(Image)\nNarrateur : court']), null)
  assert.deepEqual(stillsPartsIssue([ok, '(Image seule)']), { error: 'part_empty', part: 1 })
  assert.deepEqual(stillsPartsIssue([`${ok}b`]), { error: 'part_too_long', part: 0, max: 1000 })
  assert.equal(stillsPartsIssue([]), null)
})

test('images d’une partie : exactement K, poids = narration de la partie', () => {
  const blocks = (ws) => ws.map((w, i) => ({ image: `scène ${i}`, narration: 'x'.repeat(w) }))
  // Plus de blocs que d'images : groupes contigus de narration proche, première ligne de chaque groupe.
  const many = imageSlots(blocks([100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100]), 6)
  assert.equal(many.length, 6)
  assert.deepEqual(many.map((s) => s.line), ['scène 0', 'scène 2', 'scène 4', 'scène 6', 'scène 8', 'scène 10'])
  assert.ok(many.every((s) => s.w === 200 && s.shot === null))
  const uneven = imageSlots(blocks([500, 10, 10, 10, 10, 10, 10, 50]), 6)
  assert.equal(uneven.length, 6)
  assert.equal(sum(uneven.map((s) => s.w)), 610)
  assert.equal(uneven[0].line, 'scène 0')
  assert.equal(new Set(uneven.map((s) => s.line)).size, 6) // chaque groupe a au moins un bloc
  // Exactement K blocs : une image chacun.
  assert.deepEqual(imageSlots(blocks([1, 2, 3, 4, 5, 6]), 6).map((s) => [s.line, s.w]), [0, 1, 2, 3, 4, 5].map((i) => [`scène ${i}`, i + 1]))
  // Moins de blocs que d'images : au prorata, au moins une par bloc, cadrages différents dans un même bloc.
  const few = imageSlots(blocks([600, 200]), 6)
  assert.equal(few.length, 6)
  assert.deepEqual(few.map((s) => s.line), ['scène 0', 'scène 0', 'scène 0', 'scène 0', 'scène 0', 'scène 1'].map((x) => x))
  assert.equal(sum(few.map((s) => s.w)), 800)
  assert.equal(new Set(few.filter((s) => s.line === 'scène 0').map((s) => s.shot)).size, 5)
  assert.ok(few.filter((s) => s.line === 'scène 0').every((s) => STILLS_SHOTS.includes(s.shot)))
  assert.equal(few[5].shot, null) // seule image de son bloc
  const tiny = imageSlots(blocks([1000, 1]), 6) // un bloc minuscule garde son image
  assert.deepEqual(tiny.map((s) => s.line).filter((l) => l === 'scène 1'), ['scène 1'])
  const one = imageSlots(blocks([300]), 6)
  assert.equal(one.length, 6)
  assert.deepEqual(one.map((s) => s.shot), STILLS_SHOTS)
  assert.ok(Math.abs(sum(one.map((s) => s.w)) - 300) < 1e-9)
  // Narration sans image : comptée pour le bloc d'images voisin.
  const lead = imageSlots([{ image: null, narration: 'x'.repeat(50) }, ...blocks([100])], 1)
  assert.deepEqual(lead, [{ line: 'scène 0', shot: null, w: 150 }])
  const tail = imageSlots([...blocks([100]), { image: null, narration: 'y'.repeat(20) }], 1)
  assert.equal(tail[0].w, 120)
  // Aucune ligne d'images : la scène de repli, des cadrages tous différents.
  const none = imageSlots([{ image: null, narration: 'z'.repeat(60) }], 6, 'Le Mali : l’empire de l’or')
  assert.equal(none.length, 6)
  assert.ok(none.every((s) => s.line === 'Le Mali : l’empire de l’or' && s.w === 10))
  assert.equal(new Set(none.map((s) => s.shot)).size, 6)
  assert.equal(imageSlots([], 6).length, 6)
  // Poids nuls (images sans narration) : toujours K images.
  assert.equal(imageSlots(blocks([0, 0, 0, 0, 0, 0, 0]), 6).length, 6)
  assert.equal(imageSlots(blocks([0, 0]), 6).length, 6)
})

test('scène de repli : titre de la vidéo et début du concept', () => {
  assert.equal(stillsScene({ data: { concept: 'Les grands empires\nd’Afrique de l’Ouest.' } }, { title: 'Mansa Musa' }), 'Mansa Musa : Les grands empires d’Afrique de l’Ouest.')
  assert.equal(stillsScene({ data: {} }, { title: ' Soundiata ' }), 'Soundiata')
  assert.equal([...stillsScene({ data: { concept: 'x'.repeat(500) } }, {})].length, 160)
  // Vidéo ou conte fait seul, à partir d'une idée (le résumé), sans titre ni concept : la scène n'est pas vide.
  assert.equal(stillsScene({ data: { concept: '' } }, { title: '', summary: ' Leuk le lièvre rend\nl’eau du puits au village. ' }), 'Leuk le lièvre rend l’eau du puits au village.')
  assert.equal(stillsScene({ data: { concept: 'Contes de la savane.' } }, { title: 'Leuk', summary: 'Il partage l’eau.' }), 'Leuk : Il partage l’eau. Contes de la savane.')
  assert.equal(stillsScene({ data: { concept: 'Contes de la savane.' } }, { title: '', summary: 'Leuk partage l’eau' }), 'Leuk partage l’eau : Contes de la savane.')
  assert.equal(stillsScene({ data: {} }, {}), '')
  const express = imageSlots([{ image: null, narration: 'Il était une fois.' }], 6, stillsScene({ data: { concept: '' } }, { title: '', summary: 'Leuk rend l’eau du puits.' }))
  assert.ok(express.every((s) => s.line === 'Leuk rend l’eau du puits.'))
})

const production = { title: 'Empires d’Afrique', kind: 'faceless', data: { style: 'gravure', format: { ratio: '9:16' }, concept: 'Histoire' } }

test('texte d’une image : scène, cadrage, style d’image fixe, aucun visage ni texte, cadre', () => {
  const p = imagePrompt({ production, ep: { title: 'Mansa Musa' }, line: 'caravane dans le désert, vue de loin.', shot: 'plan large' })
  assert.equal(p, [
    'Caravane dans le désert, vue de loin. Plan large.',
    `Style : ${STILLS_STYLE_TEXT.gravure}.`,
    'Image fixe pour un documentaire raconté « Empires d’Afrique » : Mansa Musa.',
    'Aucun visage visible (personnages de dos, en silhouette, de loin ou hors champ). Aucun texte, aucune lettre, aucun logo, aucun filigrane.',
    'Cadre vertical 9:16.',
  ].join('\n'))
  const h = imagePrompt({ production: { title: '', data: { style: 'inconnu' } }, ep: {}, line: 'Le fleuve Niger', shot: null, ratio: '16:9' })
  assert.match(h, /^Le fleuve Niger\.\n/)
  assert.match(h, new RegExp(`Style : ${STILLS_STYLE_TEXT.peinture}\\.`))
  // Sans nom de série : le titre de la vidéo seul ; sans l'un ni l'autre, rien (jamais « Sans titre » ni de guillemets vides).
  assert.match(h, /\nImage fixe pour un documentaire raconté\.\n/)
  const alone = imagePrompt({ production: { title: ' ', kind: 'faceless', data: {} }, ep: { title: 'Mansa Musa' }, line: 'Le fleuve Niger', ratio: '16:9' })
  assert.match(alone, /\nImage fixe pour un documentaire raconté « Mansa Musa »\.\n/)
  const tale = { title: '', kind: 'conte', data: { style: 'album' } }
  assert.match(imagePrompt({ production: tale, ep: { title: 'Leuk et le puits' }, line: 'le puits', ratio: '16:9' }), /\nIllustration fixe pour un conte raconté aux enfants « Leuk et le puits »\.\n/)
  assert.match(imagePrompt({ production: tale, ep: { title: '' }, line: 'le puits', ratio: '16:9' }), /\nIllustration fixe pour un conte raconté aux enfants\.\n/)
  for (const p of [h, alone, imagePrompt({ production: tale, ep: {}, line: 'le puits' })]) assert.doesNotMatch(p, /Sans titre|«\s*»/)
  // Animation au récit « Libre » : une histoire racontée, sans public d'enfants imposé, avec le même style d'illustration ; « conte » inchangé.
  const libre = { ...tale, data: { ...tale.data, recit: 'libre' } }
  assert.equal(imagePrompt({ production: libre, ep: { title: 'Le pont' }, line: 'un pont de lianes', ratio: '16:9' }), [
    'Un pont de lianes.',
    `Style : ${stillsStyleText('conte', 'album')}.`,
    'Illustration fixe pour une histoire animée racontée « Le pont ».',
    'Personnages dessinés ou illustrés, jamais photoréalistes. Aucun texte, aucune lettre, aucun logo, aucun filigrane.',
    'Cadre horizontal 16:9.',
  ].join('\n'))
  assert.doesNotMatch(imagePrompt({ production: libre, ep: {}, line: 'le puits' }), /enfants|\bconte\b|effrayant/)
  assert.equal(imagePrompt({ production: { ...tale, data: { ...tale.data, recit: 'conte' } }, ep: { title: 'T' }, line: 'le puits' }), imagePrompt({ production: tale, ep: { title: 'T' }, line: 'le puits' }))
  assert.match(h, /Cadre horizontal 16:9\.$/)
  assert.ok(!imagePrompt({ production, ep: {}, line: 'a@b' }).includes('@'))
  assert.ok(imagePrompt({ production, ep: {}, line: '', shot: null }).startsWith('Style : '))
})

const conte = { title: 'Contes de la savane', kind: 'conte', data: { style: 'album', format: { ratio: '16:9' }, concept: 'Leuk le lièvre' } }

test('texte d’une image d’un conte animé : illustration pour enfants, personnages dessinés, aucun texte', () => {
  const p = imagePrompt({ production: conte, ep: { title: 'Leuk et le puits magique' }, line: 'le lièvre au bord du puits', shot: 'plan large' })
  assert.equal(p, [
    'Le lièvre au bord du puits. Plan large.',
    `Style : ${CONTE_STILLS_STYLE_TEXT.album}.`,
    'Illustration fixe pour un conte raconté aux enfants « Contes de la savane » : Leuk et le puits magique.',
    'Personnages dessinés (animaux du conte ou personnages illustrés), jamais photoréalistes, doux et rassurants ; rien d’effrayant ni de violent. Aucun texte, aucune lettre, aucun logo, aucun filigrane.',
    'Cadre horizontal 16:9.',
  ].join('\n'))
  assert.match(p, /Illustration fixe pour un conte/)
  assert.match(p, /Aucun texte/)
  assert.doesNotMatch(p, /Aucun visage/)
  assert.doesNotMatch(p, /documentaire/)
  // Style inconnu ou d'un autre format : repli aquarelle, jamais un texte faceless.
  for (const style of ['inconnu', 'peinture', 'anim2d', 'toString', undefined]) {
    const h = imagePrompt({ production: { ...conte, data: { style, format: { ratio: '9:16' } } }, ep: {}, line: 'Bouki', shot: null })
    assert.match(h, new RegExp(`Style : ${CONTE_STILLS_STYLE_TEXT.aquarelle}\\.`), String(style))
    assert.match(h, /« Contes de la savane »\.\n/)
    assert.match(h, /Cadre vertical 9:16\.$/)
  }
  assert.ok(!imagePrompt({ production: conte, ep: {}, line: 'a@b' }).includes('@'))
})

test('anciennes formules (avant « Départ express ») : texte d’une image et scène de repli inchangés, pour reconnaître les images déjà faites', () => {
  // Les textes exacts de l’ancien code (commit eba0ca3) : « Sans titre » sans nom de série, scène sans le résumé.
  const unnamed = { title: '', kind: 'faceless', data: { style: 'gravure', format: { ratio: '9:16' }, concept: 'Les grands empires.' } }
  assert.equal(legacyImagePrompt({ production: unnamed, ep: { title: 'Soundiata', summary: 'Le lion du Mandé.' }, line: 'le fleuve', shot: 'plan large' }), [
    'Le fleuve. Plan large.',
    `Style : ${STILLS_STYLE_TEXT.gravure}.`,
    'Image fixe pour un documentaire raconté « Sans titre » : Soundiata.',
    'Aucun visage visible (personnages de dos, en silhouette, de loin ou hors champ). Aucun texte, aucune lettre, aucun logo, aucun filigrane.',
    'Cadre vertical 9:16.',
  ].join('\n'))
  assert.match(legacyImagePrompt({ production: unnamed, ep: {}, line: 'le fleuve' }), /\nImage fixe pour un documentaire raconté « Sans titre »\.\n/)
  assert.match(legacyImagePrompt({ production: { ...conte, title: ' ' }, ep: { title: 'Leuk' }, line: 'le puits' }), /\nIllustration fixe pour un conte raconté aux enfants « Sans titre » : Leuk\.\n/)
  assert.equal(legacyStillsScene({ data: { concept: 'Contes de la savane.' } }, { title: 'Leuk', summary: 'Il partage l’eau.' }), 'Leuk : Contes de la savane.')
  assert.equal(legacyStillsScene({ data: {} }, { title: '', summary: 'Leuk partage l’eau' }), '')
  assert.equal([...legacyStillsScene({ data: { concept: 'x'.repeat(500) } }, {})].length, 160)
  // Série nommée et vidéo titrée : les deux formules donnent le même texte (rien n’a changé pour ces images).
  for (const ep of [{ title: 'Leuk et le puits magique' }, {}]) {
    const args = { production: conte, ep, line: 'le lièvre', shot: 'plan large' }
    assert.equal(legacyImagePrompt(args), imagePrompt(args))
    assert.equal(legacyImagePrompt({ ...args, production }), imagePrompt({ ...args, production }))
  }
  assert.equal(legacyStillsScene(production, { title: 'Mansa Musa' }), stillsScene(production, { title: 'Mansa Musa' }))
})

test('styles : textes des clips inchangés, textes d’images fixes sans animation', () => {
  // Les textes du moteur clips partent dans les prompts des clips : à l'octet près ceux de la v1.
  assert.deepEqual(FACELESS_STYLE_TEXT, {
    peinture: 'peinture historique animée : tableaux qui prennent vie, lumière dorée, grain de toile',
    gravure: 'gravure ancienne animée : encre et papier jauni, traits fins',
    cinema: 'images de cinéma réalistes : paysages, désert, foules vues de loin, objets en gros plan',
    anim2d: 'animation 2D : aplats de couleurs, personnages vus de dos ou en silhouette',
    papier: 'papier découpé : collages en couches, motifs bogolan',
  })
  assert.deepEqual(Object.keys(STILLS_STYLE_TEXT), Object.keys(FACELESS_STYLE_TEXT))
  for (const t of Object.values(STILLS_STYLE_TEXT)) assert.doesNotMatch(t, /anim|prennent vie|mouvement/i, t)
})

test('styles du conte animé : mêmes identifiants en clips et en images fixes, images fixes sans animation, repli aquarelle', () => {
  const ids = ['dessin2d', 'anime', 'chibi', 'bd', 'retro', 'dessin3d', 'pate', 'aquarelle', 'album', 'decoupage', 'pastel', 'ombres']
  assert.deepEqual(Object.keys(CONTE_STYLE_TEXT), ids)
  assert.deepEqual(Object.keys(CONTE_STILLS_STYLE_TEXT), ids)
  for (const t of Object.values(CONTE_STILLS_STYLE_TEXT)) assert.doesNotMatch(t, /anim|prennent vie|mouvement/i, t)
  for (const id of ids) {
    assert.equal(clipStyleText('conte', id), CONTE_STYLE_TEXT[id])
    assert.equal(stillsStyleText('conte', id), CONTE_STILLS_STYLE_TEXT[id])
  }
  for (const id of ['peinture', 'inconnu', 'constructor', undefined]) {
    assert.equal(clipStyleText('conte', id), CONTE_STYLE_TEXT.aquarelle, String(id))
    assert.equal(stillsStyleText('conte', id), CONTE_STILLS_STYLE_TEXT.aquarelle, String(id))
  }
  // Pub : sept styles, le premier par défaut ; ceux d'avant deviennent le plus proche. Aucun ne demande de texte à l'écran.
  assert.deepEqual(PUB_STYLES, ['spot', 'ugc', 'demo', 'motion', 'temoin', 'coulisses', 'histoire'])
  for (const id of PUB_STYLES) {
    assert.deepEqual([pubStyleId(id), clipStyleText('pub', id)], [id, PUB_STYLE_TEXT[id]])
    assert.doesNotMatch(PUB_STYLE_TEXT[id], /texte|titre|typographie/i, id)
  }
  assert.deepEqual(['tele', 'studio', 'rue', 'anim'].map(pubStyleId), ['spot', 'spot', 'ugc', 'motion'])
  assert.equal(clipStyleText('pub', 'tele'), PUB_STYLE_TEXT.spot)
  for (const id of ['inconnu', 'constructor', undefined, null, 3]) assert.deepEqual([pubStyleId(id), clipStyleText('pub', id)], [undefined, PUB_STYLE_TEXT.spot], String(id))
  // Vidéo faceless : les textes et le repli peinture d'avant.
  for (const id of Object.keys(FACELESS_STYLE_TEXT)) {
    assert.equal(clipStyleText('faceless', id), FACELESS_STYLE_TEXT[id])
    assert.equal(stillsStyleText('faceless', id), STILLS_STYLE_TEXT[id])
  }
  assert.equal(clipStyleText('faceless', 'aquarelle'), FACELESS_STYLE_TEXT.peinture)
  assert.equal(stillsStyleText('faceless', 'inconnu'), STILLS_STYLE_TEXT.peinture)
})

test('styles d’animation en volume : ni « dessinés » ni « illustration » ; le rétro sans caricature ; les cinq d’avant inchangés', () => {
  assert.deepEqual(Object.keys(CONTE_STYLE_TEXT).filter(isVolumeStyle), ['dessin3d', 'pate'])
  for (const recit of ['conte', 'libre']) {
    for (const style of Object.keys(CONTE_STYLE_TEXT)) {
      const p = imagePrompt({ production: { ...conte, data: { style, recit, format: { ratio: '16:9' } } }, ep: { title: 'T' }, line: 'Bouki', shot: null })
      assert.match(p, isVolumeStyle(style) ? /\nImage fixe pour .*\nPersonnages stylisés en volume/ : /\nIllustration fixe pour .*\nPersonnages dessinés/, `${recit} ${style}`)
      assert.match(p, /jamais photoréalistes/)
      if (isVolumeStyle(style)) assert.doesNotMatch(p, /dessinés|illustr/i, style)
    }
  }
  for (const map of [CONTE_STYLE_TEXT, CONTE_STILLS_STYLE_TEXT]) assert.match(map.retro, /visages naturels et expressifs, jamais caricaturés/)
  // Dans l'empreinte des images déjà faites (episode_parts.text_hash) : un mot changé referait payer les images d'une reprise.
  assert.equal(createHash('sha256').update(['aquarelle', 'album', 'decoupage', 'pastel', 'ombres'].map((k) => `${CONTE_STYLE_TEXT[k]}\n${CONTE_STILLS_STYLE_TEXT[k]}`).join('\n')).digest('hex').slice(0, 16), 'cb57b9f1ea4a9a0e')
})

test('demandes de génération : une image Nano Banana 2 en jpeg, une voix ElevenLabs v3 en français', () => {
  assert.deepEqual(stillsImageJob({ prompt: 'p', ratio: '16:9', resolution: '2K', seed: 7 }), { kind: 'image', modelId: 'nano-banana-2', prompt: 'p', ratio: '16:9', resolution: '2K', count: 1, seed: 7, outputFormat: 'jpeg' })
  assert.deepEqual(stillsVoiceJob({ text: 'Bonjour.', voice: 'George' }), { kind: 'audio', modelId: 'eleven-v3', prompt: 'Bonjour.', voice: 'George', language: 'fr' })
  assert.equal(stillsVoiceJob({ text: 'x', voice: '' }).voice, 'Brian')
})

test('images échouées : remplacées par la plus proche de la même partie, 20 % au plus, une réussie par partie', () => {
  const row = (fails = []) => Array.from({ length: 6 }, (_, k) => !fails.includes(k))
  const ok = imageSubstitutes([row([0]), row([2, 3]), row([5]), row()])
  assert.deepEqual(ok, { ok: true, replaced: 4, use: [[1, 1, 2, 3, 4, 5], [0, 1, 1, 4, 4, 5], [0, 1, 2, 3, 4, 4], [0, 1, 2, 3, 4, 5]] })
  assert.deepEqual(imageSubstitutes([row([0, 1, 2, 3, 4, 5]), row(), row(), row(), row(), row()]), { ok: false, part: 0, reason: 'part' })
  // 3 parties (18 images) : 3 échecs passent, 4 non.
  assert.equal(imageSubstitutes([row([0, 1]), row([0]), row()]).ok, true)
  assert.deepEqual(imageSubstitutes([row(), row([0, 1]), row([3, 4])]), { ok: false, part: 1, reason: 'tolerance' })
  // 10 parties (60 images) : 12 passent, 13 non.
  const ten = (n) => Array.from({ length: 10 }, (_, p) => row(p < n ? [0] : []))
  assert.equal(imageSubstitutes([...ten(12).slice(0, 8), row([0, 1]), row([0, 1])]).ok, true)
  assert.equal(imageSubstitutes([...ten(10).slice(0, 7), row([0, 1]), row([0, 1]), row([0, 1, 2])]).ok, false)
  assert.deepEqual(imageSubstitutes([row()]), { ok: true, replaced: 0, use: [[0, 1, 2, 3, 4, 5]] })
})

const parts3 = () => [
  { ms: 58840, voiceUrl: 'v0', images: [1, 2, 3, 4, 5, 6].map((i) => ({ url: `a${i}`, w: 100 })) },
  { ms: 61234.2, voiceUrl: 'v1', images: [{ url: 'b1', w: 300 }, { url: 'b2', w: 100 }, { url: 'b2', w: 100 }, { url: 'b3', w: 5 }, { url: 'b4', w: 200 }, { url: 'b5', w: 295 }] },
  { ms: 45000, voiceUrl: 'v2', images: [{ url: 'c1', w: 0 }, { url: 'c2', w: 0 }] },
]

test('chronologie : images bout à bout sur [0, total], voix au début de chaque partie, pause et fin, ms entières', () => {
  const tl = stillsTimeline(parts3())
  const total = 58840 + 61235 + 45000 + 2 * STILLS_GAP_MS + STILLS_TAIL_MS
  assert.equal(tl.total, total)
  assert.deepEqual(tl.audios, [
    { url: 'v0', timestamp: 0, duration: 58840 },
    { url: 'v1', timestamp: 58840 + STILLS_GAP_MS, duration: 61235 }, // arrondi au-dessus
    { url: 'v2', timestamp: 58840 + 61235 + 2 * STILLS_GAP_MS, duration: 45000 },
  ])
  let t = 0
  for (const k of tl.images) {
    assert.equal(k.timestamp, t)
    assert.ok(Number.isInteger(k.duration) && k.duration >= STILLS_MIN_IMAGE_MS, JSON.stringify(k))
    t += k.duration
  }
  assert.equal(t, total)
  for (let i = 1; i < tl.images.length; i++) assert.notEqual(tl.images[i].url, tl.images[i - 1].url) // mêmes adresses fusionnées
  // Partie 1 : six images égales sur ms + GAP, le reste de l'arrondi à la dernière.
  assert.deepEqual(tl.images.slice(0, 6).map((k) => k.duration), [9873, 9873, 9873, 9873, 9873, 9875])
  // Partie 2 : b2 deux fois de suite → une seule image ; b3 (moins de 1,5 s) fondue dans la précédente.
  const p2 = tl.images.filter((k) => k.url.startsWith('b'))
  assert.deepEqual(p2.map((k) => k.url), ['b1', 'b2', 'b4', 'b5'])
  assert.equal(p2[0].timestamp, 58840 + STILLS_GAP_MS)
  assert.equal(sum(p2.map((k) => k.duration)), 61235 + STILLS_GAP_MS)
  // Partie 3 : poids nuls → parts égales ; la dernière image tient jusqu'à la fin (TAIL).
  const p3 = tl.images.filter((k) => k.url.startsWith('c'))
  assert.deepEqual(p3.map((k) => k.duration), [22900, 22900])
  assert.equal(p3[1].timestamp + p3[1].duration, total)
})

test('chronologie : entrées refusées, image courte en tête, voisines identiques entre deux parties', () => {
  assert.equal(stillsTimeline([]), null)
  assert.equal(stillsTimeline(null), null)
  assert.equal(stillsTimeline([{ ms: 0, voiceUrl: 'v', images: [{ url: 'a', w: 1 }] }]), null)
  assert.equal(stillsTimeline([{ ms: 1000, voiceUrl: '', images: [{ url: 'a', w: 1 }] }]), null)
  assert.equal(stillsTimeline([{ ms: 1000, voiceUrl: 'v', images: [] }]), null)
  assert.equal(stillsTimeline([{ ms: 1000, voiceUrl: 'v', images: [{ url: null, w: 1 }] }]), null)
  assert.equal(stillsTimeline([{ ms: 'x', voiceUrl: 'v', images: [{ url: 'a', w: 1 }] }]), null)
  const head = stillsTimeline([{ ms: 20000, voiceUrl: 'v', images: [{ url: 'a', w: 1 }, { url: 'b', w: 99 }] }])
  assert.deepEqual(head.images, [{ url: 'b', timestamp: 0, duration: 20000 + STILLS_TAIL_MS }])
  const join = stillsTimeline([{ ms: 10000, voiceUrl: 'v', images: [{ url: 'a', w: 1 }] }, { ms: 10000, voiceUrl: 'w', images: [{ url: 'a', w: 1 }] }], { gap: 0, tail: 0 })
  assert.deepEqual(join.images, [{ url: 'a', timestamp: 0, duration: 20000 }])
  const short = stillsTimeline([{ ms: 1000, voiceUrl: 'v', images: [{ url: 'a', w: 1 }, { url: 'b', w: 1 }] }], { tail: 0 })
  assert.deepEqual(short.images, [{ url: 'b', timestamp: 0, duration: 1000 }]) // une partie très courte : une seule image (la première fondue dans la suivante)
})

test('assemblage : entrées de l’outil tirées de la chronologie, vérifiées et traduites pour fal', () => {
  const tl = stillsTimeline(parts3())
  const v = composeInputs(tl, 180)
  assert.deepEqual(v.images, tl.images.map((k) => k.url))
  assert.deepEqual(v.audios, ['v0', 'v1', 'v2'])
  assert.deepEqual(v.timeline.audio, tl.audios.map((a) => [a.timestamp, a.duration]))
  assert.equal(v.seconds, 180)
  assert.equal(timelineIssue(v), null)
  const tool = findTool(STILLS_ENGINE.compose)
  assert.equal(toolCheck(tool, v), null)
  const payload = composePayload(v)
  assert.deepEqual(toolInput(tool, v), payload)
  assert.deepEqual(payload.tracks.map((x) => [x.id, x.type]), [['images', 'image'], ['voice', 'audio']])
  assert.deepEqual(payload.tracks[0].keyframes, tl.images)
  assert.deepEqual(payload.tracks[1].keyframes, tl.audios)
  // Une narration trop longue pour la durée nominale : refusée avant le débit (2 × nominal + 5 s au plus).
  assert.equal(timelineIssue(composeInputs(tl, 60)), 'timeline_too_long')
})
