import { test } from 'node:test'
import assert from 'node:assert/strict'
import { api } from '../src/lib/api.js'
import { adsConsent, adsGranted, onAdsConsent, openAdsConsent, pageViewsAllowed, parseConsent, setAdsConsent, storageChanged } from '../src/lib/consent.js'
import { syncSignupConsent } from '../src/lib/signupConsent.js'
import { PIXEL_SRC, browserIds, clearMetaCookies, clickOf, cookieOf, createPixel, fbcOf, metaEnabled, metaFields, pageViewOk, pixelId, pixelUrlOk, keepWithdrawing, signupMetadata, trackLead } from '../src/lib/metaPixel.js'

const DAY = 24 * 3600_000
const NOW = 1_800_000_000_000
const CLIC = 'IwAR2F4-dbP0l7Mn_AbC' // casse et tirets gardés

/** Fausse page : `window` (où le pixel pose `fbq`, adresse `href`) et `document` (scripts ajoutés, cookies écrits). */
function fakePage(href = 'https://www.qreativ.app/cinema') {
  const scripts = []
  const cookies = []
  const doc = {
    createElement: (tag) => ({ tag }),
    head: { appendChild: (el) => scripts.push(el) },
    set cookie(v) { cookies.push(v) },
    get cookie() { return '' },
  }
  const win = { location: { hostname: 'www.qreativ.app', href } }
  return { win, doc, scripts, cookies }
}
/** Appels faits à `fbq` (file d'attente : le script de Meta n'est jamais chargé ici). */
const queued = (win) => (win.fbq?.queue ?? []).map((a) => [...a])

test('Meta, accord : sans choix, refusé ; un choix illisible, inconnu, futur ou de plus de 13 mois est redemandé', () => {
  assert.equal(adsConsent(), null) // sous Node, pas de stockage : aucun choix
  assert.equal(adsGranted(), false)
  assert.equal(pageViewsAllowed(), true) // sans choix : les pages vues partent, le reste attend « Accepter »
  assert.equal(parseConsent(JSON.stringify({ choice: 'granted', at: NOW - DAY }), NOW), 'granted')
  assert.equal(parseConsent(JSON.stringify({ choice: 'denied', at: NOW }), NOW), 'denied')
  assert.equal(parseConsent(JSON.stringify({ choice: 'oui', at: NOW }), NOW), null)
  assert.equal(parseConsent(JSON.stringify({ choice: 'granted' }), NOW), null)
  assert.equal(parseConsent(JSON.stringify({ choice: 'granted', at: NOW + DAY }), NOW), null)
  assert.equal(parseConsent(JSON.stringify({ choice: 'granted', at: NOW - 400 * DAY }), NOW), null)
  assert.equal(parseConsent('{pas du json', NOW), null)
  assert.equal(parseConsent(null, NOW), null)
})

test('Meta, accord : « Accepter » puis « Refuser » préviennent les abonnés ; « Gérer les cookies » rouvre le bandeau', () => {
  const seen = []
  const off = onAdsConsent((e) => seen.push(e))
  try {
    setAdsConsent('peut-être') // ignoré
    setAdsConsent('granted')
    assert.equal(adsGranted(), true) // stockage absent : gardé pour cette page
    setAdsConsent('denied')
    assert.equal(adsGranted(), false)
    openAdsConsent()
    assert.deepEqual(seen, [{ type: 'change', choice: 'granted' }, { type: 'change', choice: 'denied' }, { type: 'open' }])
  } finally { off() }
})

test('Meta, clic publicitaire : fbclid gardé tel quel, _fbc au format fb.1.<ms>.<fbclid>, 90 jours au plus', () => {
  assert.deepEqual(clickOf(`?utm_source=fb&fbclid=${CLIC}`, NOW), { fbclid: CLIC, at: NOW })
  assert.equal(clickOf('?utm_source=fb', NOW), null)
  assert.equal(clickOf('?fbclid=court', NOW), null)
  assert.equal(clickOf('?fbclid=a%20b%3Cscript%3E1234', NOW), null)
  assert.equal(clickOf(`?fbclid=${'a'.repeat(501)}`, NOW), null)
  assert.equal(fbcOf({ fbclid: CLIC, at: NOW }, NOW + DAY), `fb.1.${NOW}.${CLIC}`)
  assert.equal(fbcOf({ fbclid: CLIC, at: NOW }, NOW + 91 * DAY), null)
  assert.equal(fbcOf({ fbclid: 'x', at: NOW }, NOW), null)
  assert.equal(fbcOf(null), null)
})

