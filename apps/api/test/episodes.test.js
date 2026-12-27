import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { Account } from '../src/account-do.js'
import app from '../src/index.js'
import { createJob } from '../src/createJob.js'
import { sealWebhook } from '../src/jobs.js'
import { createProduction, getProduction, updateProduction } from '../src/productions.js'
import {
  MIXED, SCRIPT_MAX, SCRIPT_TITLE_MAX, scriptTitleMax, SYSTEM_CONTE_SCRIPT, SYSTEM_CONTE_STILLS_SCRIPT, SYSTEM_DRAMA_SCRIPT, SYSTEM_FACELESS_SCRIPT, SYSTEM_FACELESS_STILLS_SCRIPT,
  SYSTEM_LIBRE_SCRIPT, SYSTEM_LIBRE_STILLS_SCRIPT,
  SYSTEM_PODCAST_SCRIPT, askedTitle, cleanScript, clipPrompt, label, parseScript, scriptChars, scriptInput, scriptParts, scriptScreened, splitScript,
} from '../src/episodes.js'
import { NUMBERED_CONTE } from '../src/season.js'
import { episodePlan, findEpisodeModel, readBrief, scriptBrief, splitSecs } from '@studio/catalog/episodes'
import { normalizeConte, normalizeDrama, normalizeFaceless, normalizePodcast } from '../src/productions.js'
import { resetUserCache } from '../src/users.js'
import { testD1 } from './d1.js'
import { memoryStorage } from './storage.js'

beforeEach(() => resetUserCache())

/* Fonctions pures ----------------------------------------------------------------------------------------------------------- */

test('splitScript : marqueurs « Partie k » au bon nombre → leurs sections, sinon paragraphes au prorata des durées', () => {
  const marked = '[Partie 1]\nAwa : Bonjour.\nKoffi : Salut.\n\n[Partie 2]\nAwa : On commence ?'
  assert.deepEqual(splitScript(marked, [30, 30]), ['Awa : Bonjour.\nKoffi : Salut.', 'Awa : On commence ?'])
  // Formes tolérées : « Partie 2 : », « ## Partie 2 », casse libre ; texte avant le premier marqueur rattaché à la première partie.
  assert.deepEqual(splitScript('Intro\n## partie 1\nA\nPartie 2 :\nB', [10, 10]), ['Intro\nA', 'B'])
  // Mauvais nombre de marqueurs : les marqueurs sont retirés, découpage par paragraphes.
  const paras = 'Un.\n\nDeux.\n\nTrois.\n\nQuatre.'
  assert.deepEqual(splitScript(`[Partie 1]\n${paras}`, [30, 30]), ['Un.\n\nDeux.', 'Trois.\n\nQuatre.'])
  // Au prorata : 45 s puis 15 s → trois quarts du texte dans la première partie.
  assert.deepEqual(splitScript('A a a.\n\nB b b.\n\nC c c.\n\nD d d.', [45, 15]), ['A a a.\n\nB b b.\n\nC c c.', 'D d d.'])
  // Pas assez de paragraphes : phrases, puis mots ; jamais de partie vide.
  assert.deepEqual(splitScript('Bonjour. Ça va ? Oui.', [10, 10, 10]), ['Bonjour.', 'Ça va ?', 'Oui.'])
  assert.deepEqual(splitScript('un deux', [5, 5]), ['un', 'deux'])
  assert.equal(splitScript('un', [5, 5]), null)
  assert.equal(splitScript('   ', [5]), null)
  for (const n of [1, 2, 4, 7]) {
    const text = Array.from({ length: 23 }, (_, i) => `Réplique ${i + 1}.`).join('\n\n')
    const parts = splitScript(text, Array.from({ length: n }, () => 43))
    assert.equal(parts.length, n)
    assert.ok(parts.every(Boolean))
    assert.equal(parts.join('\n\n'), text) // contigus, dans l'ordre, rien de perdu
  }
})

test('clipPrompt : contexte commun redit à chaque clip, partie i sur n, suite directe, sans « @ » ni caractère de contrôle', () => {
  const podcast = { kind: 'podcast', title: 'Le Grin', data: normalizePodcast({ studio: 'maquis', format: { ratio: '9:16' }, hosts: [{ name: 'Awa', voice: 'chaleureuse' }, { name: 'Koffi' }] }) }
  const p = clipPrompt({ production: podcast, ep: { title: 'Le prix @du riz' }, epNumber: 3, index: 1, count: 4, secs: 45, text: 'Awa : Bonjour\u0007 @Koffi.\n\nKoffi : Salut.' })
  assert.match(p, /^« Le Grin », épisode 3 « Le prix du riz » — partie 2 sur 4\.\n/)
  assert.match(p, /vertical \(9:16\)/)
  assert.match(p, /maquis le soir/)
  assert.match(p, /Awa \(voix chaleureuse\) et Koffi/)
  assert.match(p, /une seule prise continue de 45 secondes/)
  assert.match(p, /Suite directe de la partie précédente/)
  assert.match(p, /Script :\nAwa : Bonjour Koffi\.\n\nKoffi : Salut\.$/)
  assert.ok(!p.includes('@') && !/\u0007/.test(p))
  const drama = { kind: 'drama', title: 'Feu Ami', data: normalizeDrama({ format: { ratio: '16:9' }, cast: [{ name: 'Awa', role: 'la mariée' }], sets: [{ name: 'Mairie', desc: 'salle des mariages' }] }) }
  const d = clipPrompt({ production: drama, ep: { title: '' }, epNumber: 1, index: 0, count: 1, secs: 30, text: 'Awa : Non !' })
  assert.match(d, /^« Feu Ami », épisode 1\.\n/)
  assert.match(d, /horizontal \(16:9\)/)
  assert.match(d, /Personnages : Awa \(la mariée\)\./)
  assert.match(d, /Décors : Mairie \(salle des mariages\)\./)
  assert.ok(!d.includes('Suite directe'))
  assert.ok(!d.includes('@') && !d.includes('image de référence'))
  // Images des personnages et décors : citées avec leur nom, dans l'ordre des fichiers envoyés ; série muette : pas de dialogues demandés.
  const cast = { ...drama, data: normalizeDrama({ cast: [{ id: 'a', name: 'Awa', role: 'la mariée', image: 'x-1' }, { id: 'b', name: 'Karim' }, { id: 'c', name: 'Binta', image: 'x-2' }], sets: [{ id: 'a', name: 'Mairie', image: 'x-3' }] }) }
  const files = ['cast:a', 'cast:c', 'sets:a'].map((ref) => ({ kind: 'image', url: `https://v3.fal.media/files/${ref}.jpg`, ref }))
  const im = clipPrompt({ production: cast, ep: { title: '' }, epNumber: 1, index: 0, count: 1, secs: 30, text: 'Awa : Non !', files, sound: false })
  assert.match(im, /Personnages : Awa \(@Image1, la mariée\) ; Karim ; Binta \(@Image2\)\.\nDécors : Mairie \(@Image3\)\.\nVisages, tenues et lieux fidèles/)
  assert.match(im, /une scène de 30 secondes, sans aucun son\./)
  assert.ok(!im.includes('dialogues') && !im.includes('Images fournies'))
  // Podcast : l'image de chaque animateur ; un seul connu, l'autre est quelqu'un d'autre.
  const duo = (hosts, refs) => clipPrompt({ production: { kind: 'podcast', title: 'Le Grin', data: normalizePodcast({ hosts }) }, ep: { title: '' }, epNumber: 1, index: 0, count: 1, secs: 30, text: 'Awa : Bon.',
    files: refs.map((ref) => ({ kind: 'image', url: `https://v3.fal.media/files/${ref}.jpg`, ref })) })
  const both = duo([{ id: 'a', name: 'Awa', voice: 'posée', image: 'x-1' }, { id: 'k', name: 'Koffi', image: 'x-2' }], ['hosts:a', 'hosts:k'])
  assert.match(both, /Deux animateurs face à la caméra : Awa \(@Image1, voix posée\) et Koffi \(@Image2\)\.\nVisages et tenues fidèles à leur image de référence\./)
  assert.ok(!both.includes('Images fournies'))
  assert.match(duo([{ id: 'a' }, { id: 'k', name: 'Koffi', image: 'x-2' }], ['hosts:k']), /Deux animateurs différents face à la caméra, dont Koffi \(@Image1\)\./)
  assert.ok(!duo([{ name: 'Awa' }, { name: 'Koffi' }], []).includes('référence'))
})

test('scriptInput et parseScript : parties et longueurs demandées, refus, JSON entouré, réponse coupée, borne de 6 000', () => {
  const drama = { kind: 'drama', title: 'Feu Ami', data: normalizeDrama({ concept: 'Un mariage qui tourne mal.', cast: [{ name: 'Awa', role: 'la mariée' }] }) }
  const i = scriptInput(drama, { title: 'Le secret', summary: 'Awa découvre tout.' }, 2, [30, 30], 'modele/test')
  assert.equal(i.model, 'modele/test')
  assert.equal(i.system_prompt, SYSTEM_DRAMA_SCRIPT)
  assert.match(i.prompt, /Épisode 2 : « Le secret »\. Awa découvre tout\./)
  assert.match(i.prompt, /en 2 parties \(partie 1 : 30 s, environ 330 caractères ; partie 2 : 30 s, environ 330 caractères\)/)
  assert.match(i.prompt, /Personnages : Awa \(la mariée\)\./)
  const podcast = { kind: 'podcast', title: 'Le Grin', data: normalizePodcast({ concept: 'Deux amis.', hosts: [{ name: 'Awa' }, { name: 'Koffi' }] }) }
  const pi = scriptInput(podcast, { title: 'Le riz', summary: '' }, 1, [45, 45, 45, 45], 'm')
  assert.equal(pi.system_prompt, SYSTEM_PODCAST_SCRIPT)
  assert.match(pi.prompt, /environ 585 caractères/)
  assert.match(pi.prompt, /Animateurs : Awa et Koffi\./)
  assert.match(scriptInput({ ...podcast, data: normalizePodcast({ hosts: [{ name: '' }, { name: 'Koffi', voice: 'grave' }] }) }, { title: '', summary: 'x' }, 1, [45], 'm').prompt, /Deux animateurs, dont Koffi \(grave\) ; donne un prénom à l'autre\./)
  assert.doesNotMatch(SYSTEM_FACELESS_SCRIPT, /personnes réelles/) // faceless : personnages historiques permis, voir plus bas
  for (const sys of [SYSTEM_DRAMA_SCRIPT, SYSTEM_PODCAST_SCRIPT]) {
    assert.match(sys, /"refus"/)
    assert.match(sys, /"parties"/)
    assert.match(sys, /personnes réelles/)
  }

  assert.deepEqual(parseScript('Voici : {"refus": "", "parties": ["Awa : Bonjour.", "Koffi : @Salut."]} fin', { n: 2 }), { script: '[Partie 1]\nAwa : Bonjour.\n\n[Partie 2]\nKoffi : Salut.' })
  assert.deepEqual(parseScript(JSON.stringify({ parties: ['A', 'B', 'C'] }), { n: 2 }), { script: 'A\n\nB\n\nC' }) // pas le bon nombre : sans marqueurs
  assert.deepEqual(parseScript(JSON.stringify({ refus: 'Personne réelle.', parties: [] }), { n: 2 }), { refused: 'Personne réelle.' })
  assert.equal(parseScript('{"parties": ["A"', { n: 1 }), null)
  assert.equal(parseScript(JSON.stringify({ parties: ['A'] }), { n: 1, partial: true }), null)
  assert.equal(parseScript(JSON.stringify({ parties: [] }), { n: 1 }), null)
  const long = parseScript(JSON.stringify({ parties: [Array.from({ length: 400 }, (_, k) => `Awa : réplique numéro ${k}.`).join('\n')] }), { n: 1 })
  assert.ok([...long.script].length <= SCRIPT_MAX)
  assert.match(long.script, /\.$/) // coupé à une fin de ligne
  assert.equal(cleanScript('a\r\nb\u0000\tc'), 'a\nb\tc')
})

test('migration 0016 : se rejoue sans erreur', () => {
  const db = testD1()
  db.exec(readFileSync(new URL('../migrations/0016_episodes.sql', import.meta.url), 'utf8'))
  assert.ok(db.raw.prepare("SELECT name FROM sqlite_master WHERE name = 'episode_parts'").get())
})

/* Réservation groupée (Durable Object) -------------------------------------------------------------------------------------- */

/**
 * Les requêtes au Durable Object, une à la fois : le « portail d'entrée » de Cloudflare ne livre pas d'autre requête pendant ses
 * accès au stockage, ce que le faux stockage (promesses) ne fait pas tout seul.
 */
function gated(acc) {
  let queue = Promise.resolve()
  return (request) => {
    const run = queue.then(() => acc.fetch(request))
    queue = run.catch(() => {})
    return run
  }
}

function account() {
  const store = new Map()
  const storage = { get: async (k) => structuredClone(store.get(k)), put: async (k, v) => { store.set(k, structuredClone(v)) } }
  const a = gated(new Account({ storage }, { ENV: 'dev' })) // 240 offerts
  const call = async (path, body) => {
    const res = await a(new Request(`https://account${path}`, { method: 'POST', body: JSON.stringify(body ?? {}) }))
    return { status: res.status, ...(await res.json()) }
  }
  return { call, store }
}
const epJob = (id, cost) => ({ id, kind: 'video', modelId: 'happy-wan', provider: 'fal', cost, status: 'IN_QUEUE', submitting: true, createdAt: Date.now(), episode: { production: 'p', ep: 'ep1', run: 'r', slot: id } })

test('/job/reserve-many : tout ou rien (solde, places), rejouée → les mêmes générations, sans second débit', async () => {
  const t = account()
  const items = (n, cost, tag = 'a') => Array.from({ length: n }, (_, i) => ({ key: `ep.${tag}.p${i}.a1`, job: epJob(`${tag}${i}`, cost) }))
  // Solde trop bas pour le devis entier (`need`, fusions comprises) : rien n'est débité ni écrit.
  let r = await t.call('/job/reserve-many', { items: items(2, 100), max: 30, need: 240.4 })
  assert.equal(r.status, 402)
  assert.equal(r.error, 'insufficient')
  assert.equal(r.missing, 0.4)
  assert.equal((await t.call('/balance')).balance, 240)
  assert.equal(await t.store.get('job:a0'), undefined)
  // Somme des clips au-dessus du solde : idem.
  assert.equal((await t.call('/job/reserve-many', { items: items(3, 100), max: 30, need: 0 })).status, 402)
  // Trop de clips d'épisode actifs : 429, rien d'écrit.
  assert.equal((await t.call('/job/reserve-many', { items: items(3, 1), max: 2 })).status, 429)
  // Mal formée : 400.
  assert.equal((await t.call('/job/reserve-many', { items: [{ key: 'ep.x.p0.a1', job: { ...epJob('x', 1), episode: undefined } }], max: 30 })).error, 'invalid_items')
  assert.equal((await t.call('/job/reserve-many', { items: [], max: 30 })).error, 'invalid_items')
  // Accepté : un débit par clip.
  r = await t.call('/job/reserve-many', { items: items(2, 54), max: 30, need: 108.4 })
  assert.equal(r.ok, true)
  assert.equal(r.balance, 132)
  assert.equal((await t.store.get('job:a1')).cost, 54)
  // Rejouée : les générations existantes, aucun débit.
  r = await t.call('/job/reserve-many', { items: items(2, 54), max: 30, need: 108.4 })
  assert.equal(r.existing, true)
  assert.deepEqual(r.jobs.map((j) => j.id), ['a0', 'a1'])
  assert.equal((await t.call('/balance')).balance, 132)
  // Les clips d'épisode ne prennent pas les places des générations ordinaires (et inversement).
  const plain = { id: 'n1', kind: 'image', cost: 1, status: 'IN_QUEUE', submitting: true, createdAt: Date.now() }
  assert.equal((await t.call('/job/reserve', { key: null, max: 1, job: plain })).ok, true)
  assert.equal((await t.call('/job/reserve', { key: null, max: 1, job: { ...plain, id: 'n2' } })).status, 429)
  assert.equal((await t.call('/job/reserve-many', { items: items(1, 1, 'b'), max: 3 })).ok, true)
  assert.equal((await t.call('/job/reserve-many', { items: items(1, 1, 'c'), max: 3 })).status, 429) // 2 + 1 + 1 > 3
})

test('/job/reserve-many : deux réservations simultanées ne débitent jamais plus que le solde', async () => {
  const t = account()
  const one = (tag) => ({ items: [0, 1].map((i) => ({ key: `ep.${tag}.p${i}.a1`, job: epJob(`${tag}${i}`, 60) })), max: 30, need: 120 })
  const [a, b] = await Promise.all([t.call('/job/reserve-many', one('x')), t.call('/job/reserve-many', one('y'))])
  assert.deepEqual([a.status, b.status].sort(), [200, 200]) // 240 = 2 × 120
  const c = await t.call('/job/reserve-many', one('z'))
  assert.equal(c.status, 402)
  assert.equal((await t.call('/balance')).balance, 0)
})

test('createJob strict : une clé de demande interne non conforme est une erreur, jamais une demande sans dédoublonnage', async () => {
  const urls = ['http://api/files/outputs/demo/a/0.mp4', 'http://api/files/outputs/demo/b/0.mp4']
  const ctx = { env: { FAL_KEY: 'test' }, uid: 'demo', origin: 'http://api', admin: false, acct: async () => assert.fail('aucune réservation'), read: async () => null, waitUntil: () => {} }
  await assert.rejects(createJob(ctx, { kind: 'tool', modelId: 'video-project-editor', inputs: { videos: urls }, requestId: 'clé invalide !' }, { trusted: urls, strict: true }), /non conforme/)
  await assert.rejects(createJob(ctx, { kind: 'tool', modelId: 'video-project-editor', inputs: { videos: urls } }, { trusted: urls, strict: true }), /non conforme/)
})

/* Routes -------------------------------------------------------------------------------------------------------------------- */

const SEASON = [{ id: 'ep1', title: 'Le secret', summary: 'Awa découvre le secret de son fiancé.' }, { id: 'ep2', title: 'La fuite', summary: 'Awa quitte la mairie.' }]
const SCRIPT = '(Mairie, matin.) Awa : Je ne peux pas.\nKoffi : Pourquoi ?\n\n(Dehors.) Awa : Tu sais pourquoi.\nKoffi : Attends !'

/**
 * L'API en local (compte `demo`) : vrai Account (mémoire), vraie D1 (SQLite), faux R2 et faux fal (file : envoi, état, résultat ;
 * appel direct pour le script). `fal.reqs` : les demandes reçues (état réglable), `fal.runs` : les appels directs.
 */
function setup(vars = {}, { files = true, alarm = false, writer = false, long = true } = {}) {
  const db = testD1()
  const { storage, store } = memoryStorage()
  // `alarm` : le Durable Object a l'environnement complet (fal, R2, D1), pour que son réveil (`account.alarm()`) suive les générations.
  // `writer` : la clé fal et D1 seulement, pour « Écrire le script avec l'IA », que le Durable Object fait lui-même (voir writes.js ;
  // sans alarme dans ce stockage, l'appel est fait dans la demande et la route répond comme avant).
  const doEnv = { ENV: 'dev' }
  const account = new Account({ storage }, doEnv)
  const acc = { fetch: gated(account) }
  const objects = new Map()
  const bucket = {
    failPut: null,
    put: async (k, body) => { if (bucket.failPut?.(k)) throw new Error('R2 indisponible'); objects.set(k, await new Response(body).arrayBuffer()) },
    get: async (k) => (objects.has(k) ? { body: new Response(objects.get(k)).body, httpMetadata: { contentType: 'video/mp4' } } : null),
    head: async (k) => (objects.has(k) ? { key: k, size: objects.get(k).byteLength } : null),
    delete: async (k) => { objects.delete(k) },
  }
  // `long` : des vidéos d'avant, en plusieurs clips (durée donnée à la création, 60 s pour une série…) : le serveur n'en lance plus, il
  // termine celles qui le sont déjà. Sans lui, la règle d'aujourd'hui : un seul clip.
  const asked = {}
  const lengthOf = (kind, format) => { if (format) asked[kind] = format.seconds ?? format.minutes * 60; return format }
  const env = {
    ...(long ? { CLIP_SECONDS_OF: (kind) => asked[kind] } : {}),
    FAL_KEY: 'test', ENV: 'dev', ALLOWED_ORIGINS: 'http://localhost:5174', DB: db, WEBHOOK_SECRET: 'whsec', ...(files ? { FILES: bucket } : {}), ...vars,
    ACCOUNT: { idFromName: (n) => n, get: () => ({ fetch: (url, init) => acc.fetch(new Request(url, init)) }) },
  }
  if (alarm) Object.assign(doEnv, env)
  else if (writer) Object.assign(doEnv, { FAL_KEY: env.FAL_KEY, DB: db })
  const fal = { n: 0, reqs: new Map(), runs: [], script: () => ({ output: JSON.stringify({ refus: '', parties: ['Awa : Je ne peux pas.', 'Koffi : Attends !'] }) }), submitFails: () => false }
  const real = globalThis.fetch
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url)
    if (u.startsWith('https://fal.run/')) { fal.runs.push(JSON.parse(init.body)); return Response.json(await fal.script()) }
    if (u.startsWith('https://fal.media/')) return new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'video/mp4', 'content-length': '3' } })
    const m = u.match(/^https:\/\/queue\.fal\.run\/x\/requests\/(r\d+)(\/status|\/cancel)?/)
    if (m) {
      const r = fal.reqs.get(m[1])
      if (m[2] === '/cancel') { r.status = 'CANCELED'; return Response.json({ status: 'CANCELLATION_REQUESTED' }) }
      if (m[2] === '/status') return Response.json({ status: r.status === 'FAILED' ? 'COMPLETED' : r.status === 'CANCELED' ? 'IN_QUEUE' : r.status })
      if (r.status === 'FAILED') return Response.json({ detail: r.detail ?? 'refusé' }, { status: 422 })
      return Response.json({ video: { url: `https://fal.media/${m[1]}.mp4`, content_type: 'video/mp4' } })
    }
    if (u.startsWith('https://queue.fal.run/') && init.method === 'POST') {
      const endpoint = u.slice('https://queue.fal.run/'.length).split('?')[0]
      if (fal.submitFails(endpoint, JSON.parse(init.body))) return Response.json({ detail: 'panne' }, { status: 500 })
      const rid = `r${++fal.n}`
      fal.reqs.set(rid, { endpoint, input: JSON.parse(init.body), status: 'IN_QUEUE', webhook: new URL(u).searchParams.get('fal_webhook') })
      const base = `https://queue.fal.run/x/requests/${rid}`
      return Response.json({ request_id: rid, status_url: `${base}/status`, response_url: base, cancel_url: `${base}/cancel` })
    }
    throw new Error(`appel inattendu : ${u}`)
  }
  const req = async (path, init) => {
    const res = await app.fetch(new Request(`http://api${path}`, init), env)
    return { status: res.status, body: await res.json() }
  }
  const json = (method, body) => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const acct = async (path, body) => (await acc.fetch(new Request(`https://account${path}`, { method: 'POST', body: JSON.stringify(body ?? {}), headers: { 'x-account': 'demo' } }))).json()
  const getJob = (id) => acc.fetch(new Request(`https://account/job/get?id=${id}`, { headers: { 'x-account': 'demo' } })).then((r) => r.json())
  const drama = async (data = {}, owner = 'demo') => (await createProduction(db, owner, { kind: 'drama', title: 'Feu Ami', data: { concept: 'Un mariage qui tourne mal à Abidjan, entre secrets et trahisons.', format: lengthOf('drama', data.format ?? { episodes: 6, seconds: 60 }), cast: [{ name: 'Awa', role: 'la mariée' }], sets: [{ name: 'Mairie', desc: 'salle des mariages' }], season: SEASON, ...data } })).production.id
  const faceless = async (data = {}) => (await createProduction(db, 'demo', { kind: 'faceless', title: 'Empires d’Afrique', data: { concept: 'L’histoire des grands empires d’Afrique racontée comme un film.', narrator: { name: 'Ibrahim', voice: 'grave de conteur' }, format: lengthOf('faceless', data.format ?? { episodes: 6, minutes: 8 }), season: SEASON, ...data } })).production.id
  const conte = async (data = {}) => (await createProduction(db, 'demo', { kind: 'conte', title: 'Contes de la savane', data: { concept: 'Des contes de la savane racontés à la veillée, chacun avec sa morale.', narrator: { name: 'Vieux Moussa', voice: 'chaleureuse de conteur' }, format: lengthOf('conte', data.format ?? { episodes: 6, minutes: 5 }), season: SEASON, ...data } })).production.id
  const podcast = async (data = {}) => (await createProduction(db, 'demo', { kind: 'podcast', title: 'Le Grin', data: { concept: 'Deux amis commentent la vie à Abidjan.', format: lengthOf('podcast', data.format ?? { episodes: 6, minutes: 3 }), season: SEASON, ...data } })).production.id
  const hook = async (jobId) => {
    const k = await sealWebhook('whsec', 'demo', jobId)
    return (await app.fetch(new Request(`http://api/webhooks/fal?k=${encodeURIComponent(k)}`, { method: 'POST', body: '{}' }), env)).status
  }
  /**
   * La génération `jobId` se termine chez fal (`COMPLETED`, ou `FAILED` : résultat refusé, avec `detail` : « content_policy_violation »
   * pour un refus du contenu), puis fal appelle le webhook.
   */
  const finish = async (jobId, status = 'COMPLETED', detail) => {
    const job = await getJob(jobId)
    Object.assign(fal.reqs.get(job.requestId), { status, ...(detail ? { detail } : {}) })
    return hook(jobId)
  }
  const episodes = (id) => req(`/productions/${id}/episodes`)
  const episode = async (id, ep = 'ep1') => (await episodes(id)).body.episodes.find((e) => e.id === ep)
  const generate = (id, body, ep = 'ep1') => req(`/productions/${id}/episodes/${ep}`, json('POST', body))
  const setScript = (id, script, ep = 'ep1') => req(`/productions/${id}/episodes/${ep}/script`, json('PUT', { script }))
  const balance = async () => (await acct('/balance')).balance
  const stalePoll = () => db.raw.prepare('UPDATE episodes SET polled_at = 0').run()
  const merges = () => [...fal.reqs.values()].filter((r) => r.endpoint === 'fal-ai/ffmpeg-api/merge-videos')
  const clips = () => [...fal.reqs.values()].filter((r) => r.endpoint.startsWith('alibaba/happy-wan'))
  return { db, env, account, fal, objects, bucket, store, req, json, acct, getJob, drama, podcast, faceless, conte, hook, finish, episodes, episode, generate, setScript, balance, stalePoll, merges, clips, restore: () => { globalThis.fetch = real } }
}
const GO = { requestId: 'go-000001', model: 'happy-wan', resolution: '480p', expectedCost: 108.4 }

