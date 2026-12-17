import { test } from 'node:test'
import assert from 'node:assert/strict'
import { api, isAborted, setTokenGetter } from '../src/lib/api.js'
import { adminError } from '../src/lib/admin.js'

/** Faux fetch : note chaque appel (adresse, méthode, corps) et répond avec `reply(appel)` ({ status, body }). */
function fakeFetch(reply) {
  const calls = []
  const real = globalThis.fetch
  globalThis.fetch = async (url, init = {}) => {
    const call = { url: new URL(String(url).replace(/^undefined/, ''), 'http://api') /* sans VITE_API_URL hors Vite */, method: init.method ?? 'GET', body: init.body === undefined ? undefined : JSON.parse(init.body) }
    calls.push(call)
    const { status = 200, body = {} } = reply(call)
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  }
  return { calls, restore: () => { globalThis.fetch = real } }
}

const q = { country: 'BF', operator: 'orange', phone: '+22670123456', pack: 'studio' }

test('topupOptions et adminUsers : POST, données dans le corps, rien dans l’adresse', async () => {
  const f = fakeFetch(() => ({ body: { ok: true } }))
  try {
    assert.deepEqual(await api.topupOptions(q), { ok: true })
    assert.deepEqual(await api.adminUsers('alice@example.test'), { ok: true })
    assert.equal(f.calls.length, 2)
    const [opt, search] = f.calls
    assert.deepEqual([opt.method, opt.url.pathname, opt.url.search, opt.body], ['POST', '/topups/options', '', q])
    assert.deepEqual([search.method, search.url.pathname, search.url.search, search.body], ['POST', '/admin/users/search', '', { q: 'alice@example.test' }])
    for (const c of f.calls) assert.ok(!/70123456|alice/.test(c.url.href), c.url.href)
  } finally { f.restore() }
})

test('API d’avant ce changement (404 ou 405 sur le POST) : une seule nouvelle demande, par l’ancienne forme GET', async () => {
  for (const status of [404, 405]) {
    const f = fakeFetch((c) => (c.method === 'POST' ? { status, body: {} } : { body: { legacy: true } }))
    try {
      assert.deepEqual(await api.topupOptions(q), { legacy: true })
      assert.deepEqual(await api.adminUsers('bob'), { legacy: true })
      assert.deepEqual(f.calls.map((c) => [c.method, c.url.pathname]), [['POST', '/topups/options'], ['GET', '/topups/options'], ['POST', '/admin/users/search'], ['GET', '/admin/users']])
      assert.deepEqual(Object.fromEntries(f.calls[1].url.searchParams), q)
      assert.equal(f.calls[3].url.searchParams.get('q'), 'bob')
    } finally { f.restore() }
  }
})

test('autre erreur de la nouvelle route (refus, blocage, panne) : rendue telle quelle, sans repli par l’adresse', async () => {
  for (const [status, error] of [[400, 'invalid_phone'], [403, 'account_blocked'], [502, 'provider'], [410, 'gone']]) {
    const f = fakeFetch(() => ({ status, body: { error } }))
    try {
      await assert.rejects(api.topupOptions(q), (e) => e.status === status && e.message === error)
      await assert.rejects(api.adminUsers('x'), (e) => e.status === status)
      assert.ok(f.calls.every((c) => c.method === 'POST'))
    } finally { f.restore() }
  }
})

/** Faux fetch des dépôts de modèle : note adresse, méthode, en-têtes et corps ; répond avec `reply(appel, n)`. */
function uploadFetch(reply) {
  const calls = []
  const real = globalThis.fetch
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url).replace(/^undefined/, ''), 'http://api')
    const call = { url: u, path: u.pathname, method: init.method ?? 'GET', headers: { ...init.headers }, body: init.body }
    calls.push(call)
    const { status = 200, body = {}, text } = reply(call, calls.length - 1)
    return new Response(text ?? JSON.stringify(body), { status })
  }
  return { calls, restore: () => { globalThis.fetch = real } }
}
const clip = () => { const f = new Blob([new Uint8Array([1, 2, 3])], { type: 'video/mp4' }); f.name = 'clip.mp4'; return f }