test('Meta, cookies : _fbp et _fbc lus s’ils sont valables, sinon _fbc tiré du dernier clic', () => {
  const fbp = 'fb.1.1700000000000.1234567890'
  const fbc = `fb.1.1700000000000.${CLIC}`
  assert.equal(cookieOf(`a=1; _fbp=${fbp}; _fbc=${fbc}`, '_fbp'), fbp)
  assert.equal(cookieOf('a=1', '_fbp'), null)
  assert.deepEqual(browserIds({ cookie: `_fbp=${fbp}; _fbc=${fbc}`, click: { fbclid: 'AutreClic123', at: NOW }, now: NOW }), { fbp, fbc })
  assert.deepEqual(browserIds({ cookie: '_fbp=faux; _fbc=faux', click: { fbclid: CLIC, at: NOW }, now: NOW }), { fbp: null, fbc: `fb.1.${NOW}.${CLIC}` })
  assert.deepEqual(browserIds({ cookie: '', click: null, now: NOW }), { fbp: null, fbc: null })
})

test('Meta, pixel : sans accord, ni fbq, ni script, ni événement', () => {
  const p = fakePage()
  const px = createPixel({ id: '1234567890', win: p.win, doc: p.doc, granted: () => false })
  assert.equal(px.pageView('/cinema'), false)
  assert.equal(px.track('InitiateCheckout', { value: 1000, currency: 'XOF' }, 'yl_1'), false)
  assert.equal(p.win.fbq, undefined)
  assert.equal(p.scripts.length, 0)
})

test('Meta, pixel : sans identifiant ou en économie de données, rien non plus', () => {
  for (const opts of [{ id: null, granted: () => true }, { id: '1234567890', granted: () => true, saveData: () => true }]) {
    const p = fakePage()
    const px = createPixel({ ...opts, win: p.win, doc: p.doc })
    assert.equal(px.pageView('/'), false)
    assert.equal(p.win.fbq, undefined)
    assert.equal(p.scripts.length, 0)
  }
  assert.equal(pixelId(' 1234567890 '), '1234567890')
  assert.equal(pixelId('abc'), null)
  assert.equal(pixelId(undefined), null)
})

test('Meta, pixel avec accord : un seul script, sans réglage automatique ni correspondance avancée, identifiant d’événement transmis', () => {
  const p = fakePage()
  const px = createPixel({ id: '1234567890', win: p.win, doc: p.doc, granted: () => true })
  assert.equal(px.pageView('/'), true)
  assert.equal(px.pageView('/admin'), false) // jamais sur l'administration
  assert.equal(px.pageView('/admin/users?q=x'), false)
  assert.equal(px.track('InitiateCheckout', { value: 5000, currency: 'XOF' }, 'yl_ref'), true)
  assert.equal(p.scripts.length, 1)
  assert.equal(p.scripts[0].src, PIXEL_SRC)
  assert.equal(p.scripts[0].async, true)
  assert.equal(p.win.fbq.disablePushState, true)
  assert.deepEqual(queued(p.win), [
    ['set', 'autoConfig', false, '1234567890'],
    ['init', '1234567890'], // sans troisième argument : ni e-mail ni numéro
    ['track', 'PageView', {}, {}],
    ['track', 'InitiateCheckout', { value: 5000, currency: 'XOF' }, { eventID: 'yl_ref' }],
  ])
})

