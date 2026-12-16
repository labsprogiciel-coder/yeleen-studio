import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { Account } from '../src/account-do.js'
import app from '../src/index.js'
import { signBody } from '../src/paygate.js'
import { GRAPH, META_KEEP, emitMeta, markRegistration, metaClient, metaConfig, metaConsent, metaContext, metaFresh, normEmail, normPhone, sha256, userData } from '../src/meta.js'
import { resetUserCache } from '../src/users.js'
import { testD1 } from './d1.js'

const SECRET = 'whsec_test'
const META = { META_PIXEL_ID: '1234567890', META_CAPI_TOKEN: 'EAAtest_jeton_secret' }
const hash = (s) => createHash('sha256').update(s).digest('hex')
const FBP = 'fb.1.1700000000000.1234567890'
const FBC = 'fb.1.1700000000000.IwAR_test-Clic42'
const consent = { consent: true, fbp: FBP, fbc: FBC, url: 'https://qreativ.app/cinema?pack=studio#x' }
const who = { 'cf-connecting-ip': '203.0.113.7', 'user-agent': 'Mozilla/5.0 (test)' }

/**
 * L'API entière avec le vrai Account (stockage en mémoire et alarme, visibles ici), un faux paygate et un faux Meta. `vars` va au
 * Worker ET au Durable Object (en production, ils partagent les mêmes variables et secrets). `metaReply` : réponse de Meta
 * ({ status, body }) ; `collect` : réponse de paygate à l'encaissement ({ status, body }).
 */
function setup({ vars = {}, metaReply = () => ({ body: { events_received: 1 } }), collect = (body) => ({ status: 201, body: payment(body) }) } = {}) {
  const store = new Map()
  let alarm = null
  const storage = {
    get: async (k) => structuredClone(store.get(k)), put: async (k, v) => { store.set(k, structuredClone(v)) },
    getAlarm: async () => alarm, setAlarm: async (t) => { alarm = t },
  }
  const account = new Account({ storage }, { ENV: 'dev', ...vars })
  const env = {
    ENV: 'dev', ALLOWED_ORIGINS: 'https://qreativ.app', PAYGATE_URL: 'https://paygate.test', PAYGATE_KEY: 'pgk_test', PAYGATE_WEBHOOK_SECRET: SECRET, ...vars,
    ACCOUNT: { idFromName: (n) => n, get: () => ({ fetch: (url, init) => account.fetch(new Request(url, init)) }) },
  }
  const meta = []
  const paygate = []
  const real = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    const u = new URL(String(url))
    const body = init?.body ? JSON.parse(init.body) : undefined
    if (u.hostname === 'graph.facebook.com') {
      meta.push({ url: String(url), body })
      const r = metaReply(body)
      return new Response(JSON.stringify(r.body ?? {}), { status: r.status ?? 200 })
    }
    paygate.push({ path: u.pathname, body })
    if (u.pathname === '/v1/collections') { const r = collect(body); return new Response(JSON.stringify(r.body), { status: r.status }) }
    return new Response(JSON.stringify({ error: { code: 'not_found' } }), { status: 404 })
  }
  const json = async (path, init) => { const res = await app.fetch(new Request(`http://api${path}`, init), env); return { status: res.status, body: await res.json() } }
  const topup = (ref) => store.get(`topup:${ref}`)
  return { env, json, meta, paygate, topup, account, store, alarm: () => alarm, restore: () => { globalThis.fetch = real } }
}
const payment = (body, extra = {}) => ({
  id: 'pg123', reference: body.reference, status: 'processing', amount: body.amount, currency: 'XOF', operator: body.operator, counterparty: body.phone,
  method: { authType: 'PROVIDER_AUTH', instructions: null, codeInstructions: null }, failure: null, metadata: body.metadata, ...extra,
})
const post = (body, headers = {}) => ({ method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })
const order = { pack: 'createur', country: 'BF', operator: 'moov', phone: '70 12 34 56' }
async function webhook(t, type, data) {
  const raw = JSON.stringify({ id: `evt_${type}`, type, createdAt: Date.now(), late: false, data })
  return t.json('/webhooks/payments', { method: 'POST', headers: { 'paygate-signature': await signBody(SECRET, raw, Math.floor(Date.now() / 1000)) }, body: raw })
}