test('GET épisodes : modèles (Happy Wan d’abord) et leurs durées, un devis par résolution pour un seul clip, plafonds ; 404 pour un autre compte', async () => {
  const t = setup({ RUNWARE_KEY: 'test' }, { long: false })
  const q = (modelId, resolution, seconds, error) => ({ seconds, cost: episodePlan({ modelId, resolution, seconds }).cost, parts: 1, merges: 0, ok: !error, ...(error ? { error } : {}) })
  try {
    const id = await t.drama({ format: { seconds: 45 } })
    const r = await t.episodes(id)
    assert.equal(r.status, 200)
    const b = r.body
    assert.deepEqual(b.episodes, [])
    assert.deepEqual(['seconds', 'allowed', 'durationAllowed'].filter((k) => k in b), []) // la durée dépend du modèle : elle est dans chaque devis
    assert.equal(b.defaultModel, 'happy-wan')
    assert.equal(b.models[0].id, 'happy-wan')
    assert.deepEqual([b.models[0].clip, b.models[0].seconds], [{ min: 2, max: 45 }, [10, 15, 20, 30, 45]])
    assert.equal(b.models[0].available, true)
    assert.equal(b.models[0].defaultResolution, '720p') // série courte : 720p
    // 45 s choisies : chaque modèle fait la plus longue qu'il sait faire.
    assert.deepEqual(b.quotes['happy-wan'], { '480p': q('happy-wan', '480p', 45), '720p': q('happy-wan', '720p', 45) })
    assert.deepEqual(b.quotes['kling-4']['720p'], q('kling-4', '720p', 30))
    assert.deepEqual(b.quotes['flux-3-max']['720p'], q('flux-3-max', '720p', 20))
    assert.deepEqual(b.quotes['seedance-2-5']['1080p'], q('seedance-2-5', '1080p', 30, 'clip_too_expensive')) // un clip coûte plus que MAX_JOB_COST
    assert.deepEqual(b.limits, { cost: 2000, parts: 30, clip: 600, script: 6000 })
    assert.equal(b.storage, true)
    const other = await t.drama({}, 'quelquun')
    assert.equal((await t.episodes(other)).status, 404)
    // Podcast enregistré en minutes, avant : 45 s, en 480p.
    const pb = (await t.episodes(await t.podcast({ format: { episodes: 6, minutes: 10 } }))).body
    assert.deepEqual([pb.quotes['happy-wan']['480p'], pb.models[0].defaultResolution], [q('happy-wan', '480p', 45), '480p'])
    // Plafond d'un épisode abaissé : devis refusé ; Seedance passe par Runware : sans clé, indisponible (devis donné, mais refusé).
    const low = setup({ MAX_EPISODE_COST: '50' }, { long: false })
    try {
      const lb = (await low.episodes(await low.drama({ format: { seconds: 45 } }))).body
      assert.deepEqual(lb.quotes['happy-wan']['480p'], q('happy-wan', '480p', 45, 'too_expensive'))
      assert.equal(lb.models.find((m) => m.id === 'seedance-2-5').available, false)
      assert.equal(lb.quotes['seedance-2-5']['720p'].error, 'provider_unavailable')
    } finally { low.restore() }
  } finally { t.restore() }
})

test('un seul clip : lancé, débité et prêt sans aucune fusion ; refait en entier après un échec, remboursé', async () => {
  const t = setup({}, { long: false })
  try {
    const id = await t.podcast({ format: { minutes: 20 } })
    await t.setScript(id, SCRIPT)
    const { cost } = episodePlan({ modelId: 'happy-wan', resolution: '480p', seconds: 45 })
    const start = await t.balance()
    const go = { ...GO, expectedCost: cost }
    const no = await t.generate(id, { ...go, expectedCost: 324 }) // devis d'un site d'avant : le nouveau prix, rien de débité
    assert.deepEqual([no.status, no.body.error, no.body.cost, await t.balance()], [409, 'price_changed', cost, start])
    const r = await t.generate(id, { ...go, requestId: 'un-clip-01' })
    assert.equal(r.status, 202, JSON.stringify(r.body))
    assert.deepEqual([r.body.cost, r.body.episode.run.seconds, r.body.episode.parts.length, r.body.episode.merges.length], [cost, 45, 1, 0])
    assert.equal(await t.balance(), Math.round((start - cost) * 10) / 10)
    assert.deepEqual([t.clips().length, String(t.clips()[0].input.duration)], [1, '45'])
    assert.match(t.clips()[0].input.prompt, /45 secondes/)
    assert.doesNotMatch(t.clips()[0].input.prompt, /partie 1/)
    // Échec : tout est rendu ; relancer paie le clip une seule fois.
    await t.finish(r.body.episode.parts[0].jobId, 'FAILED')
    const failed = await t.episode(id)
    assert.deepEqual([failed.status, failed.resume.cost, await t.balance()], ['failed', cost, start])
    const again = await t.generate(id, { ...go, requestId: 'un-clip-02', expectedCost: failed.resume.cost })
    assert.equal(again.status, 202, JSON.stringify(again.body))
    await t.finish(again.body.episode.parts[0].jobId)
    const e = await t.episode(id)
    assert.deepEqual([e.status, e.video.url.length > 0, e.stale, t.merges().length], ['ready', true, false, 0])
    assert.equal(await t.balance(), Math.round((start - cost) * 10) / 10)
  } finally { t.restore() }
})

test('un modèle plus court que la durée choisie : lancé à sa plus longue durée, jamais refusé', async () => {
  const t = setup({}, { long: false })
  try {
    const id = await t.drama({ format: { seconds: 45 } })
    await t.setScript(id, SCRIPT)
    await t.acct('/credit', { paymentId: 'pay-court', amount: 700 })
    const { cost } = episodePlan({ modelId: 'kling-4', resolution: '720p', seconds: 30 })
    const r = await t.generate(id, { ...GO, model: 'kling-4', resolution: '720p', expectedCost: cost })
    assert.equal(r.status, 202, JSON.stringify(r.body))
    assert.deepEqual([r.body.episode.run.seconds, r.body.episode.parts.length], [30, 1])
    assert.equal((await t.req(`/productions/${id}`)).body.production.data.format.seconds, 45) // le choix reste
  } finally { t.restore() }
})

test('PUT script : enregistré, relu par GET ; trop long, épisode inconnu, corps invalide refusés', async () => {
  const t = setup()
  try {
    const id = await t.drama()
    const r = await t.setScript(id, `${SCRIPT}\r\n`)
    assert.equal(r.status, 200)
    assert.equal(r.body.episode.script, `${SCRIPT}\n`)
    assert.equal(r.body.episode.status, 'idle')
    assert.equal((await t.episode(id)).script, `${SCRIPT}\n`)
    assert.deepEqual((await t.setScript(id, 'x'.repeat(6001))).body, { error: 'script_too_long', max: 6000 })
    assert.equal((await t.setScript(id, 'é'.repeat(6000))).status, 200) // compté en caractères, pas en octets
    assert.equal((await t.setScript(id, 'a', 'ep9')).status, 404)
    assert.equal((await t.req(`/productions/${id}/episodes/ep1/script`, t.json('PUT', { script: 3 }))).status, 400)
    assert.equal((await t.setScript('inconnue', 'a')).status, 404)
  } finally { t.restore() }
})

test('POST script (IA) : gratuit, enregistré d’un seul tenant, refus 422, modération, quota', async () => {
  const t = setup({ MAX_SCRIPT_PER_DAY: '2' }, { writer: true })
  try {
    const id = await t.drama()
    const start = await t.balance()
    let r = await t.req(`/productions/${id}/episodes/ep1/script`, t.json('POST', {}))
    assert.equal(r.status, 200)
    assert.equal(r.body.script, 'Awa : Je ne peux pas.\n\nKoffi : Attends !')
    assert.equal(r.body.episode.script, r.body.script)
    assert.equal(r.body.remaining, 1)
    assert.equal(await t.balance(), start)
    assert.equal(t.fal.runs.length, 1)
    assert.match(t.fal.runs[0].prompt, /Épisode 1 : « Le secret »/)
    assert.match(t.fal.runs[0].prompt, /Durée : 45 secondes, .* en 1 partie /)
    // Refus du modèle : 422 refused { reason }, rien d'enregistré.
    t.fal.script = () => ({ output: JSON.stringify({ refus: 'Personne réelle.', parties: [] }) })
    r = await t.req(`/productions/${id}/episodes/ep2/script`, t.json('POST', {}))
    assert.deepEqual(r.body, { reason: 'Personne réelle.', error: 'refused' })
    assert.equal(r.status, 422)
    assert.equal(await t.episode(id, 'ep2'), undefined)
    // Sortie bloquée : 422 moderation.
    t.fal.script = () => ({ output: JSON.stringify({ parties: ['nsfw'] }) })
    assert.deepEqual((await t.req(`/productions/${id}/episodes/ep2/script`, t.json('POST', {}))).body, { error: 'moderation' })
    // Réponse illisible : 502 provider.
    t.fal.script = () => ({ output: 'pas de JSON' })
    assert.equal((await t.req(`/productions/${id}/episodes/ep2/script`, t.json('POST', {}))).status, 502)
    // Entrée bloquée : refusée avant le quota et avant fal.
    const runs = t.fal.runs.length
    const bad = await t.drama({ season: [{ id: 'ep1', title: 'nsfw', summary: '' }] })
    assert.equal((await t.req(`/productions/${bad}/episodes/ep1/script`, t.json('POST', {}))).status, 422)
    assert.equal(t.fal.runs.length, runs)
    // Quota du jour : 2 écritures réussies au plus.
    t.fal.script = () => ({ output: JSON.stringify({ parties: ['A', 'B'] }) })
    assert.equal((await t.req(`/productions/${id}/episodes/ep2/script`, t.json('POST', {}))).status, 200)
    assert.equal((await t.req(`/productions/${id}/episodes/ep2/script`, t.json('POST', {}))).body.error, 'daily_limit')
    assert.equal((await t.req(`/productions/${id}/episodes/ep9/script`, t.json('POST', {}))).status, 404)
  } finally { t.restore() }
})

test('POST épisode : contrôles avant tout débit (clé, script vide, modèle, résolution, durée, plafonds, prix, stockage)', async () => {
  const t = setup()
  try {
    const id = await t.drama()
    const no = async (body, status, error, extra = {}) => {
      const r = await t.generate(id, { ...GO, ...body })
      assert.equal(r.status, status, JSON.stringify(r.body))
      assert.equal(r.body.error, error)
      for (const [k, v] of Object.entries(extra)) assert.deepEqual(r.body[k], v)
      return r
    }
    await no({ requestId: 'court' }, 400, 'invalid_request_id')
    await no({}, 400, 'empty_script')
    await t.setScript(id, '   \n ')
    await no({}, 400, 'empty_script')
    await t.setScript(id, 'Bonjour')
    await no({}, 400, 'script_too_short', { parts: 2 })
    await t.setScript(id, SCRIPT)
    await no({ model: 'nano-banana-pro' }, 400, 'unknown_model')
    await no({ model: 'seedance-2-5' }, 503, 'provider_unavailable')
    await no({ resolution: '1080p' }, 400, 'unsupported_resolution', { resolutions: ['480p', '720p'] })
    await no({ expectedCost: 100 }, 409, 'price_changed', { cost: 108.4 })
    await no({ expectedCost: undefined }, 409, 'price_changed')
    assert.equal(await t.balance(), 240)
    assert.equal(t.fal.reqs.size, 0)
    assert.equal((await t.generate('inconnue', GO)).status, 404)
    assert.equal((await t.generate(id, GO, 'ep9')).status, 404)
  } finally { t.restore() }
  for (const [vars, opts, error, status] of [[{ MAX_EPISODE_COST: '100' }, {}, 'too_expensive', 400], [{ MAX_EPISODE_PARTS: '1' }, {}, 'too_many_parts', 400], [{}, { files: false }, 'storage_unavailable', 503], [{ MAX_JOB_COST: '50' }, {}, 'clip_too_expensive', 400]]) {
    const u = setup(vars, opts)
    try {
      const id = await u.drama()
      await u.setScript(id, SCRIPT)
      const r = await u.generate(id, GO)
      assert.equal(r.status, status, `${error} ${JSON.stringify(r.body)}`)
      assert.equal(r.body.error, error)
      assert.equal(await u.balance(), 240)
      assert.equal(u.fal.reqs.size, 0)
    } finally { u.restore() }
  }
  const p = setup()
  try {
    const blocked = await p.drama({ season: [{ id: 'ep1', title: 'nsfw', summary: '' }] })
    await p.setScript(blocked, SCRIPT)
    assert.equal((await p.generate(blocked, GO)).status, 422)
  } finally { p.restore() }
})

test('POST épisode : solde insuffisant → 402 { missing }, rien de débité, épisode intact, même clé rejouable après recharge', async () => {
  const t = setup()
  try {
    const id = await t.drama()
    await t.setScript(id, SCRIPT)
    const r = await t.generate(id, { ...GO, resolution: '720p', expectedCost: 216.2, requestId: 'go-cher-01' })
    assert.equal(r.status, 202, JSON.stringify(r.body)) // 216,2 ≤ 240
    const id2 = await t.drama()
    await t.setScript(id2, SCRIPT)
    const before = await t.balance()
    const no = await t.generate(id2, { ...GO, requestId: 'go-second-1' })
    assert.equal(no.status, 402)
    assert.equal(no.body.error, 'insufficient')
    assert.equal(no.body.missing, Math.round((108.4 - before) * 10) / 10)
    assert.equal(await t.balance(), before)
    assert.equal(t.clips().length, 2)
    const ep = await t.episode(id2)
    assert.equal(ep.status, 'idle')
    assert.equal(ep.run, null)
    assert.equal(t.db.raw.prepare('SELECT COUNT(*) AS n FROM episode_parts WHERE production_id = ?').get(id2).n, 0)
    await t.acct('/credit', { paymentId: 'pay-1', amount: 200 })
    const ok = await t.generate(id2, { ...GO, requestId: 'go-second-1' })
    assert.equal(ok.status, 202)
    assert.equal(t.clips().length, 4)
  } finally { t.restore() }
})

test('génération complète : clips réservés ensemble et envoyés, webhook → fusion → vidéo dans R2 ; même demande rejouée sans débit', async () => {
  const t = setup()
  try {
    const id = await t.drama()
    await t.setScript(id, SCRIPT)
    const r = await t.generate(id, GO)
    assert.equal(r.status, 202, JSON.stringify(r.body))
    assert.equal(r.body.cost, 108.4)
    assert.equal(r.body.balance, 131.6) // les deux clips et la fusion (0,4), réservés ensemble ; la fusion prend sa réservation à son lancement
    assert.equal(r.body.mode, 'fresh')
    const ep = r.body.episode
    assert.equal(ep.status, 'busy')
    assert.deepEqual(ep.run, { id: ep.run.id, model: 'happy-wan', resolution: '480p', ratio: '9:16', seconds: 60, sequences: 2 })
    assert.deepEqual(ep.parts.map((p) => [p.index, p.status, p.secs]), [[0, 'queued', 30], [1, 'queued', 30]])
    assert.deepEqual(ep.merges.map((m) => m.status), ['waiting'])
    // Âge des envois en cours seulement : le site en tire le pourcentage affiché.
    assert.ok(ep.parts.every((p) => p.age >= 0 && p.age < 60_000))
    assert.equal('age' in ep.merges[0], false)
    // Ce qui part chez fal : texte vers vidéo, durée, résolution, format, son ; contexte commun + partie du script.
    // Envoyés ensemble (dans un ordre quelconque) : rangés par partie.
    const sent = t.clips().sort((a, b) => /partie 1 sur/.test(b.input.prompt) - /partie 1 sur/.test(a.input.prompt))
    assert.equal(sent.length, 2)
    assert.equal(sent[0].endpoint, 'alibaba/happy-wan/text-to-video')
    assert.ok(sent[0].webhook)
    assert.match(sent[0].input.prompt, /« Feu Ami », épisode 1 « Le secret » — partie 1 sur 2/)
    assert.match(sent[0].input.prompt, /Awa : Je ne peux pas\./)
    assert.ok(!sent[0].input.prompt.includes('Tu sais pourquoi'))
    assert.match(sent[1].input.prompt, /Suite directe/)
    assert.match(sent[1].input.prompt, /Tu sais pourquoi/)
    // Clés de demande : ep.<exécution>.p<i>.a1 ; générations marquées `episode`.
    const j0 = await t.getJob(ep.parts[0].jobId)
    assert.deepEqual(j0.episode, { production: id, ep: 'ep1', run: ep.run.id, slot: 'p0' })
    assert.equal(j0.cost, 54)
    // Même demande rejouée : la même exécution, rien de plus.
    const again = await t.generate(id, GO)
    assert.equal(again.status, 202)
    assert.equal(again.body.replay, true)
    assert.equal(again.body.episode.run.id, ep.run.id)
    assert.equal(t.clips().length, 2)
    assert.equal(await t.balance(), 131.6)
    // Autre demande pendant l'exécution : 409 running ; suppression de la production : 409.
    assert.equal((await t.generate(id, { ...GO, requestId: 'go-autre-01' })).body.error, 'running')
    assert.equal((await t.req(`/productions/${id}`, { method: 'DELETE' })).status, 409)
    // Premier clip terminé : rien à fusionner encore.
    assert.equal(await t.finish(ep.parts[0].jobId), 200)
    assert.equal(t.merges().length, 0)
    // Second : la fusion part (entrées : les deux clips copiés dans R2, dans l'ordre).
    await t.finish(ep.parts[1].jobId)
    assert.equal(t.merges().length, 1)
    const m = t.merges()[0]
    assert.deepEqual(m.input.video_urls, [0, 1].map((i) => `http://api/files/outputs/demo/${ep.parts[i].jobId}/0.mp4`))
    assert.equal(await t.balance(), 131.6) // la fusion a pris sa réservation : aucun nouveau débit
    let now = await t.episode(id)
    assert.equal(now.status, 'assembling')
    assert.equal(now.merges[0].status, 'queued')
    const mj = await t.getJob(now.merges[0].jobId)
    assert.equal(mj.requestId.length > 0, true)
    assert.equal(mj.prompt, 'Feu Ami · Épisode 1') // nom dans Créations
    assert.equal(mj.episode.slot, 'm0')
    // Fusion terminée : vidéo copiée dans R2, épisode prêt.
    await t.finish(now.merges[0].jobId)
    now = await t.episode(id)
    assert.equal(now.status, 'ready')
    assert.equal(now.video.url, `http://api/files/outputs/demo/${now.video.jobId}/0.mp4`)
    assert.ok(t.objects.has(now.video.key))
    assert.equal(now.cost, 108.4)
    assert.equal(now.stale, false)
    // Prête : relancer demande `fresh` ; la production se supprime, avec ses épisodes.
    assert.equal((await t.generate(id, { ...GO, requestId: 'go-encore-1' })).body.error, 'already_ready')
    assert.equal((await t.req(`/productions/${id}`, { method: 'DELETE' })).status, 200)
    assert.equal(t.db.raw.prepare('SELECT COUNT(*) AS n FROM episodes').get().n, 0)
    assert.equal(t.db.raw.prepare('SELECT COUNT(*) AS n FROM episode_parts').get().n, 0)
  } finally { t.restore() }
})

test('épisode d’un seul clip (30 s) : pas de fusion, prêt dès le clip copié ; description changée depuis → stale, titre changé → à jour', async () => {
  const t = setup()
  try {
    const id = await t.drama({ format: { episodes: 6, seconds: 30 } })
    await t.setScript(id, SCRIPT)
    const r = await t.generate(id, { ...GO, expectedCost: 54 })
    assert.equal(r.status, 202, JSON.stringify(r.body))
    assert.deepEqual(r.body.episode.merges, [])
    await t.finish(r.body.episode.parts[0].jobId)
    const ep = await t.episode(id)
    assert.equal(ep.status, 'ready')
    assert.equal(ep.video.jobId, r.body.episode.parts[0].jobId)
    assert.equal(t.merges().length, 0)
    t.db.raw.prepare("UPDATE productions SET data = json_set(data, '$.season[0].title', 'Autre titre')").run()
    assert.equal((await t.episode(id)).stale, false)
    t.db.raw.prepare("UPDATE productions SET data = json_set(data, '$.season[0].summary', 'Autre idée')").run()
    assert.equal((await t.episode(id)).stale, true)
  } finally { t.restore() }
})

test('échec partiel : clip échoué remboursé, l’autre reste payé ; la reprise ne paie que le clip manquant et la fusion', async () => {
  const t = setup()
  try {
    const id = await t.drama()
    await t.setScript(id, SCRIPT)
    const ep = (await t.generate(id, GO)).body.episode
    await t.finish(ep.parts[0].jobId)
    await t.finish(ep.parts[1].jobId, 'FAILED')
    let now = await t.episode(id)
    assert.equal(now.status, 'failed')
    assert.equal(now.failure, 'part_failed')
    assert.equal(now.failedPart, 1)
    assert.deepEqual(now.parts.map((p) => [p.status, p.failure]), [['done', null], ['failed', 'provider']])
    assert.equal(now.paid, 54)
    assert.equal(now.refunded, 54)
    assert.deepEqual(now.resume, { cost: 54.4, parts: 1, merges: 1 })
    assert.equal(await t.balance(), 186)
    assert.equal(t.merges().length, 0)
    // Le clip réussi est dans Créations (D1 : copie de la génération).
    // Reprise avec d'autres réglages : refusée ; avec les mêmes : 54,4 attendus.
    assert.equal((await t.generate(id, { ...GO, requestId: 'go-reprise-0', resolution: '720p', expectedCost: 216.2 })).body.error, 'run_mismatch')
    assert.deepEqual((await t.generate(id, { ...GO, requestId: 'go-reprise-1' })).body, { error: 'price_changed', cost: 54.4, mode: 'resume' })
    const r = await t.generate(id, { ...GO, requestId: 'go-reprise-1', expectedCost: 54.4 })
    assert.equal(r.status, 202, JSON.stringify(r.body))
    assert.equal(r.body.mode, 'resume')
    assert.equal(r.body.episode.run.id, ep.run.id)
    assert.equal(t.clips().length, 3) // un seul nouveau clip
    assert.equal(await t.balance(), 131.6) // le clip et la fusion, réservés ensemble
    const p1 = r.body.episode.parts[1]
    assert.notEqual(p1.jobId, ep.parts[1].jobId)
    assert.equal(r.body.episode.parts[0].jobId, ep.parts[0].jobId)
    assert.match((await t.getJob(p1.jobId)).requestId ?? '', /./)
    await t.finish(p1.jobId)
    assert.equal(t.merges().length, 1)
    now = await t.episode(id)
    await t.finish(now.merges[0].jobId)
    now = await t.episode(id)
    assert.equal(now.status, 'ready')
    assert.equal(now.cost, 108.4) // 54 + 54 + 0,4 : le clip remboursé ne compte pas
    assert.equal(await t.balance(), 131.6)
    // Nouvelle exécution (fresh) d'un épisode prêt : tout est repayé.
    const fresh = await t.generate(id, { ...GO, requestId: 'go-fresh-01', fresh: true })
    assert.equal(fresh.status, 202)
    assert.notEqual(fresh.body.episode.run.id, ep.run.id)
    assert.equal(await t.balance(), 23.2)
  } finally { t.restore() }
})

test('série : reprise après un script modifié → stale si un clip gardé vient de l’ancien texte, à jour si seule la partie refaite a changé', async () => {
  for (const [first, stale] of [[true, true], [false, false]]) {
    const t = setup()
    try {
      const id = await t.drama()
      await t.setScript(id, SCRIPT)
      const ep = (await t.generate(id, GO)).body.episode
      await t.finish(ep.parts[0].jobId)
      await t.finish(ep.parts[1].jobId, 'FAILED')
      const [one, two] = SCRIPT.split('\n\n')
      await t.setScript(id, first ? `${one} Vraiment.\n\n${two}` : `${one}\n\n${two} Vraiment.`)
      const r = await t.generate(id, { ...GO, requestId: 'go-reprise-1', expectedCost: 54.4 })
      assert.deepEqual([r.status, r.body.mode], [202, 'resume'], JSON.stringify(r.body))
      await t.finish(r.body.episode.parts[1].jobId)
      await t.finish((await t.episode(id)).merges[0].jobId)
      const now = await t.episode(id)
      assert.deepEqual([now.status, now.stale], ['ready', stale])
    } finally { t.restore() }
  }
})

test('série : images des personnages et décors envoyées à chaque clip, chacune à son nom ; refusées sans élément connu, en double, ou en son', async () => {
  const t = setup()
  try {
    const id = await t.drama({ cast: [{ id: 'awa', name: 'Awa', image: 'a-1' }], sets: [{ id: 'cour', name: 'La cour', image: 'a-2' }] })
    await t.setScript(id, SCRIPT)
    const file = (ref, kind = 'image') => ({ kind, url: `https://v3.fal.media/files/${ref.replace(':', '-')}.jpg`, ref })
    const bad = [[file('cast:autre')], [file('sets:awa')], [file('cast:awa'), file('cast:awa')], [file('cast:awa', 'audio')], [{ kind: 'image', url: 'https://v3.fal.media/files/x.jpg' }]]
    for (const files of bad) assert.deepEqual((await t.generate(id, { ...GO, files })).body, { error: 'invalid_references' }, JSON.stringify(files))
    const files = [file('cast:awa'), file('sets:cour')]
    assert.equal((await t.generate(id, { ...GO, model: 'wan-3', files })).body.error, 'references_unsupported')
    const r = await t.generate(id, { ...GO, files })
    assert.equal(r.status, 202, JSON.stringify(r.body)) // même prix qu'à vide
    assert.equal(t.clips().length, 2)
    for (const x of t.clips()) {
      assert.deepEqual(x.input.reference_image_urls, files.map((f) => f.url))
      assert.match(x.input.prompt, /Personnages : Awa \(Image 1\)\.\nDécors : La cour \(Image 2\)\./)
    }
  } finally { t.restore() }
})

