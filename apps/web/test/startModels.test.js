import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { IMAGE_MODELS, findModel } from '@studio/catalog'
import { findEditModel } from '@studio/catalog/edit-models'
import { findTool, toolCheck, toolInput } from '@studio/catalog/tools'
import { VOICES } from '@studio/catalog/voices'
import { IMAGE_GROUPS, IMAGE_STARTS } from '../src/lib/imageModels.js'
import { AUDIO_GROUPS, AUDIO_STARTS } from '../src/lib/audioModels.js'
import { searchModels } from '../src/lib/modelGroups.js'
import { waveBars } from '../src/lib/wave.js'

const ids = (list) => list.map((m) => m.id)

test('images et sons à refaire : identifiants uniques, thème connu et jamais vide, prix positif', () => {
  const all = [...IMAGE_STARTS, ...AUDIO_STARTS]
  assert.equal(new Set(ids(all)).size, all.length)
  for (const [groups, models] of [[IMAGE_GROUPS, IMAGE_STARTS], [AUDIO_GROUPS, AUDIO_STARTS]]) {
    for (const m of models) assert.ok(groups.some((g) => g.id === m.group) && m.cost > 0, m.id)
    for (const g of groups) assert.ok(models.filter((m) => m.group === g.id).length > 4, g.id)
  }
})

test('chaque image à refaire a sa vignette, et des réglages que son outil accepte', () => {
  const editor = findTool('editor')
  const field = (k) => editor.inputs.find((f) => f.key === k)
  for (const m of IMAGE_STARTS) {
    assert.ok(existsSync(new URL(`../public${m.img}`, import.meta.url)), m.img)
    assert.ok(m.text && m.en && m.text !== m.en, m.id)
    if (m.tool === 'image') {
      const { caps } = findModel(IMAGE_MODELS, m.model)
      assert.ok(IMAGE_MODELS.some((x) => x.id === m.model) && caps.resolutions.includes(m.res) && caps.ratios.includes(m.ratio), m.id)
      assert.equal(m.photos, 0, `${m.id} : le Générateur d'images ne prend pas de photo`)
      continue
    }
    assert.ok(m.photos >= 1 && m.photos <= field('images').max && m.text.length <= field('prompt').max && findEditModel(m.model), m.id)
    for (const [k, v] of [['resolution', m.res], ['ratio', m.ratio]]) assert.ok(field(k).options.some((o) => o.id === v), `${m.id} : ${v}`)
    const inputs = { model: m.model, prompt: m.text, resolution: m.res, ratio: m.ratio, images: Array(m.photos).fill('https://f/x.png') }
    assert.equal(toolCheck(editor, inputs), null)
    assert.deepEqual([toolInput(editor, inputs).aspect_ratio, toolInput(editor, inputs).resolution], [m.ratio, m.res])
  }
})

test('chaque son à refaire ouvre un outil audio avec une voix ou des réglages qui existent', () => {
  assert.deepEqual(AUDIO_STARTS.filter((m) => m.voice).map((m) => m.voice).sort(), VOICES.map((v) => v.id).sort())
  for (const m of AUDIO_STARTS.filter((x) => !x.voice)) {
    const t = findTool(m.tool)
    for (const f of t.inputs) assert.ok(f.type === 'text' ? m.values[f.key] === m.text && m.text.length <= f.max && m.en.length <= f.max : f.options.some((o) => o.id === m.values[f.key]), `${m.id} : ${f.key}`)
  }
})

test('la recherche suit les thèmes de la liste affichée', () => {
  assert.deepEqual(ids(searchModels(IMAGE_STARTS, 'decors maquis', IMAGE_GROUPS)), ['im-maquis'])
  assert.equal(searchModels(AUDIO_STARTS, 'effets sonores', AUDIO_GROUPS).length, 8)
})

test('l’onde d’un son ne change pas d’un affichage à l’autre et tient dans sa hauteur', () => {
  for (const g of AUDIO_GROUPS) {
    const a = waveBars('Afrobeat', 2, g.id)
    assert.deepEqual(a, waveBars('Afrobeat', 2, g.id))
    assert.ok(a.length === 30 && a.every((h) => h >= 4 && h <= 44), g.id)
  }
})
