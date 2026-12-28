import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { FORMAT_TOOLS, VIDEO_FORMATS, formatById, formatGroups } from '../src/lib/videoFormats.js'

const ids = (list) => list.map((f) => f.id)
const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')

test('les formats, dans l’ordre de la maquette', () => {
  assert.deepEqual(ids(VIDEO_FORMATS), ['libre', 'drama', 'pub', 'faceless', 'podcast', 'conte'])
  assert.equal(formatById('drama').project, 'drama')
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

test('formats de projet : la série, la pub, la faceless, le podcast et le conte animé, chacun avec son panneau de projet dans pages/Cinema.jsx', () => {
  const live = VIDEO_FORMATS.filter((f) => f.project)
  assert.deepEqual(ids(live), ['drama', 'pub', 'faceless', 'podcast', 'conte'])
  const src = read('../src/pages/Cinema.jsx')
  for (const f of live) {
    assert.equal(f.project, f.id)
    assert.match(src, new RegExp(`\\n  ${f.project}: lazy\\(`), f.id)
  }
})

test('tuile d’un format de projet : le logo YouTube ou une image, présente dans public', () => {
  for (const f of VIDEO_FORMATS.filter((f) => f.project)) {
    assert.notEqual(Boolean(f.yt), Boolean(f.thumb), f.id)
    if (f.thumb) assert.ok(existsSync(new URL(`../public${f.thumb}`, import.meta.url)), f.thumb)
  }
})

test('chaque entrée ouvre son panneau au clic, sans parcours guidé intermédiaire (comme les outils Image et Audio)', () => {
  for (const f of VIDEO_FORMATS) {
    assert.ok(f.title && f.desc && f.icon, f.id)
    assert.notEqual(Boolean(f.project), Boolean(f.tool), f.id) // un panneau de projet ou un outil : jamais une étiquette qui n'ouvre rien
    for (const k of ['intro', 'cta', 'steps']) assert.equal(f[k], undefined, `${f.id} ${k}`)
  }
  const src = read('../src/pages/Cinema.jsx')
  assert.doesNotMatch(src, /GuidedPath/)
  assert.doesNotMatch(src, /label="Mode"/) // la suite et la modification partent du menu d'une vidéo (lib/videoActions.js)
  assert.match(src, /if \(f\?\.tool && \(lent\.current === 'tpl' \|\| \(lent\.current && !written\) \|\| task !== 'refs'\)\) emptyScene\(\)\n\s+if \(f\) openTool\(f\.project \?\? f\.tool\)/)
  assert.match(src, /lent\.current = d\.tpl \? 'tpl' : null/) // « Ta demande » d'une vidéo à refaire remet aussi son texte
})

test('« Générer une vidéo » ouvre le générateur sans préréglage, visible sans drapeau, sous le même titre', () => {
  assert.deepEqual(FORMAT_TOOLS, ['video-refs'])
  const src = read('../src/components/cinema/tools.js')
  assert.ok(src.match(/export const SHOWN = new Set\(\[([\s\S]*?)\]\)/)[1].includes("'video-refs'"))
  assert.equal(src.match(/id: 'video-refs'.*?title: '([^']+)'/)[1], formatById('libre').title)
})

test('formatGroups : une vidéo, puis une série, sans rien perdre', () => {
  const groups = formatGroups()
  assert.deepEqual(groups.map((g) => [g.title, ids(g.items)]), [['Une vidéo', ['libre', 'pub', 'faceless', 'conte']], ['Une série d’épisodes', ['drama', 'podcast']]])
  assert.equal(groups.flatMap((g) => g.items).length, VIDEO_FORMATS.length) // une entrée sans groupe se perdrait
  assert.deepEqual(formatGroups([]), [])
})
