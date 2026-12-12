import { test } from 'node:test'
import assert from 'node:assert/strict'
import { VIDEO_MODELS, findModel } from '@studio/catalog'
import { REF_IMAGE_RULES, REFS_CHARS } from '@studio/catalog/text'
import { attachmentTokens, labelAttachments, resolveAttachments } from '../src/lib/mentions.js'
import { addAttachments, replaceAttachment } from '../src/lib/attachments.js'
import { promptLimit } from '../src/lib/promptLimit.js'
import {
  MAX_REFS, REF_COST, afterBusy, applyCast, batchActive, canPropose, canRetry, cardView, castLines, checkLabel, doneText, enqueue, errorText, imageErrorText,
  launchText, makeProposal, nextToSend, plainName, proposalTitle, proposeBody, proposedText, ratioLabel, readyStatus, redo, refImagePrompt,
  refJob, refRatio, refsCost, refsRoom, skippedText, staleProposal, stateText, stopTargets, toLaunch, totalText, unqueue,
} from '../src/lib/refsAI.js'

const hw = findModel(VIDEO_MODELS, 'happy-wan')
const seedance = findModel(VIDEO_MODELS, 'seedance-2-5')
const kling = findModel(VIDEO_MODELS, 'kling-3-pro')
const nb = (n) => n.toLocaleString('fr-FR')
const img = (id, name = id) => ({ id, kind: 'image', name })
const card = (over = {}) => ({ id: 'c', kind: 'character', name: 'Awa', role: 'Vendeuse', prompt: 'Femme de 50 ans', describe: '[[ref]] : Awa.', checked: true, state: 'idle', tries: 0, ...over })
const cards = (states) => states.map((state, i) => card({ id: `c${i}`, state }))
const scenario = 'Shot 1 (0-5s): Awa vend des beignets au marché de nuit, sous les lampes.'

test('catalogue : 6 références au plus, 2,9 cauris l’image', () => {
  assert.equal(MAX_REFS, 6)
  assert.equal(REF_COST, 2.9)
})

test('refRatio : personnage 9:16, objet 1:1, lieu au format de la vidéo ; « auto » donne 16:9', () => {
  assert.equal(refRatio('character', '16:9'), '9:16')
  assert.equal(refRatio('object', '9:16'), '1:1')
  assert.equal(refRatio('place', '9:16'), '9:16')
  assert.equal(refRatio('place', '16:9'), '16:9')
  assert.equal(refRatio('place', 'auto'), '16:9')
  assert.equal(refRatio('place', undefined), '16:9')
  assert.equal(refRatio('place', '21:9'), '21:9') // Nano Banana 2 le prend aussi
  assert.equal(refRatio('place', '4:3'), '4:3')
  assert.equal(refRatio('place', '5:2'), '16:9') // inconnu de Nano Banana 2
  assert.equal(ratioLabel('9:16'), 'Portrait 9:16')
  assert.equal(ratioLabel('16:9'), 'Paysage 16:9')
  assert.equal(ratioLabel('1:1'), 'Carré')
})

test('refImagePrompt : description, ambiance puis règles fixes, toujours ; jamais de double espace', () => {
  const p = refImagePrompt({ prompt: '  Femme de 50 ans,\n pagne bleu  ' }, 'Lumière chaude de fin de journée.')
  assert.equal(p, `Femme de 50 ans, pagne bleu. Lumière chaude de fin de journée. ${REF_IMAGE_RULES}`)
  assert.ok(!/\s{2}/.test(p))
  assert.equal(refImagePrompt({ prompt: 'Un marché vide.' }, ''), `Un marché vide. ${REF_IMAGE_RULES}`) // sans ambiance
  assert.ok(refImagePrompt({ prompt: 'Modifiée à la main' }).endsWith(REF_IMAGE_RULES)) // les règles restent après une modification
})