test('dépôt d’un fichier de modèle : ticket demandé avec le jeton de session, puis fichier envoyé à son adresse sans jeton, ticket dans l’en-tête', async () => {
  setTokenGetter(async () => 'tok')
  let tickets = 0
  const f = uploadFetch((c) => (c.path.endsWith('/uploads') ? { status: 201, body: { url: 'https://api.example/template-uploads/tpl', ticket: `T${++tickets}`, expires: 1 } } : { status: 201, body: { key: 'templates/tpl/x.mp4' } }))
  try {
    const file = clip()
    assert.deepEqual(await api.adminUploadTemplateFile('tpl', file, 'source'), { key: 'templates/tpl/x.mp4' })
    const [ticket, upload] = f.calls
    assert.equal(f.calls.length, 2)
    assert.deepEqual([ticket.method, ticket.path, ticket.headers.authorization, JSON.parse(ticket.body)], ['POST', '/admin/templates/tpl/uploads', 'Bearer tok', { role: 'source', type: 'video/mp4', size: 3, name: 'clip.mp4' }])
    assert.deepEqual([upload.method, upload.url.href, upload.headers, upload.body], ['POST', 'https://api.example/template-uploads/tpl', { 'content-type': 'video/mp4', authorization: 'Ticket T1' }, file])
  } finally { f.restore(); setTokenGetter(null) }
})

test('dépôt d’un fichier de modèle : un 503 storage_error est renvoyé une fois, avec un nouveau ticket ; un second échec, ou une autre erreur, remonte', async () => {
  const run = async (uploads) => {
    let tickets = 0
    let sent = 0
    const f = uploadFetch((c) => (c.path.endsWith('/uploads') ? { status: 201, body: { url: 'https://api.example/template-uploads/tpl', ticket: `T${++tickets}` } } : uploads[sent++] ?? uploads.at(-1)))
    try { return { out: await api.adminUploadTemplateFile('tpl', clip(), 'source', { retryWait: 0 }), calls: f.calls } } catch (e) { return { err: e, calls: f.calls } } finally { f.restore() }
  }
  const busy = { status: 503, body: { error: 'storage_error' } }
  const ok = { status: 201, body: { key: 'templates/tpl/x.mp4' } }
  let r = await run([busy, ok])
  assert.equal(r.out?.key, 'templates/tpl/x.mp4')
  assert.deepEqual(r.calls.map((c) => c.headers.authorization ?? c.path), ['/admin/templates/tpl/uploads', 'Ticket T1', '/admin/templates/tpl/uploads', 'Ticket T2'])
  r = await run([busy, busy, ok])
  assert.deepEqual([r.err?.status, r.err?.body?.error, r.calls.length], [503, 'storage_error', 4])
  r = await run([{ status: 415, body: { error: 'unsupported_type' } }, ok])
  assert.deepEqual([r.err?.status, r.calls.length], [415, 2])
  r = await run([{ status: 403, body: { error: 'ticket_expired' } }, ok])
  assert.deepEqual([r.err?.status, r.err?.body?.error, r.calls.length], [403, 'ticket_expired', 2])
  assert.match(adminError(r.err), /trop longtemps/)
})

test('dépôt d’un fichier de modèle : refus du ticket (401, 403, 404 du modèle) rendu tel quel, sans envoi du fichier', async () => {
  for (const [status, error, message] of [[401, 'unauthorized', /session a expiré/], [403, 'forbidden', /réservé aux administrateurs/], [404, 'not_found', /Introuvable/], [503, 'db_unavailable', /./]]) {
    const f = uploadFetch(() => ({ status, body: { error } }))
    try {
      const err = await api.adminUploadTemplateFile('tpl', clip(), 'input').then(() => null, (e) => e)
      assert.deepEqual([err?.status, err?.body?.error, f.calls.length], [status, error, 1])
      assert.match(adminError(err), message)
    } finally { f.restore() }
  }
})

test('dépôt d’un fichier de modèle : API d’avant le ticket (404 sans code, 405) ou sans WEBHOOK_SECRET (503 uploads_not_configured) → ancien dépôt direct, avec le jeton de session', async () => {
  setTokenGetter(async () => 'tok')
  try {
    for (const old of [{ status: 404, text: '404 Not Found' }, { status: 405, text: 'Method Not Allowed' }, { status: 503, body: { error: 'uploads_not_configured' } }]) {
      const f = uploadFetch((c) => (c.path.endsWith('/uploads') ? old : { status: 201, body: { key: 'templates/tpl/y.mp4' } }))
      try {
        assert.deepEqual(await api.adminUploadTemplateFile('tpl', clip(), 'video'), { key: 'templates/tpl/y.mp4' })
        const up = f.calls[1]
        assert.deepEqual([f.calls.length, up.path, Object.fromEntries(up.url.searchParams), up.headers], [2, '/admin/templates/tpl/files', { role: 'video', name: 'clip.mp4' }, { 'content-type': 'video/mp4', authorization: 'Bearer tok' }])
      } finally { f.restore() }
    }
  } finally { setTokenGetter(null) }
})

