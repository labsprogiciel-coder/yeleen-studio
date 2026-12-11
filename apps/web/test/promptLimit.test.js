import { test } from 'node:test'
import assert from 'node:assert/strict'
import { VIDEO_MODELS, findModel } from '@studio/catalog'
import { styleText } from '@studio/catalog/styles'
import { ENHANCE_CHARS } from '@studio/catalog/text'
import { resolveAttachments } from '../src/lib/mentions.js'
import { promptLimit, templateReferences } from '../src/lib/promptLimit.js'

const hw = findModel(VIDEO_MODELS, 'happy-wan')
const img = { kind: 'image', url: 'https://v3b.fal.media/files/b/hw/1.png' }

test('limite de Happy Wan : comptée sur le texte envoyé (style, style de la marque, citations), comme l’API', () => {
  const x = (n) => [{ text: 'x'.repeat(n) }]
  assert.deepEqual(promptLimit(hw, { plans: x(25000) }), { max: 25000, length: 25000, over: false })
  assert.deepEqual(promptLimit(hw, { plans: x(25000), brandStyle: 'couleurs chaudes' }), { max: 25000, length: 25018, over: true })
  assert.equal(promptLimit(hw, { plans: x(24990), style: 'anime' }).length, 24990 + 2 + styleText('anime').length)
  assert.equal(promptLimit(hw, { plans: [{ text: '  plan  ' }] }).length, 4) // espaces retirés, comme à l'envoi
  // « <<<image_1>>> » part en « Image 1 » quand une image est jointe ; sinon tel quel.
  const cited = [{ text: `${'x'.repeat(24988)} <<<image_1>>>` }]
  assert.deepEqual(promptLimit(hw, { plans: cited, references: [img] }), { max: 25000, length: 24996, over: false })
  assert.equal(promptLimit(hw, { plans: cited }).over, true)
  assert.deepEqual(promptLimit(findModel(VIDEO_MODELS, 'kling-4'), { plans: x(30000) }), { max: null, length: 0, over: false }) // pas de limite annoncée
})

test('limite de Happy Wan : les pièces jointes « @Image 1 » de Cinéma, réécrites comme à l’envoi, puis citées « Image 1 »', () => {
  const attached = [{ id: 'a', token: 'Image 1', asset: { id: 'p', kind: 'image', name: 'photo' } }]
  const ref = resolveAttachments({ attached, texts: ['@Image 1 sourit'], caps: hw.caps })
  assert.deepEqual(ref.texts, ['@Image1 sourit'])
  assert.equal(promptLimit(hw, { plans: [{ text: ref.texts[0] }], references: ref.references }).length, 'Image 1 sourit'.length)
})

test('vidéo à refaire : références envoyées = fichiers fixes et entrées remplies, comme côté API', () => {
  const inputs = [
    { idx: 0, slot: 'reference', kind: 'image', mode: 'fixed' },
    { idx: 1, slot: 'reference', kind: 'image', mode: 'user', optional: true },
    { idx: 2, slot: 'source', kind: 'image', mode: 'user' },
    { idx: 3, slot: 'reference', kind: 'audio', mode: 'generated' },
  ]
  assert.deepEqual(templateReferences(inputs, { 3: { id: 'z' } }).map((i) => i.idx), [0, 3])
  assert.deepEqual(templateReferences(inputs, { 1: { id: 'y' }, 2: { id: 's' } }).map((i) => i.idx), [0, 1])
})

test('« Améliorer » : bornes partagées avec l’API', () => {
  assert.deepEqual(ENHANCE_CHARS, { min: 3, max: 2000 })
})