test('refsCost : 4 × 2,9 = 11,6, au dixième ; textes du total et du bouton payant', () => {
  assert.equal(refsCost(cards(['idle', 'idle', 'idle', 'idle'])), 11.6)
  assert.equal(refsCost(cards(['idle', 'idle', 'idle'])), 8.7) // et non 8.700000000000001
  assert.equal(refsCost(cards(Array(6).fill('idle'))), 17.4)
  assert.equal(refsCost([]), 0)
  assert.equal(totalText(cards(['idle', 'idle', 'idle', 'idle'])), '4 images · 11,6 cauris')
  assert.equal(totalText(cards(['idle'])), '1 image · 2,9 cauris')
  assert.deepEqual(launchText(cards(['idle', 'idle', 'idle', 'idle'])), { ok: true, label: 'Créer 4 images · 11,6 cauris', why: '' })
  const none = launchText([card({ checked: false })])
  assert.equal(none.ok, false)
  assert.equal(none.why, 'Cochez au moins une référence.')
})

test('bouton payant : seules les cartes cochées et jamais lancées partent ; un second appui ne relance rien', () => {
  const items = [card({ id: 'a' }), card({ id: 'b', checked: false }), card({ id: 'c', state: 'making' }), card({ id: 'd', state: 'ready' })]
  assert.deepEqual(toLaunch(items).map((x) => x.id), ['a'])
  const once = enqueue(items, toLaunch(items).map((x) => x.id))
  assert.deepEqual(once.map((x) => x.state), ['queued', 'idle', 'making', 'ready'])
  assert.deepEqual(toLaunch(once), []) // second appui : rien
  assert.equal(launchText(once).ok, false)
  assert.equal(batchActive(once), true)
  assert.equal(batchActive([card({ state: 'ready' }), card({ state: 'failed' })]), false)
})

test('nextToSend : 5 jobs actifs, 1 envoi ; 6 actifs, aucun ; jamais plus de 3', () => {
  const q = cards(Array(6).fill('queued'))
  assert.equal(nextToSend(q, 5).length, 1)
  assert.equal(nextToSend(q, 6).length, 0)
  assert.equal(nextToSend(q, 0).length, 3)
  assert.deepEqual(nextToSend(q, 0).map((x) => x.id), ['c0', 'c1', 'c2']) // dans l'ordre
  assert.equal(nextToSend(q, 9).length, 0) // plus de jobs que le plafond : rien
  // Deux images du lot en création (comptées dans les jobs actifs) : une seule de plus.
  assert.equal(nextToSend(cards(['making', 'making', 'queued', 'queued']), 2).length, 1)
  assert.equal(nextToSend(cards(['making', 'making', 'making', 'queued']), 3).length, 0)
})

test('nextToSend ne rend jamais une carte déjà « sending », seulement des cartes en file', () => {
  const items = cards(['sending', 'idle', 'queued', 'ready', 'failed', 'queued', 'canceled'])
  const out = nextToSend(items, 0)
  assert.ok(out.every((x) => x.state === 'queued'))
  assert.deepEqual(out.map((x) => x.id), ['c2', 'c5'])
  // Un envoi en cours prend une place du lot et une place du compte (son job n'est peut-être pas encore listé).
  assert.equal(nextToSend(cards(['sending', 'sending', 'queued', 'queued']), 0).length, 1)
  assert.equal(nextToSend(cards(['sending', 'queued', 'queued']), 5).length, 0)
  assert.equal(nextToSend(cards(['sending', 'sending', 'sending', 'queued']), 0).length, 0)
})

