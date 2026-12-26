import { test } from 'node:test'
import assert from 'node:assert/strict'
import { VIDEO_MODELS, findModel } from '@studio/catalog'
import { attachmentTokens, labelAttachments, resolveAttachments } from '../src/lib/mentions.js'
import {
  acceptFor, addAttachments, citableNumbers, citedTokens, dropToken, keptText, lostCitations, lostCitedText, lostText,
  missingAssets, numbersChanged, orphanText, overLimit, overText, refCounts, refLimits, refusalText, renumber, replaceAttachment, slotNote,
  slotRefs, strayText,
} from '../src/lib/attachments.js'

const hw = findModel(VIDEO_MODELS, 'happy-wan')
const seedance = findModel(VIDEO_MODELS, 'seedance-2-5')
const kling = findModel(VIDEO_MODELS, 'kling-3-pro')
const studio = findModel(VIDEO_MODELS, 'cinema-studio-4')
const ids = () => { let n = 0; return () => `x${++n}` }
const many = (kind, n, from = 0) => Array.from({ length: n }, (_, i) => ({ id: `${kind}-${from + i}`, kind, name: `${kind} ${from + i}` }))

test('Happy Wan : 52 images ajoutées, 50 jointes, 2 refusées', () => {
  const { att, refused } = addAttachments([], many('image', 52), hw.caps, ids())
  assert.equal(att.length, 50)
  assert.deepEqual(refused, { image: 2, video: 0, audio: 0 })
  assert.deepEqual(att[0], { id: 'x1', assetId: 'image-0', kind: 'image' })
  assert.equal(refusalText(refused, hw.caps, hw.name), 'Happy Wan prend 50 images au plus : 2 images non ajoutées.')
})

test('Kling 4.5 : 9 images, image de départ comprise ; elle prend le numéro qui suit', () => {
  const k45 = findModel(VIDEO_MODELS, 'kling-4-5')
  const f = { id: 'f' }
  assert.equal(refLimits(k45.caps, {}).images, 9)
  assert.equal(refLimits(k45.caps, { start: f }).images, 8)
  const attached = many('image', 2).map((asset, i) => ({ id: `x${i}`, asset, token: `Image ${i + 1}` }))
  assert.deepEqual(slotRefs(k45.caps, { start: f }, attached).map((x) => x.token), ['Image 3'])
  assert.equal(acceptFor(k45.caps), 'image/*')
  // Premier modèle à références sans audio : la phrase s'élide.
  const { refused } = addAttachments([], many('audio', 1), k45.caps, ids())
  assert.equal(refusalText(refused, k45.caps, k45.name), 'Kling 4.5 ne prend pas d’audio en référence.')
  const sound = many('audio', 1).map((asset) => ({ id: 's', asset, token: 'Audio 1' }))
  assert.equal(overText(overLimit(k45.caps, sound), k45.name), 'Kling 4.5 ne prend pas d’audio en référence : il ne sera pas envoyé.')
})

test('Happy Wan : une vidéo est refusée (videos: 0)', () => {
  const { att, refused } = addAttachments([], [...many('image', 2), ...many('video', 1)], hw.caps, ids())
  assert.deepEqual(att.map((x) => x.kind), ['image', 'image'])
  assert.deepEqual(refused, { image: 0, video: 1, audio: 0 })
  assert.equal(refusalText(refused, hw.caps, hw.name), 'Happy Wan ne prend pas de vidéo en référence.')
})

test('11 audios : 10 joints', () => {
  const { att, refused } = addAttachments([], many('audio', 11), hw.caps, ids())
  assert.equal(att.length, 10)
  assert.equal(refused.audio, 1)
  assert.equal(refusalText(refused, hw.caps, hw.name), 'Happy Wan prend 10 audio au plus : 1 audio non ajouté.')
})

