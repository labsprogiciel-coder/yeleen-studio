import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import app from '../src/index.js'
import { SIGNUP_DELAY, SIGNUP_RETRY, primaryEmail, svixSign, verifySvix } from '../src/clerk.js'
import { Account } from '../src/account-do.js'
import { testD1 } from './d1.js'

const SECRET = `whsec_${Buffer.from('cle-de-test-svix-0123456789').toString('base64')}`
const META = { META_PIXEL_ID: '1234567890', META_CAPI_TOKEN: 'EAAtest_jeton_secret' }
const hash = (s) => createHash('sha256').update(s).digest('hex')
const FBP = 'fb.1.1700000000000.1234567890'
const FBC = 'fb.1.1700000000000.IwAR_test-Clic42'
const UA = 'Mozilla/5.0 (Linux; Android 14) Test'
const now = () => Math.floor(Date.now() / 1000)

/** Compte Clerk tel que `user.created` le décrit (champs utiles seulement). */
const user = (extra = {}) => ({
  id: 'user_2abcDEF',
  created_at: Date.now() - 5000,
  primary_email_address_id: 'idn_2',
  email_addresses: [{ id: 'idn_1', email_address: 'autre@example.com' }, { id: 'idn_2', email_address: ' Awa.Traore@Example.com ' }],
  unsafe_metadata: { meta: { consent: true, fbp: FBP, fbc: FBC, url: 'https://qreativ.app/sign-up/verify-email-address?x=1', ua: UA } },
  ...extra,
})

/**
 * L'API avec D1 en mémoire, un faux Meta et une fausse API Clerk ; `vars` s'ajoute à l'environnement. `accounts` : avec les Durable
 * Objects des comptes (envoi différé), un par compte, gardés dans `t.accounts` (sans alarme du runtime : `flushSignup` est appelé).
 */
function setup(vars = {}, { accounts: withAccounts = false } = {}) {
  const db = testD1()
  const env = { ENV: 'dev', ALLOWED_ORIGINS: 'https://qreativ.app', DB: db, CLERK_WEBHOOK_SECRET: SECRET, ...META, ...vars }
  const accounts = new Map()
  if (withAccounts) {
    const of = (name) => {
      if (!accounts.has(name)) {
        const store = new Map()
        let alarm = null
        const storage = {
          get: async (k) => structuredClone(store.get(k)), put: async (k, v) => { store.set(k, structuredClone(v)) },
          getAlarm: async () => alarm, setAlarm: async (at) => { alarm = at },
        }
        const a = new Account({ storage }, env)
        a.store = store
        a.alarmAt = () => alarm
        accounts.set(name, a)
      }
      return accounts.get(name)
    }
    env.ACCOUNT = { idFromName: (n) => n, get: (n) => ({ fetch: (url, init) => of(n).fetch(new Request(url, init)) }) }
  }
  const meta = []
  const clerk = []
  const down = { meta: 0, clerk: 0 } // panne simulée de Meta ou de l'API Clerk : code de la réponse (0 : pas de panne)
  const real = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    const u = new URL(String(url))
    if (u.hostname === 'graph.facebook.com') {
      if (down.meta) return new Response('{"error":{"message":"panne"}}', { status: down.meta })
      meta.push(JSON.parse(init.body))
      return new Response('{"events_received":1}')
    }
    if (u.hostname === 'api.clerk.com') {
      clerk.push({ path: u.pathname, method: init.method, auth: init.headers.authorization, body: JSON.parse(init.body) })
      return new Response('{}', { status: down.clerk || 200 })
    }
    return new Response('{}', { status: 404 })
  }
  async function send(event, { secret = SECRET, id = 'msg_1', ts = String(now()), signature } = {}) {
    const raw = JSON.stringify(event)
    const sig = signature ?? await svixSign(secret, id, ts, raw)
    const res = await app.fetch(new Request('http://api/webhooks/clerk', { method: 'POST', headers: { 'svix-id': id, 'svix-timestamp': ts, 'svix-signature': sig }, body: raw }), env)
    return { status: res.status, body: await res.json() }
  }
  return { db, env, meta, clerk, down, send, accounts, restore: () => { globalThis.fetch = real } }
}

