import { test } from 'node:test'
import assert from 'node:assert/strict'
import { VIDEO_MODELS, durationOptions, findModel } from '@studio/catalog'
import { genDefaults } from '../src/lib/genDefaults.js'

test('« Nouvelle vidéo » : des réglages vides que chaque modèle accepte', () => {
  for (const { id, caps } of VIDEO_MODELS) {
    const d = genDefaults(caps)
    assert.equal(d.plans.length, 1, id)
    assert.equal(d.plans[0].text, '', id)
    if (caps.resolutions) assert.ok(caps.resolutions.includes(d.res), `${id} : ${d.res}`)
    if (caps.ratios) assert.ok(caps.ratios.includes(d.ratio), `${id} : ${d.ratio}`)
    if (caps.fps) assert.ok(caps.fps.includes(d.fps), `${id} : ${d.fps}`)
    const secs = durationOptions(caps, d.res, d.fps)
    if (secs.length) assert.ok(secs.includes(d.plans[0].dur), `${id} : ${d.plans[0].dur} s`)
    assert.deepEqual([d.sound, d.camera, d.refs], [true, 'none', {}], id)
  }
})

test('réglages de départ : format automatique s’il existe, 720p sinon le premier ; sans modèle, ceux du panneau « Modifier »', () => {
  const kling = genDefaults(findModel(VIDEO_MODELS, 'kling-4-5').caps)
  assert.deepEqual([kling.res, kling.ratio, kling.plans[0].dur], ['480p', 'auto', 5])
  assert.deepEqual(genDefaults(undefined), { plans: [{ text: '', dur: 5 }], res: '720p', ratio: '16:9', sound: true, fps: 25, camera: 'none', refs: {} })
})