test('déjà joint : pas de doublon, ni dans la liste ni avec les pièces déjà là', () => {
  const [a, b] = many('image', 2)
  const first = addAttachments([], [a, a], hw.caps, ids())
  assert.equal(first.att.length, 1)
  const second = addAttachments(first.att, [a, b], hw.caps, ids())
  assert.deepEqual(second.att.map((x) => x.assetId), ['image-0', 'image-1'])
  assert.deepEqual(second.refused, { image: 0, video: 0, audio: 0 })
  assert.equal(first.att.length, 1) // l'ancien tableau n'est pas modifié
})

test('sans plafond (Cinéma, ou modèle sans références) : tout est joint, vidéos comprises', () => {
  const list = [...many('image', 60), ...many('video', 2)]
  assert.equal(addAttachments([], list, null, ids()).att.length, 62)
  assert.equal(addAttachments([], list, kling.caps, ids()).att.length, 62)
  assert.equal(refusalText({ image: 3, video: 0, audio: 0 }, kling.caps, kling.name), '')
})

test('dropToken retire @Image 1 sans toucher @Image 12', () => {
  assert.equal(dropToken('@Image 1 regarde @Image 12 et @Image 1.', 'Image 1'), 'regarde @Image 12 et .')
  assert.equal(dropToken('Avec @Vidéo 2 puis @Audio 1', 'Vidéo 2'), 'Avec puis @Audio 1')
})

test('acceptFor Happy Wan = image/*,audio/*', () => {
  assert.equal(acceptFor(hw.caps), 'image/*,audio/*')
  assert.equal(acceptFor(seedance.caps), 'image/*,video/*,audio/*')
  assert.equal(acceptFor(studio.caps), 'image/*,audio/*')
  assert.equal(acceptFor(kling.caps), 'image/*,video/*,audio/*')
})

test('overLimit après passage de 40 images à Seedance (30)', () => {
  const pool = many('image', 40)
  const { att } = addAttachments([], pool, hw.caps, ids())
  const attached = labelAttachments(att, pool)
  assert.deepEqual(overLimit(hw.caps, attached), [])
  const over = overLimit(seedance.caps, attached)
  assert.deepEqual(over, [{ kind: 'image', count: 40, max: 30, extra: 10, total: 30, slots: [] }])
  assert.equal(overText(over, seedance.name), 'Seedance 2.5 prend 30 images au plus : les 10 dernières ne seront pas envoyées.')
  // Les dix dernières sont marquées « non utilisé » et ne partent pas.
  const r = resolveAttachments({ attached, texts: [''], caps: seedance.caps })
  assert.equal(r.references.length, 30)
  assert.deepEqual(r.items.slice(29, 31).map((i) => i.role), ['reference', 'unused'])
  assert.deepEqual(overLimit(kling.caps, attached), [])
})

test('overText : une seule pièce en trop, et un type que le modèle ne prend pas', () => {
  assert.equal(overText([{ kind: 'audio', max: 10, extra: 1 }], 'Seedance 2.5'), 'Seedance 2.5 prend 10 audio au plus : le dernier ne sera pas envoyé.')
  assert.equal(overText([{ kind: 'video', max: 0, extra: 1 }], 'Happy Wan'), 'Happy Wan ne prend pas de vidéo en référence : elle ne sera pas envoyée.')
  assert.equal(overText([{ kind: 'video', max: 0, extra: 2 }], 'Happy Wan'), 'Happy Wan ne prend pas de vidéo en référence : ces vidéos ne seront pas envoyées.')
})