/** Faux XMLHttpRequest : note chaque envoi ; `script(xhr)` joue l'envoi (avancement, réponse ou panne). */
function fakeXhr(script) {
  const sent = []
  const real = globalThis.XMLHttpRequest
  globalThis.XMLHttpRequest = class {
    constructor() { this.upload = {}; this.headers = {} }
    open(method, url) { Object.assign(this, { method, url }) }
    setRequestHeader(k, v) { this.headers[k] = v }
    send(body) { this.body = body; sent.push(this); queueMicrotask(() => script(this)) }
  }
  return { sent, restore: () => { if (real) globalThis.XMLHttpRequest = real; else delete globalThis.XMLHttpRequest } }
}

test('dépôt d’un fichier de modèle avec onProgress : envoi par XHR, avancement rendu, mêmes erreurs que fetch', async () => {
  const f = uploadFetch(() => ({ status: 201, body: { url: 'https://api.example/template-uploads/tpl', ticket: 'T1' } }))
  try {
    const answer = (status, text) => (x) => {
      x.upload.onprogress({ loaded: 1, total: 3, lengthComputable: true })
      x.upload.onprogress({ loaded: 3, total: 3, lengthComputable: true })
      Object.assign(x, { status, responseText: text })
      x.onload()
    }
    let x = fakeXhr(answer(201, JSON.stringify({ key: 'templates/tpl/z.mp4' })))
    const seen = []
    try {
      const file = clip()
      assert.deepEqual(await api.adminUploadTemplateFile('tpl', file, 'source', { onProgress: (l, t) => seen.push([l, t]) }), { key: 'templates/tpl/z.mp4' })
      assert.deepEqual(seen, [[1, 3], [3, 3]])
      const [s] = x.sent
      assert.deepEqual([x.sent.length, s.method, s.url, s.headers, s.body], [1, 'POST', 'https://api.example/template-uploads/tpl', { 'content-type': 'video/mp4', authorization: 'Ticket T1' }, file])
      assert.equal(f.calls.length, 1) // seul le ticket passe par fetch
    } finally { x.restore() }
    // Refus de l'API : ApiError avec le corps JSON ; corps illisible : {}.
    x = fakeXhr(answer(415, JSON.stringify({ error: 'unsupported_type' })))
    try {
      await assert.rejects(api.adminUploadTemplateFile('tpl', clip(), 'source', { onProgress: () => {} }), (e) => e.status === 415 && e.body.error === 'unsupported_type')
    } finally { x.restore() }
    x = fakeXhr(answer(502, '<html>Bad gateway</html>'))
    try {
      await assert.rejects(api.adminUploadTemplateFile('tpl', clip(), 'source', { onProgress: () => {} }), (e) => e.status === 502 && Object.keys(e.body).length === 0)
    } finally { x.restore() }
    // Réseau coupé ou envoi interrompu : unreachable.
    for (const ev of ['onerror', 'onabort', 'ontimeout']) {
      x = fakeXhr((r) => r[ev]())
      try {
        await assert.rejects(api.adminUploadTemplateFile('tpl', clip(), 'source', { onProgress: () => {} }), (e) => e.status === 0 && e.body.error === 'unreachable')
      } finally { x.restore() }
    }
    // 503 storage_error : renvoyé une fois, nouveau ticket.
    let n = 0
    x = fakeXhr((r) => { Object.assign(r, n++ === 0 ? { status: 503, responseText: '{"error":"storage_error"}' } : { status: 201, responseText: '{"key":"k"}' }); r.onload() })
    try {
      assert.deepEqual(await api.adminUploadTemplateFile('tpl', clip(), 'source', { onProgress: () => {}, retryWait: 0 }), { key: 'k' })
      assert.equal(x.sent.length, 2)
    } finally { x.restore() }
  } finally { f.restore() }
})