test('Meta, pixel : le script attend le moment prévu, et « Refuser » avant son arrivée jette la file et efface les cookies', () => {
  const p = fakePage()
  let ok = true
  let pending = null
  const px = createPixel({ id: '1234567890', win: p.win, doc: p.doc, granted: () => ok, defer: (fn) => { pending = fn } })
  px.pageView('/')
  assert.equal(p.scripts.length, 0) // pas avant la première interaction ou l'inactivité
  ok = false
  px.revoke()
  pending()
  assert.equal(p.scripts.length, 0) // refusé entre-temps : jamais chargé
  assert.deepEqual(queued(p.win), [['consent', 'revoke'], ['set', 'autoConfig', false, '1234567890'], ['init', '1234567890']]) // page vue jetée ; le refus passe avant `init`
  assert.ok(p.cookies.includes('_fbp=; Max-Age=0; path=/'))
  assert.ok(p.cookies.includes('_fbc=; Max-Age=0; path=/; domain=.qreativ.app'))
  assert.ok(p.cookies.includes('_fbc=; Max-Age=0; path=/; domain=.www.qreativ.app'))
  assert.equal(px.track('PageView'), false)
  ok = true // accepté de nouveau
  assert.equal(px.pageView('/'), true)
  assert.deepEqual(queued(p.win), [
    ['consent', 'revoke'], ['set', 'autoConfig', false, '1234567890'], ['init', '1234567890'], ['consent', 'grant'], ['track', 'PageView', {}, {}],
  ])
  pending()
  assert.equal(p.scripts.length, 1) // chargé, une fois, après le nouvel accord
})

test('Meta, niveaux d’accord : pages vues sans choix et après « Accepter », jamais après « Refuser » ; le reste après « Accepter »', () => {
  setAdsConsent('granted')
  assert.equal(pageViewsAllowed(), true)
  assert.equal(adsGranted(), true)
  setAdsConsent('denied')
  assert.equal(pageViewsAllowed(), false)
  assert.equal(adsGranted(), false)
})

test('Meta, pixel sans choix : pages vues et script, mais ni Lead, ni inscription, ni recharge', () => {
  const p = fakePage()
  let choice = null
  const px = createPixel({ id: '1234567890', win: p.win, doc: p.doc, granted: () => choice === 'granted', allowed: () => choice !== 'denied' })
  assert.equal(px.pageView('/'), true)
  assert.equal(px.track('Lead', {}, 'lead_sua_1'), false)
  assert.equal(px.track('CompleteRegistration', {}, 'user_1'), false)
  assert.equal(px.track('InitiateCheckout', { value: 5000, currency: 'XOF' }, 'yl_ref'), false)
  assert.equal(p.scripts.length, 1)
  assert.deepEqual(queued(p.win), [['set', 'autoConfig', false, '1234567890'], ['init', '1234567890'], ['track', 'PageView', {}, {}]])
  choice = 'granted'
  assert.equal(px.track('Lead', {}, 'lead_sua_1'), true)
  assert.deepEqual(queued(p.win).at(-1), ['track', 'Lead', {}, { eventID: 'lead_sua_1' }])
  choice = 'denied'
  px.revoke() // script ajouté mais pas encore exécuté : la file est vidée, le refus passe avant `init`
  assert.equal(px.pageView('/cinema'), false)
  assert.deepEqual(queued(p.win), [['consent', 'revoke'], ['set', 'autoConfig', false, '1234567890'], ['init', '1234567890']])
  p.scripts[0].onload()
  assert.ok(p.cookies.includes('_fbp=; Max-Age=0; path=/')) // arrivé après le refus : cookies effacés de nouveau
})

test('Meta, pixel déjà exécuté : « Refuser » passe par le script (consent revoke)', () => {
  const p = fakePage()
  const calls = []
  p.win.fbq = Object.assign((...a) => calls.push(a), { callMethod: () => {}, queue: [] })
  let ok = true
  const px = createPixel({ id: '1234567890', win: p.win, doc: p.doc, granted: () => ok })
  px.pageView('/')
  ok = false
  px.revoke()
  assert.deepEqual(calls.at(-1), ['consent', 'revoke'])
})