test('canPropose : texte court, texte trop long, limite atteinte, lot en cours, vidéo à refaire', () => {
  const ok = canPropose({ text: scenario, caps: hw.caps, attached: [] })
  assert.deepEqual(ok, { ok: true, why: '' })
  assert.deepEqual(canPropose({ text: ' '.repeat(40) + 'court', caps: hw.caps }), { ok: false, why: 'Écrivez d’abord votre scénario dans le plan.' })
  assert.equal(canPropose({ text: 'x'.repeat(REFS_CHARS.min), caps: hw.caps }).ok, true)
  assert.equal(canPropose({ text: 'x'.repeat(REFS_CHARS.max + 1), caps: hw.caps }).why, `Scénario trop long : ${nb(25000)} caractères au plus.`)
  const full = Array.from({ length: 50 }, (_, i) => ({ asset: img(`i${i}`) }))
  assert.deepEqual(canPropose({ text: scenario, caps: hw.caps, attached: full }), { ok: false, why: 'Limite atteinte : 50 images.' })
  // Le vrai plafond du modèle : Seedance 2.5 en prend 30 ; avec l'image de départ remplie, 29.
  const thirty = full.slice(0, 30)
  assert.equal(canPropose({ text: scenario, caps: seedance.caps, attached: thirty }).why, 'Limite atteinte : 30 images.')
  assert.equal(canPropose({ text: scenario, caps: seedance.caps, attached: full.slice(0, 29), limits: { images: 29 } }).why, 'Limite atteinte : 29 images.')
  assert.equal(canPropose({ text: scenario, caps: hw.caps, attached: [{ asset: { id: 'a', kind: 'audio' } }] }).ok, true) // l'audio ne prend pas de place d'image
  assert.deepEqual(canPropose({ text: scenario, caps: hw.caps, busy: true }), { ok: false, why: 'Attendez la fin des images en cours.' })
  assert.equal(canPropose({ text: scenario, caps: hw.caps, hasIn: true }).ok, false)
  assert.match(canPropose({ text: scenario, caps: hw.caps, hasIn: true }).why, /vidéo à refaire/)
  assert.equal(canPropose({ text: scenario, caps: kling.caps }).ok, false) // pas de références
  assert.equal(refsRoom(hw.caps, full.slice(0, 48)), 2)
})

test('proposeBody : la requête de POST /enhance, noms déjà joints sans « Référence · »', () => {
  const attached = labelAttachments(
    [{ id: 'a', assetId: 'p1', kind: 'image' }, { id: 'b', assetId: 'p2', kind: 'image' }, { id: 'c', assetId: 's1', kind: 'audio' }, { id: 'd', assetId: 'p3', kind: 'image' }],
    [img('p1', 'Référence · Awa'), img('p2', 'Marché de nuit'), { id: 's1', kind: 'audio', name: 'Chanson' }, img('p3', 'référence · awa')],
  )
  assert.deepEqual(proposeBody({ text: `  ${scenario}\n`, model: hw, ratio: '16:9', attached }), {
    kind: 'refs', modelId: 'happy-wan', text: scenario, ratio: '16:9', have: { images: 3, audios: 1 }, existing: ['Awa', 'Marché de nuit', 'référence · awa'],
  })
  assert.equal(plainName(`Référence · ${'x'.repeat(80)}`).length, 60)
  const many = Array.from({ length: 25 }, (_, i) => ({ asset: img(`i${i}`, `Image ${i}`) }))
  const body = proposeBody({ text: scenario, model: hw, ratio: 'auto', attached: many })
  assert.equal(body.existing.length, 20)
  assert.deepEqual(body.have, { images: 25, audios: 0 })
})

test('proposition : cartes cochées, 6 au plus ; textes du bloc ; proposition périmée', () => {
  const refs = Array.from({ length: 8 }, (_, i) => ({ kind: 'character', name: ` Awa ${i}`, role: 'Vendeuse', prompt: 'p'.repeat(1500), describe: '[[ref]] : Awa.' }))
  const p = makeProposal({ refs, look: 'Nuit, lampes à pétrole', skipped: [] }, { act: 2, text: scenario })
  assert.equal(p.items.length, 6)
  assert.ok(p.items.every((x) => x.checked && x.state === 'idle' && x.tries === 0))
  assert.equal(p.items[0].name, 'Awa 0')
  assert.equal(p.items[0].prompt.length, 1200)
  assert.equal(new Set(p.items.map((x) => x.id)).size, 6)
  assert.equal(proposalTitle(5), 'Références proposées (5)')
  assert.equal(proposedText(5), '5 références proposées.')
  assert.equal(proposedText(0), 'Aucune référence à créer dans ce texte. Décrivez qui apparaît et où.')
  assert.equal(checkLabel(card()), 'Créer l’image de Awa (Personnage)')
  assert.equal(skippedText([{ name: 'Youssou N’Dour', reason: 'real_person' }]), 'Nous ne créons pas l’image de personnes réelles (Youssou N’Dour). Joignez une photo dont vous avez les droits, ou inventez un personnage.')
  assert.equal(skippedText([]), '')
  assert.equal(staleProposal(p, { act: 2, text: `${scenario} ` }), false)
  assert.equal(staleProposal(p, { act: 3, text: scenario }), true) // modèle ou outil changé
  assert.equal(staleProposal(p, { act: 2, text: `${scenario} Puis il pleut.` }), true) // texte changé
})