test('Meta, configuration : sans identifiant de pixel valable ou sans jeton, tout est sans effet', async () => {
  assert.equal(metaConfig({}), null)
  assert.equal(metaConfig({ META_PIXEL_ID: '1234567890' }), null)
  assert.equal(metaConfig({ META_CAPI_TOKEN: 'x' }), null)
  assert.equal(metaConfig({ META_PIXEL_ID: 'pixel', META_CAPI_TOKEN: 'x' }), null)
  assert.deepEqual(metaConfig({ ...META, META_TEST_EVENT_CODE: ' TEST123 ' }), { pixelId: '1234567890', token: 'EAAtest_jeton_secret', testCode: 'TEST123' })
  let built = false
  assert.equal(emitMeta({}, async () => { built = true; return [] }), null)
  assert.equal(built, false)
  assert.equal(await metaContext({}, { input: consent, ip: '203.0.113.7', ua: 'x' }), null) // rien n'est gardé sans configuration
})

test('Meta, normalisation et hachage : e-mail en minuscules sans espaces, numéro en chiffres seuls avec l’indicatif', async () => {
  assert.equal(normEmail('  Awa@Example.COM '), 'awa@example.com')
  assert.equal(normEmail('pas un e-mail'), null)
  assert.equal(normPhone('+226 70 12 34 56'), '22670123456')
  assert.equal(normPhone('0022670123456'), '22670123456')
  assert.equal(normPhone('123'), null)
  assert.equal(await sha256('awa@example.com'), hash('awa@example.com'))
  const u = await userData({ uid: 'user_awa', ctx: { em: hash('awa@example.com'), ip: '203.0.113.7', ua: 'UA', fbp: FBP, fbc: null }, phone: '+22670123456' })
  assert.deepEqual(u, { external_id: hash('user_awa'), em: hash('awa@example.com'), ph: hash('22670123456'), client_ip_address: '203.0.113.7', client_user_agent: 'UA', fbp: FBP })
})

test('Meta, accord : sans `consent: true`, rien ; cookies invalides ignorés ; adresse sans paramètres', async () => {
  assert.equal(metaConsent(undefined), null)
  assert.equal(metaConsent({ consent: 'true', fbp: FBP }), null)
  assert.equal(metaConsent({ consent: false, fbp: FBP }), null)
  assert.deepEqual(metaConsent({ consent: true, fbp: 'fb.1.x', fbc: 'n’importe quoi', url: 'javascript:alert(1)' }), { fbp: null, fbc: null, url: null })
  assert.deepEqual(metaConsent(consent), { fbp: FBP, fbc: FBC, url: 'https://qreativ.app/cinema' })
  const ctx = await metaContext(META, { input: consent, ip: '203.0.113.7', ua: 'UA', email: 'Awa@example.test', now: 5 })
  assert.deepEqual(ctx, { fbp: FBP, fbc: FBC, url: 'https://qreativ.app/cinema', ip: '203.0.113.7', ua: 'UA', em: hash('awa@example.test'), at: 5 })
})

test('Meta, envoi : POST /<pixel>/events, jeton dans le corps, jamais dans l’adresse ni dans un message d’erreur', async () => {
  const calls = []
  const ok = metaClient({ ...metaConfig({ ...META, META_TEST_EVENT_CODE: 'TEST1' }), fetch: async (url, init) => { calls.push({ url, init }); return new Response('{"events_received":1}') } })
  await ok.send([{ event_name: 'PageView' }])
  assert.equal(calls[0].url, `${GRAPH}/1234567890/events`)
  assert.ok(!calls[0].url.includes('EAAtest'))
  assert.equal(calls[0].init.method, 'POST')
  assert.deepEqual(JSON.parse(calls[0].init.body), { data: [{ event_name: 'PageView' }], access_token: 'EAAtest_jeton_secret', test_event_code: 'TEST1' })

  const echo = { error: { message: 'Invalid token EAAtest_jeton_secret for awa@example.test', email: 'awa@example.test' } }
  const bad = metaClient({ ...metaConfig(META), fetch: async () => new Response(JSON.stringify(echo), { status: 400 }) })
  const e = await bad.send([]).catch((x) => x)
  assert.equal(e.status, 400)
  assert.ok(!e.message.includes('EAAtest_jeton_secret'), e.message)
  assert.ok(!e.message.includes('"email":"awa@example.test"'), e.message)

  const down = metaClient({ ...metaConfig(META), fetch: async () => { throw new TypeError('fetch failed') } })
  assert.equal((await down.send([]).catch((x) => x)).message, 'meta events 0: unreachable')
})