test('Meta, pixel après « Refuser » : rien, pas même une page vue', () => {
  const p = fakePage()
  const px = createPixel({ id: '1234567890', win: p.win, doc: p.doc, granted: () => false, allowed: () => false })
  assert.equal(px.pageView('/'), false)
  assert.equal(p.win.fbq, undefined)
  assert.equal(p.scripts.length, 0)
})

test('Meta, site sans pixel (ou sous Node) : ni Lead, ni métadonnées d’inscription', () => {
  setAdsConsent('granted')
  try {
    assert.equal(trackLead('sua_123'), false)
    assert.deepEqual(signupMetadata(), {})
  } finally { setAdsConsent('denied') }
})

test('Meta, effacement des cookies : le domaine et chacun de ses parents', () => {
  const p = fakePage()
  clearMetaCookies(p.doc, 'qreativ.app')
  assert.deepEqual(p.cookies, [
    '_fbp=; Max-Age=0; path=/', '_fbp=; Max-Age=0; path=/; domain=.qreativ.app',
    '_fbc=; Max-Age=0; path=/', '_fbc=; Max-Age=0; path=/; domain=.qreativ.app',
  ])
})

test('Meta, site sans pixel (ou sous Node) : rien à envoyer à l’API', () => {
  assert.equal(metaEnabled, false)
  setAdsConsent('granted')
  try { assert.equal(metaFields(), null) } finally { setAdsConsent('denied') }
})

test('Meta, inscription : POST /me/registration avec le champ `meta` dans le corps', async () => {
  const calls = []
  const real = globalThis.fetch
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ path: new URL(String(url).replace(/^undefined/, ''), 'http://api').pathname, method: init.method, body: JSON.parse(init.body) })
    return new Response(JSON.stringify({ ok: true, registered: true, eventId: 'reg_1' }), { headers: { 'content-type': 'application/json' } })
  }
  try {
    const meta = { consent: true, fbp: 'fb.1.1700000000000.1234567890', url: 'https://qreativ.app/cinema' }
    assert.deepEqual(await api.metaRegistration(meta), { ok: true, registered: true, eventId: 'reg_1' })
    assert.deepEqual(calls, [{ path: '/me/registration', method: 'POST', body: { meta } }])
  } finally { globalThis.fetch = real }
})

test('Meta, adresses : rien ne part tant que l’adresse porte autre chose que fbclid et utm_*, ni sur connexion, inscription, paiement', () => {
  assert.equal(pixelUrlOk('https://qreativ.app/'), true)
  assert.equal(pixelUrlOk(`https://qreativ.app/?fbclid=${CLIC}&utm_source=facebook&utm_campaign=lancement`), true)
  assert.equal(pixelUrlOk('https://qreativ.app/sign-up/verify-email-address?redirect_url=%2Fcinema'), true) // retour vers une simple page
  assert.equal(pixelUrlOk('https://qreativ.app/sign-up?redirect_url=%2Fcinema%3Fp%3Dune%2520id%25C3%25A9e%26m%3Dvideo'), false) // une idée
  assert.equal(pixelUrlOk('https://qreativ.app/sign-in?redirect_url=%2F%2Fevil.example'), false)
  for (const bad of [
    'https://qreativ.app/?ref=ab12cd', // code de parrainage d'un autre compte
    `https://qreativ.app/?ref=ab12cd&fbclid=${CLIC}`,
    'https://qreativ.app/cinema?tpl=tpl_123',
    'https://qreativ.app/recharge/retour?ref=yl_01ABC&result=success',
    'https://qreativ.app/sign-in?redirect_url=https%3A%2F%2Fqreativ.app%2Fcinema',
    'https://qreativ.app/sign-in/sso-callback?__clerk_status=verified',
    'https://qreativ.app/cinema#access_token=x',
    'https://qreativ.app/privacy#9-cookies',
    'https://moi:secret@qreativ.app/',
    'javascript:alert(1)', 'pas une adresse', undefined,
  ]) assert.equal(pixelUrlOk(bad), false, bad)
  assert.equal(pageViewOk('/'), true)
  assert.equal(pageViewOk('/cinema'), true)
  for (const path of ['/admin', '/admin/users', '/sign-in', '/sign-in/factor-one', '/sign-up', '/sign-up/verify-email-address', '/recharge', '/recharge/retour'])
    assert.equal(pageViewOk(path), false, path)
  assert.equal(pageViewOk('/sign-inside'), true) // seulement ces chemins, pas leurs préfixes

  for (const href of ['https://qreativ.app/?ref=ab12cd', 'https://qreativ.app/cinema?tpl=tpl_123', 'https://qreativ.app/sign-in/sso-callback?__clerk_status=verified']) {
    const p = fakePage(href)
    const px = createPixel({ id: '1234567890', win: p.win, doc: p.doc, granted: () => true })
    assert.equal(px.pageView(new URL(href).pathname), false, href)
    assert.equal(px.track('InitiateCheckout', { value: 5000, currency: 'XOF' }, 'yl_ref'), false, href)
    assert.equal(p.win.fbq, undefined) // ni file, ni script : rien n'est préparé
    assert.equal(p.scripts.length, 0)
  }
  const p = fakePage('https://qreativ.app/sign-up')
  assert.equal(createPixel({ id: '1234567890', win: p.win, doc: p.doc, granted: () => true }).pageView('/sign-up'), false)
  assert.equal(p.win.fbq, undefined)
})