test('dépôt d’un fichier de modèle : « Annuler » (AbortSignal) interrompt l’envoi XHR → ApiError aborted, sans nouvel essai', async () => {
  const f = uploadFetch(() => ({ status: 201, body: { url: 'https://api.example/template-uploads/tpl', ticket: 'T1' } }))
  const ac = new AbortController()
  // L'envoi reste ouvert (avancement à moitié) jusqu'à l'annulation ; abort() déclenche onabort, comme un navigateur.
  const x = fakeXhr((r) => { r.abort = () => r.onabort(); r.upload.onprogress({ loaded: 5, total: 10, lengthComputable: true }) })
  try {
    const seen = []
    const p = api.adminUploadTemplateFile('tpl', clip(), 'source', { onProgress: (l, t) => { seen.push([l, t]); ac.abort() }, signal: ac.signal })
    const err = await p.then(() => null, (e) => e)
    assert.ok(isAborted(err))
    assert.deepEqual([err.status, err.body.error, seen, x.sent.length, f.calls.length], [0, 'aborted', [[5, 10]], 1, 1])
    // Déjà annulé : le fichier ne part pas.
    const again = await api.adminUploadTemplateFile('tpl', clip(), 'source', { onProgress: () => {}, signal: ac.signal }).then(() => null, (e) => e)
    assert.ok(isAborted(again))
    assert.deepEqual([x.sent.length, f.calls.length], [1, 1]) // ni fichier ni ticket
  } finally { x.restore(); f.restore() }
})

test('dépôt annulé pendant la demande du ticket : le signal va jusqu’au fetch, ApiError aborted (pas le repli, pas unreachable)', async () => {
  const real = globalThis.fetch
  const seen = []
  const ac = new AbortController()
  globalThis.fetch = (url, init = {}) => {
    seen.push({ url: String(url), signal: init.signal })
    return new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError'))))
  }
  try {
    const p = api.adminUploadTemplateFile('tpl', clip(), 'source', { signal: ac.signal }).then(() => null, (e) => e)
    await new Promise((r) => setTimeout(r, 0))
    ac.abort()
    const err = await p
    assert.ok(isAborted(err), String(err?.body?.error))
    assert.equal(seen.length, 1) // seulement le ticket : pas de repli vers l'ancienne route
    assert.ok(seen[0].url.endsWith('/admin/templates/tpl/uploads'))
    assert.equal(seen[0].signal, ac.signal)
  } finally { globalThis.fetch = real }
})

test('dépôt annulé pendant la lecture de la réponse : ApiError aborted, pas un succès ({})', async () => {
  const ac = new AbortController()
  // Ticket, puis fichier par fetch : la réponse arrive, mais son corps n'est lisible qu'après l'annulation.
  const real = globalThis.fetch
  let n = 0
  globalThis.fetch = async () => {
    if (n++ === 0) return new Response(JSON.stringify({ url: 'https://api.example/template-uploads/tpl', ticket: 'T1' }), { status: 201 })
    const res = new Response('{"key":"k"}', { status: 201 })
    res.json = async () => { ac.abort(); throw new SyntaxError('interrompu') }
    return res
  }
  try {
    const err = await api.adminUploadTemplateFile('tpl', clip(), 'source', { signal: ac.signal }).then(() => null, (e) => e)
    assert.ok(isAborted(err))
  } finally { globalThis.fetch = real }
  // Par XHR : annulé au moment de la réponse (onload) → aborted, pas le corps.
  const f = uploadFetch(() => ({ status: 201, body: { url: 'https://api.example/template-uploads/tpl', ticket: 'T1' } }))
  const ac2 = new AbortController()
  const x = fakeXhr((r) => { r.abort = () => {}; ac2.abort(); Object.assign(r, { status: 201, responseText: '{"key":"k"}' }); r.onload() })
  try {
    const err = await api.adminUploadTemplateFile('tpl', clip(), 'source', { onProgress: () => {}, signal: ac2.signal }).then(() => null, (e) => e)
    assert.ok(isAborted(err))
  } finally { x.restore(); f.restore() }
})