test('Meta, recharge avec accord : InitiateCheckout à l’ouverture, Purchase une seule fois au crédit, puis contexte effacé', async () => {
  const t = setup({ vars: META })
  try {
    const { status, body } = await t.json('/topups', post({ ...order, meta: consent }, who))
    assert.equal(status, 201)
    const ref = body.topup.reference
    assert.equal(body.topup.meta, undefined) // jamais rendu à l'interface
    assert.equal(t.meta.length, 1)
    const [start] = t.meta[0].body.data
    assert.equal(t.meta[0].body.access_token, 'EAAtest_jeton_secret')
    assert.deepEqual(start, {
      event_name: 'InitiateCheckout', event_time: start.event_time, event_id: ref, action_source: 'website', event_source_url: 'https://qreativ.app/cinema',
      user_data: { external_id: hash('demo'), ph: hash('22670123456'), client_ip_address: '203.0.113.7', client_user_agent: 'Mozilla/5.0 (test)', fbp: FBP, fbc: FBC },
      custom_data: { value: 5000, currency: 'XOF', content_ids: ['createur'], content_type: 'product' },
    })
    assert.equal(t.topup(ref).meta.ip, '203.0.113.7') // gardé le temps de la recharge

    const sent = t.paygate.find((c) => c.path === '/v1/collections').body
    const done = payment(sent, { status: 'completed' })
    assert.equal((await webhook(t, 'payment.completed', done)).status, 200)
    assert.equal((await webhook(t, 'payment.completed', done)).status, 200) // rejoué : ni second crédit ni second achat
    assert.equal((await t.json(`/topups/${ref}`)).body.topup.status, 'completed')
    const purchases = t.meta.flatMap((c) => c.body.data).filter((e) => e.event_name === 'Purchase')
    assert.equal(purchases.length, 1)
    assert.equal(purchases[0].event_id, ref)
    assert.deepEqual(purchases[0].custom_data, { value: 5000, currency: 'XOF', content_ids: ['createur'], content_type: 'product' })
    assert.equal(purchases[0].user_data.client_ip_address, '203.0.113.7')
    assert.equal(t.topup(ref).meta, undefined) // adresse IP et navigateur effacés une fois la recharge payée
    assert.equal((await t.json('/wallet')).body.balance, 240 + 160)
  } finally { t.restore() }
})

test('Meta, recharge sans accord : aucun appel à Meta, rien de gardé', async () => {
  const t = setup({ vars: META })
  try {
    const { body } = await t.json('/topups', post({ ...order, meta: { ...consent, consent: false } }, who))
    assert.equal(t.topup(body.topup.reference).meta, undefined)
    const sent = t.paygate.find((c) => c.path === '/v1/collections').body
    await webhook(t, 'payment.completed', payment(sent, { status: 'completed' }))
    assert.equal(t.meta.length, 0)
    assert.equal((await t.json('/wallet')).body.balance, 240 + 160)
  } finally { t.restore() }
})

test('Meta, sans configuration : l’accord du navigateur ne fait rien garder ni envoyer', async () => {
  const t = setup()
  try {
    const { body } = await t.json('/topups', post({ ...order, meta: consent }, who))
    assert.equal(t.topup(body.topup.reference).meta, undefined)
    const sent = t.paygate.find((c) => c.path === '/v1/collections').body
    await webhook(t, 'payment.completed', payment(sent, { status: 'completed' }))
    assert.equal(t.meta.length, 0)
  } finally { t.restore() }
})

test('Meta, recharge échouée : contexte effacé ; un paiement tardif est crédité sans achat signalé', async () => {
  const t = setup({ vars: META })
  try {
    const { body } = await t.json('/topups', post({ ...order, meta: consent }, who))
    const ref = body.topup.reference
    const sent = t.paygate.find((c) => c.path === '/v1/collections').body
    await webhook(t, 'payment.expired', payment(sent, { status: 'expired' }))
    assert.equal(t.topup(ref).meta, undefined)
    await webhook(t, 'payment.completed', payment(sent, { status: 'completed' }))
    assert.equal((await t.json('/wallet')).body.balance, 240 + 160)
    assert.deepEqual(t.meta.flatMap((c) => c.body.data).map((e) => e.event_name), ['InitiateCheckout'])
  } finally { t.restore() }
})

