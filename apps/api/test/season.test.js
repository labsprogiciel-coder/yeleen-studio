import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { Account } from '../src/account-do.js'
import app from '../src/index.js'
import { ENHANCE_MODEL } from '../src/enhance.js'
import {
  CONTE_SEASON_LIMITS, DRAMA_SEASON_LIMITS, FACELESS_SEASON_LIMITS, SEASON_LIMITS, createProduction, getProduction, normalizeConte, normalizeDrama, normalizeFaceless,
  normalizePodcast,
} from '../src/productions.js'
import {
  SEASON_TIMEOUT, SEASON_WRITERS, SYSTEM_CONTE_SEASON, SYSTEM_DRAMA_SEASON, SYSTEM_FACELESS_SEASON, SYSTEM_SEASON, conteSeasonInput, dramaSeasonInput,
  facelessSeasonInput, narratorLine, parseSeason, seasonInput,
} from '../src/season.js'
import { resetUserCache } from '../src/users.js'
import { testD1 } from './d1.js'
import { memoryStorage } from './storage.js'

beforeEach(() => resetUserCache())

const CONCEPT = 'Deux amis commentent la vie quotidienne à Abidjan autour d’un thé, avec humour.'
const PITCH = 'Le jour de son mariage, Awa découvre que son fiancé cache un secret qui peut tout faire tomber.'
const EMPIRES = 'L’histoire des grands empires d’Afrique racontée comme un film : une voix off, des images d’époque, aucun visage à l’écran.'
const SAVANE = 'Des contes de la savane racontés à la veillée : Leuk le lièvre, Bouki l’hyène et les animaux du village, chacun avec sa morale.'
const episodes = (n, f = (i) => ({ title: `Sujet ${i + 1}`, summary: `Awa et Koffi parlent du sujet ${i + 1}.` })) => ({ episodes: Array.from({ length: n }, (_, i) => f(i)) })
const answer = (data) => () => ({ body: { output: typeof data === 'string' ? data : JSON.stringify(data) } })

/**
 * L'API en local (compte `demo`, sans Clerk) avec le vrai Account (stockage en mémoire), une vraie base D1 (SQLite) et un faux fal
 * (sa réponse peut être une promesse) ; `calls` : les appels faits à fal, `timeouts` : les délais demandés (AbortSignal.timeout).
 */
function setup(fal, vars = {}) {
  const db = testD1()
  // L'écriture est faite par le Durable Object du compte (voir writes.js) : il lui faut la clé fal et D1, comme en production. Son
  // stockage de test n'a pas d'alarme : l'appel est fait dans la demande, la route répond comme avant.
  const { storage } = memoryStorage()
  const account = new Account({ storage }, { ENV: 'dev', FAL_KEY: 'test', DB: db })
  const env = {
    FAL_KEY: 'test', ENV: 'dev', ALLOWED_ORIGINS: 'http://localhost:5174', DB: db, ...vars,
    ACCOUNT: { idFromName: (n) => n, get: () => ({ fetch: (url, init) => account.fetch(new Request(url, init)) }) },
  }
  const calls = []
  const real = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), body: JSON.parse(init.body) })
    const r = await fal(String(url))
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200 })
  }
  const timeouts = []
  const realTimeout = AbortSignal.timeout
  AbortSignal.timeout = (ms) => { timeouts.push(ms); return realTimeout.call(AbortSignal, ms) }
  const create = async (data = {}, { title = 'Le Grin', owner = 'demo' } = {}) =>
    (await createProduction(db, owner, { kind: 'podcast', title, data: { concept: CONCEPT, format: { episodes: 6, minutes: 5 }, ...data } })).production.id
  const createDrama = async (data = {}, { title = 'Feu Ami', owner = 'demo' } = {}) =>
    (await createProduction(db, owner, { kind: 'drama', title, data: { concept: PITCH, format: { episodes: 6, seconds: 60 }, ...data } })).production.id
  const createFaceless = async (data = {}, { title = 'Empires d’Afrique', owner = 'demo' } = {}) =>
    (await createProduction(db, owner, { kind: 'faceless', title, data: { concept: EMPIRES, format: { episodes: 6, minutes: 8 }, ...data } })).production.id
  const write = async (id) => {
    const res = await app.fetch(new Request(`http://api/productions/${id}/season`, { method: 'POST' }), env)
    return { status: res.status, body: await res.json() }
  }
  const createConte = async (data = {}, { title = 'Contes de la savane', owner = 'demo' } = {}) =>
    (await createProduction(db, owner, { kind: 'conte', title, data: { concept: SAVANE, format: { episodes: 6, minutes: 5 }, ...data } })).production.id
  return { db, env, calls, timeouts, create, createDrama, createFaceless, createConte, write, restore: () => { globalThis.fetch = real; AbortSignal.timeout = realTimeout } }
}

/* Entrée du modèle de texte ------------------------------------------------------------------------------------------------- */