test('Clerk, signature Svix : bonne signature acceptée (parmi plusieurs), sinon refusée ; horodatage à 5 min près', async () => {
  const body = '{"type":"user.created"}'
  const t = String(now())
  const good = await svixSign(SECRET, 'msg_1', t, body)
  assert.match(good, /^v1,[A-Za-z0-9+/]+=*$/)
  assert.equal(await verifySvix(SECRET, { id: 'msg_1', timestamp: t, signature: good }, body), true)
  assert.equal(await verifySvix(SECRET, { id: 'msg_1', timestamp: t, signature: `v1,ancienne ${good}` }, body), true) // rotation du secret
  assert.equal(await verifySvix(SECRET, { id: 'msg_1', timestamp: t, signature: good }, `${body} `), false) // corps modifié
  assert.equal(await verifySvix(SECRET, { id: 'msg_2', timestamp: t, signature: good }, body), false) // autre message
  assert.equal(await verifySvix(`whsec_${Buffer.from('autre-cle-de-test-svix-01').toString('base64')}`, { id: 'msg_1', timestamp: t, signature: good }, body), false)
  const old = String(now() - 301)
  assert.equal(await verifySvix(SECRET, { id: 'msg_1', timestamp: old, signature: await svixSign(SECRET, 'msg_1', old, body) }, body), false) // rejeu
  assert.equal(await verifySvix(SECRET, { id: 'msg_1', timestamp: t }, body), false)
  assert.equal(await verifySvix(SECRET, { id: undefined, timestamp: t, signature: good }, body), false)
  assert.equal(await verifySvix('pas-un-secret', { id: 'msg_1', timestamp: t, signature: good }, body), false)
})

test('Clerk, e-mail principal : celui de primary_email_address_id, sinon le premier', () => {
  assert.equal(primaryEmail(user()), ' Awa.Traore@Example.com ')
  assert.equal(primaryEmail({ email_addresses: [{ id: 'a', email_address: 'x@y.co' }] }), 'x@y.co')
  assert.equal(primaryEmail({}), null)
})

test('Clerk, user.created avec l’accord : CompleteRegistration envoyé une fois, identifiant = compte, sans adresse IP', async () => {
  const t = setup()
  try {
    const r = await t.send({ type: 'user.created', data: user() })
    assert.deepEqual(r, { status: 200, body: { ok: true, handled: true } })
    assert.equal(t.meta.length, 1)
    const [ev] = t.meta[0].data
    assert.equal(ev.event_name, 'CompleteRegistration')
    assert.equal(ev.event_id, hash('user_2abcDEF')) // le même que le pixel du site et que POST /me/registration ; pas en clair
    assert.equal(ev.action_source, 'website')
    assert.equal(ev.event_source_url, 'https://qreativ.app/sign-up/verify-email-address') // sans paramètres
    assert.deepEqual(ev.user_data, { external_id: hash('user_2abcDEF'), em: hash('awa.traore@example.com'), client_user_agent: UA, fbp: FBP, fbc: FBC })
    assert.equal(t.meta[0].access_token, META.META_CAPI_TOKEN)
    // Renvoyé par Svix (même message, ou nouvel essai) : rien de plus.
    assert.deepEqual((await t.send({ type: 'user.created', data: user() })).body, { ok: true, handled: false, reason: 'already' })
    assert.equal(t.meta.length, 1)
    assert.equal(t.clerk.length, 0) // sans CLERK_SECRET_KEY, rien n'est retiré du compte Clerk
  } finally { t.restore() }
})

test('Clerk, user.created puis connexion dans le navigateur : le pixel reçoit le même identifiant, le serveur n’envoie plus rien', async () => {
  const t = setup()
  try {
    await t.send({ type: 'user.created', data: user({ id: 'demo' }) })
    assert.equal(t.meta.length, 1)
    // En local (ENV=dev sans CLERK_ISSUER), le compte connecté est `demo`.
    const res = await app.fetch(new Request('http://api/me/registration', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ meta: { consent: true } }) }), t.env)
    assert.deepEqual(await res.json(), { ok: true, registered: true, eventId: hash('demo') })
    assert.equal(t.meta.length, 1)
  } finally { t.restore() }
})