test('podcast : images des animateurs envoyées au clip, chacune à son nom ; même prix ; refusées sans animateur connu, en double, ou en son', async () => {
  const t = setup()
  try {
    const id = await t.podcast({ hosts: [{ id: 'host-1', name: 'Awa', image: 'a-1' }, { id: 'host-2', name: 'Koffi', image: 'a-2' }], format: { episodes: 6, seconds: 45 } })
    await t.setScript(id, 'Awa : Bonjour Koffi.\nKoffi : Bonjour.')
    const cost = episodePlan({ modelId: 'happy-wan', resolution: '480p', seconds: 45 }).cost
    const go = { requestId: 'animateurs-0001', model: 'happy-wan', resolution: '480p', expectedCost: cost }
    const file = (ref, kind = 'image') => ({ kind, url: `https://v3.fal.media/files/${ref.replace(':', '-')}.jpg`, ref })
    const bad = [[file('hosts:autre')], [file('cast:host-1')], [file('hosts:host-1'), file('hosts:host-1')], [file('hosts:host-1', 'audio')]]
    for (const files of bad) assert.deepEqual((await t.generate(id, { ...go, files })).body, { error: 'invalid_references' }, JSON.stringify(files))
    const files = [file('hosts:host-1'), file('hosts:host-2')]
    const r = await t.generate(id, { ...go, files })
    assert.deepEqual([r.status, r.body.cost], [202, cost], JSON.stringify(r.body))
    assert.equal(t.clips().length, 1)
    assert.deepEqual(t.clips()[0].input.reference_image_urls, files.map((f) => f.url))
    assert.match(t.clips()[0].input.prompt, /Deux animateurs face à la caméra : Awa \(Image 1\) et Koffi \(Image 2\)\./)
  } finally { t.restore() }
})

test('série muette : clips sans son ; une reprise garde le son des clips déjà faits ; un modèle toujours sonore l’ignore', async () => {
  const t = setup()
  try {
    const id = await t.drama({ format: { episodes: 6, seconds: 60, sound: false } })
    await t.setScript(id, SCRIPT)
    const ep = (await t.generate(id, GO)).body.episode
    assert.deepEqual(t.clips().map((x) => x.input.audio), [false, false])
    assert.ok(t.clips().every((x) => /sans aucun son/.test(x.input.prompt)))
    await t.finish(ep.parts[0].jobId)
    await t.finish(ep.parts[1].jobId, 'FAILED')
    // Le son est remis pour la suite de la série : la partie refaite reste muette, comme l'autre.
    const now = await getProduction(t.db, 'demo', id)
    await updateProduction(t.db, 'demo', id, { rev: now.rev, data: { ...now.data, format: { ...now.data.format, sound: true } } })
    const r = await t.generate(id, { ...GO, requestId: 'go-reprise-1', expectedCost: 54.4 })
    assert.deepEqual([r.status, r.body.mode], [202, 'resume'], JSON.stringify(r.body))
    const last = t.clips().at(-1).input
    assert.equal(t.clips().length, 3)
    assert.equal(last.audio, false)
    assert.match(last.prompt, /sans aucun son/)
    // Aucun clip gardé : la relance suit le réglage du moment.
    await t.acct('/credit', { paymentId: 'pay-son', amount: 5000 })
    const solo = await t.drama({ format: { episodes: 6, seconds: 45 } })
    await t.setScript(solo, SCRIPT)
    const one = (await t.generate(solo, { ...GO, requestId: 'go-solo-001', expectedCost: 80.9 })).body.episode
    await t.finish(one.parts[0].jobId, 'FAILED')
    const row = await getProduction(t.db, 'demo', solo)
    await updateProduction(t.db, 'demo', solo, { rev: row.rev, data: { ...row.data, format: { ...row.data.format, sound: false } } })
    assert.equal((await t.generate(solo, { ...GO, requestId: 'go-solo-002', expectedCost: 80.9 })).body.mode, 'resume')
    assert.equal(t.clips().at(-1).input.audio, false)
    const kling = await t.drama({ format: { episodes: 6, seconds: 60, sound: false } })
    await t.setScript(kling, SCRIPT)
    const plan = episodePlan({ modelId: 'kling-4', resolution: findEpisodeModel('kling-4').caps.resolutions?.[0], seconds: 60 })
    const before = t.fal.reqs.size
    const k = await t.generate(kling, { requestId: 'go-kling-01', model: 'kling-4', resolution: findEpisodeModel('kling-4').caps.resolutions?.[0], expectedCost: plan.cost })
    assert.equal(k.status, 202, JSON.stringify(k.body))
    assert.ok([...t.fal.reqs.values()].slice(before).every((x) => /dialogues en français/.test(x.input.prompt)))
  } finally { t.restore() }
})

test('demandes supposées : vidéo de série déjà à régénérer → aucune ; podcast réglé sur 10 min → la durée que montre le panneau', async () => {
  const t = setup()
  try {
    const id = await t.drama({ format: { episodes: 6, seconds: 30 } })
    await t.setScript(id, SCRIPT)
    const r = await t.generate(id, { ...GO, expectedCost: 54 })
    await t.finish(r.body.episode.parts[0].jobId)
    t.db.raw.prepare("UPDATE productions SET data = json_set(data, '$.season[0].summary', 'Autre idée') WHERE id = ?").run(id)
    const view = (await t.episodes(id)).body
    assert.equal(view.episodes[0].stale, true)
    assert.equal(readBrief(view.briefs.ep1, view.episodes[0].script).brief, '?')
    // Script écrit pour deux clips, jamais lancé, et assez court pour tenir dans la limite d'un seul : aucune demande non plus.
    const old = await t.drama({ format: { episodes: 6, seconds: 45 } })
    await t.setScript(old, '[Partie 1]\nAwa : Bonjour.\n\n[Partie 2]\nKoffi : Enfin te voilà.')
    const two = (await t.episodes(old)).body
    assert.equal(readBrief(two.briefs.ep1, two.episodes[0].script).brief, '?')
    const pod = await t.podcast({ format: { episodes: 6, minutes: 10 } })
    await t.setScript(pod, SCRIPT)
    const p = await getProduction(t.db, 'demo', pod)
    const seen = (await t.episodes(pod)).body
    const at = { ...p.data, format: { ...p.data.format, minutes: 5 } }
    assert.equal(readBrief(seen.briefs.ep1, seen.episodes[0].script).brief, scriptBrief({ kind: 'podcast', data: at, ep: at.season[0], modelId: seen.defaultModel }))
  } finally { t.restore() }
})

test('envoi refusé par fal pour un clip : remboursé tout de suite, épisode en échec dès la réponse', async () => {
  const t = setup()
  try {
    const id = await t.drama()
    await t.setScript(id, SCRIPT)
    t.fal.submitFails = (endpoint, input) => /partie 2 sur 2/.test(input.prompt ?? '')
    const r = await t.generate(id, GO)
    assert.equal(r.status, 202)
    assert.equal(r.body.episode.status, 'failed')
    assert.equal(r.body.episode.failedPart, 1)
    assert.equal(r.body.balance, 186)
    assert.deepEqual(r.body.episode.resume, { cost: 54.4, parts: 1, merges: 1 })
  } finally { t.restore() }
})

test('annulation d’un clip (CANCELED) : traitée comme un échec, remboursée', async () => {
  const t = setup()
  try {
    const id = await t.drama()
    await t.setScript(id, SCRIPT)
    const ep = (await t.generate(id, GO)).body.episode
    const c = await t.req(`/jobs/${ep.parts[0].jobId}/cancel`, { method: 'POST' })
    assert.equal(c.body.status, 'CANCELED')
    const now = await t.episode(id)
    assert.equal(now.status, 'failed')
    assert.equal(now.failure, 'part_failed')
    assert.equal(now.failedPart, 0)
    assert.equal(now.parts[0].failure, 'canceled')
    assert.equal(await t.balance(), 186)
  } finally { t.restore() }
})

test('clip absent de R2 avant la fusion : échec « missing », la reprise refait ce clip et la fusion', async () => {
  const t = setup()
  try {
    const id = await t.drama()
    await t.setScript(id, SCRIPT)
    const ep = (await t.generate(id, GO)).body.episode
    await t.finish(ep.parts[0].jobId)
    t.objects.delete(`outputs/demo/${ep.parts[0].jobId}/0.mp4`)
    await t.finish(ep.parts[1].jobId)
    const now = await t.episode(id)
    assert.equal(t.merges().length, 0)
    assert.equal(now.status, 'failed')
    assert.equal(now.failure, 'missing')
    assert.equal(now.failedPart, 0)
    assert.deepEqual(now.parts.map((p) => p.status), ['missing', 'done'])
    assert.deepEqual(now.resume, { cost: 54.4, parts: 1, merges: 1 })
    const r = await t.generate(id, { ...GO, requestId: 'go-reprise-r2', expectedCost: 54.4 })
    assert.equal(r.status, 202)
    assert.equal(t.clips().length, 3)
  } finally { t.restore() }
})

test('vidéo finale non copiée dans R2 : pas « prête » ; la lecture recopie (au plus une fois par minute) puis la rend prête', async () => {
  const t = setup()
  try {
    const id = await t.drama()
    await t.setScript(id, SCRIPT)
    const ep = (await t.generate(id, GO)).body.episode
    await t.finish(ep.parts[0].jobId)
    await t.finish(ep.parts[1].jobId)
    const mergeJob = (await t.episode(id)).merges[0].jobId
    t.bucket.failPut = (k) => k.includes(mergeJob)
    await t.finish(mergeJob)
    assert.equal((await t.getJob(mergeJob)).outputs[0].stored, false)
    assert.equal((await t.episode(id)).status, 'assembling')
    t.bucket.failPut = null
    assert.equal((await t.episode(id)).status, 'assembling') // suivi fait il y a moins d'une minute
    t.stalePoll()
    const now = await t.episode(id)
    assert.equal(now.status, 'ready')
    assert.ok(t.objects.has(now.video.key))
    assert.equal((await t.getJob(mergeJob)).outputs[0].stored, true)
  } finally { t.restore() }
})

test('concurrence : deux lancements simultanés → un seul débit ; lectures simultanées → une seule fusion', async () => {
  const t = setup()
  try {
    const id = await t.drama()
    await t.setScript(id, SCRIPT)
    const [a, b] = await Promise.all([t.generate(id, GO), t.generate(id, { ...GO, requestId: 'go-double-2' })])
    assert.deepEqual([a.status, b.status].sort(), [202, 409])
    assert.equal(t.clips().length, 2)
    assert.equal(await t.balance(), 131.6)
    // Même clé, simultanément : une seule exécution.
    const id2 = await t.drama()
    await t.setScript(id2, SCRIPT)
    const [c, d] = await Promise.all([t.generate(id2, { ...GO, requestId: 'go-meme-001' }), t.generate(id2, { ...GO, requestId: 'go-meme-001' })])
    assert.deepEqual([c.status, d.status], [202, 202])
    assert.equal(c.body.episode.run.id, d.body.episode.run.id)
    assert.equal(t.clips().length, 4)
    assert.equal(await t.balance(), 23.2)
    // Clips terminés sans webhook (suivi de l'interface) : trois lectures simultanées ne lancent qu'une fusion.
    const ep = (a.status === 202 ? a : b).body.episode
    for (const p of ep.parts) {
      t.fal.reqs.get((await t.getJob(p.jobId)).requestId).status = 'COMPLETED'
      assert.equal((await t.req(`/jobs/${p.jobId}`)).body.status, 'COMPLETED')
    }
    assert.equal(t.merges().length, 0)
    await Promise.all([t.episodes(id), t.episodes(id), t.episodes(id)])
    assert.equal(t.merges().length, 1)
    assert.equal(await t.balance(), 23.2) // réservée au lancement : la fusion ne débite rien de plus
    assert.equal(t.db.raw.prepare("SELECT COUNT(*) AS n FROM episode_parts WHERE slot = 'm0'").get().n, 1)
  } finally { t.restore() }
})

test('lecture : relit les générations chez fal au plus une fois par minute (webhook perdu)', async () => {
  const t = setup()
  try {
    const id = await t.drama()
    await t.setScript(id, SCRIPT)
    const ep = (await t.generate(id, GO)).body.episode
    for (const p of ep.parts) t.fal.reqs.get((await t.getJob(p.jobId)).requestId).status = 'COMPLETED'
    assert.equal((await t.episode(id)).status, 'busy') // lancée il y a moins d'une minute : rien relu
    t.stalePoll()
    const now = await t.episode(id) // relu : clips terminés et copiés, fusion lancée
    assert.equal(now.status, 'assembling')
    assert.equal(t.merges().length, 1)
  } finally { t.restore() }
})

test('épisode de 5 minutes en 480p : 7 clips, fusions enchaînées (6 puis la précédente + 1)', async () => {
  const t = setup()
  try {
    await t.acct('/credit', { paymentId: 'pay-big', amount: 400 })
    const id = await t.podcast({ format: { episodes: 6, minutes: 5 } })
    const text = Array.from({ length: 14 }, (_, i) => `Awa : réplique ${i + 1}.`).join('\n\n')
    await t.setScript(id, text)
    const r = await t.generate(id, { ...GO, expectedCost: 540.1 })
    assert.equal(r.status, 202, JSON.stringify(r.body))
    const ep = r.body.episode
    assert.equal(ep.parts.length, 7)
    assert.equal(ep.merges.length, 2)
    for (const p of ep.parts) await t.finish(p.jobId)
    assert.equal(t.merges().length, 1)
    assert.equal(t.merges()[0].input.video_urls.length, 6)
    let now = await t.episode(id)
    await t.finish(now.merges[0].jobId)
    assert.equal(t.merges().length, 2)
    assert.deepEqual(t.merges()[1].input.video_urls, [`http://api/files/outputs/demo/${now.merges[0].jobId}/0.mp4`, `http://api/files/outputs/demo/${ep.parts[6].jobId}/0.mp4`])
    now = await t.episode(id)
    await t.finish(now.merges[1].jobId)
    now = await t.episode(id)
    assert.equal(now.status, 'ready')
    assert.equal(now.cost, 540.1)
  } finally { t.restore() }
})

test('fusion échouée : épisode en échec, remboursée ; la reprise ne paie que la fusion (nouvelle tentative)', async () => {
  const t = setup()
  try {
    const id = await t.drama()
    await t.setScript(id, SCRIPT)
    const ep = (await t.generate(id, GO)).body.episode
    await t.finish(ep.parts[0].jobId)
    await t.finish(ep.parts[1].jobId)
    const first = (await t.episode(id)).merges[0].jobId
    await t.finish(first, 'FAILED')
    let now = await t.episode(id)
    assert.equal(now.status, 'failed')
    assert.equal(now.failure, 'merge_failed')
    assert.deepEqual(now.resume, { cost: 0.4, parts: 0, merges: 1 })
    assert.equal(await t.balance(), 132) // fusion remboursée
    // Une lecture ne relance rien : l'échec vaut pour cette demande.
    await t.episodes(id)
    assert.equal(t.merges().length, 1)
    const r = await t.generate(id, { ...GO, requestId: 'go-fusion-02', expectedCost: 0.4 })
    assert.equal(r.status, 202, JSON.stringify(r.body))
    assert.equal(t.clips().length, 2)
    assert.equal(t.merges().length, 2)
    now = r.body.episode
    assert.notEqual(now.merges[0].jobId, first)
    await t.finish(now.merges[0].jobId)
    now = await t.episode(id)
    assert.equal(now.status, 'ready')
    assert.equal(now.cost, 108.4)
    assert.equal(t.db.raw.prepare("SELECT MAX(attempt) AS a FROM episode_parts WHERE slot = 'm0'").get().a, 2)
  } finally { t.restore() }
})

test('reprise : solde insuffisant pour la fusion seule → 402, l’épisode reste en échec', async () => {
  const t = setup()
  try {
    const id = await t.drama()
    await t.setScript(id, SCRIPT)
    const ep = (await t.generate(id, { ...GO, resolution: '720p', expectedCost: 216.2 })).body.episode
    await t.finish(ep.parts[0].jobId)
    await t.finish(ep.parts[1].jobId)
    await t.finish((await t.episode(id)).merges[0].jobId, 'FAILED')
    await t.acct('/debit', { jobId: 'vide-le-solde', amount: await t.balance() })
    const r = await t.generate(id, { ...GO, requestId: 'go-fusion-03', resolution: '720p', expectedCost: 0.4 })
    assert.equal(r.status, 402)
    assert.equal(r.body.missing, 0.4)
    const now = await t.episode(id)
    assert.equal(now.status, 'failed')
    assert.equal(now.requestId, 'go-000001')
  } finally { t.restore() }
})

test('webhook : jeton invalide refusé ; génération ordinaire inchangée (pas d’épisode)', async () => {
  const t = setup()
  try {
    assert.equal((await t.req('/webhooks/fal?k=faux', { method: 'POST', body: '{}' })).status, 401)
  } finally { t.restore() }
})

test('tentatives écrites mais jamais réservées (Worker arrêté) : perdues sans débit après le délai, la reprise les refait', async () => {
  const t = setup()
  try {
    const id = await t.drama()
    await t.setScript(id, SCRIPT)
    const old = Date.now() - 10 * 60_000
    t.db.raw.prepare(`UPDATE episodes SET run_id = 'run-perdu', request_id = 'go-perdu-01', status = 'busy', model = 'happy-wan', resolution = '480p', ratio = '9:16',
      seconds = 60, polled_at = ?1, updated_at = ?1 WHERE production_id = ?2`).run(old, id)
    for (const i of [0, 1]) {
      t.db.raw.prepare(`INSERT INTO episode_parts (production_id, ep_id, run_id, slot, attempt, user_id, job_id, request_id, secs, cost, created_at)
        VALUES (?1, 'ep1', 'run-perdu', ?2, 1, 'demo', ?3, 'go-perdu-01', 30, 54, ?4)`).run(id, `p${i}`, `job-perdu-${i}`, old)
    }
    const now = await t.episode(id)
    assert.equal(now.status, 'failed')
    assert.equal(now.failure, 'lost')
    assert.deepEqual(now.parts.map((p) => p.status), ['lost', 'lost'])
    assert.deepEqual(now.resume, { cost: 108.4, parts: 2, merges: 1 })
    assert.equal(await t.balance(), 240)
    const r = await t.generate(id, { ...GO, requestId: 'go-perdu-02' })
    assert.equal(r.status, 202, JSON.stringify(r.body))
    assert.equal(r.body.mode, 'resume')
    assert.equal(t.clips().length, 2)
    assert.equal(await t.balance(), 131.6)
  } finally { t.restore() }
})

test('reprise : un webhook d’un ancien clip ou une lecture entre la prise et l’écriture des tentatives ne met pas l’épisode en échec', async () => {
  for (const between of ['lecture', 'webhook']) {
    const t = setup()
    try {
      const id = await t.drama()
      await t.setScript(id, SCRIPT)
      const ep = (await t.generate(id, GO)).body.episode
      await t.finish(ep.parts[0].jobId)
      await t.finish(ep.parts[1].jobId, 'FAILED')
      assert.equal((await t.episode(id)).status, 'failed')
      // La reprise a pris l'épisode (busy, nouvelle demande) mais n'a pas encore écrit la tentative a2 du clip 2 : une lecture (autre
      // onglet, suivi) ou le webhook en retard du clip échoué passe à ce moment-là.
      const prepare = t.db.prepare.bind(t.db)
      let armed = true
      t.db.prepare = (sql) => {
        const stmt = prepare(sql)
        if (!armed || !/^INSERT OR IGNORE INTO episode_parts/.test(sql)) return stmt
        return { bind: (...args) => {
          const b = stmt.bind(...args)
          return { ...b, run: async () => {
            if (armed) {
              armed = false
              t.db.prepare = prepare
              if (between === 'lecture') { t.stalePoll(); assert.equal((await t.episode(id)).status, 'busy') } else assert.equal(await t.hook(ep.parts[1].jobId), 200)
            }
            return b.run()
          } }
        } }
      }
      const r = await t.generate(id, { ...GO, requestId: `go-reprise-${between}`, expectedCost: 54.4 })
      assert.equal(armed, false, 'le passage intercalé a eu lieu')
      assert.equal(r.status, 202, JSON.stringify(r.body))
      assert.equal(r.body.episode.status, 'busy', between)
      assert.equal(await t.balance(), 131.6) // le clip refait et la fusion sont débités une fois
      // Le clip refait se termine : la fusion part, puis la vidéo est prête ; rien n'est payé deux fois.
      await t.finish(r.body.episode.parts[1].jobId)
      assert.equal(t.merges().length, 1)
      await t.finish((await t.episode(id)).merges[0].jobId)
      const now = await t.episode(id)
      assert.equal(now.status, 'ready', between)
      assert.equal(now.cost, 108.4)
      assert.equal(await t.balance(), 131.6)
    } finally { t.restore() }
  }
})

test('vidéo finale jamais copiée dans R2 : « store_failed » après le délai, supprimable ; la relance ne paie que la dernière fusion', async () => {
  const t = setup()
  try {
    const id = await t.drama()
    await t.setScript(id, SCRIPT)
    const ep = (await t.generate(id, GO)).body.episode
    await t.finish(ep.parts[0].jobId)
    await t.finish(ep.parts[1].jobId)
    const mergeJob = (await t.episode(id)).merges[0].jobId
    t.bucket.failPut = (k) => k.includes(mergeJob)
    await t.finish(mergeJob)
    t.stalePoll()
    assert.equal((await t.episode(id)).status, 'assembling') // copie retentée, encore en échec : on attend
    // Un jour plus tard, toujours pas copiée : l'épisode échoue au lieu de rester bloqué.
    const job = t.store.get(`job:${mergeJob}`)
    t.store.set(`job:${mergeJob}`, { ...job, finishedAt: Date.now() - 25 * 3_600_000 })
    t.stalePoll()
    let now = await t.episode(id)
    assert.equal(now.status, 'failed')
    assert.equal(now.failure, 'store_failed')
    assert.equal(now.failedPart, null)
    assert.deepEqual(now.merges.map((m) => m.status), ['missing'])
    assert.deepEqual(now.resume, { cost: 0.4, parts: 0, merges: 1 })
    // Plus d'exécution en cours : une nouvelle demande n'est plus refusée « running » (et la production se supprimerait).
    assert.equal((await t.generate(id, { ...GO, requestId: 'go-store-01', expectedCost: 108.4 })).body.error, 'price_changed')
    const balance = await t.balance()
    t.bucket.failPut = null
    const r = await t.generate(id, { ...GO, requestId: 'go-store-02', expectedCost: 0.4 })
    assert.equal(r.status, 202, JSON.stringify(r.body))
    assert.equal(r.body.mode, 'resume')
    assert.equal(r.body.episode.status, 'assembling')
    assert.equal(t.clips().length, 2) // aucun clip refait
    assert.equal(t.merges().length, 2)
    assert.equal(await t.balance(), round1(balance - 0.4))
    await t.finish(r.body.episode.merges[0].jobId)
    now = await t.episode(id)
    assert.equal(now.status, 'ready')
    assert.ok(t.objects.has(now.video.key))
    assert.notEqual(now.video.jobId, mergeJob)
    assert.equal((await t.req(`/productions/${id}`, { method: 'DELETE' })).status, 200)
  } finally { t.restore() }
})

test('vidéo finale jamais copiée, puis échec : la production en échec se supprime (plus de 409)', async () => {
  const t = setup()
  try {
    const id = await t.drama({ format: { episodes: 6, seconds: 30 } })
    await t.setScript(id, SCRIPT)
    const ep = (await t.generate(id, { ...GO, expectedCost: 54 })).body.episode
    const clip = ep.parts[0].jobId
    t.bucket.failPut = () => true
    await t.finish(clip)
    assert.equal((await t.req(`/productions/${id}`, { method: 'DELETE' })).status, 409)
    t.store.set(`job:${clip}`, { ...t.store.get(`job:${clip}`), finishedAt: Date.now() - 25 * 3_600_000 })
    t.stalePoll()
    const now = await t.episode(id)
    assert.equal(now.failure, 'store_failed')
    assert.equal(now.failedPart, 0)
    assert.deepEqual(now.resume, { cost: 54, parts: 1, merges: 0 }) // un seul clip : c'est lui qu'il faut refaire
    assert.equal((await t.req(`/productions/${id}`, { method: 'DELETE' })).status, 200)
  } finally { t.restore() }
})
const round1 = (n) => Math.round(n * 10) / 10

/* Corrections de la relecture ----------------------------------------------------------------------------------------------- */

