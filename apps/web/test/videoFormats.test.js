import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { SOON_TEXT, VIDEO_FORMATS, formatById, formatRows, isLive } from '../src/lib/videoFormats.js'

const ids = (list) => list.map((f) => f.id)
const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')

test('les formats, dans l’ordre de la maquette', () => {
  assert.deepEqual(ids(VIDEO_FORMATS), ['drama', 'pub', 'clip', 'faceless', 'podcast', 'conte', 'explic', 'mocku', 'fairepart'])
  assert.ok(isLive(formatById('drama')))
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

test('formats vivants : la série, la faceless, le podcast et le conte animé, chacun avec son panneau de projet dans pages/Cinema.jsx', () => {
  const live = VIDEO_FORMATS.filter(isLive)
  assert.deepEqual(ids(live), ['drama', 'faceless', 'podcast', 'conte'])
  const src = read('../src/pages/Cinema.jsx')
  for (const f of live) {
    assert.equal(f.project, f.id)
    assert.match(src, new RegExp(`\\n  ${f.project}: lazy\\(`), f.id)
  }
})

test('un format vivant ouvre son panneau au clic, sans parcours guidé intermédiaire (comme les outils Image et Audio)', () => {
  for (const f of VIDEO_FORMATS) {
    assert.ok(f.title && f.desc && f.icon, f.id)
    for (const k of ['intro', 'cta', 'steps']) assert.equal(f[k], undefined, `${f.id} ${k}`)
  }
  const src = read('../src/pages/Cinema.jsx')
  assert.doesNotMatch(src, /GuidedPath/)
  assert.match(src, /const pickFormat = \(id\) => \{ const f = formatById\(id\); if \(isLive\(f\)\) openTool\(f\.project\) \}/)
})

test('formatRows : les formats non vivants sont grisés et disent « Bientôt disponible »', () => {
  const rows = formatRows()
  assert.deepEqual(ids(rows), ids(VIDEO_FORMATS))
  assert.deepEqual(rows.filter((r) => r.disabled).map((r) => r.id), ['pub', 'clip', 'explic', 'mocku', 'fairepart'])
  for (const r of rows) {
    const f = formatById(r.id)
    assert.equal(r.desc, r.disabled ? SOON_TEXT : f.desc, r.id)
    assert.equal(r.title, f.title)
    assert.equal(r.icon, f.icon)
  }
  assert.equal(SOON_TEXT, 'Bientôt disponible')
  assert.deepEqual(rows.filter((r) => r.yt).map((r) => r.id), ['faceless', 'podcast'])
})
