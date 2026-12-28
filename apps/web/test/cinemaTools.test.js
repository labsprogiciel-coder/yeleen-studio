import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PROJECTS, isProject, listedTools, toolGroups, tabIn, toolIn, visibleTools } from '../src/lib/cinemaTools.js'
import { parseFeatures } from '../src/lib/features.js'

// Listes réduites, à la forme d'ALL_TOOLS (components/cinema/tools.js, qui importe des images et ne se charge pas sous node --test).
const ALL = {
  image: [{ id: 'image' }, { id: 'relight' }],
  video: [{ id: 'video-refs', desc: 'Longue description', brief: 'Courte' }, { id: 'video-gen', desc: 'Sans résumé' }, { id: 'clip-editor', desc: 'Éditer' }],
  audio: [{ id: 'voice-generator' }],
  recipe: [{ id: 'wf-a' }, { id: 'wf-b' }],
}
const SHOWN = new Set(['image', 'video-refs', 'video-gen', 'voice-generator'])
const ids = (list) => list.map((t) => t.id)

test('les onglets, dans l’ordre : Image, Vidéo, Audio, Outils, Modèles', () => {
  assert.deepEqual(Object.keys(visibleTools(ALL, parseFeatures(''), SHOWN)), ['image', 'video', 'audio', 'outils', 'recipe'])
  assert.deepEqual(Object.keys(visibleTools(ALL, parseFeatures('all'), SHOWN)), ['image', 'video', 'audio', 'outils', 'recipe'])
})

test('sans drapeau : Vidéo porte les cinq formats de projet et le générateur, Outils les autres outils vidéo de SHOWN, description longue intacte', () => {
  const lists = visibleTools(ALL, parseFeatures(''), SHOWN)
  assert.deepEqual(ids(lists.video), ['video-refs', 'drama', 'pub', 'faceless', 'podcast', 'conte'])
  assert.deepEqual(ids(lists.outils), ['video-gen'])
  // `brief` ne remplace pas `desc` : la visite (Showcase) garde la description longue, la liste lit `brief ?? desc`
  assert.equal(toolIn(lists, 'video-refs').desc, 'Longue description')
  assert.equal(toolIn(lists, 'video-refs').brief, 'Courte')
  assert.equal(toolIn(lists, 'video-gen').desc, 'Sans résumé')
  assert.equal(toolIn(lists, 'video-gen').brief, undefined)
  assert.deepEqual(ids(lists.image), ['image'])
  assert.deepEqual(ids(lists.audio), ['voice-generator'])
  assert.deepEqual(ids(lists.recipe), ['wf-a', 'wf-b'])
  assert.equal(tabIn(lists, 'video-gen'), 'outils')
  assert.equal(tabIn(lists, 'video-refs'), 'video') // son retour ramène à la liste d'où on l'ouvre
  assert.equal(toolIn(lists, 'clip-editor'), undefined)
})

test('les formats de projet : titres de la liste, icône, logo YouTube et onglet Vidéo', () => {
  const lists = visibleTools(ALL, parseFeatures(''), SHOWN)
  const d = toolIn(lists, 'drama')
  assert.equal(d.title, 'Série et short drama')
  assert.equal(d.desc, 'Épisodes en 16:9 ou en vertical')
  assert.equal(d.icon, 'film')
  assert.equal(d.yt, false)
  const f = toolIn(lists, 'faceless')
  assert.equal(f.title, 'Vidéo faceless')
  assert.equal(f.desc, 'Voix off, sans montrer de visage')
  assert.equal(f.icon, 'speak')
  assert.equal(f.yt, true)
  const p = toolIn(lists, 'podcast')
  assert.equal(p.title, 'Podcast YouTube')
  assert.equal(p.desc, 'Une émission à deux voix')
  assert.equal(p.icon, 'mic')
  assert.equal(p.yt, true)
  const c = toolIn(lists, 'conte')
  assert.equal(c.title, 'Animation')
  assert.equal(c.desc, 'Histoires animées en voix off')
  assert.equal(c.icon, 'book')
  assert.equal(c.yt, false)
  for (const id of ['drama', 'pub', 'faceless', 'podcast', 'conte']) {
    assert.ok(isProject(toolIn(lists, id)), id)
    assert.equal(tabIn(lists, id), 'video', id)
  }
})