test('/job/reserve-many avec fusions (`holds`) : débitées avec les clips, tout ou rien ; prises par /job/reserve sans second débit ; rendues une seule fois', async () => {
  const t = account()
  const hold = (slot, req = 'go-000001') => ({ key: `ephold.run1.${slot}.${req}`, amount: 0.4, run: 'run1', request: req })
  const clips = [0, 1].map((i) => ({ key: `ep.run1.p${i}.a1`, job: epJob(`c${i}`, 100) }))
  // Les clips passent (200 ≤ 240) mais pas les clips et les fusions ensemble : rien n'est débité.
  assert.equal((await t.call('/debit', { jobId: 'presque-tout', amount: 39.6 })).ok, true) // solde : 200,4
  let r = await t.call('/job/reserve-many', { items: clips, holds: [hold('m0'), hold('m1')], max: 30 })
  assert.equal(r.status, 402)
  assert.equal(r.missing, 0.4)
  assert.equal((await t.call('/balance')).balance, 200.4)
  assert.equal(await t.store.get('job:c0'), undefined)
  assert.equal(await t.store.get('epholds'), undefined)
  // Réservation mal formée (clé sans préfixe, montant nul, clé en double) : 400.
  for (const bad of [[{ ...hold('m0'), key: 'job-ordinaire' }], [{ ...hold('m0'), amount: 0 }], [hold('m0'), hold('m0')]]) {
    assert.equal((await t.call('/job/reserve-many', { items: clips, holds: bad, max: 30 })).error, 'invalid_items')
  }
  // Une seule fusion : 200 + 0,4 débités ensemble.
  r = await t.call('/job/reserve-many', { items: clips, holds: [hold('m0')], max: 30 })
  assert.equal(r.ok, true)
  assert.equal(r.balance, 0)
  // Rejouée : rien de plus.
  assert.equal((await t.call('/job/reserve-many', { items: clips, holds: [hold('m0')], max: 30 })).existing, true)
  // La fusion lancée prend sa réservation : aucun débit (le solde est nul), la réservation passe à la génération.
  const merge = { ...epJob('f0', 0.4), kind: 'tool' }
  r = await t.call('/job/reserve', { key: 'ep.run1.m0.a1', max: 30, job: merge, hold: hold('m0').key })
  assert.equal(r.ok, true)
  assert.equal(r.held, true)
  assert.equal(r.balance, 0)
  const w = await t.store.get('wallet')
  assert.equal(w.ops[`refund:${hold('m0').key}`].amount, 0.4)
  assert.equal(w.ops['debit:f0'].amount, 0.4)
  assert.deepEqual(await t.store.get('epholds'), {})
  // Une seconde génération ne reprend pas la même réservation, et ne part jamais sur un débit ordinaire : 409, rien d'écrit.
  r = await t.call('/job/reserve', { key: 'ep.run1.m0.a2', max: 30, job: { ...merge, id: 'f1' }, hold: hold('m0').key })
  assert.equal(r.status, 409)
  assert.equal(r.error, 'hold_unusable')
  assert.equal(await t.store.get('job:f1'), undefined)
  assert.equal(await t.store.get('idem:ep.run1.m0.a2'), undefined)
  // Rendre les réservations d'une demande : celles jamais prises seulement, une seule fois.
  await t.call('/credit', { paymentId: 'pay-x', amount: 1 })
  assert.equal((await t.call('/job/reserve-many', { items: [], holds: [hold('m1', 'go-000002'), hold('m2', 'go-000002')], max: 30 })).balance, 0.2)
  r = await t.call('/job/hold-release', { run: 'run1', request: 'go-000002' })
  assert.equal(r.released, 0.8)
  assert.equal(r.balance, 1)
  assert.equal((await t.call('/job/hold-release', { run: 'run1', request: 'go-000002' })).released, 0)
  assert.equal((await t.call('/job/hold-release', { run: 'run1', request: 'go-000001' })).released, 0) // déjà prise par f0
  assert.equal((await t.call('/balance')).balance, 1)
})

test('réveil du compte (modèle sans webhook, ou webhook perdu) : l’épisode avance seul, fusion puis vidéo prête, sans lecture du site', async () => {
  const t = setup({ WEBHOOK_SECRET: undefined }, { alarm: true })
  try {
    const id = await t.drama()
    await t.setScript(id, SCRIPT)
    const ep = (await t.generate(id, GO)).body.episode
    assert.ok(t.clips().every((c) => !c.webhook)) // aucun webhook : seuls le réveil du compte et la lecture suivent les clips
    for (const p of ep.parts) t.fal.reqs.get((await t.getJob(p.jobId)).requestId).status = 'COMPLETED'
    const row = () => ({ ...t.db.raw.prepare('SELECT status, video_job_id FROM episodes WHERE production_id = ?').get(id) })
    await t.account.alarm()
    assert.equal(t.merges().length, 1) // les deux clips terminés au même réveil : une seule fusion
    assert.equal(row().status, 'assembling')
    const mergeJob = t.db.raw.prepare("SELECT job_id FROM episode_parts WHERE slot = 'm0'").get().job_id
    t.fal.reqs.get((await t.getJob(mergeJob)).requestId).status = 'COMPLETED'
    await t.account.alarm()
    assert.deepEqual(row(), { status: 'ready', video_job_id: mergeJob })
    assert.equal(await t.balance(), 131.6) // la fusion a pris sa réservation
    await t.account.alarm() // rejoué : rien de plus
    assert.equal(t.merges().length, 1)
    assert.equal((await t.episode(id)).status, 'ready')
  } finally { t.restore() }
})

test('réveil du compte : un clip qui dépasse son délai met l’épisode en échec et rend la fusion réservée', async () => {
  const t = setup({ WEBHOOK_SECRET: undefined }, { alarm: true })
  try {
    const id = await t.drama()
    await t.setScript(id, SCRIPT)
    const ep = (await t.generate(id, GO)).body.episode
    await t.finish(ep.parts[0].jobId) // terminé et suivi (lecture ou webhook)
    const j = t.store.get(`job:${ep.parts[1].jobId}`)
    t.store.set(`job:${j.id}`, { ...j, createdAt: Date.now() - 48 * 3_600_000 }) // jamais terminé chez fal
    await t.account.alarm()
    const row = { ...t.db.raw.prepare('SELECT status, failure, failed_part FROM episodes WHERE production_id = ?').get(id) }
    assert.deepEqual(row, { status: 'failed', failure: 'part_failed', failed_part: 1 })
    assert.equal(await t.balance(), 186) // clip remboursé, fusion rendue ; le clip réussi reste payé
  } finally { t.restore() }
})

test('fusions réservées au lancement, tout ou rien avec les clips ; prises sans second débit ; rendues quand l’épisode échoue avant', async () => {
  const t = setup()
  try {
    const id = await t.drama()
    await t.setScript(id, SCRIPT)
    // De quoi payer les clips (108) mais pas la fusion (0,4) : rien n'est débité ni envoyé.
    await t.acct('/debit', { jobId: 'presque-tout', amount: 131.8 })
    let r = await t.generate(id, GO)
    assert.equal(r.status, 402, JSON.stringify(r.body))
    assert.equal(r.body.missing, 0.2)
    assert.equal(await t.balance(), 108.2)
    assert.equal(t.clips().length, 0)
    assert.equal((await t.episode(id)).status, 'idle')
    await t.acct('/credit', { paymentId: 'pay-02', amount: 0.2 })
    r = await t.generate(id, GO)
    assert.equal(r.status, 202, JSON.stringify(r.body))
    assert.equal(r.body.balance, 0) // clips et fusion débités ensemble
    await t.finish(r.body.episode.parts[0].jobId)
    await t.finish(r.body.episode.parts[1].jobId)
    assert.equal(t.merges().length, 1) // partie avec un solde nul : la réservation est prise
    assert.equal((await t.episode(id)).status, 'assembling')
    assert.equal(await t.balance(), 0)
    // Épisode en échec avant la fusion : le clip échoué et la fusion jamais lancée sont rendus.
    await t.acct('/credit', { paymentId: 'pay-03', amount: 108.4 })
    const id2 = await t.drama()
    await t.setScript(id2, SCRIPT)
    const ep = (await t.generate(id2, { ...GO, requestId: 'go-autre-02' })).body.episode
    assert.equal(await t.balance(), 0)
    await t.finish(ep.parts[0].jobId)
    await t.finish(ep.parts[1].jobId, 'FAILED')
    assert.equal(await t.balance(), 54.4)
    const w = t.store.get('wallet')
    assert.equal(w.ops[`refund:ephold.${ep.run.id}.m0.go-autre-02`].amount, 0.4)
    // Une lecture ou une relance ne rend rien deux fois.
    await t.episodes(id2)
    assert.equal(await t.balance(), 54.4)
  } finally { t.restore() }
})

test('reprise : une fusion encore en cours n’est pas comptée (ni payée) une seconde fois', async () => {
  const t = setup()
  try {
    await t.acct('/credit', { paymentId: 'pay-big', amount: 400 })
    const id = await t.podcast({ format: { episodes: 6, minutes: 5 } })
    await t.setScript(id, Array.from({ length: 14 }, (_, i) => `Awa : réplique ${i + 1}.`).join('\n\n'))
    const ep = (await t.generate(id, { ...GO, expectedCost: 540.1 })).body.episode
    for (const p of ep.parts.slice(0, 6)) await t.finish(p.jobId)
    assert.equal(t.merges().length, 1) // m0 (6 clips) lancée, en file
    await t.finish(ep.parts[6].jobId, 'FAILED')
    let now = await t.episode(id)
    assert.equal(now.status, 'failed')
    assert.deepEqual(now.merges.map((m) => m.status), ['queued', 'waiting'])
    const clip6 = (await t.getJob(ep.parts[6].jobId)).cost
    // m1 à refaire ; m0, encore en file, se terminera sans doute telle quelle : réservée aussi (plafond), rendue si elle n'est pas relancée.
    assert.deepEqual(now.resume, { cost: round1(clip6 + 0.8), parts: 1, merges: 1, inflight: 1 })
    const before = await t.balance()
    const r = await t.generate(id, { ...GO, requestId: 'go-reprise-m0', expectedCost: now.resume.cost })
    assert.equal(r.status, 202, JSON.stringify(r.body))
    assert.equal(await t.balance(), round1(before - clip6 - 0.8))
    // m0 (ancienne demande) se termine, puis le clip refait : m1 part avec sa réservation, l'épisode est prêt.
    await t.finish(now.merges[0].jobId)
    await t.finish(r.body.episode.parts[6].jobId)
    assert.equal(t.merges().length, 2)
    now = await t.episode(id)
    await t.finish(now.merges[1].jobId)
    now = await t.episode(id)
    assert.equal(now.status, 'ready')
    assert.equal(now.cost, 540.1)
    assert.equal(await t.balance(), round1(before - clip6 - 0.4))
  } finally { t.restore() }
})

test('clip refusé pour son contenu : reprise refusée sans débit tant que sa partie du script n’a pas changé', async () => {
  const t = setup()
  try {
    const id = await t.drama()
    await t.setScript(id, SCRIPT)
    const ep = (await t.generate(id, GO)).body.episode
    await t.finish(ep.parts[0].jobId)
    await t.finish(ep.parts[1].jobId, 'FAILED', 'content_policy_violation')
    let now = await t.episode(id)
    assert.equal(now.failure, 'part_failed')
    assert.equal(now.parts[1].failure, 'moderation')
    assert.deepEqual(now.resume, { cost: 54.4, parts: 1, merges: 1, refused: [1] })
    const before = await t.balance()
    const no = await t.generate(id, { ...GO, requestId: 'go-refus-001', expectedCost: 54.4 })
    assert.equal(no.status, 422)
    assert.deepEqual(no.body, { error: 'part_refused', part: 1, parts: [1], count: 2 })
    // Seule la partie 1 modifiée : la partie 2 est toujours celle qui a été refusée.
    const [one, two] = SCRIPT.split('\n\n')
    await t.setScript(id, `${one} Vraiment.\n\n${two}`)
    assert.equal((await t.generate(id, { ...GO, requestId: 'go-refus-002', expectedCost: 54.4 })).body.error, 'part_refused')
    assert.equal(await t.balance(), before)
    assert.equal(t.clips().length, 2)
    // Partie 2 modifiée : la reprise part (seul ce clip et la fusion).
    await t.setScript(id, `${one}\n\n(Dehors.) Awa : Je pars.\nKoffi : Attends !`)
    now = await t.episode(id)
    assert.equal(now.resume.refused, undefined)
    const r = await t.generate(id, { ...GO, requestId: 'go-refus-003', expectedCost: 54.4 })
    assert.equal(r.status, 202, JSON.stringify(r.body))
    assert.equal(t.clips().length, 3)
    assert.match(t.clips()[2].input.prompt, /Je pars\./)
  } finally { t.restore() }
})

test('suppression de la production pendant un lancement : jamais une exécution payée sans production', async () => {
  const t = setup()
  try {
    // La suppression a lu « rien en cours », puis un lancement prend l'épisode et réserve ses clips : la suppression échoue (409).
    const id = await t.drama()
    await t.setScript(id, SCRIPT)
    const prepare = t.db.prepare.bind(t.db)
    let launched = null
    t.db.prepare = (sql) => {
      const stmt = prepare(sql)
      if (!/^SELECT 1 AS x FROM episodes/.test(sql)) return stmt
      return { bind: (...args) => {
        const b = stmt.bind(...args)
        return { ...b, first: async () => { const seen = await b.first(); t.db.prepare = prepare; launched = await t.generate(id, GO); return seen } }
      } }
    }
    const del = await t.req(`/productions/${id}`, { method: 'DELETE' })
    assert.equal(launched?.status, 202, 'le lancement s’est intercalé')
    assert.equal(del.status, 409)
    assert.equal(del.body.error, 'running')
    assert.equal((await t.req(`/productions/${id}`)).status, 200)
    assert.equal((await t.episode(id)).status, 'busy')
    assert.equal(t.db.raw.prepare('SELECT COUNT(*) AS n FROM episode_parts WHERE production_id = ?').get(id).n, 2)
    // La suppression passe avant la prise de l'épisode : le lancement ne trouve plus la production, rien n'est débité ni envoyé.
    const id2 = await t.drama()
    await t.setScript(id2, SCRIPT)
    const before = await t.balance()
    let deleted = null
    t.db.prepare = (sql) => {
      const stmt = prepare(sql)
      if (!/^UPDATE episodes SET run_id/.test(sql)) return stmt
      return { bind: (...args) => {
        const b = stmt.bind(...args)
        return { ...b, first: async () => { t.db.prepare = prepare; deleted = await t.req(`/productions/${id2}`, { method: 'DELETE' }); return b.first() } }
      } }
    }
    const r = await t.generate(id2, { ...GO, requestId: 'go-supprime-1' })
    assert.equal(deleted?.status, 200)
    assert.equal(r.status, 404)
    assert.equal(await t.balance(), before)
    assert.equal(t.clips().length, 2)
    assert.equal(t.db.raw.prepare('SELECT COUNT(*) AS n FROM episodes WHERE production_id = ?').get(id2).n, 0)
  } finally { t.restore() }
})

test('suppression d’une production en échec : les fusions encore réservées sont rendues', async () => {
  const t = setup()
  try {
    const id = await t.drama()
    await t.setScript(id, SCRIPT)
    const ep = (await t.generate(id, GO)).body.episode
    await t.finish(ep.parts[0].jobId)
    await t.finish(ep.parts[1].jobId, 'FAILED')
    // Réservation restée (rendue à l'arrêt d'habitude ; ici l'appel avait échoué) : la suppression la rend.
    const before = await t.balance()
    await t.acct('/job/reserve-many', { holds: [{ key: `ephold.${ep.run.id}.m0.restee`, amount: 0.4, run: ep.run.id, request: 'go-000001' }], max: 30 })
    assert.equal(await t.balance(), round1(before - 0.4))
    assert.equal((await t.req(`/productions/${id}`, { method: 'DELETE' })).status, 200)
    assert.equal(await t.balance(), before)
  } finally { t.restore() }
})

test('relance complète d’un épisode prêt : l’ancienne vidéo quitte l’épisode (elle reste dans Créations) ; refusée faute de solde, elle revient', async () => {
  const t = setup()
  try {
    const id = await t.drama({ format: { episodes: 6, seconds: 30 } })
    await t.setScript(id, SCRIPT)
    const first = (await t.generate(id, { ...GO, expectedCost: 54 })).body.episode
    await t.finish(first.parts[0].jobId)
    const old = (await t.episode(id)).video
    assert.equal((await t.episode(id)).cost, 54)
    // Solde trop bas : 402, l'épisode reste prêt avec sa vidéo.
    await t.acct('/debit', { jobId: 'vide-le-solde', amount: await t.balance() })
    assert.equal((await t.generate(id, { ...GO, requestId: 'go-fresh-001', expectedCost: 54, fresh: true })).status, 402)
    let now = await t.episode(id)
    assert.equal(now.status, 'ready')
    assert.deepEqual(now.video, old)
    assert.equal(now.cost, 54)
    // Relance acceptée : plus de vidéo ni de coût tant que la nouvelle n'est pas prête.
    await t.acct('/credit', { paymentId: 'pay-fresh', amount: 100 })
    const r = await t.generate(id, { ...GO, requestId: 'go-fresh-002', expectedCost: 54, fresh: true })
    assert.equal(r.status, 202, JSON.stringify(r.body))
    assert.equal(r.body.episode.video, null)
    assert.equal(r.body.episode.cost, 0)
    now = await t.episode(id)
    assert.equal(now.status, 'busy')
    assert.equal(now.video, null)
    // L'ancienne vidéo est toujours là (Créations, R2).
    assert.equal((await t.getJob(old.jobId)).status, 'COMPLETED')
    assert.ok(t.objects.has(old.key))
    await t.finish(r.body.episode.parts[0].jobId)
    now = await t.episode(id)
    assert.equal(now.status, 'ready')
    assert.notEqual(now.video.jobId, old.jobId)
  } finally { t.restore() }
})

/* Corrections de la seconde relecture ---------------------------------------------------------------------------------------- */

/** Script d'un podcast de 5 minutes en 480p : 7 clips, fusion m0 (clips 0 à 5) puis m1 (m0 + clip 6). */
const LONG = Array.from({ length: 14 }, (_, i) => `Awa : réplique ${i + 1}.`).join('\n\n')
const rowOf = (t, id) => ({ ...t.db.raw.prepare('SELECT status, failure FROM episodes WHERE production_id = ?').get(id) })
const heldOf = (t) => Object.keys(t.store.get('epholds') ?? {})

test('fusion refusée à l’envoi (502) : l’épisode échoue tout de suite, sans lecture, et rend les fusions encore réservées', async () => {
  const t = setup()
  try {
    await t.acct('/credit', { paymentId: 'pay-big', amount: 400 })
    const id = await t.podcast({ format: { episodes: 6, minutes: 5 } })
    await t.setScript(id, LONG)
    const ep = (await t.generate(id, { ...GO, expectedCost: 540.1 })).body.episode
    assert.equal(await t.balance(), 99.9) // 7 clips + 2 fusions réservées
    // Le clip 6 d'abord : c'est le dernier des clips 0 à 5 qui lance m0, et rien ne vient après (ni webhook, ni lecture).
    await t.finish(ep.parts[6].jobId)
    for (const p of ep.parts.slice(0, 5)) await t.finish(p.jobId)
    t.fal.submitFails = (endpoint) => endpoint === 'fal-ai/ffmpeg-api/merge-videos'
    await t.finish(ep.parts[5].jobId)
    assert.deepEqual(rowOf(t, id), { status: 'failed', failure: 'merge_failed' })
    // m0 : réservation prise puis génération remboursée ; m1 : réservation jamais prise, rendue à l'arrêt.
    assert.deepEqual(heldOf(t), [])
    assert.equal(await t.balance(), 100.7)
    assert.equal(t.merges().length, 0)
    const now = await t.episode(id)
    assert.equal(now.merges[0].status, 'failed')
    assert.deepEqual(now.resume, { cost: 0.8, parts: 0, merges: 2 })
  } finally { t.restore() }
})

test('dernière fusion refusée à l’envoi (502) ou pour son contenu (422) : épisode en échec sans attendre une lecture', async () => {
  for (const how of ['502', '422']) {
    const t = setup()
    try {
      const id = await t.drama()
      await t.setScript(id, SCRIPT)
      const ep = (await t.generate(id, GO)).body.episode
      await t.finish(ep.parts[0].jobId)
      const mock = globalThis.fetch
      globalThis.fetch = async (url, init = {}) => {
        if (init.method === 'POST' && String(url).startsWith('https://queue.fal.run/fal-ai/ffmpeg-api/merge-videos')) {
          return how === '422' ? Response.json({ detail: [{ type: 'content_policy_violation', msg: 'refusé' }] }, { status: 422 }) : Response.json({ detail: 'panne' }, { status: 502 })
        }
        return mock(url, init)
      }
      await t.finish(ep.parts[1].jobId)
      assert.deepEqual(rowOf(t, id), { status: 'failed', failure: 'merge_failed' }, how)
      assert.deepEqual(heldOf(t), [])
      assert.equal(await t.balance(), 132, how) // clips payés, fusion remboursée
      const m0 = t.db.raw.prepare("SELECT job_id FROM episode_parts WHERE slot = 'm0'").get().job_id
      assert.equal((await t.getJob(m0)).failure, how === '422' ? 'moderation' : 'provider')
    } finally { t.restore() }
  }
})

/**
 * Reprise qui ne refait que la fusion d'un épisode de deux clips (fusion échouée), avec un passage (`between` : lecture ou webhook
 * d'un ancien clip) intercalé entre la prise de l'épisode et la réservation groupée. `tight` : solde juste de quoi payer la fusion.
 */
async function mergeOnlyResume(t, { tight = false, between = 'lecture' } = {}) {
  const id = await t.drama()
  await t.setScript(id, SCRIPT)
  const ep = (await t.generate(id, GO)).body.episode
  await t.finish(ep.parts[0].jobId)
  await t.finish(ep.parts[1].jobId)
  await t.finish((await t.episode(id)).merges[0].jobId, 'FAILED')
  assert.equal((await t.episode(id)).status, 'failed')
  if (tight) await t.acct('/debit', { jobId: 'vide', amount: round1((await t.balance()) - 0.4) })
  const before = await t.balance()
  const orig = t.env.ACCOUNT
  let seen = null
  const calls = [] // appels au Durable Object du passage intercalé
  const spy = { idFromName: orig.idFromName, get: (n) => { const s = orig.get(n); return { fetch: (url, init) => { calls.push(new URL(String(url)).pathname); return s.fetch(url, init) } } } }
  t.env.ACCOUNT = { idFromName: orig.idFromName, get: (n) => { const s = orig.get(n); return { fetch: async (url, init) => {
    if (!seen && String(url).endsWith('/job/reserve-many')) {
      t.env.ACCOUNT = spy
      t.stalePoll()
      if (between === 'lecture') seen = (await t.episode(id))
      else { assert.equal(await t.hook(ep.parts[1].jobId), 200); seen = { status: rowOf(t, id).status } }
      t.env.ACCOUNT = { idFromName: orig.idFromName, get: () => s }
    }
    return s.fetch(url, init)
  } } } }
  const r = await t.generate(id, { ...GO, requestId: 'go-fusion-02', expectedCost: 0.4 })
  t.env.ACCOUNT = orig
  return { id, ep, r, seen, before, calls }
}

test('reprise qui ne refait que des fusions : un passage entre la prise et la réservation ne lance rien ; la fusion part sur sa réservation', async () => {
  for (const tight of [false, true]) {
    for (const between of ['lecture', 'webhook']) {
      const t = setup()
      try {
        const { id, r, seen, before, calls } = await mergeOnlyResume(t, { tight, between })
        const what = `${tight ? 'solde juste' : 'solde large'}, ${between}`
        assert.ok(seen, 'le passage intercalé a eu lieu')
        assert.equal(seen.status, 'busy', what) // il attend la demande qui a repris l'exécution
        assert.ok(!calls.includes('/job/reserve'), `${what} : le passage intercalé ne tente aucune réservation`)
        assert.equal(r.status, 202, `${what} : ${JSON.stringify(r.body)}`)
        assert.equal(t.merges().length, 2, what) // l'ancienne fusion échouée et la nouvelle, une seule fois
        assert.equal(await t.balance(), round1(before - 0.4), what) // le devis, jamais un second débit
        const run = r.body.episode.run.id
        const w = t.store.get('wallet')
        assert.equal(w.ops[`refund:ephold.${run}.m0.go-fusion-02`]?.amount, 0.4, what) // réservation prise par la fusion
        const now = await t.episode(id)
        assert.equal(now.requestId, 'go-fusion-02', what)
        await t.finish(now.merges[0].jobId)
        assert.equal((await t.episode(id)).status, 'ready', what)
        assert.equal(await t.balance(), round1(before - 0.4), what)
        assert.deepEqual(heldOf(t), [])
      } finally { t.restore() }
    }
  }
})

test('reprise de fusions interrompue avant sa réservation : aucune fusion sur un débit ordinaire, échec « lost » sans débit après le délai', async () => {
  const t = setup()
  try {
    const id = await t.drama()
    await t.setScript(id, SCRIPT)
    const ep = (await t.generate(id, GO)).body.episode
    await t.finish(ep.parts[0].jobId)
    await t.finish(ep.parts[1].jobId)
    await t.finish((await t.episode(id)).merges[0].jobId, 'FAILED')
    const before = await t.balance()
    // Le Worker s'arrête entre la prise de l'épisode et la réservation groupée (Durable Object injoignable à ce moment-là).
    const orig = t.env.ACCOUNT
    t.env.ACCOUNT = { idFromName: orig.idFromName, get: (n) => { const s = orig.get(n); return { fetch: async (url, init) => {
      if (String(url).endsWith('/job/reserve-many')) throw new Error('coupure')
      return s.fetch(url, init)
    } } } }
    try { await t.generate(id, { ...GO, requestId: 'go-coupee-01', expectedCost: 0.4 }) } catch { /* réponse perdue */ }
    t.env.ACCOUNT = orig
    assert.equal(rowOf(t, id).status, 'busy')
    // Dans le délai : un webhook en retard, une lecture, le réveil attendent la réservation, sans rien lancer ni débiter.
    t.stalePoll()
    assert.equal((await t.episode(id)).status, 'busy')
    assert.equal(await t.hook(ep.parts[0].jobId), 200)
    assert.equal(t.merges().length, 1)
    assert.equal(await t.balance(), before)
    // Délai passé : la fusion n'est jamais lancée sur un débit ordinaire ; l'épisode échoue (« lost »), la tentative est retirée.
    t.db.raw.prepare('UPDATE episodes SET updated_at = ?1, polled_at = 0 WHERE production_id = ?2').run(Date.now() - 10 * 60_000, id)
    const now = await t.episode(id)
    assert.equal(now.status, 'failed')
    assert.equal(now.failure, 'lost')
    assert.equal(t.merges().length, 1)
    assert.equal(await t.balance(), before)
    assert.equal(t.db.raw.prepare("SELECT MAX(attempt) AS a FROM episode_parts WHERE slot = 'm0'").get().a, 1)
    assert.deepEqual(now.resume, { cost: 0.4, parts: 0, merges: 1 })
    // La reprise suivante paie la fusion une fois et va au bout.
    const r = await t.generate(id, { ...GO, requestId: 'go-coupee-02', expectedCost: 0.4 })
    assert.equal(r.status, 202, JSON.stringify(r.body))
    assert.equal(await t.balance(), round1(before - 0.4))
    await t.finish((await t.episode(id)).merges[0].jobId)
    assert.equal((await t.episode(id)).status, 'ready')
    assert.equal(await t.balance(), round1(before - 0.4))
    assert.deepEqual(heldOf(t), [])
  } finally { t.restore() }
})