test('refJob : un job image ordinaire, Nano Banana 2 en 1K, 2,9 cauris, format calculé à l’envoi', () => {
  const j = refJob(card({ kind: 'place', name: 'Marché de nuit', prompt: 'Le marché vide' }), { look: 'Nuit', videoRatio: '9:16' })
  assert.deepEqual(j, {
    kind: 'image', title: 'Référence · Marché de nuit', prompt: `Le marché vide. Nuit. ${REF_IMAGE_RULES}`, cost: 2.9, count: 1, meta: 'Nano Banana 2 · 9:16',
    live: { kind: 'image', modelId: 'nano-banana-2', prompt: `Le marché vide. Nuit. ${REF_IMAGE_RULES}`, resolution: '1K', ratio: '9:16', count: 1 },
  })
  assert.equal(refJob(card({ kind: 'place' }), { videoRatio: 'auto' }).live.ratio, '16:9')
})

test('stopTargets : retire la file locale, n’annule que les jobs encore IN_QUEUE', () => {
  const items = [
    card({ id: 'a', state: 'queued' }), card({ id: 'b', state: 'making', jobId: 'j1' }), card({ id: 'c', state: 'making', jobId: 'j2' }),
    card({ id: 'd', state: 'sending' }), card({ id: 'e', state: 'ready', jobId: 'j3' }), card({ id: 'f', state: 'idle', checked: false }),
  ]
  const jobs = [{ id: 'j1', status: 'IN_QUEUE' }, { id: 'j2', status: 'IN_PROGRESS' }, { id: 'j3', status: 'IN_QUEUE' }]
  assert.deepEqual(stopTargets(items, jobs), { drop: ['a'], cancel: ['j1'] })
  assert.deepEqual(stopTargets(items, []), { drop: ['a'], cancel: [] })
})

test('trop de générations en cours : la carte repart 3 fois au plus ; solde insuffisant : la file redevient à lancer', () => {
  let c = card({ state: 'sending' })
  c = afterBusy(c)
  assert.deepEqual([c.state, c.tries], ['queued', 1])
  c = afterBusy(afterBusy(c))
  assert.deepEqual([c.state, c.tries, c.error], ['failed', 3, 'busy'])
  assert.equal(imageErrorText('busy'), 'Trop de générations en cours. Réessayez dans un instant.')
  assert.deepEqual(unqueue(cards(['queued', 'making', 'queued', 'ready'])).map((x) => x.state), ['idle', 'making', 'idle', 'ready'])
})

test('états de carte : textes, jamais la couleur seule', () => {
  assert.equal(stateText(card({ state: 'queued' })), 'En attente')
  assert.equal(stateText(card({ state: 'sending' })), 'Création…')
  assert.equal(stateText(card({ state: 'making' })), 'Création…')
  assert.equal(stateText(card({ state: 'ready', token: 'Image 6' })), 'Prête · Image 6')
  assert.equal(stateText(card({ state: 'failed', refund: 2.9 })), 'Échec · 2,9 cauris remboursés')
  assert.equal(stateText(card({ state: 'failed', refund: 0 })), 'Échec · rien n’a été débité')
  assert.equal(stateText(card({ state: 'failed', error: 'lost', refund: 0 })), 'Échec') // introuvable : ni débit ni remboursement sûrs
  assert.equal(stateText(card({ state: 'canceled' })), 'Annulée')
  assert.equal(stateText(card({ state: 'ready', held: 'full' }), { max: 30 }), 'Prête, mais la limite de 30 images est atteinte : elle est dans Créations.')
  assert.equal(stateText(card({ state: 'ready', held: 'kept', token: 'Image 2' })), 'Prête · gardée pour un modèle à références')
  assert.match(stateText(card({ state: 'ready', held: 'hidden', token: 'Image 2' })), /visible quand vous quittez la vidéo à refaire/)
  assert.equal(stateText(card({ state: 'ready', held: 'away' })), 'Prête · dans Créations') // arrivée après un changement d'outil
  assert.equal(readyStatus(2, 4, card({ token: 'Image 6' })), 'Image 2 sur 4 prête : Awa, jointe comme Image 6.')
  assert.equal(doneText(4), '4 références prêtes et jointes.')
})