test('Meta, en panne : la recharge et le crédit se font quand même', async () => {
  const t = setup({ vars: META, metaReply: () => ({ status: 500, body: { error: { message: 'boom' } } }) })
  const log = console.error
  const logged = []
  console.error = (...a) => logged.push(a.join(' '))
  try {
    const { status, body } = await t.json('/topups', post({ ...order, meta: consent }, who))
    assert.equal(status, 201)
    const sent = t.paygate.find((c) => c.path === '/v1/collections').body
    assert.equal((await webhook(t, 'payment.completed', payment(sent, { status: 'completed' }))).status, 200)
    assert.equal((await t.json('/wallet')).body.balance, 240 + 160)
    assert.equal(t.meta.length, 2) // InitiateCheckout et Purchase tentés une fois chacun
    assert.equal(t.topup(body.topup.reference).meta, undefined)
    assert.ok(logged.some((l) => l.startsWith('Meta (API Conversions) meta events 500')))
    assert.ok(logged.every((l) => !l.includes('EAAtest') && !l.includes('203.0.113.7')))
  } finally { console.error = log; t.restore() }
})

test('Meta, inscription : une seule fois par compte, avec l’accord, dans les 24 h', async () => {
  resetUserCache()
  const db = testD1()
  const t = setup({ vars: { ...META, DB: db } })
  try {
    assert.deepEqual((await t.json('/me/registration', post({ meta: { consent: false } }, who))).body, { ok: true, registered: false, reason: 'no_consent' })
    assert.equal(t.meta.length, 0)
    const first = await t.json('/me/registration', post({ meta: consent }, who))
    assert.equal(first.status, 200)
    assert.deepEqual(first.body, { ok: true, registered: true, eventId: hash('demo') }) // l'identifiant du compte Clerk, haché
    assert.equal(t.meta.length, 1)
    const [ev] = t.meta[0].body.data
    assert.equal(ev.event_name, 'CompleteRegistration')
    assert.equal(ev.event_id, first.body.eventId) // le même que celui que reprend le pixel du site
    assert.equal(ev.user_data.external_id, hash('demo'))
    assert.equal(ev.custom_data, undefined)
    // Autre navigateur (ou nouvel essai) : le pixel reçoit le même identifiant, le serveur n'envoie plus rien.
    const again = await t.json('/me/registration', post({ meta: consent }, who))
    assert.deepEqual(again.body, { ok: true, registered: true, eventId: hash('demo') })
    assert.equal(t.meta.length, 1)
    // Compte créé il y a plus de 24 h : rien.
    assert.deepEqual(await markRegistration(db, 'demo', { now: Date.now() + 25 * 3600_000 }), { ok: true, registered: false, reason: 'too_late' })
    assert.deepEqual(await markRegistration(db, 'inconnu'), { ok: false, error: 'not_found' })
  } finally { t.restore(); resetUserCache() }
})

const events = (t) => t.meta.flatMap((c) => c.body.data).map((e) => e.event_name)
/** Le temps avance de `ms` pendant `fn` (horloge de l'API, du Durable Object et des signatures de webhook). */
async function later(ms, fn) {
  const real = Date.now
  Date.now = () => real() + ms
  try { return await fn() } finally { Date.now = real }
}

test('Meta, inscription marquée avant le webhook (identifiant `reg_…`) : cet identifiant est gardé', async () => {
  const db = testD1()
  const now = Date.now()
  await db.prepare('INSERT INTO users (id, created_at, last_seen_at) VALUES (?1, ?2, ?2)').bind('user_ancien', now - 3600_000).run()
  await db.prepare('INSERT INTO meta_events (user_id, event, event_id, created_at) VALUES (?1, ?2, ?3, ?4)').bind('user_ancien', 'CompleteRegistration', 'reg_1234', now - 60_000).run()
  assert.deepEqual(await markRegistration(db, 'user_ancien', { now }), { ok: true, registered: true, first: false, eventId: 'reg_1234', email: null })
  // Date de création donnée par Clerk : la ligne `users` n'est pas nécessaire.
  assert.deepEqual(await markRegistration(db, 'user_neuf', { now, createdAt: now - 1000 }), { ok: true, registered: true, first: true, eventId: hash('user_neuf'), email: null })
  assert.deepEqual(await markRegistration(db, 'user_vieux', { now, createdAt: now - 25 * 3600_000 }), { ok: true, registered: false, reason: 'too_late' })
})