test('reprise : une fusion encore en file sous l’ancienne demande, échouée après la reprise, repart sur sa réservation (débit = devis)', async () => {
  const t = setup()
  try {
    await t.acct('/credit', { paymentId: 'pay-big', amount: 400 })
    const id = await t.podcast({ format: { episodes: 6, minutes: 5 } })
    await t.setScript(id, LONG)
    const ep = (await t.generate(id, { ...GO, expectedCost: 540.1 })).body.episode
    for (const p of ep.parts.slice(0, 6)) await t.finish(p.jobId)
    await t.finish(ep.parts[6].jobId, 'FAILED')
    let now = await t.episode(id)
    assert.deepEqual(now.merges.map((m) => m.status), ['queued', 'waiting'])
    const clip6 = (await t.getJob(ep.parts[6].jobId)).cost
    const quote = round1(clip6 + 0.8) // clip 6, m1, et m0 encore en file (plafond)
    assert.equal(now.resume.cost, quote)
    const before = await t.balance()
    const r = await t.generate(id, { ...GO, requestId: 'go-reprise-m0', expectedCost: quote })
    assert.equal(r.status, 202, JSON.stringify(r.body))
    assert.equal(await t.balance(), round1(before - quote))
    // m0 (ancienne demande) échoue : la reprise la relance sur la réservation faite pour elle, sans débit ordinaire.
    await t.finish(now.merges[0].jobId, 'FAILED')
    assert.equal(t.merges().length, 2)
    now = await t.episode(id)
    assert.equal(now.status, 'assembling')
    assert.equal(t.store.get('wallet').ops[`refund:ephold.${now.run.id}.m0.go-reprise-m0`]?.amount, 0.4)
    assert.equal(await t.balance(), round1(before - quote + 0.4)) // m0 échouée remboursée, sa réservation prise par la nouvelle
    await t.finish(now.merges[0].jobId)
    await t.finish(r.body.episode.parts[6].jobId)
    now = await t.episode(id)
    await t.finish(now.merges[1].jobId)
    now = await t.episode(id)
    assert.equal(now.status, 'ready')
    assert.equal(await t.balance(), round1(before - quote + 0.4)) // débit net ≤ devis
    assert.deepEqual(heldOf(t), [])
  } finally { t.restore() }
})

test('libération des fusions réservées : rejouée pour toutes les demandes de l’épisode, jamais pour la dernière qui a réservé sans la nommer', async () => {
  const t = setup()
  try {
    const id = await t.drama()
    await t.setScript(id, SCRIPT)
    // Toute libération échoue (Durable Object injoignable pour cet appel) pendant l'échec de la première demande et sa reprise.
    const orig = t.env.ACCOUNT
    let broken = false
    t.env.ACCOUNT = { idFromName: orig.idFromName, get: (n) => { const s = orig.get(n); return { fetch: async (url, init) => {
      if (broken && String(url).endsWith('/job/hold-release')) throw new Error('injoignable')
      return s.fetch(url, init)
    } } } }
    const ep = (await t.generate(id, GO)).body.episode
    broken = true
    await t.finish(ep.parts[0].jobId)
    await t.finish(ep.parts[1].jobId, 'FAILED')
    await t.episodes(id)
    assert.deepEqual(heldOf(t), [`ephold.${ep.run.id}.m0.go-000001`])
    const r = await t.generate(id, { ...GO, requestId: 'go-reprise-01', expectedCost: 54.4 })
    assert.equal(r.status, 202, JSON.stringify(r.body))
    broken = false
    await t.finish(r.body.episode.parts[1].jobId)
    await t.finish((await t.episode(id)).merges[0].jobId)
    assert.equal((await t.episode(id)).status, 'ready')
    // À l'arrêt de la reprise, la réservation restée de la première demande est rendue aussi.
    assert.deepEqual(heldOf(t), [])
    assert.equal(await t.balance(), 131.6)
  } finally { t.restore() }
})

test('/job/hold-release par épisode : demandes précédentes rendues, dernière gardée sauf nommée ; `all` rend tout ; ordre des prises respecté', async () => {
  const t = account()
  await t.call('/credit', { paymentId: 'pay-h', amount: 10 }) // 250
  const hold = (run, slot, request, since) => ({ key: `ephold.${run}.${slot}.${request}`, amount: 0.4, run, request, episode: 'p/ep1', since })
  assert.equal((await t.call('/job/reserve-many', { holds: [hold('run1', 'm0', 'go-a', 100), hold('run1', 'm1', 'go-a', 100)], max: 30 })).ok, true)
  assert.equal((await t.call('/job/reserve-many', { holds: [hold('run1', 'm1', 'go-b', 200)], max: 30 })).ok, true)
  // Prise en retard d'une demande plus ancienne (go-z, prise à 150) : go-b reste la dernière.
  assert.equal((await t.call('/job/reserve-many', { holds: [hold('run1', 'm1', 'go-z', 150)], max: 30 })).ok, true)
  assert.equal((await t.call('/balance')).balance, 248.4)
  // Libération nommant une autre demande : go-a et go-z (précédentes) rendues, go-b (dernière, peut-être en cours) gardée.
  let r = await t.call('/job/hold-release', { run: 'run1', request: 'go-x', episode: 'p/ep1' })
  assert.equal(r.released, 1.2)
  assert.deepEqual(Object.keys(await t.store.get('epholds')), ['ephold.run1.m1.go-b'])
  // Une autre exécution du même épisode ne la rend pas non plus ; nommée, elle est rendue ; rejouée : rien de plus.
  assert.equal((await t.call('/job/hold-release', { run: 'run2', request: 'go-c', episode: 'p/ep1' })).released, 0)
  assert.equal((await t.call('/job/hold-release', { run: 'run1', request: 'go-b', episode: 'p/ep1' })).released, 0.4)
  assert.equal((await t.call('/job/hold-release', { run: 'run1', request: 'go-b', episode: 'p/ep1' })).released, 0)
  // Production supprimée (`all`) : tout ce que l'épisode détient encore, dernière demande comprise.
  assert.equal((await t.call('/job/reserve-many', { holds: [hold('run2', 'm0', 'go-d', 300)], max: 30 })).ok, true)
  assert.equal((await t.call('/job/hold-release', { run: 'run1', request: 'go-b', episode: 'p/ep1' })).released, 0)
  assert.equal((await t.call('/job/hold-release', { run: 'run1', request: 'go-b', episode: 'p/ep1', all: true })).released, 0.4)
  assert.equal((await t.call('/balance')).balance, 250)
  // Réservation jamais faite : la fusion n'est pas lancée sur un débit ordinaire (409 `hold_pending`, rien d'écrit).
  const merge = { ...epJob('f9', 0.4), kind: 'tool' }
  r = await t.call('/job/reserve', { key: 'ep.run3.m0.a1', max: 30, job: merge, hold: 'ephold.run3.m0.go-e' })
  assert.equal(r.status, 409)
  assert.equal(r.error, 'hold_pending')
  assert.equal(await t.store.get('job:f9'), undefined)
  assert.equal((await t.call('/balance')).balance, 250)
  assert.equal((await t.call('/job/reserve-many', { holds: [hold('run3', 'm0', 'go-e', 400)], max: 30 })).ok, true)
  r = await t.call('/job/reserve', { key: 'ep.run3.m0.a1', max: 30, job: merge, hold: 'ephold.run3.m0.go-e' })
  assert.equal(r.held, true)
  assert.equal(r.balance, 249.6)
})

test('épisode prêt : une libération ratée à l’arrêt est rejouée par la lecture (réservation de m0 prise par la reprise et jamais consommée)', async () => {
  const t = setup()
  try {
    await t.acct('/credit', { paymentId: 'pay-big', amount: 400 })
    const id = await t.podcast({ format: { episodes: 6, minutes: 5 } })
    await t.setScript(id, LONG)
    const ep = (await t.generate(id, { ...GO, expectedCost: 540.1 })).body.episode
    for (const p of ep.parts.slice(0, 6)) await t.finish(p.jobId)
    await t.finish(ep.parts[6].jobId, 'FAILED')
    let now = await t.episode(id)
    const quote = now.resume.cost
    const before = await t.balance()
    const r = await t.generate(id, { ...GO, requestId: 'go-reprise-m0', expectedCost: quote })
    assert.equal(r.status, 202)
    await t.finish(now.merges[0].jobId)
    await t.finish(r.body.episode.parts[6].jobId)
    now = await t.episode(id)
    // La libération échoue pendant l'arrêt (webhook de la dernière fusion → stop → releaseHolds).
    const orig = t.env.ACCOUNT
    t.env.ACCOUNT = { idFromName: orig.idFromName, get: (n) => { const s = orig.get(n); return { fetch: async (url, init) => {
      if (String(url).endsWith('/job/hold-release')) throw new Error('injoignable')
      return s.fetch(url, init)
    } } } }
    await t.finish(now.merges[1].jobId)
    t.env.ACCOUNT = orig
    for (let i = 0; i < 3; i++) { t.stalePoll(); now = await t.episode(id) }
    console.log('SONDE R2-A statut', now.status, 'réservations', heldOf(t), 'net', round1(before - await t.balance()), 'coût réel', now.cost - 540.1 + 0, 'devis', quote)
    assert.equal(now.status, 'ready')
    assert.deepEqual(heldOf(t), [], 'réservation orpheline après lectures')
  } finally { t.restore() }
})

test('fusions concurrentes : webhook et lecture simultanés quand les deux clips finissent : une seule fusion, débit = devis', async () => {
  const t = setup()
  try {
    const id = await t.drama()
    await t.setScript(id, SCRIPT)
    const start = await t.balance()
    const ep = (await t.generate(id, GO)).body.episode
    const j0 = await t.getJob(ep.parts[0].jobId)
    const j1 = await t.getJob(ep.parts[1].jobId)
    Object.assign(t.fal.reqs.get(j0.requestId), { status: 'COMPLETED' })
    Object.assign(t.fal.reqs.get(j1.requestId), { status: 'COMPLETED' })
    t.stalePoll()
    await Promise.all([t.hook(ep.parts[0].jobId), t.hook(ep.parts[1].jobId), t.episodes(id), t.episodes(id)])
    assert.equal(t.merges().length, 1)
    const now = await t.episode(id)
    await t.finish(now.merges[0].jobId)
    const fin = await t.episode(id)
    assert.equal(fin.status, 'ready')
    assert.equal(round1(start - await t.balance()), 108.4)
    assert.equal(fin.cost, 108.4)
    assert.deepEqual(heldOf(t), [])
  } finally { t.restore() }
})

test('relance fresh : relance complète (fresh) d’une exécution en échec dont une fusion est encore en file : net = coût réel, aucune réservation restante', async () => {
  const t = setup()
  try {
    await t.acct('/credit', { paymentId: 'pay-big', amount: 800 })
    const id = await t.podcast({ format: { episodes: 6, minutes: 5 } })
    await t.setScript(id, LONG)
    const start = await t.balance()
    const ep = (await t.generate(id, { ...GO, expectedCost: 540.1 })).body.episode
    for (const p of ep.parts.slice(0, 6)) await t.finish(p.jobId)
    await t.finish(ep.parts[6].jobId, 'FAILED')
    const old = await t.episode(id)
    assert.equal(old.status, 'failed')
    const clip6 = (await t.getJob(ep.parts[6].jobId)).cost
    const r = await t.generate(id, { ...GO, requestId: 'go-fresh-0001', expectedCost: 540.1, fresh: true })
    assert.equal(r.status, 202, JSON.stringify(r.body))
    await t.finish(old.merges[0].jobId) // ancienne fusion terminée après la relance : payée (vraie génération)
    for (const p of r.body.episode.parts) await t.finish(p.jobId)
    let now = await t.episode(id)
    await t.finish(now.merges[0].jobId)
    now = await t.episode(id)
    await t.finish(now.merges[1].jobId)
    now = await t.episode(id)
    assert.equal(now.status, 'ready')
    // Réel : 1re exécution = 6 clips + m0 (clip6 remboursé) ; 2e = 540.1
    const real = round1(540.1 - clip6 - 0.4 + 540.1)
    assert.equal(round1(start - await t.balance()), real)
    assert.deepEqual(heldOf(t), [])
  } finally { t.restore() }
})

/* Vidéo faceless (kind 'faceless') ------------------------------------------------------------------------------------------ */

const FACELESS = {
  kind: 'faceless', title: 'Empires d’Afrique',
  data: normalizeFaceless({ concept: 'Les grands empires d’Afrique.', narrator: { name: 'Ibrahim', voice: 'grave de conteur' }, style: 'gravure', music: 'balafon', season: [{ title: 'Mansa Musa', summary: 'Le pèlerinage de 1324.' }] }),
}

