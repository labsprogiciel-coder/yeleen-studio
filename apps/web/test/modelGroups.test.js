import { test } from 'node:test'
import assert from 'node:assert/strict'
import { VIDEO_MODELS } from '@studio/catalog'
import { RECIPES } from '@studio/catalog/recipes'
import { templateCost } from '../src/lib/templates.js'
import { GROUPS, allModels, fromRecipe, fromTemplate, groupOf, searchModels } from '../src/lib/modelGroups.js'

const tpl = (o) => ({ id: 'x', name: 'X', category: 'pub', video: 'https://f/x.mp4', ratio: '9:16', sound: false, modelId: VIDEO_MODELS[0].id, plans: [{ dur: 5 }], inputs: [{ idx: 0, slot: 'start', mode: 'user', kind: 'image', label: 'La photo du sac' }], ...o })

test('chaque catégorie a son thème ; une catégorie inconnue ou absente va dans Réseaux sociaux', () => {
  assert.equal(groupOf('immobilier'), 'pubs')
  assert.equal(groupOf('mode'), 'mode')
  assert.equal(groupOf('explication'), 'cinema')
  for (const c of ['danse', 'lifestyle', 'nouvelle', null, undefined, 'constructor']) assert.equal(groupOf(c), 'reseaux')
})

test('chaque workflow du catalogue a un thème connu, un prix et ce qu’il faut fournir', () => {
  const ids = new Set(GROUPS.map((g) => g.id))
  for (const r of RECIPES) {
    const m = fromRecipe(r)
    assert.ok(ids.has(m.group) && m.cost > 0 && m.need, r.id)
    assert.ok(m.need.length <= 24, `${r.id} : trop long pour une tuile`)
  }
  assert.equal(new Set(RECIPES.map((r) => fromRecipe(r).group)).size, 4, 'aucun thème vide sans les vidéos de l’API')
})

test('une vidéo à refaire : ce qu’il faut fournir, son instant fixe et la vidéo d’origine', () => {
  const t = tpl()
  const m = fromTemplate(t)
  assert.deepEqual([m.need, m.group, m.still, m.cost, m.src], ['La photo du sac', 'pubs', 0.1, templateCost(t), t])
  assert.equal(fromTemplate(tpl({ inputs: [] })).need, 'Rien à fournir')
  assert.equal(fromTemplate(tpl({ id: 'look-du-jour' })).still, 3)
})

test('du moins cher au plus cher, vidéos et workflows mêlés, rien ne se perd', () => {
  const list = allModels([tpl()])
  assert.equal(list.length, RECIPES.length + 1)
  assert.ok(list.some((m) => m.id === 'x'))
  const costs = list.map((m) => m.cost)
  assert.deepEqual(costs, [...costs].sort((a, b) => a - b))
})

test('un workflow se trouve aussi par l’intitulé de ses entrées, sans allonger sa tuile', () => {
  const hit = searchModels(allModels([]), 'vêtement').find((m) => m.id === 'wf-fal-vton')
  assert.equal(hit?.need, '2 photos')
})

test('la recherche ignore accents, casse et ordre des mots, et cherche aussi la catégorie et le thème', () => {
  const list = allModels([tpl({ id: 'a', name: 'Scène d’action', category: 'cinema' }), tpl({ id: 'b', name: 'Trio', category: 'danse' })])
  const ids = (q) => searchModels(list, q).map((m) => m.id)
  assert.deepEqual(ids('ACTION scene'), ['a'])
  assert.deepEqual(ids("scène d'action"), ['a'])
  assert.deepEqual(ids('danse'), ['b'])
  assert.ok(ids('cinéma').includes('a') && !ids('cinema').includes('b'))
  assert.deepEqual(ids('zzz'), [])
})