test('Meta, accord retiré : POST /me/ads-consent avec `consent: false`', async () => {
  const calls = []
  const real = globalThis.fetch
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ path: new URL(String(url).replace(/^undefined/, ''), 'http://api').pathname, method: init.method, body: JSON.parse(init.body) })
    return new Response(JSON.stringify({ ok: true }), { headers: { 'content-type': 'application/json' } })
  }
  try {
    assert.deepEqual(await api.withdrawAdsConsent(), { ok: true })
    assert.deepEqual(calls, [{ path: '/me/ads-consent', method: 'POST', body: { consent: false } }])
  } finally { globalThis.fetch = real }
})

test('Meta, file du pixel : « Refuser » rend les événements jetés ; une adresse qui ne s’y prête plus vide la file avant le script', () => {
  const p = fakePage('https://www.qreativ.app/cinema?utm_source=fb')
  let pending = null
  const px = createPixel({ id: '1234567890', win: p.win, doc: p.doc, granted: () => true, defer: (fn) => { pending = fn } })
  assert.equal(px.pageView('/cinema'), true)
  assert.equal(px.track('Lead', {}, 'lead_sua_1'), true)
  assert.deepEqual(px.urlChanged(), []) // adresse toujours acceptable : rien de retiré
  p.win.location.href = 'https://www.qreativ.app/cinema?ref=AWA42' // code de parrainage : le script lirait cette adresse
  assert.deepEqual(px.urlChanged(), [{ name: 'PageView', eventId: null }, { name: 'Lead', eventId: 'lead_sua_1' }])
  assert.deepEqual(queued(p.win), [['set', 'autoConfig', false, '1234567890'], ['init', '1234567890']])
  p.win.location.href = 'https://www.qreativ.app/cinema'
  assert.equal(px.track('Lead', {}, 'lead_sua_2'), true)
  assert.deepEqual(px.revoke(), [{ name: 'Lead', eventId: 'lead_sua_2' }])
  assert.deepEqual(queued(p.win), [['consent', 'revoke'], ['set', 'autoConfig', false, '1234567890'], ['init', '1234567890']])
  pending()
  assert.equal(p.scripts.length, 0)
  // Script déjà exécuté : plus rien à retirer, il a déjà tout pris.
  const q = fakePage()
  const px2 = createPixel({ id: '1234567890', win: q.win, doc: q.doc, granted: () => true })
  px2.pageView('/cinema')
  q.win.fbq.callMethod = () => {}
  q.win.location.href = 'https://www.qreativ.app/cinema?ref=AWA42'
  assert.deepEqual(px2.urlChanged(), [])
  assert.deepEqual(px2.revoke(), [])
})