test('Seedance avec Départ rempli : 29 images au plus', () => {
  const start = new Blob(['x'])
  assert.deepEqual(refLimits(seedance.caps, { start }), { images: 29, videos: 10, audios: 10 })
  assert.deepEqual(refLimits(seedance.caps, { start, end: start, audio: start }), { images: 28, videos: 10, audios: 9 })
  const { att, refused } = addAttachments([], many('image', 30), seedance.caps, ids(), { start })
  assert.equal(att.length, 29)
  assert.equal(refused.image, 1)
  // Le plafond annoncé est celui du modèle, comme dans overText, et la case qui en prend une part est nommée.
  assert.equal(refusalText(refused, seedance.caps, seedance.name, { start }), 'Seedance 2.5 prend 30 images au plus, dont votre image de départ : 1 image non ajoutée.')
  // Happy Wan n'a pas de case Départ : un fichier égaré ne réduit rien.
  assert.deepEqual(refLimits(hw.caps, { start }), { images: 50, videos: 0, audios: 10 })
  assert.equal(refLimits(kling.caps, { start }), null)
})

test('Seedance : la note dit sous quel numéro partent les cases remplies', () => {
  const pool = [...many('image', 3), ...many('audio', 1)]
  const attached = labelAttachments(addAttachments([], pool, seedance.caps, ids()).att, pool)
  const f = new Blob(['x'])
  assert.equal(slotNote(seedance.caps, { start: f }, attached), 'Avec des références, votre image de départ est envoyée comme Image 4. Retirez-la ou citez-la.')
  assert.equal(slotNote(seedance.caps, { start: f, end: f, audio: f }, attached), 'Avec des références, votre image de départ est envoyée comme Image 4, votre image de fin comme Image 5, votre piste audio comme Audio 2. Retirez-les ou citez-les.')
  assert.equal(slotNote(seedance.caps, { start: f }, []), '') // sans pièce jointe, l'image de départ reste la première image
  assert.equal(slotNote(seedance.caps, {}, attached), '')
  assert.equal(slotNote(hw.caps, { start: f }, attached), '') // Happy Wan n'a pas de case Départ
})

test('Seedance : l’image de départ citée « @Image 4 » part comme référence « @Image4 »', () => {
  const pool = many('image', 3)
  const attached = labelAttachments(addAttachments([], pool, seedance.caps, ids()).att, pool)
  const f = new Blob(['x'])
  const slots = slotRefs(seedance.caps, { start: f, end: f }, attached)
  assert.deepEqual(slots, [{ slot: 'start', kind: 'image', n: 4, token: 'Image 4' }, { slot: 'end', kind: 'image', n: 5, token: 'Image 5' }])
  const r = resolveAttachments({ attached, texts: ['Commence sur @Image 4 puis @Image 1, finit sur @Image 5'], caps: seedance.caps, cited: slots })
  assert.equal(r.texts[0], 'Commence sur @Image4 puis @Image1, finit sur @Image5')
  assert.equal(r.references.length, 3) // les cases partent à part (startImageUrl, endImageUrl), pas en double dans `references`
})

test('Seedance : avec une pièce introuvable, l’image de départ s’affiche après la dernière vignette et part au rang suivant les envoyées', () => {
  const pool = many('image', 3)
  const { att } = addAttachments([], pool, seedance.caps, ids())
  const left = pool.filter((a) => a.id !== 'image-0')
  const attached = labelAttachments(att, left) // Image 2, Image 3
  const f = new Blob(['x'])
  const slots = slotRefs(seedance.caps, { start: f }, attached, ['Image 1'])
  assert.deepEqual(slots, [{ slot: 'start', kind: 'image', n: 3, token: 'Image 4' }]) // pas « Image 3 », déjà prise par une vignette
  const r = resolveAttachments({ attached, texts: ['@Image 4 puis @Image 3'], caps: seedance.caps, cited: slots })
  assert.equal(r.texts[0], '@Image3 puis @Image2')
  assert.equal(slotNote(seedance.caps, { start: f }, attached, ['Image 1']), 'Avec des références, votre image de départ est envoyée comme Image 4. Retirez-la ou citez-la.')
})

