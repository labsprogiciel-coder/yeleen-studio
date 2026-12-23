import { test } from 'node:test'
import assert from 'node:assert/strict'
import { RATIO_LABELS } from '../src/lib/podcastData.js'
import { frameIcon, ratioChoices } from '../src/lib/settingsChoices.js'
import { radioKeys } from '../src/lib/radioKeys.js'

test('frameIcon : vertical pour 9:16, horizontal sinon', () => {
  assert.equal(frameIcon('9:16'), 'frame916')
  assert.equal(frameIcon('16:9'), 'frame169')
})

test('ratioChoices : le cadre écrit, sa destination à côté, l’étiquette entière lue', () => {
  assert.deepEqual(ratioChoices(['16:9', '9:16'], RATIO_LABELS), [
    { id: '16:9', icon: 'frame169', label: '16:9', sub: 'YouTube', title: '16:9 · YouTube', aria: '16:9 · YouTube' },
    { id: '9:16', icon: 'frame916', label: '9:16', sub: 'Shorts', title: '9:16 · Shorts', aria: '9:16 · Shorts' },
  ])
  assert.deepEqual(ratioChoices(['1:1']), [{ id: '1:1', icon: 'frame169', label: '1:1', sub: null, title: '1:1', aria: '1:1' }])
})

test('radioKeys : flèches en boucle, focus sur l’option choisie, autres touches ignorées', () => {
  globalThis.CSS ??= { escape: (s) => s }
  const focused = []
  const key = (k) => {
    let prevented = false
    const e = { key: k, preventDefault: () => { prevented = true }, currentTarget: { querySelector: (sel) => ({ focus: () => focused.push(sel) }) } }
    return { e, get prevented() { return prevented } }
  }
  const picked = []
  const ids = [30, 45, 60, 90]
  let k = key('ArrowRight')
  assert.equal(radioKeys(k.e, ids, 90, (v) => picked.push(v)), 30)
  assert.equal(k.prevented, true)
  k = key('ArrowUp')
  assert.equal(radioKeys(k.e, ids, 30, (v) => picked.push(v)), 90)
  k = key('Tab')
  assert.equal(radioKeys(k.e, ids, 30, (v) => picked.push(v)), undefined)
  assert.equal(k.prevented, false)
  assert.deepEqual(picked, [30, 90])
  assert.deepEqual(focused, ['[data-id="30"]', '[data-id="90"]'])
})
