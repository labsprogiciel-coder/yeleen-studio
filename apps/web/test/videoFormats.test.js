import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DEFAULT_FORMAT, SOON_TEXT, VIDEO_FORMATS, formatById, formatRows, isLive } from '../src/lib/videoFormats.js'
import { DRAMA, FACELESS, PODCAST } from '../src/components/project/examples.js'

const ids = (list) => list.map((f) => f.id)
const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')

test('les formats, dans l’ordre de la maquette', () => {
  assert.deepEqual(ids(VIDEO_FORMATS), ['drama', 'pub', 'clip', 'faceless', 'podcast', 'conte', 'explic', 'mocku', 'fairepart'])
  assert.equal(DEFAULT_FORMAT, 'drama')
  assert.ok(isLive(formatById(DEFAULT_FORMAT)))
  assert.equal(formatById('inconnu'), undefined)
})

test('identifiants uniques, distincts de ceux des outils de components/cinema/tools.js', () => {
  const all = ids(VIDEO_FORMATS)
  assert.equal(new Set(all).size, all.length)
  // tools.js importe des images et ne se charge pas sous node --test : on lit ses identifiants dans la source.
  const toolIds = [...read('../src/components/cinema/tools.js').matchAll(/\{ id: '([a-z0-9-]+)'/g)].map((m) => m[1])
  assert.ok(toolIds.length > 30 && toolIds.includes('video-refs') && toolIds.includes('clip-editor'))
  for (const id of all) assert.ok(!toolIds.includes(id), id)
})

test('formats vivants : la série, la faceless et le podcast, chacun avec son panneau de projet dans pages/Cinema.jsx', () => {
  const live = VIDEO_FORMATS.filter(isLive)
  assert.deepEqual(ids(live), ['drama', 'faceless', 'podcast'])
  const src = read('../src/pages/Cinema.jsx')
  for (const f of live) {
    assert.equal(f.project, f.id)
    assert.match(src, new RegExp(`\\n  ${f.project}: lazy\\(`), f.id)
  }
})

test('chaque format vivant a son parcours guidé : phrase, action et les étapes du projet, décrites', () => {
  const kits = { drama: DRAMA, faceless: FACELESS, podcast: PODCAST }
  for (const f of VIDEO_FORMATS.filter(isLive)) {
    assert.ok(f.title && f.desc && f.intro && f.icon, f.id)
    assert.match(f.cta, /^Commencer (la|le) /, f.id)
    // Les mêmes étapes que les onglets du panneau du projet, dans le même ordre.
    assert.deepEqual(f.steps.map((s) => s.name), kits[f.id].steps.map((s) => s.label), f.id)
    for (const s of f.steps) assert.ok(s.desc && !/Outil/.test(s.desc), `${f.id} ${s.name}`)
  }
  assert.equal(formatById('drama').cta, 'Commencer la série')
  assert.equal(formatById('faceless').cta, 'Commencer la vidéo')
  assert.equal(formatById('podcast').cta, 'Commencer le podcast')
})

test('les formats « Bientôt disponible » n’ont pas de parcours guidé', () => {
  for (const f of VIDEO_FORMATS.filter((x) => !isLive(x))) {
    assert.ok(f.title && f.desc && f.icon, f.id)
    assert.equal(f.steps, undefined, f.id)
    assert.equal(f.cta, undefined, f.id)
  }
})

test('formatRows : les formats non vivants sont grisés et disent « Bientôt disponible »', () => {
  const rows = formatRows()
  assert.deepEqual(ids(rows), ids(VIDEO_FORMATS))
  assert.deepEqual(rows.filter((r) => r.disabled).map((r) => r.id), ['pub', 'clip', 'conte', 'explic', 'mocku', 'fairepart'])
  for (const r of rows) {
    const f = formatById(r.id)
    assert.equal(r.desc, r.disabled ? SOON_TEXT : f.desc, r.id)
    assert.equal(r.title, f.title)
    assert.equal(r.icon, f.icon)
  }
  assert.equal(SOON_TEXT, 'Bientôt disponible')
  assert.deepEqual(rows.filter((r) => r.yt).map((r) => r.id), ['faceless', 'podcast'])
})

test('parcours de la faceless : « Chaîne » en premier, l’étape Style cite la musique de fond (son choix est dans le panneau)', () => {
  const steps = formatById('faceless').steps
  assert.equal(steps[0].name, 'Chaîne')
  assert.equal(steps[1].desc, 'La voix du narrateur, le style visuel de tes images et la musique de fond.')
})
