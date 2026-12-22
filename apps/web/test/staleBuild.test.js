import test from 'node:test'
import assert from 'node:assert/strict'
import {
  claimReload, entryScript, isNewBuildDeployed, preloadFailed, recoverFromStaleBuild, RELOAD_KEY, RELOAD_WINDOW_MS,
  resetStaleBuild, watchStaleBuild,
} from '../src/lib/staleBuild.js'
import worker from '../worker.js'

const memory = (init = {}) => {
  const data = { ...init }
  return { data, getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = String(v) } }
}
const page = (entry) => `<!doctype html><html><head><script type="module" crossorigin src="${entry}"></script>` +
  '<link rel="modulepreload" crossorigin href="/assets/vendor-1.js"></head><body><div id="root"></div></body></html>'

/** Fenêtre factice : évènements, page ouverte, sessionStorage (ou erreur à l'accès), réponse de `/` et rechargements. */
function fakeWindow({ storage = memory(), storageThrows = false, entry = '/assets/index-OLD.js', served = page('/assets/index-NEW.js'), offline = false } = {}) {
  const listeners = {}
  const win = {
    reloads: 0,
    fetches: [],
    addEventListener: (type, fn) => { (listeners[type] ??= []).push(fn) },
    dispatch: (type) => (listeners[type] ?? []).forEach((fn) => fn({ type })),
    location: { reload: () => { win.reloads++ } },
    document: { documentElement: { outerHTML: page(entry) } },
    fetch: async (url, init) => {
      win.fetches.push({ url, cache: init?.cache })
      if (offline) throw new TypeError('Failed to fetch')
      return { ok: true, text: async () => served }
    },
  }
  Object.defineProperty(win, 'sessionStorage', { get: () => { if (storageThrows) throw new Error('SecurityError'); return storage } })
  return win
}

test('claimReload : premier rechargement permis et noté, refusé dans la minute, permis après', () => {
  const s = memory()
  assert.equal(claimReload(s, 1_000_000), true)
  assert.equal(s.data[RELOAD_KEY], '1000000')
  assert.equal(claimReload(s, 1_000_000 + RELOAD_WINDOW_MS - 1), false)
  assert.equal(s.data[RELOAD_KEY], '1000000', 'un refus ne repousse pas la fenêtre')
  assert.equal(claimReload(s, 1_000_000 + RELOAD_WINDOW_MS), true)
})

test('claimReload : sans stockage, ou stockage en erreur, pas de rechargement (pas de garde possible)', () => {
  assert.equal(claimReload(null, 1), false)
  assert.equal(claimReload({ getItem: () => { throw new Error('x') }, setItem() {} }, 1), false)
  assert.equal(claimReload({ getItem: () => null, setItem: () => { throw new Error('quota') } }, 1), false)
})

test('claimReload : valeur illisible ou horloge revenue en arrière, le rechargement reste permis', () => {
  assert.equal(claimReload(memory({ [RELOAD_KEY]: 'abc' }), 5), true)
  assert.equal(claimReload(memory({ [RELOAD_KEY]: '9000' }), 5), true)
})

test('entryScript : script module de la page, quel que soit l’ordre des attributs ; rien sinon', () => {
  assert.equal(entryScript(page('/assets/index-BQrzE_m3.js')), '/assets/index-BQrzE_m3.js')
  assert.equal(entryScript('<script src="/assets/index-A.js" type="module"></script>'), '/assets/index-A.js')
  assert.equal(entryScript('<script src="https://site.test/assets/index-A.js?v=1" type=module></script>'), '/assets/index-A.js')
  assert.equal(entryScript('<script src="/x.js"></script><html>pas de module</html>'), null)
})