// Distribution : trois images jointes à la main, puis deux références de l'IA (Image 4 et Image 5).
const pool = [img('m1'), img('m2'), img('m3'), img('r1', 'Référence · Awa'), img('r2', 'Référence · Marché de nuit')]
const att = [{ id: 'a1', assetId: 'm1', kind: 'image' }, { id: 'a2', assetId: 'm2', kind: 'image' }, { id: 'a3', assetId: 'm3', kind: 'image' }, { id: 'a4', assetId: 'r1', kind: 'image' }, { id: 'a5', assetId: 'r2', kind: 'image' }]
const ready = [
  card({ id: 'awa', state: 'ready', assetId: 'r1', describe: '[[ref]] : Awa, la vendeuse de beignets, 50 ans, pagne bleu.' }),
  card({ id: 'mar', kind: 'place', name: 'Marché de nuit', role: 'décor principal', state: 'ready', assetId: 'r2', describe: '' }),
  card({ id: 'obj', kind: 'object', state: 'making', describe: '[[ref]] : la marmite.' }),
]

test('castLines : une ligne par image prête et jointe, « [[ref]] » remplacé par son numéro', () => {
  const lines = castLines(ready, labelAttachments(att, pool))
  assert.deepEqual(lines, ['@Image 4 : Awa, la vendeuse de beignets, 50 ans, pagne bleu.', '@Image 5 : Marché de nuit, décor principal.'])
  assert.deepEqual(castLines([card({ state: 'ready', assetId: 'r1', describe: 'Awa, sans repère.' })], labelAttachments(att, pool)), ['@Image 4 : Awa, sans repère.'])
  assert.deepEqual(castLines(ready, []), []) // rien de joint : rien à citer
})

test('applyCast : lignes ajoutées en tête, scénario intact, idempotent, annulation exacte', () => {
  const lines = castLines(ready, labelAttachments(att, pool))
  const r = applyCast(scenario, lines)
  assert.equal(r.text, `${lines.join('\n')}\n\n${scenario}`)
  assert.ok(r.text.endsWith(scenario))
  assert.equal(r.added, 2)
  assert.equal(r.undo(r.text), scenario)
  assert.equal(r.undo(`${r.text} retouché`), null) // le texte a changé entre-temps : pas d'annulation
  // Une seconde fois : rien n'est ajouté.
  const again = applyCast(r.text, lines)
  assert.equal(again.text, r.text)
  assert.equal(again.added, 0)
  // Ligne retouchée à la main : son numéro commence toujours une ligne, elle n'est pas rajoutée.
  const edited = r.text.replace('pagne bleu', 'pagne vert')
  assert.equal(applyCast(edited, lines).text, edited)
  // « @Image 4 » cité au milieu d'une phrase ne compte pas ; « @Image 40 » non plus.
  const mid = applyCast('@Image 40 : un autre.\nAwa (@Image 4) marche vers @Image 5.', lines)
  assert.equal(mid.added, 2)
  // Une nouvelle image s'ajoute au-dessus de la distribution déjà citée, sans ligne vide.
  const more = applyCast(r.text, ['@Image 6 : la marmite.'])
  assert.equal(more.text, `@Image 6 : la marmite.\n${r.text}`)
  assert.equal(applyCast('', lines).text, lines.join('\n'))
})

test('applyCast : une phrase où le numéro est au milieu (« Awa (@Image 6), … ») n’est ajoutée qu’une fois', () => {
  const lines = castLines([card({ state: 'ready', assetId: 'r1', describe: 'Awa ([[ref]]), la vendeuse de beignets.' })], labelAttachments(att, pool))
  assert.deepEqual(lines, ['Awa (@Image 4), la vendeuse de beignets.'])
  const r = applyCast(scenario, lines)
  assert.equal(r.added, 1)
  const again = applyCast(r.text, lines)
  assert.deepEqual([again.added, again.text], [0, r.text]) // « déjà citées »
  assert.equal(applyCast('Elle (@Image 40) marche.', lines).added, 1) // « @Image 40 » n'est pas « @Image 4 »
})