test('Seedance : Départ et Piste audio sans pièce jointe, l’audio suffit à faire passer l’image de départ en référence', () => {
  const f = new Blob(['x'])
  // apps/api/src/inputs.js : hasRefs est vrai dès qu'il y a une piste audio ; l'image de départ devient referenceImages[0].
  assert.deepEqual(slotRefs(seedance.caps, { start: f, audio: f }, []).map((x) => x.token), ['Image 1', 'Audio 1'])
  assert.equal(slotNote(seedance.caps, { start: f, audio: f }, []), 'Avec une piste audio, votre image de départ est envoyée comme Image 1, votre piste audio comme Audio 1. Retirez-les ou citez-les.')
  // La piste audio seule reste la piste audio : rien à dire.
  assert.equal(slotNote(seedance.caps, { audio: f }, []), '')
  // Départ seul, sans pièce jointe : frameImages, l'image de départ reste la première image.
  assert.deepEqual(slotRefs(seedance.caps, { start: f }, []), [])
})

test('Seedance : 40 images et Départ rempli, pas de numéro qui tomberait sur une vignette non utilisée', () => {
  const pool = many('image', 40)
  const attached = labelAttachments(addAttachments([], pool, hw.caps, ids()).att, pool)
  const f = new Blob(['x'])
  assert.deepEqual(slotRefs(seedance.caps, { start: f }, attached), [{ slot: 'start', kind: 'image', n: 30, token: null }])
  assert.equal(slotNote(seedance.caps, { start: f }, attached), 'Avec des références, votre image de départ est envoyée après vos 29 images de référence. Retirez-la, ou retirez des références pour pouvoir la citer.')
  const over = overLimit(seedance.caps, attached, { start: f })
  assert.deepEqual(over, [{ kind: 'image', count: 40, max: 29, extra: 11, total: 30, slots: ['start'] }])
  assert.equal(overText(over, seedance.name), 'Seedance 2.5 prend 30 images au plus, dont votre image de départ : les 11 dernières ne seront pas envoyées.')
  assert.equal(overText(overLimit(seedance.caps, attached, { start: f, end: f }), seedance.name), 'Seedance 2.5 prend 30 images au plus, dont vos images de départ et de fin : les 12 dernières ne seront pas envoyées.')
})

test('Kling : changer de modèle ne vide pas att', () => {
  const pool = many('image', 4)
  const { att } = addAttachments([], pool, hw.caps, ids())
  // Avec Kling, rien n'est ajouté ni retiré : les pièces restent, cachées, et reviennent avec un modèle à références.
  assert.equal(addAttachments(att, [], kling.caps, ids()).att.length, 4)
  assert.equal(keptText(att, kling.caps), 'Vos 4 références sont gardées : ce modèle ne les utilise pas.')
  assert.equal(keptText(att.slice(0, 1), kling.caps), 'Votre référence est gardée : ce modèle ne l’utilise pas.')
  assert.equal(keptText(att, hw.caps), '')
  assert.equal(labelAttachments(att, pool).length, 4)
})

test('citations laissées dans le texte pour un modèle sans références : signalées', () => {
  assert.deepEqual(citedTokens(['@Image 1 et @Image 12', 'puis @Audio 1 et @Image 1']), ['Image 1', 'Image 12', 'Audio 1'])
  assert.equal(strayText(['@Image 1 marche, @Image 2 attend']), '@Image 1, @Image 2 : ce modèle ne prend pas de références, ces mots partiront tels quels.')
  assert.equal(strayText(['@Image 1 marche']), '@Image 1 : ce modèle ne prend pas de références, ce mot partira tel quel.')
  assert.equal(strayText(['@marche-de-ouaga']), '')
  assert.equal(strayText(['@Image 1'], '« Modifier la vidéo » ne prend pas de références'), '@Image 1 : « Modifier la vidéo » ne prend pas de références, ce mot partira tel quel.')
})

