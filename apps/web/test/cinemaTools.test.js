import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PROJECTS, isProject, tabIn, toolIn, visibleTools } from '../src/lib/cinemaTools.js'
import { parseFeatures } from '../src/lib/features.js'

// Listes réduites, à la forme d'ALL_TOOLS (components/cinema/tools.js, qui importe des images et ne se charge pas sous node --test).
const ALL = {
  image: [{ id: 'image' }, { id: 'relight' }],
  video: [{ id: 'video-refs' }, { id: 'video-gen' }, { id: 'clip-editor' }],
  audio: [{ id: 'voice-generator' }],
  recipe: [{ id: 'wf-a' }, { id: 'wf-b' }],
}
const SHOWN = new Set(['image', 'video-refs', 'video-gen', 'voice-generator'])
const ids = (list) => list.map((t) => t.id)

test('drapeau projects éteint : ni podcast, ni série courte, ni faceless, la liste reste celle de SHOWN', () => {
  const lists = visibleTools(ALL, parseFeatures(''), SHOWN)
  assert.deepEqual(ids(lists.video), ['video-refs', 'video-gen'])
  assert.deepEqual(ids(lists.image), ['image'])
  assert.deepEqual(ids(lists.recipe), ['wf-a', 'wf-b'])
  assert.equal(toolIn(lists, 'podcast'), undefined)
  assert.equal(tabIn(lists, 'podcast'), undefined)
  assert.equal(toolIn(lists, 'drama'), undefined)
  assert.equal(toolIn(lists, 'faceless'), undefined)
})

test('drapeau projects allumé : Podcast YouTube, Série courte et Faceless en tête de l’onglet Vidéo, même sans le drapeau tools', () => {
  const lists = visibleTools(ALL, parseFeatures('projects'), SHOWN)
  assert.deepEqual(ids(lists.video), ['podcast', 'drama', 'faceless', 'video-refs', 'video-gen'])
  assert.deepEqual(ids(lists.image), ['image'])
  assert.deepEqual(ids(lists.audio), ['voice-generator'])
  const p = toolIn(lists, 'podcast')
  assert.equal(p.title, 'Podcast YouTube')
  assert.equal(p.desc, 'Une émission à deux voix')
  assert.ok(isProject(p))
  assert.equal(tabIn(lists, 'podcast'), 'video')
  const d = toolIn(lists, 'drama')
  assert.equal(d.title, 'Série courte')
  assert.equal(d.desc, 'Un feuilleton en épisodes d’une minute')
  assert.equal(d.icon, 'film')
  assert.ok(isProject(d))
  assert.equal(tabIn(lists, 'drama'), 'video')
  const f = toolIn(lists, 'faceless')
  assert.equal(f.title, 'Faceless')
  assert.equal(f.desc, 'Des vidéos en voix off, sans visage')
  assert.equal(f.icon, 'speak')
  assert.ok(isProject(f))
  assert.equal(tabIn(lists, 'faceless'), 'video')
})

test('« all » : tous les outils, le podcast, la série courte et la faceless ; les outils ne sont pas des projets', () => {
  const lists = visibleTools(ALL, parseFeatures('all'), SHOWN)
  assert.deepEqual(ids(lists.video), ['podcast', 'drama', 'faceless', 'video-refs', 'video-gen', 'clip-editor'])
  assert.deepEqual(ids(lists.image), ['image', 'relight'])
  assert.equal(isProject(toolIn(lists, 'video-gen')), false)
  assert.equal(isProject(undefined), false)
  assert.equal(tabIn(lists, 'clip-editor'), 'video')
})

test('les listes d’entrée ne sont pas modifiées, et chaque projet a une icône, un titre et une description', () => {
  const before = JSON.stringify(ALL)
  visibleTools(ALL, { tools: true, projects: true }, SHOWN)
  assert.equal(JSON.stringify(ALL), before)
  for (const p of Object.values(PROJECTS).flat()) {
    assert.ok(isProject(p) && p.icon && p.title && p.desc, p.id)
  }
  // Identifiants uniques : chacun ouvre sa vue (PROJECT_VIEWS de pages/Cinema.jsx).
  const all = Object.values(PROJECTS).flat().map((p) => p.id)
  assert.equal(new Set(all).size, all.length)
})

test('chaque format de projet a sa vue dans pages/Cinema.jsx', () => {
  const src = readFileSync(new URL('../src/pages/Cinema.jsx', import.meta.url), 'utf8')
  for (const p of Object.values(PROJECTS).flat()) {
    assert.match(src, new RegExp(`\\n  ${p.id}: lazy\\(`), p.id)
  }
})