test('seasonInput : nom, concept, nombre d’épisodes, minutes, déroulé « titre (durée) », prénoms des animateurs', () => {
  const data = normalizePodcast({
    concept: `  ${CONCEPT}\n`, format: { episodes: 8, minutes: 10 },
    outline: [{ title: 'Le thé', duration: '0:40' }, { title: '  ', duration: '1 min' }, { title: 'Le sujet', duration: '' }],
    hosts: [{ name: ' Awa ' }, { name: 'Koffi' }],
  })
  const i = seasonInput({ title: ' Le Grin ', data }, 'modele/test')
  assert.equal(i.model, 'modele/test')
  assert.equal(i.system_prompt, SYSTEM_SEASON)
  assert.equal(i.temperature, 0.8)
  assert.ok(i.max_tokens >= 3500 && i.max_tokens <= 4500)
  assert.equal(i.prompt, [
    'Émission : Le Grin.',
    '8 épisodes d\'environ 10 minutes chacun.',
    'Deux animateurs : Awa et Koffi.',
    'Déroulé de chaque épisode : Le thé (0:40) ; Le sujet.',
    `Concept :\n${CONCEPT}`,
    'Écris les 8 épisodes de la saison.',
  ].join('\n'))
  // Sans prénoms, sans déroulé, sans nom.
  const bare = seasonInput({ title: '', data: normalizePodcast({ concept: CONCEPT, outline: [] }) }, 'm').prompt
  assert.match(bare, /^Émission : sans nom pour l’instant\./)
  assert.match(bare, /\nDeux animateurs\.\n/)
  assert.match(bare, /Déroulé de chaque épisode : libre\./)
  assert.match(bare, /12 épisodes d'environ 5 minutes/)
  assert.match(seasonInput({ title: 'X', data: normalizePodcast({ hosts: [{ name: '' }, { name: 'Koffi' }] }) }, 'm').prompt, /Deux animateurs, dont Koffi\./)
  // Le prompt système : public, JSON seul, pas de chiffres inventés ni de personnes réelles, pas d'emoji.
  for (const re of [/Afrique de l'Ouest francophone/, /uniquement par un objet JSON/, /personnes réelles/, /emoji/, /diffamatoire/, /"episodes"/]) assert.match(SYSTEM_SEASON, re)
})

/* Lecture de la réponse ------------------------------------------------------------------------------------------------------ */

test('parseSeason : JSON entouré de texte ou de ```, n premiers gardés, identifiants ep1…epn', () => {
  const data = episodes(8)
  assert.deepEqual(parseSeason(JSON.stringify(data), { n: 8 }).map((e) => e.id), ['ep1', 'ep2', 'ep3', 'ep4', 'ep5', 'ep6', 'ep7', 'ep8'])
  const fenced = parseSeason(`Voici la saison :\n\`\`\`json\n${JSON.stringify(data)}\n\`\`\`\nBonne écoute !`, { n: 6 })
  assert.equal(fenced.length, 6)
  assert.deepEqual(fenced[0], { id: 'ep1', title: 'Sujet 1', summary: 'Awa et Koffi parlent du sujet 1.' })
  assert.deepEqual(Object.keys(fenced[0]), ['id', 'title', 'summary'])
})

test('parseSeason : une ligne, sans contrôle, sans « @ », sans guillemets d’encadrement ni « Épisode n : »', () => {
  const [a, b, c] = parseSeason(JSON.stringify({ episodes: [
    { title: '« Le prix\n du @riz »', summary: '"Awa\tet @Koffi\u0007 parlent​ du marché."', extra: 1 },
    { title: 'Épisode 2 : “Le maquis”', summary: 'L’heure du thé, c’est sacré.' },
    { title: 'Ep. 3 - Le retour', summary: '\'Koffi raconte.\'' },
  ] }), { n: 3 })
  assert.deepEqual(a, { id: 'ep1', title: 'Le prix du riz', summary: 'Awa et Koffi parlent du marché.' })
  assert.deepEqual(b, { id: 'ep2', title: 'Le maquis', summary: 'L’heure du thé, c’est sacré.' }) // apostrophes des mots gardées
  assert.deepEqual(c, { id: 'ep3', title: 'Le retour', summary: 'Koffi raconte.' })
})

test('parseSeason : deux citations au début et à la fin du texte, gardées intactes', () => {
  const [a, b, c] = parseSeason(JSON.stringify({ episodes: [
    { title: '« Le thé » contre « le café »', summary: '"Riz" ou "mil" : Awa tranche.' },
    { title: '“Le maquis” ou “le grin”', summary: 'Koffi raconte.' },
    { title: '« « Le marché » »', summary: '\'Awa\' et \'Koffi\'' },
  ] }), { n: 3 })
  assert.equal(a.title, '« Le thé » contre « le café »')
  assert.equal(a.summary, '"Riz" ou "mil" : Awa tranche.')
  assert.equal(b.title, '“Le maquis” ou “le grin”')
  assert.equal(c.title, '« « Le marché » »') // ambigu : gardé tel quel plutôt qu'abîmé
  assert.equal(c.summary, '\'Awa\' et \'Koffi\'')
})

test('parseSeason : titres coupés à 70 et résumés à 220, à un espace si possible', () => {
  const longTitle = 'Pourquoi le prix du riz monte toujours avant la rentrée scolaire et comment on fait pour tenir'
  const longSummary = `${'Awa et Koffi parlent du marché '.repeat(10)}et du reste.`
  const [e, f] = parseSeason(JSON.stringify({ episodes: [{ title: longTitle, summary: longSummary }, { title: 'x'.repeat(100), summary: 'é'.repeat(300) }] }), { n: 2 })
  assert.ok([...e.title].length <= 70 && e.title.endsWith('…'), e.title)
  const head = e.title.slice(0, -1)
  assert.ok(longTitle.startsWith(head) && longTitle[head.length] === ' ', e.title) // jamais au milieu d'un mot
  assert.ok([...e.summary].length <= 220 && e.summary.endsWith('…'))
  assert.equal([...f.title].length, 70) // sans espace : coupé net
  assert.equal([...f.summary].length, 220)
  // Coupés, ils passent la normalisation sans changer.
  assert.deepEqual(normalizePodcast({ season: [e, f] }).season, [e, f])
})

test('parseSeason : trop peu d’épisodes valides, vides ignorés, réponse coupée ou illisible → null', () => {
  assert.equal(parseSeason(JSON.stringify(episodes(5)), { n: 6 }), null)
  const holes = { episodes: [...episodes(6).episodes.slice(0, 3), { title: '', summary: 'x' }, { title: 'x', summary: '  ' }, null, 'texte', { title: 42 }, ...episodes(6).episodes.slice(3)] }
  assert.deepEqual(parseSeason(JSON.stringify(holes), { n: 6 }).map((e) => [e.id, e.title]), [1, 2, 3, 4, 5, 6].map((i) => [`ep${i}`, `Sujet ${i}`]))
  assert.equal(parseSeason(JSON.stringify(episodes(6)), { n: 6, partial: true }), null)
  assert.equal(parseSeason(JSON.stringify(episodes(6)).slice(0, 80), { n: 6 }), null)
  assert.equal(parseSeason('pas de JSON', { n: 6 }), null)
  assert.equal(parseSeason('[{"title": "a", "summary": "b"}]', { n: 1 }), null)
  assert.equal(parseSeason('{"episodes": {"title": "a"}}', { n: 1 }), null)
  assert.equal(parseSeason(null, { n: 1 }), null)
  assert.equal(parseSeason(JSON.stringify(episodes(30)), { n: 24 }).length, 24)
})

/* Route ---------------------------------------------------------------------------------------------------------------------- */

test('route : succès, appel fal vérifié (point d’accès, modèle, délai de 90 s), saison rendue mais pas enregistrée', async () => {
  const t = setup(answer(episodes(6)))
  try {
    const id = await t.create({ hosts: [{ name: 'Awa' }, { name: 'Koffi' }] })
    const res = await t.write(id)
    assert.equal(res.status, 200)
    assert.deepEqual(res.body, { season: episodes(6).episodes.map((e, i) => ({ id: `ep${i + 1}`, ...e })), remaining: 4 })
    assert.equal(t.calls.length, 1)
    assert.equal(t.calls[0].url, 'https://fal.run/openrouter/router')
    assert.equal(t.calls[0].body.model, ENHANCE_MODEL)
    assert.equal(t.calls[0].body.system_prompt, SYSTEM_SEASON)
    assert.match(t.calls[0].body.prompt, /^Émission : Le Grin\.\n6 épisodes d'environ 5 minutes/)
    assert.match(t.calls[0].body.prompt, /Deux animateurs : Awa et Koffi\./)
    assert.deepEqual(t.timeouts, [SEASON_TIMEOUT])
    assert.equal(SEASON_TIMEOUT, 90_000)
    const stored = await getProduction(t.db, 'demo', id)
    assert.deepEqual([stored.rev, stored.data.season], [1, []]) // le site l'enregistre lui-même (PATCH)
  } finally { t.restore() }
  const u = setup(answer(episodes(6)), { ENHANCE_MODEL: 'autre/modele' })
  try {
    assert.equal((await u.write(await u.create())).status, 200)
    assert.equal(u.calls[0].body.model, 'autre/modele')
  } finally { u.restore() }
})

test('route : production d’un autre compte, absente ou identifiant invalide → 404 not_found, sans appel', async () => {
  const t = setup(answer(episodes(6)))
  try {
    const theirs = await t.create({}, { owner: 'user_b' })
    for (const id of [theirs, 'prod-absente', 'é%20x']) {
      const res = await t.write(id)
      assert.deepEqual([res.status, res.body], [404, { error: 'not_found' }], id)
    }
    assert.equal(t.calls.length, 0)
  } finally { t.restore() }
})

test('route : concept de moins de 20 caractères → 400 concept_too_short ; ni podcast ni série courte → 400 not_writable', async () => {
  const t = setup(answer(episodes(6)), { MAX_SEASON_PER_DAY: '1' })
  try {
    for (const concept of ['', 'Deux amis au maquis', `   ${'a'.repeat(19)}   \n`]) {
      const res = await t.write(await t.create({ concept }))
      assert.deepEqual([res.status, res.body], [400, { error: 'concept_too_short', min: 20 }], JSON.stringify(concept))
    }
    t.db.raw.prepare("INSERT INTO productions (id, user_id, kind, title, data, rev, created_at, updated_at) VALUES ('prod-clip', 'demo', 'clip', 'Clip', ?, 1, 1, 1)")
      .run(JSON.stringify({ concept: CONCEPT, format: { episodes: 6 } }))
    const clip = await t.write('prod-clip')
    assert.deepEqual([clip.status, clip.body], [400, { error: 'not_writable' }])
    assert.equal(t.calls.length, 0)
    assert.equal((await t.write(await t.create({ concept: 'a'.repeat(20) }))).status, 200) // 20 caractères suffisent ; le quota était intact
  } finally { t.restore() }
})

test('route : nom, concept, déroulé (titres et durées) ou animateur bloqué → 422 moderation, sans appel ni quota', async () => {
  const t = setup(answer(episodes(6)), { MAX_SEASON_PER_DAY: '1', MAX_SEASON_FAILURES_PER_DAY: '1' })
  try {
    const blocked = [
      t.create({}, { title: 'Le Grin nsfw' }),
      t.create({ concept: `${CONCEPT} ｎｓｆｗ` }),
      t.create({ outline: [{ title: 'Le coin nsfw', duration: '1 min' }] }),
      t.create({ outline: [{ title: 'Le thé', duration: 'nsfw' }] }), // la durée part aussi dans le texte envoyé
      t.create({ hosts: [{ name: 'Awa' }, { name: 'nsfw' }] }),
    ]
    for (const id of await Promise.all(blocked)) {
      const res = await t.write(id)
      assert.deepEqual([res.status, res.body], [422, { error: 'moderation' }])
    }
    assert.equal(t.calls.length, 0)
    assert.equal((await t.write(await t.create())).status, 200)
  } finally { t.restore() }
})

test('route : sortie bloquée → 422 moderation, l’échec reste compté', async () => {
  const t = setup(answer(episodes(6, (i) => ({ title: `Sujet ${i}`, summary: i === 3 ? 'Un épisode nsfw.' : 'Awa et Koffi parlent.' }))), { MAX_SEASON_FAILURES_PER_DAY: '1' })
  try {
    const id = await t.create()
    assert.deepEqual(await t.write(id), { status: 422, body: { error: 'moderation' } })
    assert.deepEqual(await t.write(id), { status: 429, body: { error: 'daily_failures', max: 1 } })
    assert.equal(t.calls.length, 1)
  } finally { t.restore() }
})

test('route : 6e écriture du jour → 429 daily_limit, sans appel ; réglable par MAX_SEASON_PER_DAY', async () => {
  const t = setup(answer(episodes(6)))
  try {
    const id = await t.create()
    for (let i = 0; i < 5; i++) assert.equal((await t.write(id)).body.remaining, 4 - i)
    assert.deepEqual(await t.write(id), { status: 429, body: { ok: false, error: 'daily_limit', max: 5 } })
    assert.equal(t.calls.length, 5)
    t.env.MAX_SEASON_PER_DAY = '6'
    assert.equal((await t.write(id)).status, 200)
  } finally { t.restore() }
})

test('route : 5 échecs du jour, puis 429 daily_failures sans appel ; des refus daily_limit ne les remplissent pas', async () => {
  let fail = true
  const t = setup(() => (fail ? { body: { output: 'illisible' } } : { body: { output: JSON.stringify(episodes(6)) } }))
  try {
    const id = await t.create()
    for (let i = 0; i < 5; i++) assert.deepEqual(await t.write(id), { status: 502, body: { error: 'provider' } })
    assert.deepEqual(await t.write(id), { status: 429, body: { error: 'daily_failures', max: 5 } })
    fail = false
    assert.equal((await t.write(id)).status, 429) // même une demande qui aurait réussi : plus d'appel du jour
    assert.equal(t.calls.length, 5)
  } finally { t.restore() }
  const u = setup(answer(episodes(6)), { MAX_SEASON_PER_DAY: '1' })
  try {
    const id = await u.create()
    assert.equal((await u.write(id)).status, 200)
    for (let i = 0; i < 6; i++) assert.equal((await u.write(id)).body.error, 'daily_limit')
    u.env.MAX_SEASON_PER_DAY = '10'
    assert.equal((await u.write(id)).status, 200) // le plafond des échecs est intact
  } finally { u.restore() }
})

test('route : panne de fal, `error`, réponse coupée, illisible ou trop courte → 502 provider, quota du jour rendu', async () => {
  let reply = { status: 500, body: { detail: 'boom' } }
  const t = setup(() => reply, { MAX_SEASON_PER_DAY: '1', MAX_SEASON_FAILURES_PER_DAY: '10' })
  try {
    const id = await t.create()
    assert.deepEqual(await t.write(id), { status: 502, body: { error: 'provider' } })
    for (reply of [
      { body: { output: JSON.stringify(episodes(6)), error: 'upstream' } },
      { body: { output: JSON.stringify(episodes(6)), partial: true } }, // max_tokens atteint
      { body: { output: 'Je ne peux pas répondre en JSON.' } },
      { body: { output: JSON.stringify(episodes(5)) } }, // 5 épisodes pour 6 demandés
    ]) assert.deepEqual(await t.write(id), { status: 502, body: { error: 'provider' } }, JSON.stringify(reply))
    reply = { body: { output: JSON.stringify(episodes(6)) } }
    assert.deepEqual((await t.write(id)).body.remaining, 0) // le quota du jour a été rendu à chaque échec
  } finally { t.restore() }
})

test('route : une écriture en cours occupe le plafond des échecs → 429 busy (pas daily_failures), libre à son retour', async () => {
  let open
  const gate = new Promise((r) => { open = r })
  const t = setup(async () => { await gate; return { body: { output: JSON.stringify(episodes(6)) } } }, { MAX_SEASON_FAILURES_PER_DAY: '1' })
  try {
    const id = await t.create()
    const other = await t.create({}, { title: 'Le Maquis' })
    const first = t.write(id)
    await new Promise((r) => setTimeout(r, 20)) // la première attend fal
    // Une autre production : la même rejoindrait l'écriture en cours au lieu d'être refusée (voir writes.test.js).
    assert.deepEqual(await t.write(other), { status: 429, body: { error: 'busy' } })
    assert.equal(t.calls.length, 1)
    open()
    assert.equal((await first).status, 200)
    assert.equal((await t.write(id)).status, 200)
  } finally { t.restore() }
})

test('route : quota distinct de « Améliorer » et des références', async () => {
  const t = setup(answer(episodes(6)), { MAX_ENHANCE_PER_DAY: '1', MAX_SEASON_PER_DAY: '1' })
  try {
    const enhance = () => app.fetch(new Request('http://api/enhance', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'un plan', kind: 'image' }) }), t.env)
    assert.equal((await enhance()).status, 200)
    assert.equal((await enhance()).status, 429)
    assert.equal((await t.write(await t.create())).status, 200)
  } finally { t.restore() }
})

/* Série courte (kind 'drama') ---------------------------------------------------------------------------------------------- */

test('dramaSeasonInput : nom, épisodes, secondes et cadre, personnages « nom (rôle) », décors « nom (description) », pitch', () => {
  const data = normalizeDrama({
    concept: `  ${PITCH}\n`, format: { ratio: '9:16', episodes: 10, seconds: 45 },
    cast: [{ name: ' Awa ', role: 'la mariée' }, { name: 'Karim', role: '  ' }, { name: '', role: 'sans nom' }],
    sets: [{ name: 'La tente', desc: 'mariage, guirlandes' }, { name: 'La piste', desc: '' }],
  })
  const i = dramaSeasonInput({ title: ' Feu Ami ', data }, 'modele/test')
  assert.equal(i.model, 'modele/test')
  assert.equal(i.system_prompt, SYSTEM_DRAMA_SEASON)
  assert.equal(i.temperature, 0.8)
  assert.ok(i.max_tokens >= 4500 && i.max_tokens <= 6000) // 30 épisodes de 200 caractères tiennent
  assert.equal(i.prompt, [
    'Série : Feu Ami.',
    '10 épisodes d\'environ 45 secondes chacun, en vertical 9:16, pour le téléphone.',
    'Personnages : Awa (la mariée) ; Karim.',
    'Décors : La tente (mariage, guirlandes) ; La piste.',
    `Pitch :\n${PITCH}`,
    'Écris les 10 épisodes de la saison.',
  ].join('\n'))
  const bare = dramaSeasonInput({ title: '', data: normalizeDrama({ concept: PITCH, format: { ratio: '16:9' } }) }, 'm').prompt
  assert.match(bare, /^Série : sans nom pour l’instant\./)
  assert.match(bare, /\n30 épisodes d'environ 60 secondes chacun, en 16:9\.\n/)
  assert.match(bare, /Personnages : à inventer\./)
  assert.match(bare, /Décors : libres\./)
  for (const re of [/Afrique de l'Ouest francophone/, /uniquement par un objet JSON/, /personnes réelles/, /emoji/, /diffamatoire/, /"episodes"/, /60 caractères/, /200 caractères/, /fin en suspens/]) assert.match(SYSTEM_DRAMA_SEASON, re)
  assert.notEqual(SYSTEM_DRAMA_SEASON, SYSTEM_SEASON)
})

test('SEASON_WRITERS : un rédacteur par kind écrit, bornes de chacun ; parseSeason suit les bornes données', () => {
  assert.deepEqual(Object.keys(SEASON_WRITERS).sort(), ['conte', 'drama', 'faceless', 'podcast'])
  assert.equal(SEASON_WRITERS.podcast.limits, SEASON_LIMITS)
  assert.equal(SEASON_WRITERS.drama.limits, DRAMA_SEASON_LIMITS)
  assert.equal(SEASON_WRITERS.drama.input, dramaSeasonInput)
  // Textes passés à la modération : nom, pitch, personnages (noms et rôles), décors (noms et descriptions).
  const screened = SEASON_WRITERS.drama.screened({ title: 'Feu Ami', data: normalizeDrama({ concept: PITCH, cast: [{ name: 'Awa', role: 'la mariée' }], sets: [{ name: 'La tente', desc: 'guirlandes' }] }) }).join('\n')
  for (const w of ['Feu Ami', PITCH, 'Awa', 'la mariée', 'La tente', 'guirlandes']) assert.ok(screened.includes(w), w)
  // 30 épisodes, titre 60 et résumé 200 pour la série ; le podcast garde 24, 70 et 220.
  const long = { episodes: Array.from({ length: 40 }, (_, i) => ({ title: `${'T'.repeat(80)}${i}`, summary: 'é'.repeat(300) })) }
  const drama = parseSeason(JSON.stringify(long), { n: 30, limits: DRAMA_SEASON_LIMITS })
  assert.equal(drama.length, 30)
  assert.deepEqual([[...drama[0].title].length, [...drama[0].summary].length, drama[29].id], [60, 200, 'ep30'])
  assert.deepEqual(normalizeDrama({ season: drama }).season, drama) // passe la normalisation sans changer
  assert.equal(parseSeason(JSON.stringify(long), { n: 30 }), null) // podcast : 24 au plus, 30 demandés → refusé
  const pod = parseSeason(JSON.stringify(long), { n: 24 })
  assert.deepEqual([pod.length, [...pod[0].title].length, [...pod[0].summary].length], [24, 70, 220])
})

test('route : série courte écrite avec son propre prompt (personnages et décors), saison rendue mais pas enregistrée', async () => {
  const t = setup(answer(episodes(6, (i) => ({ title: `Le secret ${i + 1}`, summary: `Awa découvre la vérité, partie ${i + 1}.` }))))
  try {
    const id = await t.createDrama({ cast: [{ name: 'Awa', role: 'la mariée' }], sets: [{ name: 'La tente', desc: 'mariage' }] })
    const res = await t.write(id)
    assert.equal(res.status, 200)
    assert.equal(res.body.season.length, 6)
    assert.deepEqual(res.body.season[0], { id: 'ep1', title: 'Le secret 1', summary: 'Awa découvre la vérité, partie 1.' })
    assert.equal(res.body.remaining, 4)
    assert.equal(t.calls.length, 1)
    assert.equal(t.calls[0].url, 'https://fal.run/openrouter/router')
    assert.equal(t.calls[0].body.model, ENHANCE_MODEL)
    assert.equal(t.calls[0].body.system_prompt, SYSTEM_DRAMA_SEASON)
    assert.match(t.calls[0].body.prompt, /^Série : Feu Ami\.\n6 épisodes d'environ 60 secondes chacun, en vertical 9:16/)
    assert.match(t.calls[0].body.prompt, /Personnages : Awa \(la mariée\)\./)
    assert.deepEqual(t.timeouts, [SEASON_TIMEOUT])
    const stored = await getProduction(t.db, 'demo', id)
    assert.deepEqual([stored.rev, stored.data.season], [1, []])
    // Trop peu d'épisodes pour la série demandée → 502 provider, comme le podcast.
    const short = setup(answer(episodes(5)))
    try { assert.deepEqual((await short.write(await short.createDrama())).status, 502) } finally { short.restore() }
  } finally { t.restore() }
})

test('route : série courte, pitch trop court → 400 ; nom, pitch, personnage ou décor bloqué → 422 moderation, sans appel', async () => {
  const t = setup(answer(episodes(6)), { MAX_SEASON_PER_DAY: '1', MAX_SEASON_FAILURES_PER_DAY: '1' })
  try {
    assert.deepEqual(await t.write(await t.createDrama({ concept: 'Un mariage' })), { status: 400, body: { error: 'concept_too_short', min: 20 } })
    const blocked = [
      t.createDrama({}, { title: 'Feu nsfw' }),
      t.createDrama({ concept: `${PITCH} nsfw` }),
      t.createDrama({ cast: [{ name: 'Awa', role: 'nsfw' }] }),
      t.createDrama({ cast: [{ name: 'nsfw', role: 'la mariée' }] }),
      t.createDrama({ sets: [{ name: 'La tente', desc: 'nsfw' }] }),
      t.createDrama({ sets: [{ name: 'nsfw', desc: '' }] }),
    ]
    for (const id of await Promise.all(blocked)) assert.deepEqual(await t.write(id), { status: 422, body: { error: 'moderation' } })
    assert.equal(t.calls.length, 0)
    assert.equal((await t.write(await t.createDrama())).status, 200) // le quota était intact
  } finally { t.restore() }
})

test('route : quotas communs au podcast et à la série courte (écritures et échecs du jour)', async () => {
  const t = setup(answer(episodes(6)), { MAX_SEASON_PER_DAY: '2' })
  try {
    assert.equal((await t.write(await t.create())).body.remaining, 1)
    assert.equal((await t.write(await t.createDrama())).body.remaining, 0)
    assert.deepEqual(await t.write(await t.createDrama()), { status: 429, body: { ok: false, error: 'daily_limit', max: 2 } })
    assert.deepEqual(await t.write(await t.create()), { status: 429, body: { ok: false, error: 'daily_limit', max: 2 } })
    assert.equal(t.calls.length, 2)
  } finally { t.restore() }
  const u = setup(() => ({ status: 500, body: {} }), { MAX_SEASON_FAILURES_PER_DAY: '1' })
  try {
    assert.equal((await u.write(await u.create())).status, 502)
    assert.deepEqual(await u.write(await u.createDrama()), { status: 429, body: { error: 'daily_failures', max: 1 } })
    assert.equal(u.calls.length, 1)
  } finally { u.restore() }
})

/* Série faceless (kind 'faceless') ------------------------------------------------------------------------------------------ */

test('facelessSeasonInput : nom, vidéos, minutes et cadre, narrateur, style visuel, déroulé « titre (durée) », concept', () => {
  const data = normalizeFaceless({ concept: `  ${EMPIRES}\n`, narrator: { name: ' Ibrahim ', voice: 'grave de conteur, accent d’Afrique de l’Ouest' }, style: 'gravure' })
  const i = facelessSeasonInput({ title: ' Empires d’Afrique ', data }, 'modele/test')
  assert.equal(i.model, 'modele/test')
  assert.equal(i.system_prompt, SYSTEM_FACELESS_SEASON)
  assert.equal(i.temperature, 0.8)
  assert.equal(i.max_tokens, 4000) // 20 vidéos de ≈ 290 caractères tiennent
  assert.equal(i.prompt, [
    'Série : Empires d’Afrique.',
    '20 vidéos d\'environ 8 minutes chacune, en 16:9, pour YouTube.',
    'Voix off : une voix grave de conteur, accent d’Afrique de l’Ouest.',
    'Style visuel : Gravure ancienne (encre et papier jauni, traits fins).',
    'Déroulé de chaque vidéo : L’accroche (30 s) ; Le contexte (1 min 30) ; Le récit (≈ 5 min) ; La leçon et la suite (1 min).',
    `Concept :\n${EMPIRES}`,
    'Écris les 20 vidéos de la série.',
  ].join('\n'))
  const bare = facelessSeasonInput({ title: '', data: normalizeFaceless({ concept: EMPIRES, format: { ratio: '9:16', episodes: 6, minutes: 3 }, outline: [] }) }, 'm').prompt
  assert.match(bare, /^Série : sans nom pour l’instant\./)
  assert.match(bare, /\n6 vidéos d'environ 3 minutes chacune, en vertical 9:16, pour le téléphone\.\n/)
  assert.match(bare, /Voix off : une voix de conteur\./)
  assert.match(bare, /Style visuel : Peinture historique \(tableaux animés, lumière dorée\)\./)
  assert.match(bare, /Déroulé de chaque vidéo : libre\./)
  assert.equal(narratorLine({ name: '', voice: 'grave' }), 'une voix grave')
  assert.equal(narratorLine({ name: 'Awa', voice: '' }), 'une voix de conteur') // l'ancien prénom n'est plus repris
  assert.equal(narratorLine({ name: 'Awa', voice: 'douce' }), 'une voix douce')
  // Ses propres règles : personnages historiques permis (Mansa Musa), personnes vivantes non ; pas celles du podcast ni de la série.
  for (const re of [/Afrique de l'Ouest francophone/, /aucun visage/, /Personnages historiques/, /personne vivante/, /uniquement par un objet JSON/, /emoji/, /diffamatoire/, /"episodes"/, /70 caractères/, /220 caractères/]) assert.match(SYSTEM_FACELESS_SEASON, re)
  assert.doesNotMatch(SYSTEM_FACELESS_SEASON, /personnes réelles/)
  assert.notEqual(SYSTEM_FACELESS_SEASON, SYSTEM_SEASON)
})

test('SEASON_WRITERS.faceless : bornes de 20 vidéos (titre 70, résumé 220), modération du narrateur et du déroulé', () => {
  const w = SEASON_WRITERS.faceless
  assert.equal(w.input, facelessSeasonInput)
  assert.equal(w.limits, FACELESS_SEASON_LIMITS)
  const screened = w.screened({ title: 'Empires', data: normalizeFaceless({ concept: EMPIRES, narrator: { name: 'Ibrahim', voice: 'grave de conteur' }, outline: [{ title: 'Le récit', duration: '5 min' }] }) }).join('\n')
  for (const x of ['Empires', EMPIRES, 'grave de conteur', 'Le récit', '5 min']) assert.ok(screened.includes(x), x)
  assert.ok(!screened.includes('Ibrahim')) // l'ancien prénom du narrateur ne part plus dans le prompt : il n'est plus relu
  const long = { episodes: Array.from({ length: 30 }, (_, i) => ({ title: `${'T'.repeat(80)}${i}`, summary: 'é'.repeat(300) })) }
  const season = parseSeason(JSON.stringify(long), { n: 20, limits: FACELESS_SEASON_LIMITS })
  assert.deepEqual([season.length, [...season[0].title].length, [...season[0].summary].length, season[19].id], [20, 70, 220, 'ep20'])
  assert.deepEqual(normalizeFaceless({ season }).season, season) // passe la normalisation sans changer
  assert.equal(parseSeason(JSON.stringify(episodes(5)), { n: 6, limits: FACELESS_SEASON_LIMITS }), null) // moins que demandé : refusé
  // « Vidéo N : » en tête (la consigne parle de vidéos) : retiré comme « Épisode N : », le numéro est affiché à part.
  const numbered = { episodes: [{ title: 'Vidéo 1 : Mansa Musa', summary: 'L’or du Mali.' }, { title: 'Épisode 2 : Soundiata', summary: 'Le roi lion.' }, { title: 'video 3 - Tombouctou', summary: 'La ville du savoir.' }] }
  assert.deepEqual(parseSeason(JSON.stringify(numbered), { n: 3, limits: FACELESS_SEASON_LIMITS }).map((e) => e.title), ['Mansa Musa', 'Soundiata', 'Tombouctou'])
})

test('route : série faceless écrite avec son propre prompt (narrateur, style), saison rendue mais pas enregistrée', async () => {
  const t = setup(answer(episodes(6, (i) => ({ title: `Empire ${i + 1}`, summary: `La voix off raconte l’empire ${i + 1}.` }))))
  try {
    const id = await t.createFaceless({ narrator: { name: 'Ibrahim', voice: 'grave de conteur' } })
    const res = await t.write(id)
    assert.equal(res.status, 200)
    assert.equal(res.body.season.length, 6)
    assert.deepEqual(res.body.season[0], { id: 'ep1', title: 'Empire 1', summary: 'La voix off raconte l’empire 1.' })
    assert.equal(res.body.remaining, 4)
    assert.equal(t.calls.length, 1)
    assert.equal(t.calls[0].url, 'https://fal.run/openrouter/router')
    assert.equal(t.calls[0].body.system_prompt, SYSTEM_FACELESS_SEASON)
    assert.match(t.calls[0].body.prompt, /^Série : Empires d’Afrique\.\n6 vidéos d'environ 8 minutes chacune, en 16:9, pour YouTube\.\nVoix off : une voix grave de conteur\./)
    assert.deepEqual(t.timeouts, [SEASON_TIMEOUT])
    const stored = await getProduction(t.db, 'demo', id)
    assert.deepEqual([stored.rev, stored.data.season], [1, []])
  } finally { t.restore() }
})

test('route : série faceless, concept trop court → 400 ; nom, concept, déroulé ou narrateur bloqué → 422 moderation, sans appel', async () => {
  const t = setup(answer(episodes(6)), { MAX_SEASON_PER_DAY: '1', MAX_SEASON_FAILURES_PER_DAY: '1' })
  try {
    assert.deepEqual(await t.write(await t.createFaceless({ concept: 'Des empires' })), { status: 400, body: { error: 'concept_too_short', min: 20 } })
    const blocked = [
      t.createFaceless({}, { title: 'Empires nsfw' }),
      t.createFaceless({ concept: `${EMPIRES} nsfw` }),
      t.createFaceless({ outline: [{ title: 'nsfw', duration: '1 min' }] }),
      t.createFaceless({ narrator: { name: 'Ibrahim', voice: 'nsfw' } }),
    ]
    for (const id of await Promise.all(blocked)) assert.deepEqual(await t.write(id), { status: 422, body: { error: 'moderation' } })
    assert.equal(t.calls.length, 0)
    assert.equal((await t.write(await t.createFaceless())).status, 200) // le quota était intact
  } finally { t.restore() }
})

/* Conte animé (kind 'conte') ------------------------------------------------------------------------------------------------ */

test('conteSeasonInput : nom du recueil, contes, minutes et cadre, conteur, style des illustrations, déroulé « titre (durée) », concept', () => {
  const data = normalizeConte({ concept: `  ${SAVANE}\n`, narrator: { name: ' Vieux Moussa ', voice: 'chaleureuse de conteur' }, style: 'ombres' })
  const i = conteSeasonInput({ title: ' Contes de la savane ', data }, 'modele/test')
  assert.equal(i.model, 'modele/test')
  assert.equal(i.system_prompt, SYSTEM_CONTE_SEASON)
  assert.equal(i.temperature, 0.8)
  assert.equal(i.max_tokens, 4000)
  assert.equal(i.prompt, [
    'Recueil : Contes de la savane.',
    '10 contes d\'environ 5 minutes chacun, en 16:9, pour YouTube.',
    'Conteur : une voix chaleureuse de conteur.',
    'Style des illustrations : Théâtre d’ombres (silhouettes devant un ciel orangé).',
    'Déroulé de chaque conte : Il était une fois (20 s) ; Les personnages (1 min) ; L’épreuve (≈ 2 min) ; Le dénouement (1 min) ; La morale (20 s).',
    `Concept :\n${SAVANE}`,
    'Écris les 10 contes du recueil.',
  ].join('\n'))
  const bare = conteSeasonInput({ title: '', data: normalizeConte({ concept: SAVANE, format: { ratio: '9:16', episodes: 6, minutes: 3 }, outline: [], style: 'inconnu' }) }, 'm').prompt
  assert.match(bare, /^Recueil : sans nom pour l’instant\./)
  assert.match(bare, /\n6 contes d'environ 3 minutes chacun, en vertical 9:16, pour le téléphone\.\n/)
  assert.match(bare, /Conteur : une voix de conteur\./)
  assert.match(bare, /Style des illustrations : Aquarelle \(livre d’images, couleurs chaudes et douces\)\./)
  assert.match(bare, /Déroulé de chaque conte : libre\./)
  // Ses propres règles : contes originaux pour enfants, une morale, rien d'effrayant ; ni celles du documentaire ni du podcast.
  for (const re of [/Afrique de l'Ouest francophone/, /enfants/, /tradition orale/, /originaux/, /morale/, /effrayant/, /personne réelle/, /mot pour mot/, /uniquement par un objet JSON/, /emoji/, /"episodes"/, /70 caractères/, /220 caractères/]) assert.match(SYSTEM_CONTE_SEASON, re)
  for (const re of [/aucun visage/, /Personnages historiques/, /documentaire/]) assert.doesNotMatch(SYSTEM_CONTE_SEASON, re)
  for (const other of [SYSTEM_SEASON, SYSTEM_DRAMA_SEASON, SYSTEM_FACELESS_SEASON]) assert.notEqual(SYSTEM_CONTE_SEASON, other)
})

test('SEASON_WRITERS.conte : bornes de 20 contes (titre 70, résumé 220), modération du conteur et du déroulé, « Conte N : » retiré', () => {
  const w = SEASON_WRITERS.conte
  assert.equal(w.input, conteSeasonInput)
  assert.equal(w.limits, CONTE_SEASON_LIMITS)
  assert.equal(w.screened, SEASON_WRITERS.faceless.screened) // mêmes champs relus que la série faceless
  const screened = w.screened({ title: 'Contes', data: normalizeConte({ concept: SAVANE, narrator: { name: 'Vieux Moussa', voice: 'chaleureuse' }, outline: [{ title: 'La morale', duration: '20 s' }] }) }).join('\n')
  for (const x of ['Contes', SAVANE, 'chaleureuse', 'La morale', '20 s']) assert.ok(screened.includes(x), x)
  assert.ok(!screened.includes('Vieux Moussa')) // l'ancien prénom du conteur n'est plus relu
  const long = { episodes: Array.from({ length: 30 }, (_, i) => ({ title: `${'T'.repeat(80)}${i}`, summary: 'é'.repeat(300) })) }
  const season = parseSeason(JSON.stringify(long), { n: 20, limits: CONTE_SEASON_LIMITS })
  assert.deepEqual([season.length, [...season[0].title].length, [...season[0].summary].length, season[19].id], [20, 70, 220, 'ep20'])
  assert.deepEqual(normalizeConte({ season }).season, season) // passe la normalisation sans changer
  const numbered = { episodes: [
    { title: 'Conte 3 : Leuk et le puits magique', summary: 'Leuk apprend à partager.' },
    { title: 'Histoire 4 - Bouki et les mangues', summary: 'La gourmandise punie.' },
    { title: 'Le conteur du village', summary: 'Un titre sans numéro reste entier.' },
  ] }
  assert.deepEqual(parseSeason(JSON.stringify(numbered), { n: 3, limits: CONTE_SEASON_LIMITS, numbered: w.numbered }).map((e) => e.title), ['Leuk et le puits magique', 'Bouki et les mangues', 'Le conteur du village'])
  // Les autres formats gardent « Histoire 4 - » ou « Conte 3 : » en tête d'un titre (ce n'est un numéro que dans un recueil).
  for (const k of ['podcast', 'drama', 'faceless']) assert.equal(SEASON_WRITERS[k].numbered, undefined, k)
  assert.deepEqual(parseSeason(JSON.stringify(numbered), { n: 3, limits: CONTE_SEASON_LIMITS }).map((e) => e.title), ['Conte 3 : Leuk et le puits magique', 'Histoire 4 - Bouki et les mangues', 'Le conteur du village'])
})

test('route : recueil de contes écrit avec son propre prompt (conteur, style), saison rendue mais pas enregistrée', async () => {
  const t = setup(answer(episodes(6, (i) => ({ title: `Conte ${i + 1} : Leuk et l’épreuve ${i + 1}`, summary: `Leuk apprend la patience ${i + 1}.` }))))
  try {
    const id = await t.createConte({ narrator: { name: 'Vieux Moussa', voice: 'chaleureuse de conteur' }, style: 'album' })
    const res = await t.write(id)
    assert.equal(res.status, 200)
    assert.equal(res.body.season.length, 6)
    assert.deepEqual(res.body.season[0], { id: 'ep1', title: 'Leuk et l’épreuve 1', summary: 'Leuk apprend la patience 1.' })
    assert.equal(res.body.remaining, 4)
    assert.equal(t.calls.length, 1)
    assert.equal(t.calls[0].url, 'https://fal.run/openrouter/router')
    assert.equal(t.calls[0].body.system_prompt, SYSTEM_CONTE_SEASON)
    assert.match(t.calls[0].body.prompt, /^Recueil : Contes de la savane\.\n6 contes d'environ 5 minutes chacun, en 16:9, pour YouTube\.\nConteur : une voix chaleureuse de conteur\.\nStyle des illustrations : Album illustré/)
    assert.deepEqual(t.timeouts, [SEASON_TIMEOUT])
    const stored = await getProduction(t.db, 'demo', id)
    assert.deepEqual([stored.rev, stored.data.season], [1, []])
  } finally { t.restore() }
})

test('route : recueil de contes, concept trop court → 400 ; nom, concept, déroulé ou conteur bloqué → 422 moderation, sans appel', async () => {
  const t = setup(answer(episodes(6)), { MAX_SEASON_PER_DAY: '1', MAX_SEASON_FAILURES_PER_DAY: '1' })
  try {
    assert.deepEqual(await t.write(await t.createConte({ concept: 'Des contes' })), { status: 400, body: { error: 'concept_too_short', min: 20 } })
    const blocked = [
      t.createConte({}, { title: 'Contes nsfw' }),
      t.createConte({ concept: `${SAVANE} nsfw` }),
      t.createConte({ outline: [{ title: 'nsfw', duration: '1 min' }] }),
      t.createConte({ narrator: { name: 'Vieux Moussa', voice: 'nsfw' } }),
    ]
    for (const id of await Promise.all(blocked)) assert.deepEqual(await t.write(id), { status: 422, body: { error: 'moderation' } })
    assert.equal(t.calls.length, 0)
    assert.equal((await t.write(await t.createConte())).status, 200) // le quota était intact
  } finally { t.restore() }
})