test('clipPrompt faceless : aucun visage, style, voix du narrateur, musique, « vidéo N », jamais de lèvres ; podcast et série inchangés', () => {
  const p = clipPrompt({ production: FACELESS, ep: FACELESS.data.season[0], epNumber: 1, index: 1, count: 11, secs: 44, text: '(Une caravane dans le désert.)\nNarrateur : En 1324, un roi traverse le Sahara.' })
  assert.match(p, /^« Empires d’Afrique », vidéo 1 « Mansa Musa » — partie 2 sur 11\.\n/)
  assert.match(p, /Vidéo documentaire faceless au format horizontal \(16:9\), une séquence de 44 secondes/)
  assert.match(p, /aucun visage à l'écran/)
  assert.match(p, /Style visuel : gravure ancienne animée : encre et papier jauni, traits fins\./)
  assert.match(p, /Voix off en français : une voix grave de conteur, la même dans toutes les parties\./)
  assert.match(p, /Musique de fond discrète sous la voix : balafon doux et léger\./)
  assert.match(p, /Suite directe de la partie précédente/)
  assert.match(p, /Script :\n\(Une caravane dans le désert\.\)\nNarrateur : En 1324/)
  assert.doesNotMatch(p, /lèvres|épisode/)
  const quiet = { ...FACELESS, data: normalizeFaceless({ ...FACELESS.data, music: 'none', narrator: {}, format: { ratio: '9:16' } }) }
  const q = clipPrompt({ production: quiet, ep: { title: '' }, epNumber: 3, index: 0, count: 1, secs: 30, text: 'Narrateur : Bonjour.' })
  assert.match(q, /^« Empires d’Afrique », vidéo 3\.\n/)
  assert.match(q, /vertical \(9:16\)/)
  assert.match(q, /Pas de musique : la voix off seule\./)
  assert.match(q, /Voix off en français : une voix posée de conteur/)
  assert.ok(!q.includes('Suite directe'))
  // Podcast et série gardent « épisode » et les lèvres.
  const drama = { kind: 'drama', title: 'Feu Ami', data: normalizeDrama({}) }
  assert.match(clipPrompt({ production: drama, ep: { title: '' }, epNumber: 1, index: 0, count: 1, secs: 30, text: 'Awa : Non !' }), /^« Feu Ami », épisode 1\.\n[\s\S]*synchronisés aux lèvres/)
})

test('scriptInput faceless : son propre prompt, « Vidéo N », narrateur, style, déroulé ; longueur demandée tout compris', () => {
  const parts = [44, 44, 44, 44, 44, 44, 44, 43, 43, 43, 43]
  const i = scriptInput(FACELESS, FACELESS.data.season[0], 1, parts, 'modele/test')
  assert.equal(i.system_prompt, SYSTEM_FACELESS_SCRIPT)
  assert.equal(i.max_tokens, 4000)
  assert.match(i.prompt, /^Série : Empires d’Afrique\.\nVidéo 1 : « Mansa Musa »\. Le pèlerinage de 1324\.\n/)
  assert.match(i.prompt, /Durée : 480 secondes, au format horizontal \(16:9\), en 11 parties \(partie 1 : 44 s, environ 440 caractères en tout ;/)
  assert.match(i.prompt, /\nVoix off : une voix grave de conteur\.\n/)
  assert.match(i.prompt, /\nStyle visuel : gravure ancienne animée/)
  assert.match(i.prompt, /\nDéroulé de la série : L’accroche ; Le contexte ; Le récit ; La leçon et la suite\.\n/)
  assert.match(i.prompt, /\nConcept :\nLes grands empires d’Afrique\.\nÉcris les 11 parties de la vidéo\.$/)
  for (const re of [/aucun visage/, /Narrateur : texte/, /tout compris : ligne d'images et « Narrateur : »/, /Personnages historiques/, /personne vivante/, /"refus"/, /"parties"/]) assert.match(SYSTEM_FACELESS_SCRIPT, re)
  const screened = scriptScreened(FACELESS, FACELESS.data.season[0]).join('\n')
  for (const w of ['Empires d’Afrique', 'Mansa Musa', 'Le pèlerinage de 1324.', 'grave de conteur', 'L’accroche', '1 min 30']) assert.ok(screened.includes(w), w)
  assert.ok(!screened.includes('Ibrahim')) // l'ancien prénom du narrateur ne part plus dans le prompt : il n'est plus relu
  // Podcast et série gardent « Épisode ».
  const drama = { kind: 'drama', title: 'Feu Ami', data: normalizeDrama({}) }
  assert.match(scriptInput(drama, { title: 'T', summary: '' }, 2, [30], 'm').prompt, /\nÉpisode 2 : « T »\.[\s\S]*de l'épisode\.$/)
})

// Une partie au format exigé par SYSTEM_FACELESS_SCRIPT : ligne d'images entre parenthèses (90 caractères), puis des phrases
// « Narrateur : … » jusqu'à `chars` caractères en tout ; la dernière phrase est reconnaissable (« Fin de la partie k. »).
function facelessPart(k, chars) {
  const lines = [`(${'Images'.padEnd(88, ' x')})`]
  const last = `Narrateur : Fin de la partie ${k}.`
  const len = () => lines.join('\n').length + 1 + last.length
  while (len() + 1 + 12 + 70 <= chars) lines.push(`Narrateur : ${'Une phrase de conteur, courte et facile à dire à voix haute'.padEnd(69, '.')}.`)
  lines.push(last)
  return lines.join('\n')
}

test('Script faceless au format réel : d’un clip de 10 s à une vidéo d’avant de 8 min, pour Happy Wan comme Wan 3.0, tous les marqueurs tiennent sous SCRIPT_MAX', () => {
  for (const seconds of [10, 30, 180, 300, 480]) {
    for (const modelId of ['happy-wan', 'wan-3']) {
      const plan = episodePlan({ modelId, resolution: '480p', seconds })
      assert.ok(plan.ok, `${modelId} ${seconds}`)
      const secs = plan.parts.map((p) => p.secs)
      const n = secs.length
      const at = `${modelId} ${seconds} s (${n} parties)`
      // Longueur demandée (scriptInput) respectée : rien n'est coupé, chaque clip reçoit sa partie entière.
      const asked = secs.map((s, k) => facelessPart(k + 1, scriptChars('faceless', s)))
      const full = parseScript(JSON.stringify({ parties: asked }), { n }).script
      assert.ok([...full].length <= SCRIPT_MAX, `${at} : ${[...full].length}`)
      assert.deepEqual(splitScript(full, secs), asked, at)
      // Dépassée de moitié par le modèle de texte : chaque partie est raccourcie, aucune ne disparaît, les n marqueurs restent.
      const over = secs.map((s, k) => facelessPart(k + 1, Math.round(scriptChars('faceless', s) * 1.5)))
      const cut = parseScript(JSON.stringify({ parties: over }), { n }).script
      assert.ok([...cut].length <= SCRIPT_MAX, `${at} trop long : ${[...cut].length}`)
      assert.equal((cut.match(/^\[Partie \d+\]$/gm) ?? []).length, n > 1 ? n : 0, at)
      const sections = splitScript(cut, secs)
      assert.equal(sections.length, n, at)
      sections.forEach((t, k) => assert.ok(t.startsWith('(Images') && over[k].startsWith(t), `${at} partie ${k + 1}`))
    }
  }
})

test('parseScript : une partie très courte à côté d\'une très longue n\'est jamais raccourcie à rien (sections toutes non vides)', () => {
  // 11 parties : dix « A » et une de 5 848 caractères, 1 caractère de trop marqueurs compris : le prorata seul donnait 0 aux « A ».
  const parts = [...Array(10).fill('A'), 'B'.repeat(5848)]
  const { script } = parseScript(JSON.stringify({ parties: parts }), { n: 11 })
  assert.ok([...script].length <= SCRIPT_MAX, `${[...script].length}`)
  assert.equal((script.match(/^\[Partie \d+\]$/gm) ?? []).length, 11)
  const sections = splitScript(script, Array(11).fill(30))
  assert.ok(sections, 'script découpable en 11 parties')
  assert.deepEqual(sections.slice(0, 10), Array(10).fill('A'))
  assert.ok(sections[10].length > 5800 && parts[10].startsWith(sections[10]))
  // Plusieurs lignes : la partie courte garde sa première ligne au moins.
  const lines = ['Narrateur : Oui.\nNarrateur : Non.', ...Array.from({ length: 10 }, (_, k) => Array.from({ length: 9 }, () => `Narrateur : ${'phrase '.repeat(9)}${k}.`).join('\n'))]
  const cut = parseScript(JSON.stringify({ parties: lines }), { n: 11 }).script
  assert.ok([...cut].length <= SCRIPT_MAX)
  splitScript(cut, Array(11).fill(30)).forEach((t, k) => assert.ok(t && lines[k].startsWith(t), `partie ${k + 1}`))
})

test('POST épisode faceless, vidéo d’avant : 8 min en 480p → 11 clips réservés, 863,7 débités ; Kling 720p (2 711,6) refusé avant tout débit', async () => {
  const t = setup()
  try {
    await t.acct('/credit', { paymentId: 'pay-faceless', amount: 700 })
    const id = await t.faceless()
    const text = Array.from({ length: 22 }, (_, i) => `(Image ${i + 1}.)\nNarrateur : phrase ${i + 1}.`).join('\n\n')
    await t.setScript(id, text)
    const start = await t.balance()
    const no = await t.generate(id, { ...GO, requestId: 'fl-kling-01', model: 'kling-4', resolution: '720p', expectedCost: 2711.6 })
    assert.equal(no.status, 400)
    assert.deepEqual(no.body, { error: 'too_expensive', max: 2000, cost: 2711.6 })
    assert.equal(await t.balance(), start)
    assert.equal(t.fal.reqs.size, 0)
    const r = await t.generate(id, { ...GO, requestId: 'fl-480p-01', expectedCost: 863.7 })
    assert.equal(r.status, 202, JSON.stringify(r.body))
    assert.equal(r.body.episode.parts.length, 11)
    assert.equal(r.body.episode.merges.length, 2)
    assert.equal(r.body.cost, 863.7)
    assert.equal(await t.balance(), Math.round((start - 863.7) * 10) / 10)
    assert.equal(t.clips().length, 11)
    const prompt = t.clips().map((c) => c.input.prompt).find((p) => p.includes('— partie 1 sur 11.'))
    assert.match(prompt, /^« Empires d’Afrique », vidéo 1 « Le secret » — partie 1 sur 11\./)
    assert.match(prompt, /aucun visage à l'écran/)
    assert.match(prompt, /Voix off en français : une voix grave de conteur/)
    assert.doesNotMatch(prompt, /Ibrahim/)
    assert.doesNotMatch(prompt, /lèvres/)
  } finally { t.restore() }
})

test('POST script faceless en un clip : la demande est gardée telle quelle, sans appel à l’IA ni quota', async () => {
  const t = setup({ MAX_SCRIPT_PER_DAY: '1', MAX_SCRIPT_FAILURES_PER_DAY: '1' }, { writer: true, long: false })
  try {
    const id = await t.faceless()
    const { summary } = FACELESS.data.season[0]
    for (let i = 0; i < 3; i++) {
      const r = await t.req(`/productions/${id}/episodes/ep1/script`, t.json('POST', {}))
      assert.equal(r.status, 200, JSON.stringify(r.body))
      assert.equal(r.body.script, r.body.episode.script)
      assert.ok(r.body.script && !/Narrateur/.test(r.body.script), r.body.script)
      if (summary) assert.equal(typeof r.body.title, 'string')
    }
    assert.equal(t.fal.runs.length, 0)
    // Voix du narrateur bloquée par la modération : refusé.
    const bad = await t.faceless({ narrator: { name: '', voice: 'nsfw' } })
    assert.deepEqual((await t.req(`/productions/${bad}/episodes/ep1/script`, t.json('POST', {}))).body, { error: 'moderation' })
  } finally { t.restore() }
})

test('« Générer la vidéo » en un clip : une demande trop longue pour ce modèle est refusée tout de suite, sans devenir le script', async () => {
  const t = setup({}, { writer: true, long: false })
  try {
    const id = await t.faceless({ season: [{ id: 'ep1', title: '', summary: 'Un griot marche au bord du fleuve.\n'.repeat(85) }] }) // 3 000 caractères
    const go = (model) => t.req(`/productions/${id}/episodes/ep1/script`, t.json('POST', { async: true, model, launch: { requestId: `essai-${model}-1`, resolution: '720p', expectedCost: 1 } }))
    const r = await go('seedance-2-5')
    assert.deepEqual([r.status, r.body], [400, { error: 'script_too_long', part: 0, count: 1, max: 2500 }])
    const { episodes } = (await t.req(`/productions/${id}/episodes`)).body
    assert.ok(!episodes.some((e) => e.script), JSON.stringify(episodes))
    assert.notEqual((await go('happy-wan')).body.error, 'script_too_long')
  } finally { t.restore() }
})

test('demande sans script : envoyée telle quelle d’abord, puis les réglages dont elle ne parle pas ; un personnage garde ses répliques', () => {
  const prod = (kind, data = {}) => ({ kind, title: 'Ma série', data: (kind === 'conte' ? normalizeConte : normalizeFaceless)({ music: 'none', ...data }) })
  const of = (production, text, extra = {}) => clipPrompt({ production, ep: { title: 'Un titre' }, epNumber: 1, index: 0, count: 1, secs: 10, text, ...extra })
  const talk = 'Un reporter au marché de Bouaké. La vendeuse dit : « Le prix du riz a doublé ! »'
  const libre = of(prod('conte', { recit: 'libre', style: 'dessin3d' }), talk)
  assert.ok(libre.startsWith(`${talk}\n\nStyle visuel : `), libre)
  assert.doesNotMatch(libre, /narrateur|conteur|Script :|Ma série|Un titre|voix off/i)
  assert.match(libre, /\nPas de musique\.\nAucun texte ni sous-titre à l'écran\.$/)
  // Une voix décrite reste un choix ; jamais par-dessus une réplique.
  const voiced = { recit: 'libre', narrator: { name: '', voice: 'grave' } }
  assert.match(of(prod('conte', voiced), 'Une pirogue sur le fleuve.'), /\nVoix du narrateur en français : une voix grave\.\n/)
  assert.doesNotMatch(of(prod('conte', voiced), talk), /narrateur/)
  // Conte et faceless : racontés par défaut, sauf si la demande fait parler quelqu'un.
  assert.match(of(prod('conte'), 'Leuk partage l’eau.'), /\nConte pour les enfants et les familles[^\n]*\nVoix du conteur en français : /)
  assert.doesNotMatch(of(prod('conte'), talk), /Voix du conteur/)
  assert.match(of(prod('faceless'), 'Pourquoi le ciel est bleu ?'), /\nStyle visuel : [^\n]*\nVoix off en français : une voix posée de conteur\. Aucun visage à l'écran\.\n/)
  // Ce que la demande dit déjà n'est pas redit.
  const own = of(prod('faceless', { music: 'kora' }), 'Style photoréaliste, musique de balafon, un panneau « Ouvert ».')
  assert.equal(own, 'Style photoréaliste, musique de balafon, un panneau « Ouvert ».')
  assert.match(of(prod('faceless', { concept: 'Les métiers du marché.' }), 'Un forgeron.'), /\nContexte de la série : Les métiers du marché\.\n/)
  assert.match(of(prod('faceless'), 'Un forgeron.', { files: [{ kind: 'image' }] }), /@Image1\.$/)
  // Mots entiers, accents compris : « crédit », « animée », « son père » ou « décrite » ne disent rien des réglages.
  const music = { music: 'balafon' }
  for (const text of ['Comment obtenir un crédit au marché ?', 'Une boulangère réalise un pain dans une rue animée.', 'Un enfant marche seul sans son père.', 'La statue décrite par les anciens.', 'Une vidéo qui parle du cacao.', 'Un film court qui raconte la route du sel.', 'Raconte l’or du Mali.', 'Le fleuve. Parle des pêcheurs.', 'On dit que Mansa Musa distribuait son or.']) {
    const p = of(prod('faceless', music), text)
    for (const re of [/\nStyle visuel : /, /\nVoix off en français : /, /Aucun visage/, /\nMusique de fond/, /\nAucun texte/]) assert.match(p, re, text)
  }
  // Quelqu'un parle ou se montre, sans guillemets.
  for (const text of ['Une femme parle face caméra et présente son salon.', 'Une coiffeuse parle de son salon.', 'Un médecin parle du paludisme à des mères.', 'Un reporter interroge une vendeuse de riz.', 'Un griot raconte la bataille au village.']) {
    assert.doesNotMatch(of(prod('faceless'), text), /Voix off|Aucun visage/, text)
  }
  assert.doesNotMatch(of(prod('faceless'), 'Le visage d’un vieux pêcheur, au lever du jour.'), /Aucun visage/)
  // Une adresse reste entière ; « @Image 1 » ne cite qu'un fichier joint.
  assert.match(of(prod('faceless'), 'Écris contact@salon.ci. @Image 1 puis @Image2.', { files: [{ kind: 'image' }] }), /^Écris contact@salon\.ci\. @Image1 puis Image 2\.\n/)
  assert.match(of(prod('faceless'), 'Écris jean@image2.com et @image225.', { files: [{ kind: 'image' }, { kind: 'image' }] }), /^Écris jean@image2\.com et @image225\.\n/)
  // La demande elle-même, même avec une ligne « Voix off : » ou « Narrateur : ».
  for (const label of ['Voix off', 'Narrateur']) {
    const ask = `Un marché de Dakar.\n${label} : Bienvenue à Sandaga.`
    const p = clipPrompt({ production: prod('faceless'), ep: { title: 'T', summary: ask }, epNumber: 1, index: 0, count: 1, secs: 10, text: ask })
    assert.ok(p.startsWith(`${ask}\n\n`), p)
    assert.doesNotMatch(p, /Voix off en français|Script :/)
  }
  // Un vrai script garde son contexte d'avant ; une partie d'une vidéo en plusieurs clips aussi.
  assert.match(of(prod('conte'), '(Leuk.)\nConteur : Il était une fois.'), /^« Ma série », conte 1 [^]*\nScript :\n/)
  assert.match(of(prod('faceless'), 'Un forgeron.', { count: 2 }), /partie 1 sur 2/)
})

test('titre tiré de la demande : sa première phrase, coupée entre deux mots', () => {
  assert.equal(askedTitle('L’or du Mali. Une caravane avance.'), 'L’or du Mali')
  assert.equal(askedTitle('Pourquoi le ciel est bleu ? Explique.'), 'Pourquoi le ciel est bleu ?')
  const long = askedTitle('Un reporter de télévision interroge une vendeuse de riz au grand marché de Bouaké sous un soleil de plomb')
  assert.ok([...long].length <= 70 && /\S…$/.test(long), long)
  assert.ok([...askedTitle('a'.repeat(300))].length <= 70)
  // Jamais d'espace au bord : le site la retirerait, et la vidéo paraîtrait à refaire.
  assert.equal(askedTitle('Une pirogue sur le fleuve . Le soleil se lève.'), 'Une pirogue sur le fleuve')
  assert.equal(askedTitle('Un vieux roi attend la pluie ... Le ciel gronde.'), 'Un vieux roi attend la pluie')
  assert.equal(askedTitle('M. Koné vend du riz au marché. Il sourit.'), 'M. Koné vend du riz au marché')
  assert.equal(askedTitle('Une visite chez le Dr. Traoré. Il soigne.'), 'Une visite chez le Dr. Traoré')
  assert.equal(askedTitle('1. Plan large sur le marché. 2. Gros plan.'), '1. Plan large sur le marché')
})

test('« Images + voix off » réservé à la vidéo faceless : série courte inchangée (modèles, devis, `stills` refusé)', async () => {
  const t = setup()
  try {
    const id = await t.drama()
    await t.setScript(id, SCRIPT)
    const b = (await t.episodes(id)).body
    assert.equal(b.defaultModel, 'happy-wan')
    assert.ok(b.models.every((m) => m.engine === 'clips'))
    assert.equal(b.quotes.stills, undefined)
    assert.equal(b.allowedStills, undefined)
    for (const model of ['stills', 'stills:Brian']) assert.deepEqual((await t.generate(id, { ...GO, model })).body, { error: 'unknown_model' })
    assert.equal(t.fal.reqs.size, 0)
    // Vidéo faceless : les clips restent proposés après « Images + voix off », avec leurs devis.
    const f = (await t.episodes(await t.faceless())).body
    assert.deepEqual(f.models.slice(0, 2).map((m) => [m.id, m.engine]), [['stills', 'stills'], ['happy-wan', 'clips']])
    assert.equal(f.quotes['happy-wan']['480p'].cost, 863.7)
  } finally { t.restore() }
})

/* Conte animé (kind 'conte') ------------------------------------------------------------------------------------------------ */

const CONTE = {
  kind: 'conte', title: 'Contes de la savane',
  data: normalizeConte({ concept: 'Des contes de la savane, chacun avec sa morale.', narrator: { name: 'Vieux Moussa', voice: 'chaleureuse de conteur' }, style: 'album', music: 'djembe', season: [{ title: 'Leuk et le puits', summary: 'Leuk apprend à partager l’eau.' }] }),
}

test('clipPrompt conte : « conte N », conteur, style illustré, musique, rien d’effrayant ; ni « aucun visage » ni lèvres', () => {
  const p = clipPrompt({ production: CONTE, ep: CONTE.data.season[0], epNumber: 1, index: 1, count: 7, secs: 43, text: '(Leuk au bord du puits.)\nConteur : Il était une fois un lièvre malin.' })
  assert.match(p, /^« Contes de la savane », conte 1 « Leuk et le puits » — partie 2 sur 7\.\n/)
  assert.match(p, /\nConte animé illustré au format horizontal \(16:9\), une séquence de 43 secondes : un conteur raconte en voix off, personnages dessinés/)
  assert.match(p, /\nStyle visuel : album illustré animé : personnages dessinés aux traits ronds/)
  assert.match(p, /\nVoix du conteur en français : une voix chaleureuse de conteur, la même dans toutes les parties\./)
  assert.match(p, /\nMusique de fond discrète sous la voix : djembé doux et chants de veillée, très léger\./)
  assert.match(p, /Rien d’effrayant\. Aucun texte ni sous-titre à l'écran\./)
  assert.match(p, /Suite directe de la partie précédente/)
  assert.match(p, /Script :\n\(Leuk au bord du puits\.\)\nConteur : Il était une fois/)
  assert.doesNotMatch(p, /lèvres|épisode|vidéo|aucun visage|documentaire/)
  // Sans conteur ni musique, style inconnu : défauts du conte (jamais ceux de la vidéo faceless).
  const quiet = { ...CONTE, data: { ...normalizeConte({ ...CONTE.data, music: 'none', narrator: {}, format: { ratio: '9:16' } }), style: 'peinture' } }
  const q = clipPrompt({ production: quiet, ep: { title: '' }, epNumber: 3, index: 0, count: 1, secs: 30, text: 'Conteur : Écoutez.' })
  assert.match(q, /^« Contes de la savane », conte 3\.\n/)
  assert.match(q, /vertical \(9:16\)/)
  assert.match(q, /Style visuel : aquarelle animée pour enfants/)
  assert.match(q, /Voix du conteur en français : une voix chaleureuse de conteur/)
  assert.match(q, /Pas de musique : la voix du conteur seule\./)
  assert.ok(!q.includes('Suite directe'))
  const odd = { ...CONTE, data: { ...CONTE.data, music: 'orchestre' } } // musique inconnue : la kora du conte
  assert.match(clipPrompt({ production: odd, ep: { title: '' }, epNumber: 1, index: 0, count: 1, secs: 30, text: 'x' }), /kora douce et calebasse/)
})

test('clipPrompt conte et libre : un style en volume (3D, pâte à modeler) ne demande jamais de personnages dessinés', () => {
  const of = (style, recit) => clipPrompt({ production: { ...CONTE, data: normalizeConte({ ...CONTE.data, style, recit }) }, ep: { title: 'T' }, epNumber: 1, index: 0, count: 1, secs: 10, text: 'Conteur : x' })
  for (const style of ['dessin3d', 'pate']) {
    assert.match(of(style, 'conte'), /\nConte animé en volume au format .* personnages stylisés en volume \(animaux du conte/)
    assert.match(of(style, 'libre'), /\nHistoire animée en volume au format .* personnages stylisés en volume\.\n/)
    for (const r of ['conte', 'libre']) assert.doesNotMatch(of(style, r), /dessinés|illustré/)
  }
  assert.match(of('bd', 'conte'), /\nConte animé illustré .* personnages dessinés/)
  assert.match(of('retro', 'libre'), /\nHistoire animée illustrée .* personnages dessinés\.\nStyle visuel : dessin animé rétro/)
})

test('scriptInput conte : son propre prompt, « Recueil », « Conte N », conteur, style, déroulé du conte ; modération', () => {
  const parts = [43, 43, 43, 43, 43, 43, 42]
  const i = scriptInput(CONTE, CONTE.data.season[0], 1, parts, 'modele/test')
  assert.equal(i.system_prompt, SYSTEM_CONTE_SCRIPT)
  assert.equal(i.max_tokens, 4000)
  assert.match(i.prompt, /^Recueil : Contes de la savane\.\nConte 1 : « Leuk et le puits »\. Leuk apprend à partager l’eau\.\n/)
  assert.match(i.prompt, /Durée : 300 secondes, au format horizontal \(16:9\), en 7 parties \(partie 1 : 43 s, environ 430 caractères en tout ;/)
  assert.match(i.prompt, /\nConteur : une voix chaleureuse de conteur\.\n/)
  assert.match(i.prompt, /\nStyle visuel : album illustré animé/)
  assert.match(i.prompt, /\nDéroulé de chaque conte : Il était une fois ; Les personnages ; L’épreuve ; Le dénouement ; La morale\.\n/)
  assert.match(i.prompt, /\nConcept :\nDes contes de la savane, chacun avec sa morale\.\nÉcris les 7 parties du conte\.$/)
  const bare = scriptInput({ ...CONTE, title: '', data: normalizeConte({ concept: 'x' }) }, { title: 'T', summary: '' }, 2, [60], 'm').prompt
  assert.match(bare, /^Conte 2 : « T »\.\nDurée : /) // sans nom de recueil : pas de ligne « Recueil », ni « sans nom pour l’instant »
  assert.match(bare, /\nConteur : une voix chaleureuse de conteur\.\n/)
  assert.match(bare, /\nStyle visuel : dessin animé 2D : contours nets/)
  // Ses règles : conte pour enfants, morale, une seule voix « Conteur : », dialogues rapportés ; ni documentaire ni « Narrateur : ».
  for (const sys of [SYSTEM_CONTE_SCRIPT, SYSTEM_CONTE_STILLS_SCRIPT]) {
    for (const re of [/enfants/, /tradition orale/, /original/, /« Conteur : texte »/, /jamais sur une ligne à leur nom/, /Il était une fois/, /morale/, /effrayant/, /personne réelle/, /mot pour mot/, /"refus"/, /"parties"/]) assert.match(sys, re)
    for (const re of [/aucun visage/, /Narrateur :/, /documentaire/, /Personnages historiques/]) assert.doesNotMatch(sys, re)
  }
  assert.match(SYSTEM_CONTE_SCRIPT, /tout compris : ligne d'images et « Conteur : »/)
  for (const sys of [SYSTEM_FACELESS_SCRIPT, SYSTEM_FACELESS_STILLS_SCRIPT]) assert.ok(![SYSTEM_CONTE_SCRIPT, SYSTEM_CONTE_STILLS_SCRIPT].includes(sys))
  const screened = scriptScreened(CONTE, CONTE.data.season[0]).join('\n')
  for (const w of ['Contes de la savane', 'Leuk et le puits', 'Leuk apprend à partager l’eau.', 'chaleureuse de conteur', 'L’épreuve', '≈ 2 min']) assert.ok(screened.includes(w), w)
  assert.ok(!screened.includes('Vieux Moussa')) // l'ancien prénom du conteur ne part plus dans le prompt : il n'est plus relu
})

test('animation au récit « Libre » : ses propres prompts (narrateur, ni « Il était une fois » ni morale ni enfants), même contrat ; « Conte » inchangé', () => {
  const libre = { ...CONTE, data: normalizeConte({ ...CONTE.data, recit: 'libre' }) }
  const parts = [43, 43, 43, 43, 43, 43, 42]
  // Récit « conte » (par défaut, ou donné) : exactement les prompts d'avant.
  for (const conte of [CONTE, { ...CONTE, data: normalizeConte({ ...CONTE.data, recit: 'conte' }) }]) {
    assert.equal(scriptInput(conte, conte.data.season[0], 1, parts, 'm').system_prompt, SYSTEM_CONTE_SCRIPT)
    assert.equal(scriptInput(conte, conte.data.season[0], 1, [60, 60], 'm', { engine: 'stills' }).system_prompt, SYSTEM_CONTE_STILLS_SCRIPT)
    assert.equal(scriptInput(conte, conte.data.season[0], 1, parts, 'm').prompt, scriptInput(CONTE, CONTE.data.season[0], 1, parts, 'm').prompt)
  }
  const i = scriptInput(libre, libre.data.season[0], 1, parts, 'modele/test')
  assert.equal(i.system_prompt, SYSTEM_LIBRE_SCRIPT)
  assert.equal(i.max_tokens, 4000)
  assert.match(i.prompt, /^Série : Contes de la savane\.\nÉpisode 1 : « Leuk et le puits »\. Leuk apprend à partager l’eau\.\n/)
  assert.match(i.prompt, /\nNarrateur : une voix chaleureuse de conteur\.\n/) // la voix décrite par la personne, telle quelle
  assert.match(i.prompt, /\nStyle visuel : album illustré animé/) // le même style visuel
  assert.match(i.prompt, /\nDéroulé de chaque épisode : L’ouverture ; Le personnage/) // le déroulé par défaut du conte, jamais retouché, suit le récit
  const own = { ...libre, data: normalizeConte({ ...libre.data, outline: [{ id: 'a', title: 'Le marché', duration: '5 min' }] }) }
  assert.match(scriptInput(own, own.data.season[0], 1, parts, 'm').prompt, /\nDéroulé de chaque épisode : Le marché\.\n/) // un déroulé retouché reste le sien
  assert.match(i.prompt, /\nÉcris les 7 parties de l'épisode\.$/)
  assert.doesNotMatch(i.prompt, /Recueil|Conte 1|Conteur :|du conte/)
  const bare = { kind: 'conte', title: '', data: normalizeConte({ recit: 'libre' }) }
  const b = scriptInput(bare, { title: '', summary: 'Awa cherche son frère au marché.' }, 2, [60], 'm').prompt
  assert.match(b, /^Épisode 2 : Awa cherche son frère au marché\.\nDurée : /)
  assert.match(b, /\nNarrateur : une voix chaleureuse de narrateur\.\n/)
  assert.match(b, /\nDéroulé de chaque épisode : L’ouverture ; Le personnage ; Le problème ; Le tournant ; La fin\.\n/)
  const st = scriptInput(bare, { title: 'T', summary: '' }, 1, [60, 60, 60, 60, 60], 'm', { engine: 'stills' })
  assert.match(st.prompt, /L’ouverture \(20 s\) ; Le personnage \(1 min\) ; Le problème \(≈ 2 min\) ; Le tournant \(1 min\) ; La fin \(20 s\) \(durées indicatives, à ramener à 300 secondes en tout\)\.\n/)
  assert.equal(st.system_prompt, SYSTEM_LIBRE_STILLS_SCRIPT)
  assert.equal(st.max_tokens, 12000)
  // Ses règles : une seule voix « Narrateur : », dialogues rapportés, même contrat (titre, parties, refus) ; rien du conte pour enfants.
  for (const sys of [SYSTEM_LIBRE_SCRIPT, SYSTEM_LIBRE_STILLS_SCRIPT]) {
    for (const re of [/narrateur/, /original/, /« Narrateur : texte »/, /jamais sur une ligne à leur nom/, /sans morale/, /personne réelle/, /mot pour mot/, /"refus"/, /"titre"/, /"parties"/, /titre de l'épisode/, /\{"refus": "", "titre": "…", "parties": \["…", "…"\]\}$/]) assert.match(sys, re)
    for (const re of [/Il était une fois/, /[Cc]onteur/, /enfant/, /effrayant/, /veillée/, /aucun visage/, /documentaire/, /Personnages historiques/]) assert.doesNotMatch(sys, re)
  }
  assert.match(SYSTEM_LIBRE_SCRIPT, /tout compris : ligne d'images et « Narrateur : »/)
  assert.match(SYSTEM_LIBRE_STILLS_SCRIPT, /Pas de crochets/)
  // Le titre rendu avec le script : même lecture (« Épisode 3 : » en tête retiré).
  assert.equal(parseScript('{"refus": "", "titre": "Épisode 3 : Le marché", "parties": ["a"]}', { n: 1, numbered: NUMBERED_CONTE }).title, 'Le marché')
  // Clips animés : un narrateur, pas de conteur ni d'enfants ; le style visuel reste le même texte.
  const c = clipPrompt({ production: libre, ep: libre.data.season[0], epNumber: 3, index: 0, count: 2, secs: 45, text: 'Narrateur : Awa part.' })
  assert.match(c, /^« Contes de la savane », épisode 3 « Leuk et le puits » — partie 1 sur 2\.\nHistoire animée illustrée au format horizontal \(16:9\), une séquence de 45 secondes : un narrateur raconte en voix off, personnages dessinés\.\n/)
  assert.match(c, /\nStyle visuel : album illustré animé : personnages dessinés aux traits ronds/)
  assert.match(c, /\nVoix du narrateur en français : une voix chaleureuse de conteur, la même dans toutes les parties\.\n/)
  assert.doesNotMatch(c, /Conte animé|un conteur|enfants du village|effrayant/)
  const quiet = clipPrompt({ production: { ...bare, data: { ...bare.data, music: 'none' } }, ep: { title: '' }, epNumber: 2, index: 0, count: 1, secs: 30, text: 'Narrateur : x' })
  assert.match(quiet, /^Épisode 2\.\n/)
  assert.match(quiet, /\nVoix du narrateur en français : une voix posée et chaleureuse de narrateur, /)
  assert.match(quiet, /\nPas de musique : la voix du narrateur seule\.\n/)
  // Le nom dans Créations ne dépend pas du récit.
  assert.equal(label({ ...bare, data: normalizeConte({ recit: 'libre', season: [{ id: 'a', title: '' }] }) }, { ep_id: 'a' }), 'Épisode 1')
})

test('scriptParts : 3 ou 5 min pour un conte en images, une partie par minute ; en clip, une seule partie de la durée du modèle', () => {
  const at = (minutes, seconds = 45) => ({ kind: 'conte', data: { format: { minutes, seconds } } })
  assert.deepEqual(scriptParts(at(5), 'stills'), { parts: [60, 60, 60, 60, 60], engine: 'stills' })
  assert.deepEqual(scriptParts(at(3), 'stills:George'), { parts: [60, 60, 60], engine: 'stills' })
  assert.deepEqual(scriptParts(at(8), 'stills').error.body, { error: 'duration_not_allowed', allowed: [180, 300] })
  assert.deepEqual(['happy-wan', 'kling-4', 'flux-3-max', undefined].map((m) => scriptParts(at(5), m).parts), [[45], [30], [20], [45]])
  assert.deepEqual(scriptParts({ kind: 'faceless', data: { format: { minutes: 10 } } }, 'stills').parts.length, 10)
})

test('GET épisodes conte : « Images + voix off » d’abord et par défaut (3 ou 5 min, George), un clip de 30 s en 480p, script de 15 000', async () => {
  const t = setup({}, { long: false })
  try {
    const id = await t.conte()
    const b = (await t.episodes(id)).body
    assert.equal(b.defaultModel, 'stills')
    assert.deepEqual(b.models.slice(0, 2).map((m) => [m.id, m.engine]), [['stills', 'stills'], ['happy-wan', 'clips']])
    assert.deepEqual([b.models[0].seconds, b.models[0].voiceDefault], [[180, 300], 'George'])
    assert.equal(b.models.find((m) => m.id === 'happy-wan').defaultResolution, '480p')
    assert.equal(b.quotes.stills['1K'].parts, 5)
    assert.equal(b.quotes.stills['1K'].ok, true)
    const { cost } = episodePlan({ modelId: 'happy-wan', resolution: '480p', seconds: 30 })
    assert.deepEqual(b.quotes['happy-wan']['480p'], { seconds: 30, cost, parts: 1, merges: 0, ok: true })
    assert.deepEqual(b.limits, { cost: 2000, parts: 30, clip: 600, script: 15000, stills: 80 })
    assert.equal((await t.setScript(id, 'é'.repeat(15000))).status, 200)
    assert.deepEqual((await t.setScript(id, 'x'.repeat(15001))).body, { error: 'script_too_long', max: 15000 })
    // La vidéo faceless garde Brian et ses quatre durées.
    const f = (await t.episodes(await t.faceless())).body
    assert.deepEqual([f.models[0].seconds, f.models[0].voiceDefault], [[180, 300, 480, 600], 'Brian'])
  } finally { t.restore() }
})

test('POST script et épisode conte en clips : la demande telle quelle, l’IA pour « Images + voix off » ; vidéo d’avant, 5 min en 480p → 7 clips réservés, 540,1 débités', async () => {
  const t = setup({}, { writer: true })
  try {
    await t.acct('/credit', { paymentId: 'pay-conte', amount: 400 })
    const id = await t.conte()
    // Un clip : la demande telle quelle, aucune IA.
    const s = await t.req(`/productions/${id}/episodes/ep1/script`, t.json('POST', {}))
    assert.equal(s.status, 200, JSON.stringify(s.body))
    assert.equal(t.fal.runs.length, 0)
    // Avec `stills` : le prompt « Images + voix off » du conte, une partie par minute.
    t.fal.script = () => ({ output: JSON.stringify({ refus: '', parties: Array.from({ length: 5 }, (_, i) => `(Leuk.)\nConteur : partie ${i + 1}.`) }) })
    const st = await t.req(`/productions/${id}/episodes/ep1/script`, t.json('POST', { model: 'stills' }))
    assert.equal(st.status, 200, JSON.stringify(st.body))
    assert.equal(t.fal.runs[0].system_prompt, SYSTEM_CONTE_STILLS_SCRIPT)
    assert.match(t.fal.runs[0].prompt, /en 5 parties/)
    // Lancement en clips animés.
    await t.setScript(id, Array.from({ length: 14 }, (_, i) => `(Image ${i + 1}.)\nConteur : phrase ${i + 1}.`).join('\n\n'))
    const r = await t.generate(id, { ...GO, requestId: 'conte-480p-1', expectedCost: 540.1 })
    assert.equal(r.status, 202, JSON.stringify(r.body))
    assert.equal(r.body.episode.parts.length, 7)
    assert.equal(r.body.cost, 540.1)
    const prompt = t.clips().map((c) => c.input.prompt).find((p) => p.includes('— partie 1 sur 7.'))
    assert.match(prompt, /^« Contes de la savane », conte 1 « Le secret » — partie 1 sur 7\./)
    assert.match(prompt, /Conte animé illustré/)
    assert.match(prompt, /Voix du conteur en français : une voix chaleureuse de conteur/)
    assert.doesNotMatch(prompt, /Vieux Moussa/)
    assert.doesNotMatch(prompt, /lèvres|aucun visage/)
    // Conteur bloqué par la modération : script refusé avant fal.
    const runs = t.fal.runs.length
    const bad = await t.conte({ narrator: { name: '', voice: 'nsfw' } })
    assert.deepEqual((await t.req(`/productions/${bad}/episodes/ep1/script`, t.json('POST', {}))).body, { error: 'moderation' })
    assert.equal(t.fal.runs.length, runs)
  } finally { t.restore() }
})

test('« Images + voix off » réservé à la vidéo faceless et au conte animé : podcast et série courte le refusent', async () => {
  const t = setup()
  try {
    for (const make of [t.podcast, t.drama]) {
      const id = await make()
      await t.setScript(id, SCRIPT)
      const b = (await t.episodes(id)).body
      assert.equal(b.defaultModel, 'happy-wan')
      assert.ok(b.models.every((m) => m.engine === 'clips'))
      assert.equal(b.allowedStills, undefined)
      assert.equal(b.quotes.stills, undefined)
      for (const model of ['stills', 'stills:George']) assert.deepEqual((await t.generate(id, { ...GO, model })).body, { error: 'unknown_model' })
    }
    assert.equal(t.fal.reqs.size, 0)
    assert.equal((await t.episodes(await t.conte())).body.defaultModel, 'stills')
  } finally { t.restore() }
})

/* Départ express (vidéo faceless et conte animé faits un par un, à partir d'une idée) ------------------------------------------ */

const IDEA = 'Leuk le lièvre malin rend l’eau du puits à tout le village.'

test('Départ express, scriptInput : une idée seule (ni nom, ni titre, ni concept) → rien de vide dans le prompt, podcast et série compris', () => {
  for (const [kind, normalize, unit, of] of [['conte', normalizeConte, 'Conte', 'du conte'], ['faceless', normalizeFaceless, 'Vidéo', 'de la vidéo']]) {
    const production = { kind, title: '  ', data: normalize({ season: [{ id: 'c1', title: '', summary: IDEA }] }) }
    for (const engine of ['clips', 'stills']) {
      const p = scriptInput(production, production.data.season[0], 1, [60, 60, 60], 'm', { engine }).prompt
      assert.ok(p.startsWith(`${unit} 1 : ${IDEA}\nDurée : 180 secondes, `), p)
      assert.ok(p.endsWith(`.\nÉcris les 3 parties ${of}.`), p) // la dernière ligne avant : le déroulé, pas un « Concept : » vide
      assert.doesNotMatch(p, /«\s*»|Concept|sans nom|Sans titre|(^|\n)(Recueil|Série) :/)
      assert.ok(p.split('\n').every((l) => l.trim() && !/:\s*$/.test(l)), p) // aucune ligne vide ni terminée par « : »
    }
    // Titre seul, titre et idée, nom et concept donnés : chacun à sa place, comme avant.
    const named = { kind, title: 'Ma collection', data: normalize({ concept: 'Un concept.', season: [{ id: 'c1', title: 'Le titre', summary: IDEA }] }) }
    assert.match(scriptInput(production, { title: 'Le titre', summary: '' }, 2, [60], 'm').prompt, new RegExp(`^${unit} 2 : « Le titre »\\.\\nDurée : `))
    const full = scriptInput(named, named.data.season[0], 1, [60], 'm').prompt
    assert.ok(full.startsWith(`${kind === 'conte' ? 'Recueil' : 'Série'} : Ma collection.\n${unit} 1 : « Le titre ». ${IDEA}\nDurée : `), full)
    assert.ok(full.includes('\nConcept :\nUn concept.\n') && full.endsWith(`\nÉcris la seule partie ${of}.`), full)
  }
  // Podcast et série courte : une idée seule suffit aussi, sans guillemets vides ni « Concept : » sans texte.
  const drama = scriptInput({ kind: 'drama', title: '', data: normalizeDrama({}) }, { title: '', summary: 'Awa part.' }, 1, [30], 'm').prompt
  assert.ok(drama.startsWith('Série : sans nom pour l’instant.\nÉpisode 1 : Awa part.\nDurée : '), drama)
  assert.match(drama, /\nDécors : libres\.\nTrès court, [^\n]+\nÉcris la seule partie de l'épisode\.$/)
  const podcast = scriptInput({ kind: 'podcast', title: '', data: normalizePodcast({}) }, { title: 'Le riz', summary: '' }, 1, [45], 'm').prompt
  assert.ok(podcast.startsWith('Émission : sans nom pour l’instant.\nÉpisode 1 : « Le riz ».\nDurée : '), podcast)
  assert.match(podcast, /\nDéroulé de l'émission : Le thé \(5 s\) ; [^\n]+ \(durées indicatives, à ramener à 45 secondes en tout\)\.\nTrès court, [^\n]+\nÉcris la seule partie de l'épisode\.$/)
  assert.match(scriptInput({ kind: 'drama', title: '', data: normalizeDrama({ concept: 'Un secret.' }) }, { title: '', summary: 'x' }, 1, [30], 'm').prompt, /\nPitch :\nUn secret\.\nTrès court/)
})

test('Départ express, titre proposé avec le script : demandé par tous les prompts ; parseScript le rend nettoyé, 70 caractères au plus, 60 pour une série', () => {
  assert.equal(SCRIPT_TITLE_MAX, 70)
  for (const sys of [SYSTEM_FACELESS_SCRIPT, SYSTEM_FACELESS_STILLS_SCRIPT, SYSTEM_CONTE_SCRIPT, SYSTEM_CONTE_STILLS_SCRIPT]) {
    assert.match(sys, /\n- "titre" : le titre d[eu] (la vidéo|conte), [^\n]*70 caractères au plus[^\n]*reprends-le tel quel\.\n/)
    assert.ok(sys.endsWith('{"refus": "", "titre": "…", "parties": ["…", "…"]}'), sys.slice(-80))
  }
  for (const [sys, max] of [[SYSTEM_PODCAST_SCRIPT, 70], [SYSTEM_DRAMA_SCRIPT, 60]]) {
    assert.match(sys, new RegExp(`\\n- "titre" : le titre de l'épisode, [^\\n]*${max} caractères au plus[^\\n]*reprends-le tel quel\\.\\n`))
    assert.ok(sys.endsWith('{"refus": "", "titre": "…", "parties": ["…", "…"]}'))
  }
  assert.deepEqual(['podcast', 'drama', 'faceless', 'conte'].map(scriptTitleMax), [70, 60, 70, 70])
  const out = (titre, extra = {}) => JSON.stringify({ refus: '', titre, parties: ['A', 'B'], ...extra })
  const script = '[Partie 1]\nA\n\n[Partie 2]\nB'
  // Une ligne, sans « @ », sans guillemets d'encadrement, sans numéro en tête (ceux du conte avec `numbered`).
  assert.deepEqual(parseScript(out(' « Conte 3 : Leuk et\nle puits @magique » '), { n: 2, numbered: NUMBERED_CONTE }), { script, title: 'Leuk et le puits magique' })
  assert.deepEqual(parseScript(out('Vidéo 2 - "Mansa Musa, l’or du Mali"'), { n: 2 }), { script, title: 'Mansa Musa, l’or du Mali' })
  assert.deepEqual(parseScript(out('Histoire 2 : la suite'), { n: 2 }), { script, title: 'Histoire 2 : la suite' }) // hors du conte, pas un numéro
  const long = parseScript(out(`Le très long titre ${'du conte de la savane '.repeat(6)}`), { n: 2 }).title
  assert.ok([...long].length <= 70 && long.endsWith('…') && !long.includes('\n'), long)
  assert.ok([...parseScript(JSON.stringify({ titre: 'Le secret de la famille '.repeat(6), parties: ['A'] }), { n: 1, titleMax: 60 }).title].length <= 60)
  // Rien d'utilisable : pas de clé `title` (les corps d'avant, mot pour mot).
  for (const titre of ['', '   ', '« »', '@', null, 12, ['Leuk'], { t: 'Leuk' }]) assert.deepEqual(parseScript(out(titre), { n: 2 }), { script }, JSON.stringify(titre))
  assert.deepEqual(parseScript(JSON.stringify({ parties: ['A', 'B'] }), { n: 2 }), { script })
  assert.deepEqual(parseScript(JSON.stringify({ refus: 'Personne réelle.', titre: 'Un titre', parties: [] }), { n: 2 }), { refused: 'Personne réelle.' })
})

test('Départ express, sans nom de série : clipPrompt et nom dans Créations prennent l’unité et son titre, jamais « Sans titre » ni « » vides ; podcast et série inchangés', () => {
  const tales = { kind: 'conte', title: ' ', data: normalizeConte({ season: [{ id: 'c1', title: 'Leuk et le puits', summary: IDEA }, { id: 'c2', title: '', summary: 'Bouki a faim.' }] }) }
  const [one, two] = tales.data.season
  const clip = (production, ep, epNumber, count) => clipPrompt({ production, ep, epNumber, index: 0, count, secs: 45, text: 'Conteur : Écoutez.' })
  assert.match(clip(tales, one, 1, 4), /^Conte 1 « Leuk et le puits » — partie 1 sur 4\.\nConte animé illustré/)
  assert.match(clip(tales, two, 2, 1), /^Conte 2\.\nConte animé illustré/)
  const videos = { kind: 'faceless', title: '', data: normalizeFaceless({ season: [{ id: 'v1', title: 'Mansa Musa', summary: 'x' }, { id: 'v2', title: '', summary: 'y' }] }) }
  assert.match(clip(videos, videos.data.season[0], 1, 1), /^Vidéo 1 « Mansa Musa »\.\nVidéo documentaire faceless/)
  assert.match(clip(videos, videos.data.season[1], 2, 3), /^Vidéo 2 — partie 1 sur 3\.\n/)
  for (const p of [clip(tales, one, 1, 4), clip(tales, two, 2, 1), clip(videos, videos.data.season[1], 2, 3)]) assert.doesNotMatch(p, /Sans titre|«\s*»/)
  assert.equal(label(tales, { ep_id: 'c1' }), 'Leuk et le puits · Épisode 1')
  assert.equal(label(tales, { ep_id: 'c2' }), 'Épisode 2')
  assert.equal(label(videos, { ep_id: 'v1' }), 'Mansa Musa · Vidéo 1')
  assert.equal(label(videos, { ep_id: 'v2' }), 'Vidéo 2')
  // Série nommée, podcast et série courte : comme avant.
  assert.match(clip({ ...tales, title: 'Contes de la savane' }, one, 1, 4), /^« Contes de la savane », conte 1 « Leuk et le puits » — partie 1 sur 4\.\n/)
  assert.equal(label({ ...tales, title: 'Contes de la savane' }, { ep_id: 'c1' }), 'Contes de la savane · Épisode 1')
  const drama = { kind: 'drama', title: '', data: normalizeDrama({ season: [{ id: 'ep1', title: 'Le secret', summary: 's' }] }) }
  assert.match(clipPrompt({ production: drama, ep: drama.data.season[0], epNumber: 1, index: 0, count: 1, secs: 30, text: 'Awa : Non !' }), /^« Sans titre », épisode 1 « Le secret »\.\n/)
  assert.equal(label(drama, { ep_id: 'ep1' }), 'Sans titre · Épisode 1')
  const podcast = { kind: 'podcast', title: '', data: normalizePodcast({ season: [{ id: 'ep1', title: '', summary: 's' }] }) }
  assert.match(clipPrompt({ production: podcast, ep: podcast.data.season[0], epNumber: 1, index: 0, count: 1, secs: 45, text: 'Awa : Bonjour.' }), /^« Sans titre », épisode 1\.\n/)
  assert.equal(label(podcast, { ep_id: 'ep1' }), 'Sans titre · Épisode 1')
  assert.equal(label(null, { ep_id: 'ep1' }), 'Sans titre · Épisode ep1')
})

test('Départ express, POST script (IA) : unité vide → 400 episode_empty ; une idée seule suffit ; titre rendu avec le script, jamais enregistré dans la production', async () => {
  const t = setup({}, { writer: true })
  try {
    const made = await createProduction(t.db, 'demo', { kind: 'conte', title: '', data: { season: [{ id: 'c-a1', title: '', summary: IDEA }, { id: 'c-a2', title: '   ', summary: '' }] } })
    const id = made.production.id
    const write = (ep, body = {}, pid = id) => t.req(`/productions/${pid}/episodes/${ep}/script`, t.json('POST', body))
    // Ni titre ni idée : rien à écrire, refusé avant fal et avant tout quota.
    const empty = await write('c-a2', { model: 'stills' })
    assert.deepEqual([empty.status, empty.body], [400, { error: 'episode_empty' }])
    assert.deepEqual((await write('c-a2', { async: true })).body, { error: 'episode_empty' })
    assert.equal(t.fal.runs.length, 0)
    // Une idée seule (ni nom, ni titre, ni concept) : écrit ; le titre proposé revient avec le script.
    const parts = Array.from({ length: 3 }, (_, i) => `(Leuk au bord du puits.)\nConteur : partie ${i + 1}.`)
    t.fal.script = () => ({ output: JSON.stringify({ refus: '', titre: '« Conte 1 : Leuk et le puits du village »', parties: parts }) })
    const r = await write('c-a1', { model: 'stills' })
    assert.equal(r.status, 200, JSON.stringify(r.body))
    assert.deepEqual(Object.keys(r.body).sort(), ['brief', 'episode', 'remaining', 'script', 'title'])
    assert.equal(r.body.title, 'Leuk et le puits du village')
    assert.equal(r.body.remaining, 29) // la demande vide n'a rien compté
    assert.match(r.body.script, /^\[Partie 1\]\n\(Leuk au bord du puits\.\)\nConteur : partie 1\./)
    assert.equal(r.body.episode.script, r.body.script)
    const sent = t.fal.runs[0]
    assert.equal(sent.system_prompt, SYSTEM_CONTE_STILLS_SCRIPT)
    assert.ok(sent.prompt.startsWith(`Conte 1 : ${IDEA}\nDurée : 180 secondes`), sent.prompt)
    assert.doesNotMatch(sent.prompt, /«\s*»|Concept|sans nom|Recueil/)
    // Le serveur n'écrit pas le titre : la production est telle quelle (le site le met dans sa saison).
    const kept = (await t.req(`/productions/${id}`)).body.production
    assert.deepEqual([kept.rev, kept.data.season[0].title, kept.data.season[0].summary], [made.production.rev, '', IDEA])
    // Pas de titre utilisable (absent, vide, ou refusé par la modération) : le corps d'avant, sans clé `title` ; le script est gardé.
    for (const titre of [undefined, '  ', 'nsfw']) {
      t.fal.script = () => ({ output: JSON.stringify({ refus: '', ...(titre === undefined ? {} : { titre }), parties: parts }) })
      const plain = await write('c-a1', { model: 'stills' })
      assert.deepEqual([plain.status, Object.keys(plain.body).sort()], [200, ['brief', 'episode', 'remaining', 'script']], String(titre))
    }
    // Podcast et série courte : le titre aussi, sans son numéro.
    const titled = (n, titre) => () => ({ output: JSON.stringify({ refus: '', titre, parties: Array.from({ length: n }, (_, i) => `Awa : partie ${i + 1}.`) }) })
    const all = ['brief', 'episode', 'remaining', 'script', 'title']
    t.fal.script = titled(2, 'Épisode 1 : La valise')
    const d = await write('ep1', {}, await t.drama())
    assert.deepEqual([d.status, Object.keys(d.body).sort(), d.body.title], [200, all, 'La valise'])
    t.fal.script = titled(4, 'Le prix du riz')
    const p = await write('ep1', {}, await t.podcast())
    assert.deepEqual([p.status, Object.keys(p.body).sort(), p.body.title], [200, all, 'Le prix du riz'])
  } finally { t.restore() }
})

/* `stale` par le script (vidéo faceless et conte animé) ------------------------------------------------------------------------ */

const TALE = Array.from({ length: 8 }, (_, i) => `(Image ${i + 1}.)\nConteur : phrase ${i + 1}.`).join('\n\n')
const PLAN3 = episodePlan({ modelId: 'happy-wan', resolution: '480p', seconds: 180 }) // conte de 3 min en clips : 4 clips, une fusion
const hashRow = (t, id) => t.db.raw.prepare('SELECT source_hash FROM episodes WHERE production_id = ?').get(id).source_hash
const oldHash = (ep) => createHash('sha256').update(`${ep.title}\n${ep.summary}`).digest('hex').slice(0, 16) // la formule d'avant
/**
 * Conte de 3 min lancé en clips ; `fail` : indice (ou indices) des clips qui échouent, `detail` : la raison donnée par fal
 * (« content_policy_violation » : refus du contenu). Rend l'épisode après la fin des clips.
 */
async function launchTale(t, { fail = null, detail, requestId = 'conte-stale-1' } = {}) {
  await t.acct('/credit', { paymentId: `pay-${requestId}`, amount: 1000 })
  const id = await t.conte({ format: { episodes: 6, minutes: 3 } })
  await t.setScript(id, TALE)
  const r = await t.generate(id, { ...GO, requestId, expectedCost: PLAN3.cost })
  assert.equal(r.status, 202, JSON.stringify(r.body))
  assert.equal(r.body.episode.stale, false)
  const failing = [fail].flat()
  for (const [i, p] of r.body.episode.parts.entries()) await t.finish(p.jobId, ...(failing.includes(i) ? ['FAILED', detail] : ['COMPLETED']))
  return { id, episode: await t.episode(id) }
}
/** Le conte dont les phrases des rangs donnés (1 à 8, deux par clip) sont réécrites ; même longueur : le découpage ne bouge pas. */
const taleWith = (...ranks) => ranks.reduce((s, k) => s.replace(`phrase ${k}.`, `parole ${k}.`), TALE)
/** Reprise à prix réduit d'un épisode en échec, menée jusqu'à la vidéo prête. */
async function resumeTale(t, id, requestId) {
  const failed = await t.episode(id)
  const r = await t.generate(id, { ...GO, requestId, expectedCost: failed.resume.cost })
  assert.deepEqual([r.status, r.body.mode], [202, 'resume'], JSON.stringify(r.body))
  for (const p of r.body.episode.parts.filter((x) => x.status !== 'done')) await t.finish(p.jobId)
  await t.finish((await t.episode(id)).merges[0].jobId)
  const now = await t.episode(id)
  assert.equal(now.status, 'ready')
  return now
}

test('stale par le script (conte en clips) : vidéo prête à jour ; script modifié après le lancement → stale ; remis ou relancé en entier → à jour', async () => {
  const t = setup()
  try {
    const { id, episode } = await launchTale(t)
    assert.match(hashRow(t, id), /^v2:[0-9a-f]{32}$/)
    await t.finish(episode.merges[0].jobId)
    let now = await t.episode(id)
    assert.deepEqual([now.status, now.stale], ['ready', false])
    // Le même script enregistré de nouveau (retours à la ligne Windows, espaces au bord) : toujours à jour.
    assert.equal((await t.setScript(id, `${TALE.replace(/\n/g, '\r\n')}\n  `)).body.episode.stale, false)
    // Script modifié après le lancement : la vidéo vient d'une version précédente, dès la réponse du PUT.
    assert.equal((await t.setScript(id, `${TALE}\n\nConteur : Et mon conte s’arrête là.`)).body.episode.stale, true)
    now = await t.episode(id)
    assert.deepEqual([now.status, now.stale], ['ready', true])
    // Remis tel qu'il était : de nouveau à jour. Titre ou idée changés : stale, comme avant.
    assert.equal((await t.setScript(id, TALE)).body.episode.stale, false)
    t.db.raw.prepare("UPDATE productions SET data = json_set(data, '$.season[0].summary', 'Une autre idée.') WHERE id = ?").run(id)
    assert.equal((await t.episode(id)).stale, true)
    // Relance complète avec le script modifié : l'empreinte est celle de ce qui est lancé.
    await t.setScript(id, `${TALE}\n\nConteur : Et mon conte s’arrête là.`)
    const before = hashRow(t, id)
    const fresh = await t.generate(id, { ...GO, requestId: 'conte-stale-2', expectedCost: PLAN3.cost, fresh: true })
    assert.deepEqual([fresh.status, fresh.body.mode, fresh.body.episode.stale], [202, 'fresh', false], JSON.stringify(fresh.body))
    assert.match(hashRow(t, id), /^v2:[0-9a-f]{32}$/)
    assert.notEqual(hashRow(t, id), before)
  } finally { t.restore() }
})

test('stale par le script (conte en clips) : une reprise n’est stale que si elle garde des clips faits d’un autre texte', async () => {
  const t = setup()
  try {
    // Clip refusé pour son contenu, seule sa partie modifiée (le chemin qu'impose part_refused) : tous les clips de la vidéo viennent
    // du texte actuel, elle est à jour.
    const refused = await launchTale(t, { fail: 2, detail: 'content_policy_violation' })
    assert.deepEqual(refused.episode.resume.refused, [2])
    assert.equal((await t.generate(refused.id, { ...GO, requestId: 'conte-stale-2', expectedCost: refused.episode.resume.cost })).body.error, 'part_refused')
    await t.setScript(refused.id, taleWith(5, 6))
    const edited = await t.episode(refused.id)
    assert.deepEqual([edited.resume.refused, edited.stale], [undefined, true]) // en échec, script modifié : stale jusqu'à la reprise
    let now = await resumeTale(t, refused.id, 'conte-stale-3')
    assert.deepEqual([now.status, now.stale], ['ready', false])
    assert.match(hashRow(t, refused.id), /^v2:[0-9a-f]{32}$/)
    // Script modifié entre l'échec et la reprise, clips gardés faits de l'ancien texte : la vidéo mêle deux versions.
    const mixed = await launchTale(t, { fail: 2, requestId: 'conte-stale-4' })
    assert.deepEqual([mixed.episode.status, mixed.episode.stale], ['failed', false])
    await t.setScript(mixed.id, taleWith(1, 2, 3, 4, 5, 6, 7, 8))
    assert.equal((await resumeTale(t, mixed.id, 'conte-stale-5')).stale, true)
    assert.match(hashRow(t, mixed.id), /^v2:mixed:[0-9a-f]{16}$/)
    // Relance complète d'une vidéo mêlée : à jour.
    const fresh = await t.generate(mixed.id, { ...GO, requestId: 'conte-stale-6', expectedCost: PLAN3.cost, fresh: true })
    assert.deepEqual([fresh.status, fresh.body.mode, fresh.body.episode.stale], [202, 'fresh', false], JSON.stringify(fresh.body))
    for (const p of fresh.body.episode.parts) await t.finish(p.jobId)
    await t.finish((await t.episode(mixed.id)).merges[0].jobId)
    assert.deepEqual([(await t.episode(mixed.id)).status, (await t.episode(mixed.id)).stale], ['ready', false])
    // Idée (résumé) modifiée entre l'échec et la reprise, clips gardés : stale aussi.
    const idea = await launchTale(t, { fail: 0, requestId: 'conte-stale-7' })
    t.db.raw.prepare("UPDATE productions SET data = json_set(data, '$.season[0].summary', 'Une autre idée.') WHERE id = ?").run(idea.id)
    assert.equal((await resumeTale(t, idea.id, 'conte-stale-8')).stale, true)
    assert.equal(hashRow(t, idea.id), MIXED)
    // Tous les clips en échec (panne, tous remboursés), script modifié : la reprise refait tout du texte actuel, à jour.
    const all = await launchTale(t, { fail: [0, 1, 2, 3], requestId: 'conte-stale-9' })
    assert.equal(all.episode.resume.parts, 4)
    await t.setScript(all.id, taleWith(1, 8))
    t.db.raw.prepare("UPDATE productions SET data = json_set(data, '$.season[0].summary', 'Une autre idée.') WHERE id = ?").run(all.id)
    assert.equal((await resumeTale(t, all.id, 'conte-stale-10')).stale, false)
    // Rien de changé : la reprise rend une vidéo à jour.
    const same = await launchTale(t, { fail: 2, requestId: 'conte-stale-11' })
    assert.equal((await resumeTale(t, same.id, 'conte-stale-12')).stale, false)
  } finally { t.restore() }
})

test('stale (conte en clips) : une reprise qui ne refait que la fusion garde l’empreinte ; titre changé puis remis → à jour', async () => {
  const t = setup()
  try {
    // Tous les clips faits du titre A, fusion en échec.
    const { id } = await launchTale(t)
    await t.finish((await t.episode(id)).merges[0].jobId, 'FAILED')
    const launched = hashRow(t, id)
    const title = t.db.raw.prepare("SELECT json_extract(data, '$.season[0].title') AS x FROM productions WHERE id = ?").get(id).x
    const retitle = (x) => t.db.raw.prepare("UPDATE productions SET data = json_set(data, '$.season[0].title', ?) WHERE id = ?").run(x, id)
    // Titre B, reprise de la seule fusion (aucun clip refait), de nouveau en échec : l’empreinte est celle du lancement (titre A).
    retitle('Un autre titre')
    const failed = await t.episode(id)
    assert.deepEqual([failed.status, failed.stale], ['failed', true])
    const r = await t.generate(id, { ...GO, requestId: 'conte-merge-2', expectedCost: failed.resume.cost })
    assert.deepEqual([r.status, r.body.mode], [202, 'resume'], JSON.stringify(r.body))
    assert.equal(hashRow(t, id), launched)
    await t.finish((await t.episode(id)).merges[0].jobId, 'FAILED')
    // Titre A remis, la fusion réussit : la vidéo est faite des clips du titre A et du script actuel, à jour.
    retitle(title)
    const now = await resumeTale(t, id, 'conte-merge-3')
    assert.deepEqual([now.status, now.stale], ['ready', false])
    assert.equal(hashRow(t, id), launched)
  } finally { t.restore() }
})

test('stale par le script (conte en clips) : script remis tel qu’il était après une reprise partielle → toujours stale', async () => {
  const t = setup()
  try {
    // Lancé avec S1, clips 2 et 3 en échec ; script S2 ; reprise : le clip 2 réussit (fait de S2), le 3 échoue de nouveau.
    const { id, episode } = await launchTale(t, { fail: [2, 3] })
    await t.setScript(id, taleWith(5, 6, 7, 8))
    const r = await t.generate(id, { ...GO, requestId: 'conte-stale-13', expectedCost: episode.resume.cost })
    assert.deepEqual([r.status, r.body.mode], [202, 'resume'], JSON.stringify(r.body))
    const redo = r.body.episode.parts.filter((x) => x.status !== 'done')
    assert.deepEqual(redo.map((x) => x.index), [2, 3])
    await t.finish(redo[0].jobId)
    await t.finish(redo[1].jobId, 'FAILED')
    // Les clips 0 et 1, gardés, ont le même texte dans S1 et S2 : rien n'est mêlé, l'exécution est celle de S2.
    let now = await t.episode(id)
    assert.deepEqual([now.status, now.stale], ['failed', false])
    // S1 remis, seconde reprise : le clip 3 est refait de S1, mais le clip 2 (gardé) vient de S2. La vidéo mêle deux versions.
    assert.equal((await t.setScript(id, TALE)).body.episode.stale, true)
    now = await resumeTale(t, id, 'conte-stale-14')
    assert.deepEqual([now.status, now.stale], ['ready', true])
    assert.equal((await t.setScript(id, taleWith(5, 6, 7, 8))).body.episode.stale, true) // aucun des deux textes ne l'efface
  } finally { t.restore() }
})

test('stale : une ligne d’avant (empreinte sans préfixe, titre et résumé seuls) ne devient pas stale ; série courte comprise', async () => {
  const t = setup()
  try {
    // Conte généré avant ce code : son empreinte est celle du titre et du résumé, sans préfixe.
    const { id, episode } = await launchTale(t)
    await t.finish(episode.merges[0].jobId)
    const old = oldHash(SEASON[0])
    t.db.raw.prepare('UPDATE episodes SET source_hash = ? WHERE production_id = ?').run(old, id)
    assert.deepEqual([(await t.episode(id)).status, (await t.episode(id)).stale], ['ready', false])
    // Comparée avec l'ancienne formule : le script ne compte pas pour elle ; le titre, si, comme avant.
    assert.equal((await t.setScript(id, `${TALE}\n\nConteur : Fin.`)).body.episode.stale, false)
    t.db.raw.prepare("UPDATE productions SET data = json_set(data, '$.season[0].title', 'Autre titre') WHERE id = ?").run(id)
    assert.equal((await t.episode(id)).stale, true)
    // En échec avant ce code, reprise après sans rien changer : à jour (l'empreinte devient celle du script actuel).
    const failed = await launchTale(t, { fail: 1, requestId: 'conte-stale-20' })
    t.db.raw.prepare('UPDATE episodes SET source_hash = ? WHERE production_id = ?').run(old, failed.id)
    assert.equal((await t.episode(failed.id)).stale, false)
    assert.equal((await resumeTale(t, failed.id, 'conte-stale-21')).stale, false)
    assert.match(hashRow(t, failed.id), /^v2:[0-9a-f]{32}$/)
    // En échec avant ce code, script modifié, reprise : les clips gardés (empreinte de leur texte, la même formule qu'avant) viennent
    // de l'ancien script, la vidéo mêle deux versions. Pas de stale avant la reprise (ancienne formule), stale après.
    for (const [k, was] of [[22, old], [24, null]]) {
      const before = await launchTale(t, { fail: 1, requestId: `conte-stale-${k}` })
      t.db.raw.prepare('UPDATE episodes SET source_hash = ? WHERE production_id = ?').run(was, before.id)
      await t.setScript(before.id, taleWith(1, 3, 4, 5))
      assert.equal((await t.episode(before.id)).stale, false, String(was))
      assert.equal((await resumeTale(t, before.id, `conte-stale-${k + 1}`)).stale, true, String(was))
    }
    // Même chose quand seule la fusion avait échoué (la reprise ne refait aucun clip) : l'empreinte d'avant, qui ignore le script,
    // n'est pas gardée telle quelle ; tous les clips viennent de l'ancien script, la vidéo est stale.
    const merged = await launchTale(t, { requestId: 'conte-stale-26' })
    await t.finish((await t.episode(merged.id)).merges[0].jobId, 'FAILED')
    t.db.raw.prepare('UPDATE episodes SET source_hash = ? WHERE production_id = ?').run(old, merged.id)
    await t.setScript(merged.id, taleWith(1, 3, 4, 5))
    assert.equal((await t.episode(merged.id)).stale, false)
    assert.equal((await resumeTale(t, merged.id, 'conte-stale-27')).stale, true)
    assert.match(hashRow(t, merged.id), /^v2:mixed:[0-9a-f]{16}$/)

    // Série courte : la description et le script, sans le titre ; une ligne d'avant garde l'ancienne formule.
    const d = await t.drama()
    await t.setScript(d, SCRIPT)
    const ep = (await t.generate(d, { ...GO, requestId: 'drama-stale-1' })).body.episode
    assert.match(hashRow(t, d), /^v3:[0-9a-f]{32}$/)
    await t.finish(ep.parts[0].jobId)
    await t.finish(ep.parts[1].jobId, 'FAILED')
    const retitle = (title) => t.db.raw.prepare("UPDATE productions SET data = json_set(data, '$.season[0].title', ?) WHERE id = ?").run(title, d)
    retitle('Le grand secret')
    assert.equal((await t.episode(d)).stale, false)
    assert.equal((await t.setScript(d, `${SCRIPT}\nAwa : Adieu.`)).body.episode.stale, true)
    assert.equal((await resumeTale(t, d, 'drama-stale-2')).stale, false) // la reprise prend l'empreinte du moment
    t.db.raw.prepare('UPDATE episodes SET source_hash = ? WHERE production_id = ?').run(oldHash({ ...SEASON[0], title: 'Le grand secret' }), d)
    assert.equal((await t.setScript(d, SCRIPT)).body.episode.stale, false)
    retitle('Autre')
    assert.equal((await t.episode(d)).stale, true)
  } finally { t.restore() }
})

const mixedSetup = async (t) => {
  // Clip 1 en échec. Sections 0 et 1 modifiées (phrases 1 et 3), reprise : le clip 0 gardé vient d'un autre texte → mixed:<src> ;
  // le clip 1 est refait de taleWith(1, 3) ; la fusion échoue.
  const { id, episode } = await launchTale(t, { fail: 1 })
  await t.setScript(id, taleWith(1, 3))
  const r = await t.generate(id, { ...GO, requestId: 'conte-mixed-2', expectedCost: episode.resume.cost })
  assert.deepEqual([r.status, r.body.mode], [202, 'resume'], JSON.stringify(r.body))
  for (const p of r.body.episode.parts.filter((x) => x.status !== 'done')) await t.finish(p.jobId)
  await t.finish((await t.episode(id)).merges[0].jobId, 'FAILED')
  assert.match(hashRow(t, id), /^v2:mixed:[0-9a-f]{16}$/)
  return id
}

test('stale (conte en clips) : vidéo mêlée, section 0 remise, reprise de la seule fusion → à jour', async () => {
  const t = setup()
  try {
    const id = await mixedSetup(t)
    await t.setScript(id, taleWith(3)) // clip 0 = TALE, clip 1 = taleWith(3) : tous les clips faits du script actuel
    const now = await resumeTale(t, id, 'conte-mixed-3')
    assert.deepEqual([now.status, now.stale], ['ready', false])
  } finally { t.restore() }
})

test('stale (conte en clips) : vidéo mêlée, texte ramené au lancement (clip 1 diffère) → stale', async () => {
  const t = setup()
  try {
    const id = await mixedSetup(t)
    await t.setScript(id, TALE)
    const now = await resumeTale(t, id, 'conte-mixed-3')
    assert.deepEqual([now.status, now.stale], ['ready', true])
    assert.equal((await t.setScript(id, taleWith(1, 3))).body.episode.stale, true)
    assert.equal((await t.setScript(id, taleWith(3))).body.episode.stale, true)
  } finally { t.restore() }
})

test('stale (conte en clips) : vidéo mêlée, texte remis, titre changé pendant une reprise de fusion puis remis', async () => {
  const t = setup()
  try {
    const id = await mixedSetup(t)
    const title = t.db.raw.prepare("SELECT json_extract(data, '$.season[0].title') AS x FROM productions WHERE id = ?").get(id).x
    const retitle = (x) => t.db.raw.prepare("UPDATE productions SET data = json_set(data, '$.season[0].title', ?) WHERE id = ?").run(x, id)
    await t.setScript(id, taleWith(3))
    retitle('Autre')
    const f = await t.episode(id)
    const r2 = await t.generate(id, { ...GO, requestId: 'conte-mixed-3', expectedCost: f.resume.cost })
    assert.equal(r2.status, 202, JSON.stringify(r2.body))
    await t.finish((await t.episode(id)).merges[0].jobId, 'FAILED')
    retitle(title)
    const now = await resumeTale(t, id, 'conte-mixed-4')
    assert.deepEqual([now.status, now.stale], ['ready', false])
  } finally { t.restore() }
})

test('fichiers joints en clips (vidéo faceless, animation) : références de chaque clip, citées ; même prix ; refusés par un modèle qui n’en prend pas, et au podcast', async () => {
  const t = setup()
  try {
    await t.acct('/credit', { paymentId: 'pay-files', amount: 1400 })
    const id = await t.faceless({ format: { episodes: 6, minutes: 3 } })
    const secs = splitSecs(180, findEpisodeModel('happy-wan').caps.duration)
    await t.setScript(id, secs.map((s, k) => facelessPart(k + 1, 300)).join('\n\n'))
    const files = [{ kind: 'image', url: 'https://v3.fal.media/files/a.jpg' }, { kind: 'audio', url: 'https://v3.fal.media/files/b.mp3' }, { kind: 'image', url: 'https://v3.fal.media/files/c.jpg' }]
    const cost = episodePlan({ modelId: 'happy-wan', resolution: '480p', seconds: 180 }).cost
    const go = { requestId: 'fichiers-0001', resolution: '480p', expectedCost: cost, files }
    assert.equal((await t.generate(id, { ...go, model: 'wan-3', expectedCost: 1 })).body.error, 'references_unsupported')
    const r = await t.generate(id, { ...go, model: 'happy-wan' })
    assert.equal(r.status, 202, JSON.stringify(r.body))
    assert.equal(r.body.cost, cost)
    for (const x of t.fal.reqs.values()) {
      assert.deepEqual(x.input.reference_image_urls, [files[0].url, files[2].url])
      assert.deepEqual(x.input.reference_audio_urls, [files[1].url])
      assert.match(x.input.prompt, /Images fournies .* : Image 1, Image 2\./)
      assert.match(x.input.prompt, /Son fourni.* : Audio 1\./)
    }
    const before = t.fal.reqs.size
    const conte = await t.conte({ format: { episodes: 6, minutes: 3 } })
    await t.setScript(conte, secs.map((s, k) => facelessPart(k + 1, 300)).join('\n\n'))
    const tale = await t.generate(conte, { ...go, requestId: 'fichiers-0002', model: 'happy-wan' })
    assert.equal(tale.status, 202, JSON.stringify(tale.body))
    const sent = [...t.fal.reqs.values()].slice(before)
    assert.ok(sent.length > 0 && sent.every((x) => x.input.reference_image_urls.length === 2 && x.input.reference_audio_urls.length === 1))
    const show = await t.podcast({ format: { episodes: 6, minutes: 3 } })
    await t.setScript(show, secs.map((s, k) => facelessPart(k + 1, 300)).join('\n\n'))
    assert.equal((await t.generate(show, { ...go, requestId: 'fichiers-0003', model: 'happy-wan' })).body.error, 'invalid_references') // seulement les images de ses animateurs
  } finally { t.restore() }
})

/* Podcast en plusieurs séquences ----------------------------------------------------------------------------------------------- */

const SEQ = (n) => Array.from({ length: n }, (_, i) => `[Partie ${i + 1}]\nAwa : Réplique numéro ${i + 1}.`).join('\n\n')
// Des séquences de 20 s : le solde offert (240) suffit à l'épisode et à deux séquences refaites. Le modèle ferait 40 s en un clip.
const seqCost = (n) => episodePlan({ modelId: 'happy-wan', resolution: '480p', seconds: 20 * n, clips: n }).cost
/** Un podcast de `n` séquences, prêt : { id, run, jobs } (`jobs` : un clip par séquence). */
async function readyPodcast(t, n, format = {}) {
  const id = await t.podcast({ format: { episodes: 6, seconds: 20, sequences: n, ...format } })
  await t.setScript(id, SEQ(n))
  const r = await t.generate(id, { requestId: `seq-${n}-0001`, model: 'happy-wan', resolution: '480p', expectedCost: seqCost(n) })
  assert.equal(r.status, 202, JSON.stringify(r.body))
  const jobs = r.body.episode.parts.map((p) => p.jobId)
  for (const j of jobs) await t.finish(j)
  await t.finish((await t.episode(id)).merges[0].jobId)
  const ep = await t.episode(id)
  assert.equal(ep.status, 'ready')
  return { id, jobs, ep }
}
const REDO = Math.round((seqCost(1) + 0.4) * 10) / 10 // un clip et la fusion

test('séquences : devis, script en autant de parties, un clip chacune puis une fusion ; une seule séquence reste un clip seul', async () => {
  const t = setup({}, { long: false })
  try {
    const one = await t.podcast({ format: { seconds: 45 } })
    const alone = (await t.episodes(one)).body.quotes['happy-wan']['480p']
    assert.deepEqual([alone.seconds, alone.parts, alone.merges, alone.cost], [45, 1, 0, 80.9])
    const id = await t.podcast({ format: { seconds: 45, sequences: 2 } })
    const q = (await t.episodes(id)).body.quotes
    assert.deepEqual(q['happy-wan']['480p'], { seconds: 90, cost: 162.2, parts: 2, merges: 1, ok: true })
    assert.deepEqual([q['kling-4']['720p'].seconds, q['kling-4']['720p'].parts], [60, 2]) // 30 s par clip au plus
    // 2 × 20 s : deux clips, même si le modèle ferait 40 s d'un coup.
    const short = (await t.episodes(await t.podcast({ format: { seconds: 20, sequences: 2 } }))).body.quotes['happy-wan']['480p']
    assert.deepEqual([short.seconds, short.parts, short.merges], [40, 2, 1])
    const dear = (await t.episodes(await t.podcast({ format: { seconds: 45, sequences: 6 } }))).body.quotes['kling-4-5']['1080p']
    assert.equal(dear.error, 'too_expensive')
    const p = { kind: 'podcast', title: 'Le Grin', data: normalizePodcast({ format: { seconds: 45, sequences: 4 } }) }
    assert.deepEqual(scriptParts(p, 'happy-wan'), { parts: [45, 45, 45, 45], engine: 'clips' })
    assert.deepEqual(scriptParts({ ...p, data: normalizePodcast({}) }, 'happy-wan').parts, [45])
    // Changer le nombre de séquences demande un autre script ; une seule garde l'empreinte d'avant.
    const brief = (format) => scriptBrief({ kind: 'podcast', data: normalizePodcast({ format }), ep: { summary: 'x' }, modelId: 'happy-wan' })
    assert.notEqual(brief({ sequences: 2 }), brief({}))
    assert.equal(brief({ sequences: 1 }), brief({}))
  } finally { t.restore() }
})

test('séquences : épisode prêt, ses séquences rendues avec leur durée ; un script en autant de parties reste valable', async () => {
  const t = setup({}, { long: false })
  try {
    const { id, ep } = await readyPodcast(t, 2)
    assert.deepEqual(ep.parts, [{ index: 0, secs: 20, status: 'done' }, { index: 1, secs: 20, status: 'done' }])
    assert.deepEqual([ep.run.seconds, ep.run.sequences, ep.stale], [40, 2, false])
    const [a, b] = t.clips().map((c) => c.input.prompt).sort((x, y) => /partie 2/.test(x) - /partie 2/.test(y))
    assert.match(a, /partie 1 sur 2[\s\S]*Réplique numéro 1/)
    assert.match(b, /partie 2 sur 2[\s\S]*Réplique numéro 2/)
    const { body } = await t.episodes(id)
    assert.notEqual(readBrief(body.briefs.ep1, body.episodes[0].script).brief, '?')
  } finally { t.restore() }
})

test('séquence refaite : un clip et la fusion, l’ancienne vidéo gardée jusqu’à la nouvelle ; les autres clips ne sont pas repayés', async () => {
  const t = setup({}, { long: false })
  try {
    const { id, jobs, ep } = await readyPodcast(t, 2)
    const before = await t.balance()
    // Refus sans débit : prix changé, rang inconnu, demande mal formée.
    assert.deepEqual([(await t.generate(id, { requestId: 'redo-00001', redo: 1, expectedCost: seqCost(2) })).body.error, (await t.generate(id, { requestId: 'redo-00002', redo: 2, expectedCost: REDO })).body.error,
      (await t.generate(id, { requestId: 'redo-00003', redo: 'x', expectedCost: REDO })).body.error], ['price_changed', 'run_mismatch', 'bad_request'])
    assert.equal(await t.balance(), before)
    // Réglages du podcast changés depuis : la séquence garde ceux de sa vidéo.
    const now = (await t.req(`/productions/${id}`)).body.production
    await t.req(`/productions/${id}`, t.json('PATCH', { rev: now.rev, data: { ...now.data, format: { ...now.data.format, sequences: 4, seconds: 45, ratio: '9:16' } } }))
    await t.setScript(id, SEQ(2).replace('numéro 2', 'toute neuve'))
    assert.equal((await t.episode(id)).stale, true)
    const r = await t.generate(id, { requestId: 'redo-00004', redo: 1, expectedCost: REDO })
    assert.equal(r.status, 202, JSON.stringify(r.body))
    assert.deepEqual([r.body.mode, r.body.cost, r.body.episode.status, r.body.episode.redo, r.body.episode.video.url], ['redo', REDO, 'busy', 1, ep.video.url])
    assert.equal(Math.round((before - (await t.balance())) * 10) / 10, REDO)
    assert.deepEqual(r.body.episode.parts.map((p) => p.status), ['done', 'queued'])
    assert.deepEqual([r.body.episode.run.id, r.body.episode.run.seconds, r.body.episode.run.ratio], [ep.run.id, 40, '16:9'])
    const sent = t.clips().at(-1).input
    assert.match(sent.prompt, /partie 2 sur 2[\s\S]*toute neuve/)
    assert.match(sent.prompt, /format horizontal/)
    // Une lecture pendant la génération ne rend pas l'épisode prêt avec l'ancienne vidéo.
    assert.equal((await t.episode(id)).status, 'busy')
    await t.finish(r.body.episode.parts[1].jobId)
    assert.deepEqual(t.merges().at(-1).input.video_urls, [jobs[0], r.body.episode.parts[1].jobId].map((j) => `http://api/files/outputs/demo/${j}/0.mp4`))
    await t.finish((await t.episode(id)).merges[0].jobId)
    const done = await t.episode(id)
    assert.deepEqual([done.status, done.stale, done.failure, 'redo' in done], ['ready', false, null, false])
    assert.notEqual(done.video.url, ep.video.url)
    assert.equal(done.cost, Math.round((seqCost(2) + REDO) * 10) / 10)
    assert.equal(Math.round((before - (await t.balance())) * 10) / 10, REDO)
  } finally { t.restore() }
})

test('séquence refaite sans succès : remboursée, l’épisode revient à sa vidéo ; un nouvel essai repart de zéro', async () => {
  const t = setup({}, { long: false })
  try {
    const { id, jobs, ep } = await readyPodcast(t, 2)
    const before = await t.balance()
    const go = (n, redo) => t.generate(id, { requestId: `redo-1000${n}`, redo, expectedCost: REDO })
    const r = await go(1, 0)
    await t.finish(r.body.episode.parts[0].jobId, 'FAILED')
    const back = await t.episode(id)
    assert.deepEqual([back.status, back.failure, back.failedPart, back.video.url, back.stale, back.cost], ['ready', 'part_failed', 0, ep.video.url, false, seqCost(2)])
    assert.equal(await t.balance(), before) // clip et fusion réservée rendus
    // Une autre séquence : le clip raté n'est ni repris ni bloquant, c'est celui d'avant qui est recollé.
    const other = await go(2, 1)
    assert.equal(other.status, 202, JSON.stringify(other.body))
    assert.deepEqual(other.body.episode.parts.map((p) => p.status), ['done', 'queued'])
    await t.finish(other.body.episode.parts[1].jobId)
    assert.equal(t.merges().at(-1).input.video_urls[0], `http://api/files/outputs/demo/${jobs[0]}/0.mp4`)
    await t.finish((await t.episode(id)).merges[0].jobId)
    assert.deepEqual([(await t.episode(id)).status, (await t.episode(id)).failure], ['ready', null])
    // La même encore : une nouvelle tentative part vraiment.
    const n = t.clips().length
    const again = await go(3, 0)
    assert.deepEqual([again.status, t.clips().length], [202, n + 1])
  } finally { t.restore() }
})

test('séquence refaite, collage en échec : seule la fusion est à reprendre, le nouveau clip est gardé', async () => {
  const t = setup({}, { long: false })
  try {
    const { id } = await readyPodcast(t, 2)
    const r = await t.generate(id, { requestId: 'redo-20001', redo: 1, expectedCost: REDO })
    const clip = r.body.episode.parts[1].jobId
    await t.finish(clip)
    await t.finish((await t.episode(id)).merges[0].jobId, 'FAILED')
    const failed = await t.episode(id)
    assert.deepEqual([failed.status, failed.failure, failed.resume.cost, failed.resume.parts], ['failed', 'merge_failed', 0.4, 0])
    const again = await t.generate(id, { requestId: 'redo-20002', model: 'happy-wan', resolution: '480p', expectedCost: 0.4 })
    assert.deepEqual([again.status, again.body.mode], [202, 'resume'], JSON.stringify(again.body))
    assert.equal(t.merges().at(-1).input.video_urls[1], `http://api/files/outputs/demo/${clip}/0.mp4`)
    await t.finish(again.body.episode.merges[0].jobId)
    const done = await t.episode(id)
    assert.deepEqual([done.status, done.stale], ['ready', false])
  } finally { t.restore() }
})

test('séquence refaite : refusée si une autre n’est plus dans R2, si l’épisode n’a qu’un clip, ou n’est pas prêt ; solde trop court : rien ne change', async () => {
  const t = setup({}, { long: false })
  try {
    const { id, jobs, ep } = await readyPodcast(t, 2)
    const redo = (body) => t.generate(id, { requestId: 'redo-30001', redo: 1, expectedCost: REDO, ...body })
    t.objects.delete(`outputs/demo/${jobs[0]}/0.mp4`)
    assert.equal((await redo()).body.error, 'parts_missing')
    const same = await t.episode(id)
    assert.deepEqual([same.status, same.video.url], ['ready', ep.video.url])
    const solo = await t.podcast({ format: { seconds: 45 } })
    await t.setScript(solo, 'Awa : Bonjour.')
    assert.equal((await t.generate(solo, { requestId: 'redo-30002', redo: 0, expectedCost: REDO })).body.error, 'run_mismatch')
  } finally { t.restore() }
})

test('séquence refaite, une autre disparue de R2 pendant ce temps : on attend le nouveau clip ; raté, l’épisode garde sa vidéo', async () => {
  const t = setup({}, { long: false })
  try {
    const { id, jobs, ep } = await readyPodcast(t, 2)
    const before = await t.balance()
    const r = await t.generate(id, { requestId: 'redo-40001', redo: 1, expectedCost: REDO })
    t.objects.delete(`outputs/demo/${jobs[0]}/0.mp4`)
    t.db.raw.prepare('UPDATE episodes SET updated_at = updated_at - 3600000 WHERE production_id = ?').run(id)
    assert.equal((await t.episode(id)).status, 'busy')
    await t.finish(r.body.episode.parts[1].jobId, 'FAILED')
    const back = await t.episode(id)
    assert.deepEqual([back.status, back.failure, back.failedPart, back.video.url], ['ready', 'part_failed', 1, ep.video.url])
    assert.equal(await t.balance(), before)
  } finally { t.restore() }
})

test('séquence refaite : refusée avant tout débit si une autre n’a jamais été copiée dans R2', async () => {
  const t = setup({}, { long: false })
  try {
    const { id, jobs } = await readyPodcast(t, 2)
    const before = await t.balance()
    const key = `job:${jobs[0]}`
    const job = structuredClone(t.store.get(key))
    job.outputs[0] = { ...job.outputs[0], stored: false, key: undefined, url: 'https://fal.media/r1.mp4' }
    t.store.set(key, job)
    assert.equal((await t.generate(id, { requestId: 'redo-50001', redo: 1, expectedCost: REDO })).body.error, 'parts_missing')
    assert.equal(await t.balance(), before)
  } finally { t.restore() }
})

test('lancement coupé avant le premier clip : la reprise fait toutes les séquences demandées, jamais une vidéo tronquée', async () => {
  const t = setup({}, { long: false })
  try {
    const id = await t.podcast({ format: { episodes: 6, seconds: 20, sequences: 2 } })
    await t.setScript(id, SEQ(2))
    t.db.raw.prepare(`UPDATE episodes SET status = 'failed', failure = 'lost', run_id = 'run-coupe', request_id = 'coupe-0002', model = 'happy-wan', resolution = '480p', ratio = '16:9', seconds = 40, updated_at = ? WHERE production_id = ?`).run(Date.now() - 3600000, id)
    const lost = await t.episode(id)
    assert.deepEqual([lost.status, lost.run.sequences, lost.resume.parts, lost.resume.cost], ['failed', 2, 2, seqCost(2)])
    const r = await t.generate(id, { requestId: 'coupe-0003', model: 'happy-wan', resolution: '480p', expectedCost: seqCost(2) })
    assert.deepEqual([r.status, r.body.mode, r.body.episode.parts.length, t.clips().length], [202, 'resume', 2, 2], JSON.stringify(r.body))
  } finally { t.restore() }
})

test('séquence refaite, Worker arrêté avant l’envoi : la lecture attend, puis l’épisode revient à sa vidéo', async () => {
  const t = setup({}, { long: false })
  try {
    const { id, ep } = await readyPodcast(t, 2)
    const row = t.db.raw.prepare('SELECT * FROM episodes WHERE production_id = ?').get(id)
    t.db.raw.prepare(`UPDATE episodes SET status = 'busy', request_id = 'coupe-0001', source_hash = 'v3:neuve<' || source_hash, updated_at = ? WHERE production_id = ?`).run(Date.now(), id)
    assert.equal((await t.episode(id)).status, 'busy')
    t.db.raw.prepare('UPDATE episodes SET updated_at = 1 WHERE production_id = ?').run(id)
    const back = await t.episode(id)
    assert.deepEqual([back.status, back.failure, back.video.url], ['ready', 'lost', ep.video.url])
    assert.equal(t.db.raw.prepare('SELECT source_hash AS h FROM episodes WHERE production_id = ?').get(id).h, row.source_hash)
  } finally { t.restore() }
})