test('applyCast refuse au-delà de promptMax et ne touche pas au texte', () => {
  const attached = labelAttachments(att, pool)
  const lines = castLines(ready, attached)
  // La limite est comptée sur le texte tel qu'il part : « @Image 4 » réécrit puis cité « Image 4 » (Happy Wan).
  const limit = (text) => {
    const ref = resolveAttachments({ attached, texts: [text], caps: hw.caps })
    return promptLimit(hw, { plans: [{ text: ref.texts[0] }], references: ref.references })
  }
  const long = 'x'.repeat(24950)
  const r = applyCast(long, lines, limit)
  assert.deepEqual(r, { error: `Le plan dépasserait ${nb(25000)} caractères : raccourcissez-le, ou citez les images à la main.` })
  assert.equal(long.length, 24950)
  const fits = applyCast('x'.repeat(24000), lines, limit)
  assert.equal(fits.added, 2)
  assert.ok(!limit(fits.text).over)
})

test('Refaire : la nouvelle image remplace l’ancienne et garde son numéro (« Image 4 »), la ligne citée vise toujours la bonne image', () => {
  const again = redo(ready, 'awa', 'a4')
  assert.deepEqual([again[0].state, again[0].replaces], ['queued', 'a4'])
  assert.equal(redo(ready, 'obj', 'x')[2].state, 'making') // en création : « Refaire » ne fait rien
  // Arrivée : `replace('a4', nouvelle)` (useAttachments) plutôt que détacher puis joindre.
  const pool2 = [...pool, img('r1b', 'Référence · Awa')]
  const att2 = replaceAttachment(att, 'a4', pool2.at(-1))
  assert.deepEqual(attachmentTokens(att2, pool2).map((x) => [x.asset.id, x.token]).slice(3), [['r1b', 'Image 4'], ['r2', 'Image 5']])
  const back = [{ ...again[0], state: 'ready', assetId: 'r1b' }, ready[1]]
  assert.deepEqual(castLines(back, labelAttachments(att2, pool2)), castLines(ready, labelAttachments(att, pool)))
  // Détacher puis joindre aurait décalé les numéros : Awa deviendrait « Image 5 ».
  const wrong = addAttachments(att.filter((x) => x.id !== 'a4'), [pool2.at(-1)], hw.caps, () => 'n').att
  assert.equal(attachmentTokens(wrong, pool2).find((x) => x.asset.id === 'r1b').token, 'Image 5')
})

test('errorText : textes des erreurs de la proposition', () => {
  assert.equal(errorText('daily_limit', { limit: 10 }), 'Limite du jour atteinte : 10 propositions. Revenez demain.')
  assert.equal(errorText('daily_limit'), 'Limite du jour atteinte. Revenez demain.')
  assert.equal(errorText({ status: 429, body: { error: 'daily_limit', limit: 10 } }), 'Limite du jour atteinte : 10 propositions. Revenez demain.')
  assert.equal(errorText('daily_failures'), 'Trop de propositions ont échoué aujourd’hui. Revenez demain.')
  assert.equal(errorText({ status: 429, body: { error: 'busy' } }), 'Une autre proposition est en cours. Réessayez dans un instant.')
  assert.equal(errorText({ status: 400, body: { error: 'no_room', max: 50 } }), 'Limite atteinte : 50 images.') // plus de place d'image (le bouton l'évite d'ordinaire)
  assert.equal(errorText('moderation'), 'Ce scénario ne peut pas être traité.')
  assert.equal(errorText({ status: 400, body: { error: 'invalid_text', min: 20, max: 25000 } }, { length: 5 }), 'Écrivez au moins une phrase de scénario.')
  assert.equal(errorText({ status: 400, body: { error: 'invalid_text', min: 20, max: 25000 } }, { length: 25001 }), `Scénario trop long : ${nb(25000)} caractères au plus.`)
  assert.equal(errorText('not_enhanceable'), 'Ce modèle ne prend pas d’images de référence.')
  assert.equal(errorText('provider'), 'La proposition n’a pas abouti. Réessayez.')
  assert.equal(errorText('account_blocked'), 'Votre compte est suspendu. Contactez le support.')
  assert.equal(errorText('refs_not_allowed'), 'Cette fonction n’est pas encore ouverte à votre compte.')
  assert.equal(errorText('inconnu'), 'La proposition n’a pas abouti. Réessayez.')
  assert.equal(errorText({ status: 0 }), 'Impossible de joindre le studio. Vérifiez votre connexion, puis réessayez.')
  for (const t of ['daily_limit', 'daily_failures', 'busy', 'moderation', 'invalid_text', 'not_enhanceable', 'provider', 'account_blocked', 'refs_not_allowed'].map((c) => errorText(c))) {
    assert.ok(!/prompt|asset/i.test(t), t) // jamais « prompt » ni « asset » à l'écran
  }
})

