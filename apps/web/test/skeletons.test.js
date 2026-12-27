import { afterEach, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { CONTE, DRAMA, FACELESS, PODCAST, PUB } from '../src/components/project/examples.js'
import { PROJECT_HEADS } from '../src/lib/projectHeads.js'
import { taleRunning, taleWords } from '../src/lib/tales.js'
import { PODCAST_FORMAT_DEFAULT } from '../src/lib/podcastData.js'
import { DRAMA_FORMAT_DEFAULT } from '../src/lib/dramaData.js'
import { FACELESS_FORMAT_DEFAULT } from '../src/lib/facelessData.js'
import { normalizePub } from '../src/lib/pubData.js'
import { CONTE_FORMAT_DEFAULT } from '../src/lib/conteData.js'
import { initialCollapsed, RAIL_KEY } from '../src/lib/railPrefs.js'
import { BOOT_KEY, BOOT_PATHS, holdBoot, rememberBoot, settleBoot } from '../src/lib/boot.js'

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1]

/** Attributs posés sur <html> par le script de index.html. */
function open({ store = {}, width = 1440, path = '/cinema', blocked = false } = {}) {
  const attrs = {}
  vm.runInNewContext(script, {
    document: { documentElement: { setAttribute: (k, v) => { attrs[k] = v } } },
    window: { innerWidth: width }, location: { pathname: path },
    localStorage: { getItem: (k) => { if (blocked) throw new Error('bloqué'); return store[k] ?? null } },
  })
  return attrs
}

test('ouverture : la forme du studio seulement pour une personne connue, sur les écrans du studio', () => {
  assert.equal(open({ store: { [BOOT_KEY]: '1' } })['data-boot'], 'on')
  assert.equal(open({ store: { [BOOT_KEY]: '1' }, path: '/recharge/retour' })['data-boot'], 'on')
  assert.equal(open()['data-boot'], undefined)
  for (const path of ['/', '/sign-in', '/terms', '/admin', '/cinematheque']) {
    assert.equal(open({ store: { [BOOT_KEY]: '1' }, path })['data-boot'], undefined, path)
    assert.equal(BOOT_PATHS.test(path), false, path)
  }
  assert.deepEqual(open({ blocked: true, width: 1000 }), { 'data-theme': 'light', 'data-rail': 'collapsed' })
})

test('ouverture : thème et barre latérale comme l’application', () => {
  assert.equal(open({ store: { 'yeelen.theme.v1': 'dark' } })['data-theme'], 'dark')
  assert.equal(open({ store: { theme: 'dark' } })['data-theme'], 'dark')
  assert.equal(open()['data-theme'], 'light')
  const theme = readFileSync(new URL('../src/lib/theme.jsx', import.meta.url), 'utf8')
  assert.match(theme, /STORAGE_KEY = 'yeelen\.theme\.v1'/)
  assert.match(theme, /FALLBACK_KEY = 'theme'/)
  for (const stored of [undefined, 'collapsed', 'expanded', 'autre']) for (const width of [390, 1279, 1280, 1600]) {
    assert.equal(open({ store: { [RAIL_KEY]: stored }, width })['data-rail'] === 'collapsed', initialCollapsed(stored, width), `${stored} ${width}`)
  }
})

const tick = (ms = 80) => new Promise((r) => setTimeout(r, ms))
let attrs, store
beforeEach(() => {
  attrs = {}; store = {}
  globalThis.document = { documentElement: { setAttribute: (k, v) => { attrs[k] = v }, removeAttribute: (k) => { delete attrs[k] }, hasAttribute: (k) => k in attrs } }
  globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v }, removeItem: (k) => { delete store[k] } }
})
afterEach(() => { delete globalThis.document; delete globalThis.localStorage })

test('la forme tient d’une attente à la suivante, puis s’efface en fondu', async () => {
  attrs['data-boot'] = 'on'
  const auth = holdBoot(); settleBoot()
  await tick()
  assert.equal(attrs['data-boot'], 'on')
  auth(); const screen = holdBoot()
  await tick()
  assert.equal(attrs['data-boot'], 'on')
  screen(); screen() // finir deux fois ne compte qu'une fois
  await tick()
  assert.equal(attrs['data-boot'], 'out')
  await tick(400)
  assert.equal('data-boot' in attrs, false)
})

test('sans attente, le premier affichage la retire ; inconnu, une attente ne la montre pas', async () => {
  attrs['data-boot'] = 'on'; settleBoot()
  await tick()
  assert.equal(attrs['data-boot'], 'out')
  await tick(400)
  const end = holdBoot()
  assert.equal('data-boot' in attrs, false)
  end()
  const known = holdBoot(true) // tout juste connectée
  assert.equal(attrs['data-boot'], 'on')
  known(); await tick(400)
  rememberBoot(true); assert.equal(store[BOOT_KEY], '1')
  rememberBoot(false); assert.equal(BOOT_KEY in store, false)
})

test('forme des projets : mêmes titres, cadre et libellés que les vrais écrans', () => {
  const kits = { podcast: [PODCAST, PODCAST_FORMAT_DEFAULT], drama: [DRAMA, DRAMA_FORMAT_DEFAULT], faceless: [FACELESS, FACELESS_FORMAT_DEFAULT], conte: [CONTE, CONTE_FORMAT_DEFAULT], pub: [PUB, normalizePub().format] }
  assert.deepEqual(Object.keys(kits), Object.keys(PROJECT_HEADS))
  for (const [kind, [kit, format]] of Object.entries(kits)) {
    const head = PROJECT_HEADS[kind]
    assert.equal(kit.panelTitle, head.panelTitle)
    assert.equal(kit.ui.loading, head.loading)
    assert.equal(kit.ui.gridTitle, head.grid)
    assert.equal(taleWords(kind).ask, head.ask)
    assert.equal(format.ratio, head.ratio)
    assert.equal(Boolean(kit.styleFamilies || kit.plain), Boolean(head.style))
  }
})

test('rien n’est en création tant que le projet n’est pas chargé', () => {
  for (const id of ['', null, undefined]) assert.equal(taleRunning({ id, status: 'idea' }, { writing: id, launching: id }), false)
  assert.equal(taleRunning({ id: 'ep1', status: 'idea' }, { writing: 'ep1', launching: '' }), true)
  assert.equal(taleRunning({ id: 'ep1', status: 'idea' }, { writing: '', launching: 'ep1' }), true)
  assert.equal(taleRunning({ id: 'ep1', status: 'busy' }, {}), true)
  assert.equal(taleRunning({ id: 'ep1', status: 'idea' }, { writing: 'ep2' }), false)
})