test('Meta, recharge refusée par paygate (`/topup/patch`) : contexte effacé ; payée en retard, créditée sans achat signalé', async () => {
  const t = setup({ vars: META, collect: () => ({ status: 422, body: { error: { code: 'operator_unavailable' } } }) })
  try {
    const { status, body } = await t.json('/topups', post({ ...order, meta: consent }, who))
    assert.equal(status, 422)
    const ref = body.topup.reference
    assert.equal(t.topup(ref).status, 'failed')
    assert.equal(t.topup(ref).meta, undefined)
    assert.deepEqual(t.store.get('metaHeld'), {})
    const sent = t.paygate.find((c) => c.path === '/v1/collections').body
    await webhook(t, 'payment.completed', payment(sent, { status: 'completed' }))
    assert.equal(t.topup(ref).status, 'completed')
    assert.equal((await t.json('/wallet')).body.balance, 240 + 160)
    assert.deepEqual(events(t), ['InitiateCheckout'])
  } finally { t.restore() }
})

test('Meta, recharge abandonnée (code jamais tapé) : contexte effacé par le réveil du compte, au plus tard META_KEEP après', async () => {
  const t = setup({ vars: META, collect: () => ({ status: 400, body: { error: { code: 'pre_auth_code_required', codeInstructions: 'Tapez *144#' } } }) })
  try {
    const { body } = await t.json('/topups', post({ ...order, meta: consent }, who))
    const ref = body.topup.reference
    assert.equal(t.topup(ref).status, 'awaiting_code')
    const at = t.topup(ref).meta.at
    assert.deepEqual(t.store.get('metaHeld'), { [ref]: at })
    assert.equal(t.alarm(), at + META_KEEP) // réveil prévu pour l'effacer
    await t.account.alarm() // trop tôt : gardé, réveil maintenu
    assert.equal(t.topup(ref).meta.at, at)
    assert.equal(t.alarm(), at + META_KEEP)
    await later(META_KEEP + 1000, () => t.account.alarm())
    assert.equal(t.topup(ref).meta, undefined)
    assert.equal(t.topup(ref).status, 'awaiting_code') // la recharge elle-même ne change pas
    assert.deepEqual(t.store.get('metaHeld'), {})
  } finally { t.restore() }
})

test('Meta, contexte de plus de META_KEEP : payée sans réveil entre-temps, créditée sans achat signalé, contexte effacé', async () => {
  const t = setup({ vars: META })
  try {
    const { body } = await t.json('/topups', post({ ...order, meta: consent }, who))
    const ref = body.topup.reference
    const sent = t.paygate.find((c) => c.path === '/v1/collections').body
    await later(META_KEEP + 1000, () => webhook(t, 'payment.completed', payment(sent, { status: 'completed' })))
    assert.equal(t.topup(ref).status, 'completed')
    assert.equal(t.topup(ref).meta, undefined)
    assert.equal((await t.json('/wallet')).body.balance, 240 + 160)
    assert.deepEqual(events(t), ['InitiateCheckout'])
    assert.equal(metaFresh({ at: 1000 }, 1000 + META_KEEP), false)
    assert.equal(metaFresh({ at: 1000 }, 1000 + META_KEEP - 1), true)
    assert.equal(metaFresh(null), false)
  } finally { t.restore() }
})

test('Meta, accord retiré (POST /me/ads-consent) : contexte des recharges effacé, l’achat n’est plus signalé', async () => {
  const t = setup({ vars: META })
  try {
    const { body } = await t.json('/topups', post({ ...order, meta: consent }, who))
    const ref = body.topup.reference
    assert.ok(t.topup(ref).meta)
    assert.equal((await t.json('/me/ads-consent', post({ consent: true }))).status, 400) // seul le retrait passe par ici
    assert.ok(t.topup(ref).meta)
    assert.deepEqual(await t.json('/me/ads-consent', post({ consent: false })), { status: 200, body: { ok: true } })
    assert.equal(t.topup(ref).meta, undefined)
    assert.deepEqual(t.store.get('metaHeld'), {})
    const sent = t.paygate.find((c) => c.path === '/v1/collections').body
    await webhook(t, 'payment.completed', payment(sent, { status: 'completed' }))
    assert.equal((await t.json('/wallet')).body.balance, 240 + 160)
    assert.deepEqual(events(t), ['InitiateCheckout'])
  } finally { t.restore() }
})

test('Meta, inscription sans API Conversions configurée : rien d’écrit, rien d’envoyé', async () => {
  resetUserCache()
  const db = testD1()
  const t = setup({ vars: { DB: db } })
  try {
    assert.deepEqual((await t.json('/me/registration', post({ meta: consent }, who))).body, { ok: true, registered: false, reason: 'not_configured' })
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM meta_events').bind().first()).n, 0)
    assert.equal(t.meta.length, 0)
  } finally { t.restore(); resetUserCache() }
})