test('Meta, choix fait dans un autre onglet : les abonnés de cette page l’apprennent (remote), une seule fois', () => {
  const seen = []
  const off = onAdsConsent((e) => seen.push(e))
  try {
    setAdsConsent('granted')
    storageChanged({ key: 'qv.consent.ads', newValue: JSON.stringify({ choice: 'denied', at: Date.now() }) })
    storageChanged({ key: 'qv.consent.ads', newValue: JSON.stringify({ choice: 'denied', at: Date.now() }) }) // déjà su
    storageChanged({ key: 'autre', newValue: JSON.stringify({ choice: 'granted', at: Date.now() }) })
    storageChanged({ key: 'qv.consent.ads', newValue: 'illisible' })
    assert.deepEqual(seen, [{ type: 'change', choice: 'granted' }, { type: 'change', choice: 'denied', remote: true }])
    assert.equal(adsConsent(), 'denied') // sans stockage (Node), retenu pour cette page
  } finally { off() }
})

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms))
/** Attend que `cond()` soit vrai (au plus 2 s) : pas de délai fixe, le test ne dépend pas de la charge de la machine. */
async function until(cond) {
  for (let i = 0; i < 400 && !cond(); i++) await tick()
  assert.ok(cond(), 'condition jamais remplie')
}
/** Faux Clerk : tentative d'inscription en cours (`signUp`), mises à jour enregistrées, échecs simulés ; écouteurs de `addListener`. */
function fakeClerk({ id = 'sua_1', fails = 0, meta = { consent: true, fbp: 'fb.1.1700000000000.1' } } = {}) {
  const updates = []
  const listeners = new Set()
  let reloads = 0
  const signUp = {
    id,
    status: 'missing_requirements',
    createdUserId: null,
    unsafeMetadata: { ...(meta ? { meta } : {}), autre: 1 },
    async update(v) {
      if (fails > 0) { fails--; throw new Error('réseau') }
      updates.push(v)
      signUp.unsafeMetadata = v.unsafeMetadata
    },
  }
  const client = { signUp, async reload() { reloads++ } }
  return {
    clerk: { client, addListener: (fn) => { listeners.add(fn); return () => listeners.delete(fn) } },
    signUp, updates, reloads: () => reloads, emit: () => listeners.forEach((fn) => fn({})),
  }
}
const remote = (choice) => storageChanged({ key: 'qv.consent.ads', newValue: JSON.stringify({ choice, at: Date.now() }) })

test('Meta, inscription en cours : « Refuser » remplace l’accord rangé chez Clerk, redemandé tant que Clerk échoue', async () => {
  setAdsConsent('granted')
  const f = fakeClerk({ fails: 2 })
  const off = syncSignupConsent(f.clerk, { retry: [1, 1, 1], win: null })
  try {
    setAdsConsent('denied')
    await until(() => f.updates.length === 1)
    assert.deepEqual(f.updates, [{ unsafeMetadata: { meta: { consent: false }, autre: 1 } }]) // après deux échecs
    setAdsConsent('denied')
    await tick()
    assert.equal(f.updates.length, 1) // déjà refusé chez Clerk : rien de plus
  } finally { off() }
})

test('Meta, refus fait dans un autre onglet : l’onglet qui tient l’inscription le recopie chez Clerk', async () => {
  setAdsConsent('granted')
  const f = fakeClerk()
  const off = syncSignupConsent(f.clerk, { retry: [1], win: null })
  try {
    remote('denied')
    await until(() => f.updates.length === 1)
    assert.deepEqual(f.updates[0].unsafeMetadata.meta, { consent: false })
  } finally { off() }
  // Onglet ouvert avant l'inscription (sa copie de la tentative est vide) : il relit la tentative chez Clerk.
  setAdsConsent('granted')
  const g = fakeClerk({ id: null })
  g.clerk.client.reload = async () => { g.signUp.id = 'sua_9' }
  const off2 = syncSignupConsent(g.clerk, { retry: [1], win: null })
  try {
    setAdsConsent('denied')
    await until(() => g.updates.length === 1)
    assert.deepEqual(g.updates[0].unsafeMetadata.meta, { consent: false })
  } finally { off2() }
})