test('un asset retiré de la bibliothèque ne décale pas la numérotation : signalé par missingAssets(att, pool)', () => {
  const pool = many('image', 3)
  const { att } = addAttachments([], pool, hw.caps, ids())
  const left = pool.filter((a) => a.id !== 'image-0')
  assert.deepEqual(missingAssets(att, left).map((x) => x.assetId), ['image-0'])
  // Image 2 reste Image 2 : « @Image 2 » vise toujours la même image, et part comme la première référence envoyée.
  const attached = labelAttachments(att, left)
  assert.deepEqual(attached.map((x) => [x.asset.id, x.token]), [['image-1', 'Image 2'], ['image-2', 'Image 3']])
  assert.deepEqual(attachmentTokens(att, left).filter((x) => x.missing).map((x) => x.token), ['Image 1'])
  const r = resolveAttachments({ attached, texts: ['@Image 1 puis @Image 2 et @Image 3'], caps: hw.caps })
  assert.equal(r.texts[0], '@Image 1 puis @Image1 et @Image2') // l'introuvable n'est plus envoyée (la bande le dit)
  assert.deepEqual(r.references.map((x) => x.asset.id), ['image-1', 'image-2'])
  assert.equal(lostText(['Image 1']), 'Image 1 n’est plus dans la bibliothèque : cette référence n’est plus envoyée.')
  assert.equal(lostText(['Image 1', 'Audio 2']), 'Image 1, Audio 2 ne sont plus dans la bibliothèque : ces références ne sont plus envoyées.')
  assert.equal(lostText([]), '')
})

test('une pièce introuvable ne compte pas dans le plafond : la 50e s’ajoute', () => {
  const pool = many('image', 51)
  const { att } = addAttachments([], pool.slice(0, 50), hw.caps, ids())
  const left = pool.filter((a) => a.id !== 'image-0')
  const gone = missingAssets(att, left)
  assert.equal(labelAttachments(att, left).length, 49)
  const { att: next, refused } = addAttachments(att, [pool[50]], hw.caps, ids(), {}, gone)
  assert.equal(refused.image, 0)
  const attached = labelAttachments(next, left)
  assert.equal(attached.length, 50)
  assert.equal(attached.at(-1).token, 'Image 51') // les numéros ne bougent pas ; le modèle reçoit 50 références
  assert.equal(resolveAttachments({ attached, texts: [''], caps: hw.caps }).references.length, 50)
  // Sans `gone`, l'ancien calcul refusait la pièce alors que le compteur affichait 49 / 50.
  assert.equal(addAttachments(att, [pool[50]], hw.caps, ids()).refused.image, 1)
})

test('renumber : au retrait, les citations suivent leur nouveau numéro, en une passe', () => {
  const pool = [...many('image', 3), ...many('audio', 1)]
  const { att } = addAttachments([], pool, hw.caps, ids())
  const before = attachmentTokens(att, pool)
  const after = attachmentTokens(att.filter((x) => x.assetId !== 'image-0'), pool)
  assert.equal(renumber('@Image 1 puis @Image 2, @Image 3 et @Audio 1.', before, after), 'puis @Image 1, @Image 2 et @Audio 1.')
  assert.equal(renumber('@Image 12 reste, @Image 2 aussi', before, after), '@Image 12 reste, @Image 1 aussi') // numéro inconnu : tel quel
  // Retirer la pièce du milieu : la suivante prend sa place, la première ne bouge pas.
  const mid = attachmentTokens(att.filter((x) => x.assetId !== 'image-1'), pool)
  assert.equal(renumber('@Image 1 et @Image 2 et @Image 3', before, mid), '@Image 1 et et @Image 2')
})

test('renumber : retirer une pièce introuvable efface sa citation et rapproche les suivantes', () => {
  const pool = many('image', 3)
  const { att } = addAttachments([], pool, hw.caps, ids())
  const left = pool.filter((a) => a.id !== 'image-0')
  const before = attachmentTokens(att, left)
  const after = attachmentTokens(att.filter((x) => !missingAssets(att, left).includes(x)), left)
  assert.equal(renumber('@Image 1 puis @Image 3', before, after), 'puis @Image 2')
})

