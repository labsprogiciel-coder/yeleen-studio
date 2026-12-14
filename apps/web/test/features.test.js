import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FEATURE_NAMES, parseFeatures } from '../src/lib/features.js'

const every = (v) => FEATURE_NAMES.map(() => v)

test('par défaut, tout est éteint (MVP : studio Cinéma, sans page d’accueil)', () => {
  assert.equal(parseFeatures('').home, false)
  for (const v of [undefined, '', '  ', ',']) assert.deepEqual(Object.values(parseFeatures(v)), every(false))
})

test('on allume des écrans par nom, sans tenir compte de la casse ni des espaces', () => {
  const f = parseFeatures(' Image , VIDEO ')
  assert.equal(f.image, true)
  assert.equal(f.video, true)
  assert.equal(f.audio, false)
  assert.equal(f.spot, false)
  assert.equal(f.brand, false)
})

test('« all » allume tout ; un nom inconnu ne fait rien', () => {
  assert.deepEqual(Object.values(parseFeatures('all')), every(true))
  assert.deepEqual(Object.values(parseFeatures('inconnu')), every(false))
})

test('« refsai » : le bouton « Créer les références avec l’IA », éteint par défaut, allumé par son nom ou par « all »', () => {
  assert.equal(parseFeatures('').refsai, false)
  assert.equal(parseFeatures('catalog').refsai, false)
  assert.equal(parseFeatures('catalog, RefsAI').refsai, true)
  assert.equal(parseFeatures('all').refsai, true)
})

test('« projects » : les formats de projet du menu Vidéo, éteints par défaut, allumés par leur nom ou par « all »', () => {
  assert.ok(FEATURE_NAMES.includes('projects'))
  assert.equal(parseFeatures('').projects, false)
  assert.equal(parseFeatures('tools').projects, false)
  assert.equal(parseFeatures('tools, Projects').projects, true)
  assert.equal(parseFeatures('all').projects, true)
})