test('Clerk, user.created sans accord (ou sans API Conversions) : rien n’est envoyé ni marqué', async () => {
  const t = setup()
  try {
    for (const data of [user({ unsafe_metadata: {} }), user({ unsafe_metadata: { meta: { consent: false, fbp: FBP } } }), user({ unsafe_metadata: undefined })]) {
      assert.deepEqual((await t.send({ type: 'user.created', data })).body, { ok: true, handled: false, reason: 'no_consent' })
    }
    assert.equal(t.meta.length, 0)
    assert.equal(await t.db.prepare('SELECT COUNT(*) AS n FROM meta_events').bind().first().then((r) => r.n), 0)
  } finally { t.restore() }
  const off = setup({ META_PIXEL_ID: '', META_CAPI_TOKEN: '' })
  try {
    assert.deepEqual((await off.send({ type: 'user.created', data: user() })).body, { ok: true, handled: false, reason: 'not_configured' })
    assert.equal(off.meta.length, 0)
  } finally { off.restore() }
})

test('Clerk, compte créé il y a plus de 24 h (message rejoué tard) : rien', async () => {
  const t = setup()
  try {
    assert.deepEqual((await t.send({ type: 'user.created', data: user({ created_at: Date.now() - 25 * 3600_000 }) })).body, { ok: true, handled: false, reason: 'too_late' })
    assert.equal(t.meta.length, 0)
  } finally { t.restore() }
})

test('Clerk, avec CLERK_SECRET_KEY : accord et cookies retirés du compte Clerk après usage, accord ou non', async () => {
  const t = setup({ CLERK_SECRET_KEY: 'sk_test_secret' })
  try {
    await t.send({ type: 'user.created', data: user() })
    await t.send({ type: 'user.created', data: user({ id: 'user_sans_accord', unsafe_metadata: { meta: { consent: false } } }) })
    await t.send({ type: 'user.created', data: user({ id: 'user_rien', unsafe_metadata: {} }) }) // rien à retirer : pas d'appel
    assert.deepEqual(t.clerk, [
      { path: '/v1/users/user_2abcDEF/metadata', method: 'PATCH', auth: 'Bearer sk_test_secret', body: { unsafe_metadata: { meta: null } } },
      { path: '/v1/users/user_sans_accord/metadata', method: 'PATCH', auth: 'Bearer sk_test_secret', body: { unsafe_metadata: { meta: null } } },
    ])
  } finally { t.restore() }
})

test('Clerk, webhook : sans secret 503, mauvaise signature 401, autres types ignorés, compte invalide 400', async () => {
  const t = setup()
  try {
    assert.equal((await t.send({ type: 'user.created', data: user() }, { signature: 'v1,faux' })).status, 401)
    assert.equal((await t.send({ type: 'user.created', data: user() }, { ts: String(now() - 3600) })).status, 401)
    assert.deepEqual((await t.send({ type: 'user.updated', data: user() })).body, { ok: true, ignored: 'user.updated' })
    assert.deepEqual(await t.send({ type: 'user.created', data: { id: '' } }), { status: 400, body: { ok: false, reason: 'invalid_user' } })
    assert.equal(t.meta.length, 0)
  } finally { t.restore() }
  const off = setup({ CLERK_WEBHOOK_SECRET: '' })
  try {
    assert.deepEqual(await off.send({ type: 'user.created', data: user() }), { status: 503, body: { error: 'clerk_webhook_not_configured' } })
  } finally { off.restore() }
})

const marks = (db) => db.prepare('SELECT COUNT(*) AS n FROM meta_events').bind().first().then((r) => r.n)

test('Clerk, Meta en panne : 500 sans marque, le nouvel essai de Svix envoie l’inscription avec le même identifiant', async () => {
  const t = setup()
  try {
    t.down.meta = 503
    assert.deepEqual(await t.send({ type: 'user.created', data: user() }), { status: 500, body: { ok: false, handled: false, reason: 'meta_failed' } })
    assert.equal(await marks(t.db), 0) // rien de gardé : l'inscription reste à signaler
    t.down.meta = 0
    assert.deepEqual(await t.send({ type: 'user.created', data: user() }, { id: 'msg_1' }), { status: 200, body: { ok: true, handled: true } })
    assert.equal(t.meta.length, 1)
    assert.equal(t.meta[0].data[0].event_id, hash('user_2abcDEF'))
    assert.equal(await marks(t.db), 1)
  } finally { t.restore() }
})