test('Refaire : replace garde la place et le numéro d’Image', () => {
  const pool = many('image', 3)
  const { att } = addAttachments([], pool, hw.caps, ids())
  const fresh = { id: 'neuve', kind: 'image', name: 'Awa' }
  const next = replaceAttachment(att, 'x2', fresh)
  const labeled = labelAttachments(next, [...pool, fresh])
  assert.deepEqual(labeled.map((x) => [x.asset.id, x.token]), [['image-0', 'Image 1'], ['neuve', 'Image 2'], ['image-2', 'Image 3']])
})

test('refCounts compte pièces jointes et pièces libellées', () => {
  assert.deepEqual(refCounts([{ kind: 'image' }, { asset: { kind: 'audio' } }, { kind: 'video' }]), { image: 1, video: 1, audio: 1 })
})

// --- Relecture du lot A : cases Départ/Fin, pièces introuvables citées, retrait de la dernière pièce, texte du refus ---

const blob = new Blob(['x'])
/** Le hook en pur : les numéros citables avant et après un changement (pièces, cases ou modèle), puis le texte renuméroté. */
const follow = (text, from, to) => {
  const before = citableNumbers(from.att, from.pool, from.caps, from.files)
  const after = citableNumbers(to.att, to.pool, to.caps, to.files)
  return numbersChanged(before, after) ? renumber(text, before, after) : text
}

test('citableNumbers : les pièces, puis les cases remplies qui partent en références (case-start, case-end)', () => {
  const pool = many('image', 3)
  const { att } = addAttachments([], pool, seedance.caps, ids())
  assert.deepEqual(citableNumbers(att, pool, seedance.caps, { start: blob, end: blob }).map((x) => [x.id, x.token]),
    [['x1', 'Image 1'], ['x2', 'Image 2'], ['x3', 'Image 3'], ['case-start', 'Image 4'], ['case-end', 'Image 5']])
  // Cinéma n'a pas de cases : seulement les pièces.
  assert.deepEqual(citableNumbers(att, pool, hw.caps).map((x) => x.token), ['Image 1', 'Image 2', 'Image 3'])
  assert.equal(numbersChanged(citableNumbers(att, pool, seedance.caps, { start: blob }), citableNumbers(att, pool, seedance.caps, { start: blob })), false)
  assert.equal(numbersChanged(citableNumbers(att, pool, seedance.caps, { start: blob }), citableNumbers(att, pool, seedance.caps, {})), true)
})

test('Seedance : vider Départ renumérote Fin et garde la citation de Départ sous son nom (scénario A)', () => {
  const pool = many('image', 3)
  const { att } = addAttachments([], pool, seedance.caps, ids())
  const from = { att, pool, caps: seedance.caps, files: { start: blob, end: blob } }
  const to = { ...from, files: { end: blob } }
  const text = follow('départ @Image 4, fin @Image 5', from, to)
  assert.equal(text, 'départ @Image de départ, fin @Image 4')
  // Envoyé : Fin part comme « @Image4 » ; le nom de Départ ne désigne aucune image, et la note le dit.
  const attached = labelAttachments(att, pool)
  const slots = slotRefs(seedance.caps, to.files, attached)
  assert.equal(resolveAttachments({ attached, texts: [text], caps: seedance.caps, cited: slots }).texts[0], 'départ @Image de départ, fin @Image4')
  assert.equal(orphanText([text], slots), '@Image de départ : votre image de départ n’est plus envoyée comme référence, ce mot partira tel quel.')
  // Remplir de nouveau Départ : la citation reprend son numéro, Fin le sien.
  assert.equal(follow(text, to, from), 'départ @Image 4, fin @Image 5')
})