test('« all » : tous les autres outils vidéo dans Outils, les mêmes entrées dans Vidéo ; les outils ne sont pas des projets', () => {
  const lists = visibleTools(ALL, parseFeatures('all'), SHOWN)
  assert.deepEqual(ids(lists.video), ['video-refs', 'drama', 'pub', 'faceless', 'podcast', 'conte'])
  assert.deepEqual(ids(lists.outils), ['video-gen', 'clip-editor'])
  assert.deepEqual(ids(lists.image), ['image', 'relight'])
  assert.equal(isProject(toolIn(lists, 'video-gen')), false)
  assert.equal(isProject(undefined), false)
  assert.equal(tabIn(lists, 'clip-editor'), 'outils')
})

test('les listes d’entrée ne sont pas modifiées, et chaque projet a une icône, un titre et une description', () => {
  const before = JSON.stringify(ALL)
  visibleTools(ALL, { tools: true }, SHOWN)
  visibleTools(ALL, {}, SHOWN)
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

test('listedTools : l’onglet Outils ne liste que les outils demandés, dans leur ordre ; la recherche par identifiant reste complète', () => {
  for (const flags of [parseFeatures(''), parseFeatures('all')]) {
    const lists = visibleTools(ALL, flags, SHOWN)
    const listed = listedTools(lists, ['video-gen', 'absent'])
    assert.deepEqual(ids(listed.outils), ['video-gen'])
    // les autres onglets sont ceux de visibleTools
    for (const k of ['image', 'video', 'audio', 'recipe']) assert.equal(listed[k], lists[k], k)
    // un outil retiré de la liste s'ouvre toujours par son identifiant (vidéo à refaire, idée de l'accueil)
    assert.equal(tabIn(lists, 'video-gen'), 'outils')
  }
  assert.deepEqual(ids(listedTools(visibleTools(ALL, {}, SHOWN), []).outils), [])
  const before = JSON.stringify(visibleTools(ALL, {}, SHOWN))
  const lists = visibleTools(ALL, {}, SHOWN)
  listedTools(lists, ['video-gen'])
  assert.equal(JSON.stringify(lists), before)
})

test('l’onglet Outils de Cinéma : « Modifier la vidéo » et « Remplacer un personnage », et rien d’autre', () => {
  const src = readFileSync(new URL('../src/components/cinema/tools.js', import.meta.url), 'utf8')
  assert.match(src, /export const OUTILS_LIST = \['modify-video', 'motion-transfer'\]/)
  assert.match(src, /id: 'motion-transfer', icon: 'user', title: 'Remplacer un personnage'/)
  // les deux outils listés s'ouvrent sans le drapeau `tools`
  const shown = src.match(/export const SHOWN = new Set\(\[([\s\S]*?)\]\)/)[1]
  for (const id of ['modify-video', 'motion-transfer']) assert.ok(shown.includes(`'${id}'`), id)
  const panel = readFileSync(new URL('../src/components/cinema/ToolPanel.jsx', import.meta.url), 'utf8')
  assert.match(panel, /toolGroups\(LISTED\[tab\], MAKES\)/)
})

test('toolGroups : « Créer » puis « Retoucher », ordre gardé ; un seul groupe n’a pas de titre', () => {
  const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
  assert.deepEqual(toolGroups(list, new Set(['c', 'a'])).map((g) => [g.title, ids(g.items)]), [['Créer', ['a', 'c']], ['Retoucher', ['b']]])
  assert.deepEqual(toolGroups(list, new Set()).map((g) => [g.title, ids(g.items)]), [[undefined, ['a', 'b', 'c']]])
  assert.deepEqual(toolGroups([], new Set(['a'])), [])
})