test('Clerk, retrait refusé par Clerk : 500, le nouvel essai redemande le retrait sans renvoyer l’inscription', async () => {
  const t = setup({ CLERK_SECRET_KEY: 'sk_test_secret' })
  try {
    t.down.clerk = 500
    assert.deepEqual(await t.send({ type: 'user.created', data: user() }), { status: 500, body: { ok: false, handled: true, reason: 'clerk_cleanup_failed' } })
    assert.equal(t.meta.length, 1)
    t.down.clerk = 0
    assert.deepEqual(await t.send({ type: 'user.created', data: user() }), { status: 200, body: { ok: true, handled: false, reason: 'already' } })
    assert.equal(t.meta.length, 1) // pas renvoyée
    assert.equal(t.clerk.length, 2) // retrait demandé de nouveau, accepté
    // Sans accord aussi : un retrait refusé fait renvoyer le message.
    t.down.clerk = 500
    assert.equal((await t.send({ type: 'user.created', data: user({ id: 'user_refus', unsafe_metadata: { meta: { consent: false } } }) })).status, 500)
  } finally { t.restore() }
})

test('Clerk, refus définitif (Meta 400, Clerk 404) : 200 sans nouvel essai, rien de marqué', async () => {
  const t = setup({ CLERK_SECRET_KEY: 'sk_test_secret' })
  try {
    t.down.meta = 400 // jeton révoqué, événement refusé : un nouvel essai échouerait pareil
    assert.deepEqual(await t.send({ type: 'user.created', data: user() }), { status: 200, body: { ok: true, handled: false, reason: 'meta_rejected' } })
    assert.equal(await marks(t.db), 0) // POST /me/registration pourra encore l'envoyer
    t.down.meta = 0
    t.down.clerk = 404 // compte supprimé avant le nouvel essai
    assert.deepEqual(await t.send({ type: 'user.created', data: user({ id: 'user_parti' }) }), { status: 200, body: { ok: true, handled: true } })
  } finally { t.restore() }
})