test('Seedance : remplir Départ décale la Fin déjà citée (scénario B)', () => {
  const pool = many('image', 3)
  const { att } = addAttachments([], pool, seedance.caps, ids())
  const from = { att, pool, caps: seedance.caps, files: { end: blob } }
  const text = follow('fin @Image 4', from, { ...from, files: { start: blob, end: blob } })
  assert.equal(text, 'fin @Image 5')
  const attached = labelAttachments(att, pool)
  const slots = slotRefs(seedance.caps, { start: blob, end: blob }, attached)
  assert.equal(resolveAttachments({ attached, texts: [text], caps: seedance.caps, cited: slots }).texts[0], 'fin @Image5') // la Fin, pas le Départ
})

test('Seedance : vider Départ (ou passer à Happy Wan) puis joindre une image, la citation de Départ ne vise pas la nouvelle', () => {
  const pool = many('image', 2)
  const one = addAttachments([], pool.slice(0, 1), seedance.caps, ids()).att
  const from = { att: one, pool, caps: seedance.caps, files: { start: blob } }
  for (const to of [{ ...from, files: {} }, { ...from, caps: hw.caps }]) { // Départ vidé ; Happy Wan, qui n'a pas cette case
    const text = follow('@Image 1 court vers @Image 2', from, to)
    assert.equal(text, '@Image 1 court vers @Image de départ')
    const two = addAttachments(one, pool.slice(1), to.caps, () => 'x9', to.files).att
    assert.equal(follow(text, to, { ...to, att: two }), '@Image 1 court vers @Image de départ') // « Image 2 » est la nouvelle : pas citée
  }
})

test('Seedance : un modèle sans références, ou trop de pièces pour le plafond, rend la case non citable sans effacer sa citation', () => {
  const pool = many('image', 3)
  const { att } = addAttachments([], pool, seedance.caps, ids())
  const from = { att, pool, caps: seedance.caps, files: { start: blob } }
  assert.equal(follow('@Image 4 vole', from, { ...from, caps: kling.caps }), '@Image de départ vole')
  assert.equal(follow('@Image de départ vole', { ...from, caps: kling.caps }, from), '@Image 4 vole') // retour à Seedance
  // Piste audio retirée alors qu'elle seule faisait de l'image de départ une référence.
  const solo = { att: [], pool, caps: seedance.caps, files: { start: blob, audio: blob } }
  assert.equal(follow('@Image 1 danse sur @Audio 1', solo, { ...solo, files: { start: blob } }), '@Image de départ danse sur @Piste audio')
})

test('orphanText : note des cases devenues non citables, et numéro à citer si elles le sont de nouveau', () => {
  assert.equal(orphanText(['rien']), '')
  assert.equal(orphanText(['@Image de départ puis @Image de fin']), '@Image de départ, @Image de fin : vos images de départ et de fin ne sont plus envoyées comme références, ces mots partiront tels quels.')
  assert.equal(orphanText(['@Piste audio']), '@Piste audio : votre piste audio n’est plus envoyée comme référence, ce mot partira tel quel.')
  // Trois cases (Seedance → Happy Wan avec Départ, Fin et Piste audio remplis) : un seul « et », avant le dernier nom.
  assert.equal(orphanText(['@Image de départ puis @Image de fin sur @Piste audio']), '@Image de départ, @Image de fin, @Piste audio : votre image de départ, votre image de fin et votre piste audio ne sont plus envoyées comme références, ces mots partiront tels quels.')
  assert.equal(orphanText(['@Image de départ sur @Piste audio']), '@Image de départ, @Piste audio : votre image de départ et votre piste audio ne sont plus envoyées comme références, ces mots partiront tels quels.')
  assert.equal(orphanText(['@Image de fin sur @Piste audio']), '@Image de fin, @Piste audio : votre image de fin et votre piste audio ne sont plus envoyées comme références, ces mots partiront tels quels.')
  assert.equal(orphanText(['@Image de départ'], [{ slot: 'start', token: 'Image 4' }]), '@Image de départ : votre image de départ est envoyée comme Image 4, citez-la « @Image 4 ».')
})