test('épisodes d’une production : lecture, script (enregistrement, écriture par l’IA) et lancement, identifiants encodés', async () => {
  const f = fakeFetch(() => ({ body: { ok: true } }))
  try {
    await api.episodes('p/1')
    await api.saveEpisodeScript('p/1', 'ep 1', 'Karim : Non.')
    await api.writeEpisodeScript('p/1', 'ep1')
    await api.writeEpisodeScript('p/1', 'ep1', { model: 'happy-wan' })
    const spec = { requestId: 'ep-12345678', model: 'happy-wan', resolution: '720p', expectedCost: 216.2 }
    await api.generateEpisode('p/1', 'ep1', spec)
    assert.deepEqual(f.calls.map((c) => [c.method, c.url.pathname, c.body]), [
      ['GET', '/productions/p%2F1/episodes', undefined],
      ['PUT', '/productions/p%2F1/episodes/ep%201/script', { script: 'Karim : Non.' }],
      // L'écriture par l'IA demande toujours la réponse immédiate (`async`) : elle se fait côté serveur et se suit (lib/aiWrites.js).
      ['POST', '/productions/p%2F1/episodes/ep1/script', { async: true }],
      ['POST', '/productions/p%2F1/episodes/ep1/script', { model: 'happy-wan', async: true }],
      ['POST', '/productions/p%2F1/episodes/ep1', spec],
    ])
  } finally { f.restore() }
})

test('écritures de l’IA : saison et script demandés avec `async`, écriture relue et accusée par son id (encodés)', async () => {
  const f = fakeFetch((c) => (c.method === 'POST' && /\/season$/.test(c.url.pathname) ? { status: 202, body: { write: { id: 'w1', name: 'season', ep: null, status: 'running', startedAt: 5 } } } : { body: { ok: true } }))
  try {
    // 202 : la réponse immédiate est rendue comme un succès, avec l'écriture à suivre.
    assert.deepEqual(await api.writeSeason('p/1'), { write: { id: 'w1', name: 'season', ep: null, status: 'running', startedAt: 5 } })
    await api.productionWrite('p/1', 'w/1')
    await api.seenProductionWrite('p/1', 'w/1')
    assert.deepEqual(f.calls.map((c) => [c.method, c.url.pathname, c.body]), [
      ['POST', '/productions/p%2F1/season', { async: true }],
      ['GET', '/productions/p%2F1/writes/w%2F1', undefined],
      ['POST', '/productions/p%2F1/writes/w%2F1/seen', {}],
    ])
  } finally { f.restore() }
  // Écriture inconnue ou d'une autre production : le refus garde son code.
  const g = fakeFetch(() => ({ status: 404, body: { error: 'write_not_found' } }))
  try {
    await assert.rejects(api.productionWrite('p1', 'w9'), (e) => e.status === 404 && e.body.error === 'write_not_found')
  } finally { g.restore() }
})

test('relecture d’une écriture : le `signal` du suivi part avec la requête, et l’annulation rejette `aborted` (statut 0, tolérée par le suivi)', async () => {
  const real = globalThis.fetch
  const inits = []
  // Requête bloquée : ni réponse ni échec, jusqu'à l'annulation (comme fetch : rejet quand le signal tombe).
  globalThis.fetch = (url, init = {}) => {
    inits.push(init)
    return new Promise((resolve, reject) => { init.signal?.addEventListener('abort', () => reject(new DOMException('annulée', 'AbortError')), { once: true }) })
  }
  try {
    const ctl = new AbortController()
    const p = api.productionWrite('p1', 'w1', { signal: ctl.signal }).catch((e) => e)
    await new Promise((r) => { setImmediate(r) })
    assert.equal(inits[0].signal, ctl.signal)
    ctl.abort()
    const e = await p
    assert.deepEqual([isAborted(e), e.status, e.body.error], [true, 0, 'aborted'])
    // Sans signal (accusé, autres appels) : la requête part comme avant, sans rien de plus.
    api.productionWrite('p1', 'w1').catch(() => {})
    await new Promise((r) => { setImmediate(r) })
    assert.equal('signal' in inits[1], false)
  } finally { globalThis.fetch = real }
})

test('lancement d’un épisode refusé : l’erreur garde le corps (code, bornes, épisode) pour le message', async () => {
  const f = fakeFetch(() => ({ status: 402, body: { error: 'insufficient', missing: 12, balance: 3 } }))
  try {
    await assert.rejects(api.generateEpisode('p1', 'ep1', { requestId: 'ep-12345678' }), (e) => e.status === 402 && e.body.error === 'insufficient' && e.body.missing === 12)
  } finally { f.restore() }
})