test('isNewBuildDeployed : vrai seulement si `/` annonce un autre script d’entrée, relu sans cache', async () => {
  const win = fakeWindow()
  assert.equal(await isNewBuildDeployed(win), true)
  assert.deepEqual(win.fetches, [{ url: '/', cache: 'no-store' }])
  assert.equal(await isNewBuildDeployed(fakeWindow({ served: page('/assets/index-OLD.js') })), false, 'même version : vraie panne')
  assert.equal(await isNewBuildDeployed(fakeWindow({ offline: true })), false, 'hors ligne : pas de rechargement')
  assert.equal(await isNewBuildDeployed(fakeWindow({ served: 'Service indisponible' })), false)
  assert.equal(await isNewBuildDeployed(fakeWindow({ entry: '/src/main.jsx', served: page('/src/main.jsx') })), false)
})

test('isNewBuildDeployed : réseau bloqué (même sans abandon possible), renonce après le délai', async () => {
  const win = fakeWindow()
  const hung = () => new Promise(() => {})
  const started = Date.now()
  assert.equal(await isNewBuildDeployed(win, hung, 30), false)
  assert.ok(Date.now() - started < 1000)
})

test('nouvelle version en ligne : un écran qui échoue recharge une fois ; plusieurs échecs, une seule vérification', async () => {
  resetStaleBuild()
  const win = fakeWindow()
  watchStaleBuild(win)
  assert.equal(preloadFailed(), false)
  win.dispatch('vite:preloadError')
  win.dispatch('vite:preloadError')
  assert.equal(preloadFailed(), true)
  assert.equal(win.fetches.length, 1)
  assert.equal(await recoverFromStaleBuild(win, () => 50_000), true)
  assert.equal(win.reloads, 1)
  assert.equal(await recoverFromStaleBuild(win, () => 60_000), false, 'deuxième écran en échec dans la minute : pas de boucle')
  assert.equal(win.reloads, 1)
  resetStaleBuild()
})

test('import en arrière-plan raté (filigrane…) : rien ne se recharge tant qu’aucun écran n’échoue', async () => {
  resetStaleBuild()
  const win = fakeWindow()
  watchStaleBuild(win)
  win.dispatch('vite:preloadError')
  await new Promise((r) => setTimeout(r, 10))
  assert.equal(win.reloads, 0)
  resetStaleBuild()
})

test('même version, hors ligne ou sans sessionStorage : pas de rechargement, l’erreur suit son cours', async () => {
  for (const opts of [{ served: page('/assets/index-OLD.js') }, { offline: true }, { storageThrows: true }]) {
    resetStaleBuild()
    const win = fakeWindow(opts)
    watchStaleBuild(win)
    win.dispatch('vite:preloadError')
    assert.equal(await recoverFromStaleBuild(win, () => 50_000), false, JSON.stringify(opts))
    assert.equal(win.reloads, 0)
  }
  resetStaleBuild()
})

test('sans import raté, un écran en échec ne recharge rien (vraie panne, signalée)', async () => {
  resetStaleBuild()
  assert.equal(await recoverFromStaleBuild(fakeWindow(), () => 1), false)
})

test('Worker du site : /assets/ introuvable donne 404 non mis en cache, le reste passe aux fichiers statiques', async () => {
  const seen = []
  const env = { ASSETS: { fetch: (req) => { seen.push(new URL(req.url).pathname); return new Response('<!doctype html>', { status: 200 }) } } }
  const miss = await worker.fetch(new Request('https://site.test/assets/Admin-abc123.js'), env)
  assert.equal(miss.status, 404)
  assert.equal(miss.headers.get('cache-control'), 'no-store')
  assert.match(miss.headers.get('content-type'), /^text\/plain/)
  assert.deepEqual(seen, [])
  const route = await worker.fetch(new Request('https://site.test/cinema/p/42'), env)
  assert.equal(route.status, 200)
  assert.deepEqual(seen, ['/cinema/p/42'])
  const lookalike = await worker.fetch(new Request('https://site.test/assetsx/a.js'), env)
  assert.equal(lookalike.status, 200)
})