/** Requête de l'API au nom du compte de démonstration (`demo`, développement local sans CLERK_ISSUER). */
const asDemo = (t, path, body) => app.fetch(new Request(`http://api${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), t.env)

test('Clerk, envoi différé : mise en attente dans le compte, rien ne part avant 15 min, puis une seule fois', async () => {
  const t = setup({ CLERK_SECRET_KEY: 'sk_test_secret' }, { accounts: true })
  try {
    const before = Date.now()
    assert.deepEqual(await t.send({ type: 'user.created', data: user() }), { status: 200, body: { ok: true, handled: true, deferred: true } })
    assert.equal(t.meta.length, 0)
    assert.equal(await marks(t.db), 0)
    assert.equal(t.clerk.length, 1) // retrait chez Clerk tout de suite : le contexte n'est plus que dans le compte
    const a = t.accounts.get('user_2abcDEF')
    const pending = a.store.get('signup')
    assert.ok(pending.sendAt >= before + SIGNUP_DELAY && pending.sendAt <= Date.now() + SIGNUP_DELAY)
    assert.equal(a.alarmAt(), pending.sendAt) // réveil programmé à l'heure d'envoi
    // Rejoué par Svix : l'attente reste la même.
    assert.equal((await t.send({ type: 'user.created', data: user() })).status, 200)
    assert.deepEqual(a.store.get('signup'), pending)
    assert.equal(await a.flushSignup({ now: pending.sendAt - 1 }), pending.sendAt) // trop tôt : rien
    assert.equal(t.meta.length, 0)
    assert.equal(await a.flushSignup({ now: pending.sendAt }), null)
    assert.equal(t.meta.length, 1)
    const [ev] = t.meta[0].data
    assert.equal(ev.event_id, hash('user_2abcDEF'))
    assert.ok(ev.event_time <= Math.floor(pending.sendAt / 1000) - SIGNUP_DELAY / 1000 + 1) // heure de l'inscription, pas de l'envoi
    assert.deepEqual(ev.user_data, { external_id: hash('user_2abcDEF'), em: hash('awa.traore@example.com'), client_user_agent: UA, fbp: FBP, fbc: FBC })
    assert.equal(a.store.get('signup'), null) // rien ne reste
    assert.equal(await marks(t.db), 1)
  } finally { t.restore() }
})

test('Clerk, envoi différé : le refus redit à la connexion annule l’inscription en attente, ou l’empêche avant le webhook', async () => {
  const t = setup({}, { accounts: true })
  try {
    // Le refus n'a pas atteint Clerk : le webhook garde l'accord, puis le navigateur qui a refusé se connecte.
    await t.send({ type: 'user.created', data: user({ id: 'demo' }) })
    const a = t.accounts.get('demo')
    assert.ok(a.store.get('signup'))
    assert.deepEqual(await (await asDemo(t, '/me/ads-consent', { consent: false })).json(), { ok: true })
    assert.equal(a.store.get('signup'), null)
    assert.equal(await a.flushSignup({ now: Date.now() + SIGNUP_DELAY }), null)
    // Svix renvoie le message après le retrait : rien n'est gardé.
    assert.deepEqual((await t.send({ type: 'user.created', data: user({ id: 'demo' }) })).body, { ok: true, handled: false, reason: 'withdrawn' })
    assert.equal(a.store.get('signup'), null)
    assert.equal(t.meta.length, 0)
    assert.equal(await marks(t.db), 0)
  } finally { t.restore() }
})

test('Clerk, envoi différé : le navigateur qui accepte signale l’inscription lui-même, l’envoi différé ne part pas', async () => {
  const t = setup({}, { accounts: true })
  try {
    await t.send({ type: 'user.created', data: user({ id: 'demo' }) })
    await t.db.prepare('INSERT OR IGNORE INTO users (id, created_at, last_seen_at) VALUES (?1, ?2, ?2)').bind('demo', Date.now() - 5000).run()
    const res = await asDemo(t, '/me/registration', { meta: { consent: true } })
    assert.deepEqual(await res.json(), { ok: true, registered: true, eventId: hash('demo') })
    assert.equal(t.meta.length, 1)
    const a = t.accounts.get('demo')
    assert.equal(await a.flushSignup({ now: Date.now() + SIGNUP_DELAY }), null)
    assert.equal(t.meta.length, 1) // pas deux fois
    assert.equal(a.store.get('signup'), null)
  } finally { t.restore() }
})

test('Clerk, envoi différé : Meta en panne, nouveaux essais espacés puis abandon ; refus définitif, abandon tout de suite', async () => {
  const t = setup({}, { accounts: true })
  try {
    await t.send({ type: 'user.created', data: user() })
    const a = t.accounts.get('user_2abcDEF')
    let now = a.store.get('signup').sendAt
    t.down.meta = 503
    for (const wait of SIGNUP_RETRY) {
      assert.equal(await a.flushSignup({ now }), now + wait)
      assert.equal(await marks(t.db), 0)
      now += wait
    }
    assert.equal(await a.flushSignup({ now }), null) // dernier essai manqué : abandon, rien ne reste
    assert.equal(a.store.get('signup'), null)
    assert.equal(t.meta.length, 0)
    // Un essai qui aboutit après une panne.
    await t.send({ type: 'user.created', data: user({ id: 'user_panne' }) })
    const b = t.accounts.get('user_panne')
    const at = b.store.get('signup').sendAt
    assert.equal(await b.flushSignup({ now: at }), at + SIGNUP_RETRY[0])
    t.down.meta = 0
    assert.equal(await b.flushSignup({ now: at + SIGNUP_RETRY[0] }), null)
    assert.equal(t.meta.length, 1)
    // Refus définitif (400) : pas de nouvel essai.
    t.down.meta = 400
    await t.send({ type: 'user.created', data: user({ id: 'user_refuse' }) })
    const c = t.accounts.get('user_refuse')
    assert.equal(await c.flushSignup({ now: c.store.get('signup').sendAt }), null)
    assert.equal(c.store.get('signup'), null)
  } finally { t.restore() }
})

test('Clerk, envoi différé : le réveil du compte envoie l’inscription à son heure et se reprogramme après un échec', async () => {
  const t = setup({}, { accounts: true })
  try {
    await t.send({ type: 'user.created', data: user() })
    const a = t.accounts.get('user_2abcDEF')
    a.store.set('signup', { ...a.store.get('signup'), sendAt: Date.now() - 1 })
    t.down.meta = 503
    await a.alarm()
    const retry = a.store.get('signup')
    assert.equal(retry.tries, 1)
    assert.ok(a.alarmAt() != null && a.alarmAt() <= retry.sendAt) // réveil programmé pour le nouvel essai
    t.down.meta = 0
    a.store.set('signup', { ...retry, sendAt: Date.now() - 1 })
    await a.alarm()
    assert.equal(t.meta.length, 1)
    assert.equal(a.store.get('signup'), null)
  } finally { t.restore() }
})

test('Clerk, envoi différé : retrait pendant l’envoi (Meta lent puis en panne) : l’attente ne revient pas ; retrait pendant D1 : rien ne part', async () => {
  const t = setup({}, { accounts: true })
  try {
    await t.send({ type: 'user.created', data: user({ id: 'demo' }) })
    const a = t.accounts.get('demo')
    const at = a.store.get('signup').sendAt
    // Meta répond 503 après que le navigateur a redit son refus.
    const real = globalThis.fetch
    globalThis.fetch = async (url, init) => {
      if (new URL(String(url)).hostname === 'graph.facebook.com') {
        await (await asDemo(t, '/me/ads-consent', { consent: false })).json()
        return new Response('{"error":{"message":"panne"}}', { status: 503 })
      }
      return real(url, init)
    }
    try { assert.equal(await a.flushSignup({ now: at }), null) } finally { globalThis.fetch = real }
    assert.equal(a.store.get('signup'), null) // pas de nouvel essai, contexte effacé
    assert.equal(await marks(t.db), 0)
    // Retrait arrivé entre la marque dans D1 et l'envoi : la marque est retirée, rien ne part.
    await t.send({ type: 'user.created', data: user({ id: 'user_d1' }) })
    const b = t.accounts.get('user_d1')
    const prepare = t.db.prepare.bind(t.db)
    t.db.prepare = (sql) => {
      if (/INSERT INTO meta_events/.test(sql)) b.store.set('signupWithdrawn', true)
      return prepare(sql)
    }
    try { assert.equal(await b.flushSignup({ now: b.store.get('signup').sendAt }), null) } finally { t.db.prepare = prepare }
    assert.equal(t.meta.length, 0)
    assert.equal(await marks(t.db), 0)
  } finally { t.restore() }
})

test('Clerk, envoi différé : D1 en panne compte comme un essai manqué (abandon après SIGNUP_RETRY) ; Svix rejoué après coup : rien de recréé', async () => {
  const t = setup({}, { accounts: true })
  try {
    await t.send({ type: 'user.created', data: user() })
    const a = t.accounts.get('user_2abcDEF')
    let now = a.store.get('signup').sendAt
    t.db.failing = true
    for (const wait of SIGNUP_RETRY) { assert.equal(await a.flushSignup({ now }), now + wait); now += wait }
    assert.equal(await a.flushSignup({ now }), null)
    assert.equal(a.store.get('signup'), null)
    t.db.failing = false
    // Le message rejoué par Svix (retrait chez Clerk en échec, par exemple) ne recrée pas l'attente.
    assert.deepEqual((await t.send({ type: 'user.created', data: user() })).body, { ok: true, handled: false, reason: 'already' })
    assert.equal(a.store.get('signup'), null)
    // Pareil après un envoi réussi.
    await t.send({ type: 'user.created', data: user({ id: 'user_ok' }) })
    const b = t.accounts.get('user_ok')
    await b.flushSignup({ now: b.store.get('signup').sendAt })
    assert.equal(t.meta.length, 1)
    await t.send({ type: 'user.created', data: user({ id: 'user_ok' }) })
    assert.equal(b.store.get('signup'), null)
  } finally { t.restore() }
})