test('renumber : retirer la dernière pièce jointe ne supprime pas la citation de la case Départ', () => {
  const pool = many('image', 1)
  const { att } = addAttachments([], pool, seedance.caps, ids())
  const from = { att, pool, caps: seedance.caps, files: { start: blob } }
  // Image 1 retirée : sa citation part ; Départ, qui n'est plus une référence (plus de pièce jointe), garde la sienne sous son nom.
  assert.equal(follow('@Image 1 et @Image 2 départ', from, { ...from, att: [] }), 'et @Image de départ départ')
  // Même règle directement : seule une pièce absente de `after`, hors case, s'efface.
  assert.equal(renumber('@Image 1 et @Image 2', [{ id: 'x1', token: 'Image 1' }, { id: 'case-start', token: 'Image 2' }], []), 'et @Image de départ')
})

test('pièce introuvable encore citée : repérée et Générer bloqué avec « Retirer »', () => {
  const pool = many('image', 2)
  const { att } = addAttachments([], pool, hw.caps, ids())
  const left = pool.filter((a) => a.id !== 'image-0')
  const lost = attachmentTokens(att, left).filter((x) => x.missing).map((x) => x.token)
  assert.deepEqual(lostCitations(['@Image 1 marche vers @Image 2'], lost), ['Image 1'])
  assert.deepEqual(lostCitations(['@Image 2 seule'], lost), []) // pas citée : rien ne bloque, la bande le dit
  assert.deepEqual(lostCitations(['@Image 12'], lost), [])
  assert.equal(lostCitedText(['Image 1']), '@Image 1 est citée mais n’est plus dans la bibliothèque : retirez-la (« Retirer », dans Références) pour pouvoir générer.')
  assert.equal(lostCitedText(['Audio 1']), '@Audio 1 est cité mais n’est plus dans la bibliothèque : retirez-le (« Retirer », dans Références) pour pouvoir générer.')
  assert.equal(lostCitedText(['Image 1', 'Image 3']), '@Image 1, @Image 3 sont citées mais ne sont plus dans la bibliothèque : retirez-les (« Retirer », dans Références) pour pouvoir générer.')
  assert.equal(lostCitedText([]), '')
  // « Retirer » (purge) efface la citation et rapproche la suivante : plus rien d'ambigu à envoyer.
  const before = citableNumbers(att, left, hw.caps)
  const after = citableNumbers(att.filter((x) => !missingAssets(att, left).includes(x)), left, hw.caps)
  const text = renumber('@Image 1 marche vers @Image 2', before, after)
  assert.equal(text, 'marche vers @Image 1')
  assert.deepEqual(lostCitations([text], []), [])
})

test('refusalText : plafond du modèle et cases nommées, comme overText', () => {
  const pool = many('audio', 10)
  const { att, refused } = addAttachments([], pool, seedance.caps, ids(), { audio: blob })
  assert.equal(att.length, 9)
  assert.equal(refusalText(refused, seedance.caps, seedance.name, { audio: blob }), 'Seedance 2.5 prend 10 audio au plus, dont votre piste audio : 1 audio non ajouté.')
  const r2 = addAttachments([], many('image', 30), seedance.caps, ids(), { start: blob, end: blob }).refused
  assert.equal(refusalText(r2, seedance.caps, seedance.name, { start: blob, end: blob }), 'Seedance 2.5 prend 30 images au plus, dont vos images de départ et de fin : 2 images non ajoutées.')
  assert.equal(refusalText({ image: 2, video: 0, audio: 0 }, hw.caps, hw.name, { start: blob }), 'Happy Wan prend 50 images au plus : 2 images non ajoutées.') // pas de case Départ
})