test('imageErrorText : textes des erreurs d’image', () => {
  assert.equal(imageErrorText('moderation'), 'Description refusée : modifiez-la. Rien n’a été débité.')
  assert.equal(imageErrorText('insufficient', { missing: 5.8 }), 'Solde insuffisant : il manque 5,8 cauris.')
  assert.equal(imageErrorText('provider', { refund: 2.9 }), 'L’image n’a pas pu être créée. Vous avez été remboursé.')
  // Remboursement annoncé seulement s'il a eu lieu : jamais en contradiction avec « Échec · rien n’a été débité ».
  assert.equal(imageErrorText('rejected', { refund: 0 }), 'L’image n’a pas pu être créée.')
  assert.equal(imageErrorText('lost'), 'Le service n’a pas gardé trace de cette image. Vérifiez votre solde et votre historique avant de réessayer.')
  assert.equal(imageErrorText('blocked'), 'Votre compte est suspendu. Contactez le support.')
  for (const f of ['lost', 'rejected', 'too_long', 'blocked', 'media']) assert.doesNotMatch(imageErrorText(f, { refund: 0 }), /rembours/)
})

test('cardView : l’état d’une image jointe suit la situation du moment (modèle, vidéo à refaire), pas son arrivée', () => {
  const kept = card({ state: 'ready', assetId: 'r1', held: 'kept' }) // arrivée pendant Kling
  assert.deepEqual([cardView(kept, { token: 'Image 4' }).held, cardView(kept, { token: 'Image 4' }).token], [undefined, 'Image 4']) // retour à Happy Wan : « Retirer »
  assert.equal(stateText(cardView(kept, { token: 'Image 4' })), 'Prête · Image 4')
  assert.equal(cardView(kept, { token: 'Image 4', references: false }).held, 'kept')
  const hidden = card({ state: 'ready', assetId: 'r1', held: 'hidden' })
  assert.equal(cardView(hidden, { token: 'Image 4' }).held, undefined) // vidéo à refaire quittée
  assert.equal(cardView(card({ state: 'ready', assetId: 'r1' }), { token: 'Image 4', hasIn: true }).held, 'hidden')
  // Retirée (plus de numéro) : « Joindre », sans mention trompeuse ; 'full' et 'away' restent.
  assert.deepEqual([cardView(hidden, {}).held, cardView(hidden, {}).token], [undefined, undefined])
  assert.equal(cardView(card({ state: 'ready', held: 'full' }), {}).held, 'full')
  assert.equal(cardView(card({ state: 'ready', held: 'away' }), {}).held, 'away')
  assert.equal(cardView(card({ state: 'making' }), { token: 'Image 4' }).token, undefined)
})

test('canRetry : « Réessayer » caché pour un échec définitif (compte suspendu, demande refusée…)', () => {
  assert.equal(canRetry(card({ state: 'canceled' })), true)
  for (const e of ['provider', 'lost', 'busy', 'moderation', 'unreachable']) assert.equal(canRetry(card({ state: 'failed', error: e })), true, e)
  for (const e of ['blocked', 'rejected', 'media', 'too_long', 'duration', 'too_expensive']) assert.equal(canRetry(card({ state: 'failed', error: e })), false, e)
  assert.equal(canRetry(card({ state: 'ready' })), false)
})