test('Meta, choix en attente : toujours le choix actuel, jamais un « Accepter » dépassé ; rien si la tentative le porte déjà', async () => {
  setAdsConsent('granted') // aucune inscription en cours : rien à écrire
  const f = fakeClerk({ id: null, meta: null })
  const off = syncSignupConsent(f.clerk, { retry: [1], win: null })
  try {
    setAdsConsent('granted')
    remote('denied') // refus dans un autre onglet
    await tick()
    f.signUp.id = 'sua_3' // inscription commencée ensuite ici, sans accord rangé (formulaire à jour)
    f.emit()
    await tick(20)
    assert.equal(f.updates.length, 0) // l'ancien « Accepter » n'est pas écrit, et le refus est déjà porté
  } finally { off() }
  // Refus pendant la création de la tentative (pas encore d'identifiant), accord déjà rangé : appliqué dès l'identifiant connu.
  setAdsConsent('granted')
  const g = fakeClerk({ id: null })
  const off2 = syncSignupConsent(g.clerk, { retry: [1], win: null })
  try {
    setAdsConsent('denied')
    await tick()
    assert.equal(g.updates.length, 0)
    g.signUp.id = 'sua_4'
    g.emit()
    await until(() => g.updates.length === 1)
    assert.deepEqual(g.updates[0].unsafeMetadata, { meta: { consent: false }, autre: 1 })
  } finally { off2() }
  // Tentative déjà terminée (compte créé) : rien à corriger.
  setAdsConsent('granted')
  const done = fakeClerk()
  done.signUp.status = 'complete'
  const off3 = syncSignupConsent(done.clerk, { retry: [1], win: null })
  try {
    setAdsConsent('denied')
    await tick(20)
    assert.equal(done.updates.length, 0)
  } finally { off3() }
})

test('Refus redit à la connexion : nouveaux essais jusqu’au succès, au retour du réseau, puis plus rien ; rien sans « Refuser »', async () => {
  const listeners = {}
  const win = { addEventListener: (k, fn) => { listeners[k] = fn }, removeEventListener: (k) => { delete listeners[k] } }
  let fails = 2
  let calls = 0
  let marked = false
  let denied = true
  const send = async () => { calls++; if (fails-- > 0) throw new Error('réseau') }
  const stop = keepWithdrawing({ send, denied: () => denied, done: () => marked, mark: () => { marked = true }, retry: [1, 1, 1], win })
  await until(() => marked)
  assert.equal(calls, 3) // deux échecs, puis le succès
  listeners.online?.() // retour du réseau après le succès : rien de plus
  await new Promise((r) => setTimeout(r, 5))
  assert.equal(calls, 3)
  stop()
  assert.equal(listeners.online, undefined)
  // Essais épuisés : le retour du réseau relance ; arrêté (déconnexion) : plus rien.
  calls = 0; fails = 9; marked = false
  const stop2 = keepWithdrawing({ send, denied: () => denied, done: () => marked, mark: () => { marked = true }, retry: [1], win })
  await new Promise((r) => setTimeout(r, 10))
  assert.equal(calls, 2)
  fails = 0
  listeners.online()
  await until(() => marked)
  assert.equal(calls, 3)
  stop2()
  calls = 0; fails = 9; marked = false
  const stop3 = keepWithdrawing({ send, denied: () => denied, done: () => marked, mark: () => { marked = true }, retry: [5, 5], win })
  stop3()
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(calls, 1) // le premier envoi est parti, aucun nouvel essai après l'arrêt
  // Pas « Refuser », ou déjà transmis pour ce compte : aucun envoi.
  calls = 0; denied = false
  keepWithdrawing({ send, denied: () => denied, done: () => false, mark: () => {}, retry: [1], win: null })()
  denied = true
  keepWithdrawing({ send, denied: () => denied, done: () => true, mark: () => {}, retry: [1], win: null })()
  assert.equal(calls, 0)
})
