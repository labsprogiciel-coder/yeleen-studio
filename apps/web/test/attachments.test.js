import { test } from 'node:test'
import assert from 'node:assert/strict'
import { VIDEO_MODELS, findModel } from '@studio/catalog'
import { attachmentTokens, labelAttachments, resolveAttachments } from '../src/lib/mentions.js'
import {
  acceptFor, addAttachments, citedTokens, countLabel, dropToken, keptText, lostText, missingAssets, overLimit, overText, refCounts,
  refLimits, refusalText, renumber, replaceAttachment, slotNote, slotRefs, strayText,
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

test('countLabel et overLimit après passage de 40 images à Seedance (30)', () => {
  const pool = many('image', 40)
  const { att } = addAttachments([], pool, hw.caps, ids())
  const attached = labelAttachments(att, pool)
  assert.equal(countLabel(hw.caps, attached), '40 / 50 images · 0 / 10 audio')
  assert.deepEqual(overLimit(hw.caps, attached), [])
  assert.equal(countLabel(seedance.caps, attached), '40 / 30 images · 0 / 10 vidéos · 0 / 10 audio')
  const over = overLimit(seedance.caps, attached)
  assert.deepEqual(over, [{ kind: 'image', count: 40, max: 30, extra: 10, total: 30, slots: [] }])
  assert.equal(overText(over, seedance.name), 'Seedance 2.5 prend 30 images au plus : les 10 dernières ne seront pas envoyées.')
  // Les dix dernières sont marquées « non utilisé » et ne partent pas.
  const r = resolveAttachments({ attached, texts: [''], caps: seedance.caps })
  assert.equal(r.references.length, 30)
  assert.deepEqual(r.items.slice(29, 31).map((i) => i.role), ['reference', 'unused'])
  assert.equal(countLabel(kling.caps, attached), '')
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
  assert.equal(refusalText(refused, seedance.caps, seedance.name, { start }), 'Seedance 2.5 prend 29 images au plus : 1 image non ajoutée.')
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

test('une pièce introuvable ne compte pas dans le plafond : 49 / 50 affiché, la 50e s’ajoute', () => {
  const pool = many('image', 51)
  const { att } = addAttachments([], pool.slice(0, 50), hw.caps, ids())
  const left = pool.filter((a) => a.id !== 'image-0')
  const gone = missingAssets(att, left)
  assert.equal(countLabel(hw.caps, labelAttachments(att, left)), '49 / 50 images · 0 / 10 audio')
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
