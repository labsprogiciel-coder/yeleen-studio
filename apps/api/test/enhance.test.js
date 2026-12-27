import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Account } from '../src/account-do.js'
import app from '../src/index.js'
import { citedNames, cleanExisting, cleanOutput, enhanceInput, ENHANCE_MODEL, fitBrief, longBrief, parseRefs, parseShots, refsAllowed, refsHave, REFS_TIMEOUT, shotModel, SYSTEM_REFS, tokensOf } from '../src/enhance.js'

/** L'API avec le vrai Account (stockage en mémoire) et un faux fal (sa réponse peut être une promesse) ; `calls` : les appels faits à fal. */
function setup(fal, vars = {}) {
  const store = new Map()
  const storage = { get: async (k) => structuredClone(store.get(k)), put: async (k, v) => { store.set(k, structuredClone(v)) } }
  const account = new Account({ storage }, { ENV: 'dev' })
  const env = {
    FAL_KEY: 'test', ENV: 'dev', ALLOWED_ORIGINS: 'http://localhost:5174', ...vars,
    ACCOUNT: { idFromName: (n) => n, get: () => ({ fetch: (url, init) => account.fetch(new Request(url, init)) }) },
  }
  const calls = []
  const real = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), body: JSON.parse(init.body) })
    const r = await fal(String(url))
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200 })
  }
  const req = (body) => app.fetch(new Request('http://api/enhance', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), env)
  return { req, calls, env, restore: () => { globalThis.fetch = real } }
}

test('améliorer : appel direct au modèle de texte, texte nettoyé, quota décompté', async () => {
  const t = setup(() => ({ body: { output: '« Une femme vend des beignets dorés au marché de Ouagadougou, lumière du matin, travelling lent. »' } }))
  try {
    const res = await t.req({ text: 'une femme vend des beignets', kind: 'video', modelId: 'kling-3-pro' })
    const out = await res.json()
    assert.equal(res.status, 200)
    assert.equal(out.text, 'Une femme vend des beignets dorés au marché de Ouagadougou, lumière du matin, travelling lent.')
    assert.equal(out.remaining, 29)
    assert.equal(t.calls[0].url, 'https://fal.run/openrouter/router')
    assert.equal(t.calls[0].body.model, ENHANCE_MODEL)
    assert.equal(t.calls[0].body.reasoning, true) // sans elle, le modèle refuse l'appel (422)
    assert.match(t.calls[0].body.prompt, /Kling 3\.0 Pro/)
  } finally { t.restore() }
})

test('améliorer : au-delà du quota du jour, refusé sans appeler fal', async () => {
  const t = setup(() => ({ body: { output: 'Un plan large.' } }), { MAX_ENHANCE_PER_DAY: '2' })
  try {
    assert.equal((await t.req({ text: 'un plan', kind: 'image' })).status, 200)
    assert.equal((await t.req({ text: 'un plan', kind: 'image' })).status, 200)
    const res = await t.req({ text: 'un plan', kind: 'image' })
    assert.equal(res.status, 429)
    assert.deepEqual(await res.json(), { ok: false, error: 'daily_limit', max: 2 })
    assert.equal(t.calls.length, 2)
  } finally { t.restore() }
})

test('améliorer : un échec de fal ne compte pas dans le quota', async () => {
  let fail = 2
  const t = setup(() => (fail === 2 ? { status: 500, body: { detail: 'boom' } }
    : fail === 1 ? { body: { output: 'Un plan.', error: 'upstream' } } : { body: { output: 'Un plan large.' } }), { MAX_ENHANCE_PER_DAY: '1' })
  try {
    assert.equal((await t.req({ text: 'un plan', kind: 'image' })).status, 502)
    fail = 1 // réponse 200 mais `error` rempli : un échec aussi
    assert.equal((await t.req({ text: 'un plan', kind: 'image' })).status, 502)
    fail = 0
    assert.equal((await t.req({ text: 'un plan', kind: 'image' })).status, 200)
  } finally { t.restore() }
})

test('améliorer : texte trop court ou refusé par la modération, sans appel', async () => {
  const t = setup(() => ({ body: { output: 'x' } }))
  try {
    assert.equal((await t.req({ text: 'ab' })).status, 400)
    assert.equal((await t.req({ text: 'une scène nsfw' })).status, 422)
    assert.equal(t.calls.length, 0)
  } finally { t.restore() }
})

test('nettoyage : préfixe et guillemets retirés, références @ gardées', () => {
  assert.equal(cleanOutput('Instruction réécrite : "Un plan large."', 'un plan'), 'Un plan large.')
  assert.equal(cleanOutput('@Image1 marche dans la rue.', '@Image1 marche @Image2'), '@Image1 marche dans la rue. @Image2')
  assert.equal(cleanOutput('   ', 'un plan'), null)
  // Guillemets de toute la réponse retirés, ou restés seuls ; ceux d'une réplique gardés par deux.
  for (const [given, want] of [['« Un plan. »', 'Un plan.'], ['“Un plan.”', 'Un plan.'], ['"Un plan.', 'Un plan.'], ['Un plan. »', 'Un plan.'], ['« Awa dit : « Oui ! » »', 'Awa dit : « Oui ! »'], ['"Awa dit : « Oui ! »"', 'Awa dit : « Oui ! »'],
    ['Awa dit : « Oui ! »', 'Awa dit : « Oui ! »'], ['« Oui ! » lance Awa.', '« Oui ! » lance Awa.'], ['« Oui ! » dit Awa. « Non ! »', '« Oui ! » dit Awa. « Non ! »'], ['Awa dit : "Oui !"', 'Awa dit : "Oui !"']]) assert.equal(cleanOutput(given, 'x'), want, given)
  assert.equal(cleanOutput('@Image10 marche.', '@Image1 marche'), '@Image10 marche. @Image1') // jeton entier, pas un préfixe
  const long = cleanOutput('x'.repeat(3000), 'un plan @Image1 @Video2')
  assert.equal(long.length, 2000)
  assert.ok(long.endsWith(' @Image1 @Video2'))
})

test('pièces jointes numérotées : « @Image 1 » et « @Image 12 » sont deux citations, numéro compris', () => {
  assert.deepEqual(tokensOf('@Image 1 et @Image 12, @Audio 2, @Vidéo 3 puis @marche-de-ouaga'), ['@Image 1', '@Image 12', '@Audio 2', '@Vidéo 3', '@marche-de-ouaga'])
})

test('nettoyage : @Image 2 perdu est rajouté, @Image 12 ne compte pas pour @Image 1', () => {
  assert.equal(cleanOutput('@Image 1 marche vers la mer.', '@Image 1 marche vers @Image 2'), '@Image 1 marche vers la mer. @Image 2')
  assert.equal(cleanOutput('@Image 12 sourit.', '@Image 1 sourit'), '@Image 12 sourit. @Image 1')
  assert.equal(cleanOutput('@Image sourit.', '@Image 1 sourit'), '@Image sourit. @Image 1') // numéro perdu : la citation revient en entier
  assert.equal(cleanOutput('@Image 1 sourit à @Image 2.', '@Image 2 et @Image 1'), '@Image 1 sourit à @Image 2.')
})

test('entrée : le modèle visé et ses limites sont décrits', () => {
  const v = enhanceInput({ text: 'un plan', kind: 'video', modelId: 'veo-3-1-lite' })
  assert.match(v.prompt, /Veo 3\.1 Lite, 8 s au plus par plan/)
  assert.match(enhanceInput({ text: 'un chat', kind: 'image', modelId: 'flux-3' }).prompt, /Image fixe, modèle Flux 3/)
  assert.ok(v.system_prompt.includes('@'))
})

test('voix off : script écrit à partir d’une idée, dans la langue choisie', async () => {
  const t = setup(() => ({ body: { output: 'Script : Envie de beignets chauds ? Chez Awa, au marché central, ils sortent de l’huile chaque matin. Passez nous voir !' } }))
  try {
    const res = await t.req({ text: 'beignets chez Awa, marché central, tous les matins', kind: 'voice', language: 'fr' })
    const out = await res.json()
    assert.equal(res.status, 200)
    assert.equal(out.text, 'Envie de beignets chauds ? Chez Awa, au marché central, ils sortent de l’huile chaque matin. Passez nous voir !')
    assert.match(t.calls[0].body.system_prompt, /voix off/)
    assert.match(t.calls[0].body.prompt, /20 à 30 secondes, en français/)
  } finally { t.restore() }
})

test('voix off : sans langue choisie (détection auto), aucune langue imposée', () => {
  const i = enhanceInput({ text: 'promo', kind: 'voice', language: 'auto' })
  assert.doesNotMatch(i.prompt, /, en /)
  assert.match(i.system_prompt, /n'invente ni prix/)
})

test('modèles : le texte d’un champ est précisé selon son rôle et la longueur de son exemple', async () => {
  const t = setup(() => ({ body: { output: 'pluie battante, éclairs au loin, ciel gris ardoise' } }))
  try {
    const res = await t.req({ text: 'orage', kind: 'template', workflowId: 'weather', field: 'weather' })
    assert.equal(res.status, 200)
    assert.equal((await res.json()).text, 'pluie battante, éclairs au loin, ciel gris ardoise')
    assert.match(t.calls[0].body.prompt, /Modèle « Météo à la carte »/)
    assert.match(t.calls[0].body.prompt, /Champ « Météo »/)
    assert.match(t.calls[0].body.prompt, /expression courte/)
  } finally { t.restore() }
})

test('modèles : un champ à garder tel quel ou inconnu est refusé sans appel ni quota', async () => {
  const t = setup(() => ({ body: { output: 'x' } }), { MAX_ENHANCE_PER_DAY: '1' })
  try {
    assert.deepEqual(await (await t.req({ text: 'le sac sur la table', kind: 'template', workflowId: 'replace-anything', field: 'text_prompt' })).json(), { error: 'not_enhanceable' })
    assert.equal((await t.req({ text: 'Dakar', kind: 'template', workflowId: 'city-journey', field: 'cities' })).status, 400)
    assert.equal((await t.req({ text: 'un logo', kind: 'template', workflowId: 'inconnu', field: 'prompt' })).status, 400)
    assert.equal(t.calls.length, 0)
    assert.equal((await t.req({ text: 'un logo de maquis', kind: 'template', workflowId: 'logo_maker', field: 'prompt' })).status, 200) // le quota est intact
  } finally { t.restore() }
})

test('plans : l’idée est découpée en plans pour un modèle multi-plans', async () => {
  const shots = [{ text: '@Awa ouvre son étal au lever du jour.', dur: 5 }, { text: 'Gros plan sur les beignets qui dorent.', dur: 3 }]
  const t = setup(() => ({ body: { output: `Voici :\n\`\`\`json\n${JSON.stringify(shots)}\n\`\`\`` } }))
  try {
    const res = await t.req({ text: '@Awa vend des beignets au marché', kind: 'shots', modelId: 'kling-3-pro' })
    assert.equal(res.status, 200)
    assert.deepEqual((await res.json()).plans, shots)
    assert.match(t.calls[0].body.prompt, /Kling 3\.0 Pro.*15 s au plus en tout/s)
  } finally { t.restore() }
})

test('plans : refusé sans appel pour un modèle à plan unique ; réponse illisible remboursée', async () => {
  const t = setup(() => ({ body: { output: 'pas de JSON ici' } }), { MAX_ENHANCE_PER_DAY: '1' })
  try {
    assert.equal((await t.req({ text: 'une idée', kind: 'shots', modelId: 'veo-3-1-lite' })).status, 400)
    assert.equal(t.calls.length, 0)
    assert.equal((await t.req({ text: 'une idée', kind: 'shots', modelId: 'kling-3-pro' })).status, 502)
    assert.equal((await t.req({ text: 'une idée', kind: 'shots', modelId: 'kling-3-pro' })).status, 502) // le quota a été rendu
  } finally { t.restore() }
})

test('plans : durées ramenées aux choix et à la durée maximale, références gardées', () => {
  const m = shotModel('kling-3-pro')
  const out = JSON.stringify([{ text: 'Plan un.', dur: 9 }, { text: 'Plan deux.', dur: 7 }, { text: 'Plan trois.', dur: 'x' }, { text: '', dur: 3 }, { text: 'Plan quatre.', dur: 2 }, { text: 'Plan cinq.', dur: 2 }])
  const ps = parseShots(out, 'idée avec @Image1', m)
  assert.equal(ps.length, 4)
  assert.ok(ps.reduce((n, p) => n + p.dur, 0) <= 15)
  assert.ok(ps.every((p) => [2, 3, 5, 8, 10].includes(p.dur)))
  assert.ok(ps[0].text.endsWith('@Image1'))
  assert.equal(parseShots('[{"text": "Un seul plan.", "dur": 5}]', 'x', m), null)
  assert.equal(shotModel('veo-3-1-lite'), null)
})

test('retouche d’image : l’instruction dit ce qui change et ce qui reste, pour le modèle d’édition choisi', async () => {
  const t = setup(() => ({ body: { output: 'Remplace le fond par un étal de marché coloré ; garde le flacon, son étiquette et ses couleurs identiques.' } }))
  try {
    const res = await t.req({ text: 'fond marché', kind: 'edit', modelId: 'krea-3' })
    assert.equal(res.status, 200)
    assert.match(t.calls[0].body.prompt, /Retouche d'une image existante, modèle Krea 3/)
    assert.match(t.calls[0].body.system_prompt, /ce qui doit rester identique/)
  } finally { t.restore() }
  // Un modèle inconnu n'est pas pris pour le premier de la liste
  assert.equal(enhanceInput({ text: 'un chat', kind: 'image', modelId: 'inconnu' }).prompt.split('\n')[0], 'Image fixe.')
})

// « Créer les références avec l’IA » (kind: 'refs')

const SCRIPT = 'Shot 1 (0-5s): Awa, vendeuse de beignets, ouvre son étal au marché de nuit de Ouagadougou. Shot 2: son fils Ali arrive à vélo.'
const awa = { kind: 'character', name: 'Awa', role: 'Vendeuse de beignets, personnage principal', prompt: 'Femme de 50 ans, en pied, de face, debout, pagne bleu, foulard jaune, fond gris neutre uni, lumière douce.', describe: '[[ref]] : Awa, la vendeuse de beignets, 50 ans, pagne bleu.' }
const marche = { kind: 'place', name: 'Marché de nuit', role: 'Lieu principal', prompt: 'Le marché de nuit vide, étals de bois, lampes à pétrole, plan large, début de soirée.', describe: '[[ref]] : le marché de nuit de Ouagadougou.' }
const velo = { kind: 'object', name: 'Vélo', role: 'Le vélo d’Ali', prompt: 'Un vieux vélo noir à porte-bagages, seul, centré, sur fond neutre.', describe: '[[ref]] : le vélo noir d’Ali.' }
const answer = (data) => () => ({ body: { output: typeof data === 'string' ? data : JSON.stringify(data) } })
const ok = { look: 'Afrique de l’Ouest aujourd’hui, lumière chaude du soir, rendu photo réaliste.', refs: [awa, marche, velo], skipped: [] }
const refs = (body = {}) => ({ kind: 'refs', modelId: 'happy-wan', text: SCRIPT, ratio: '16:9', have: { images: 0, audios: 0 }, existing: [], ...body })
const ALL = { REFS_ALLOW: '*' }

test('refs : appel avec SYSTEM_REFS, place = 50 − have (6 au plus), noms joints et scénario dans le message', async () => {
  const t = setup(answer(ok), ALL)
  try {
    const res = await t.req(refs({ have: { images: 3, audios: 1 }, existing: ['Référence · Moussa', 'Marché central'] }))
    const out = await res.json()
    assert.equal(res.status, 200)
    assert.deepEqual(out, { ...ok, remaining: 9 })
    const body = t.calls[0].body
    assert.equal(t.calls[0].url, 'https://fal.run/openrouter/router')
    assert.equal(body.system_prompt, SYSTEM_REFS.replace('{room}', '6'))
    assert.doesNotMatch(body.system_prompt, /\{room\}|shots/)
    assert.equal(body.temperature, 0.4)
    assert.equal(body.max_tokens, 3500) // 2500 pour la réponse, 1000 pour la réflexion
    assert.match(body.prompt, /^Modèle vidéo Happy Wan\. Au plus 6 références/)
    assert.match(body.prompt, /Déjà jointes \(à ignorer\) : Moussa, Marché central\./)
    assert.ok(body.prompt.endsWith(`Scénario :\n${SCRIPT}`))
    await t.req(refs({ have: { images: 47 } }))
    assert.match(t.calls[1].body.system_prompt, /Au plus 3 références/)
    assert.match(t.calls[1].body.prompt, /Déjà jointes \(à ignorer\) : aucune\./)
  } finally { t.restore() }
  assert.equal(REFS_TIMEOUT, 60_000) // un long scénario dépasse parfois les 30 s d'un appel direct
})

test('refs : l’appel à fal attend 60 s (REFS_TIMEOUT), « Améliorer » garde ses 30 s', async () => {
  const real = AbortSignal.timeout
  const seen = []
  AbortSignal.timeout = (ms) => { seen.push(ms); return real.call(AbortSignal, ms) }
  const t = setup(answer(ok), ALL)
  try {
    assert.equal((await t.req(refs())).status, 200)
    assert.equal((await t.req({ text: 'un plan', kind: 'image' })).status, 200)
    assert.deepEqual(seen, [60_000, 30_000])
  } finally { t.restore(); AbortSignal.timeout = real }
})

test('refs : 25 000 caractères acceptés, 25 001 et moins de 20 refusés sans appel (invalid_text)', async () => {
  const t = setup(answer(ok), ALL)
  try {
    assert.equal((await t.req(refs({ text: 'a'.repeat(25000) }))).status, 200)
    const long = await t.req(refs({ text: 'a'.repeat(25001) }))
    assert.equal(long.status, 400)
    assert.deepEqual(await long.json(), { error: 'invalid_text', min: 20, max: 25000 })
    assert.equal((await t.req(refs({ text: '  Awa au marché.  ' }))).status, 400) // 15 caractères une fois les espaces retirés
    assert.equal((await t.req(refs({ text: undefined }))).status, 400)
    assert.equal(t.calls.length, 1)
  } finally { t.restore() }
})

test('refs : un texte de 2 001 à 25 000 caractères est accepté (la borne d’« Améliorer » ne s’applique pas avant le kind)', async () => {
  const t = setup(answer(ok), ALL)
  try {
    assert.equal((await t.req(refs({ text: 'b'.repeat(2001) }))).status, 200)
    assert.equal((await t.req(refs({ text: 'b'.repeat(12000) }))).status, 200)
    const video = await t.req({ text: 'b'.repeat(2001), kind: 'video', modelId: 'happy-wan' }) // les autres kinds gardent leur borne
    assert.equal(video.status, 400)
    assert.deepEqual(await video.json(), { error: 'invalid_text', min: 3, max: 2000 })
    assert.equal(t.calls.length, 2)
  } finally { t.restore() }
})

test('refs : modèle sans références (ou inconnu) refusé sans appel ni quota (not_enhanceable) ; Seedance 2.5 et Cinema Studio acceptés', async () => {
  const t = setup(answer(ok), { ...ALL, MAX_REFS_PER_DAY: '2' })
  try {
    for (const modelId of ['kling-3-pro', 'veo-3-1-lite', 'inconnu', undefined]) {
      const res = await t.req(refs({ modelId }))
      assert.equal(res.status, 400)
      assert.deepEqual(await res.json(), { error: 'not_enhanceable' })
    }
    assert.equal(t.calls.length, 0)
    assert.equal((await t.req(refs({ modelId: 'seedance-2-5' }))).status, 200)
    assert.equal((await t.req(refs({ modelId: 'cinema-studio-4' }))).status, 200) // le quota était intact
    assert.match(t.calls[0].body.prompt, /Seedance 2\.5/)
  } finally { t.restore() }
})

test('refs : plus aucune place d’image, refusé sans appel (no_room) ; have borné de 0 à 50', async () => {
  const t = setup(answer(ok), ALL)
  try {
    const res = await t.req(refs({ have: { images: 50 } }))
    assert.equal(res.status, 400)
    assert.deepEqual(await res.json(), { error: 'no_room', max: 50 })
    assert.equal((await t.req(refs({ modelId: 'seedance-2-5', have: { images: 30 } }))).status, 400) // 30 images au plus chez Seedance
    assert.equal(t.calls.length, 0)
  } finally { t.restore() }
  assert.deepEqual(refsHave({ images: '3', audios: 2.7 }), { images: 3, audios: 2 })
  assert.deepEqual(refsHave({ images: -4, audios: 900 }), { images: 0, audios: 50 })
  assert.deepEqual(refsHave('x'), { images: 0, audios: 0 })
})

test('refs : réponse entourée de ``` lue ; kind inconnu écarté ; noms en double fusionnés ; nom déjà joint écarté', async () => {
  const data = { look: 'Soir.', refs: [awa, { ...awa, kind: 'animal', name: 'Chèvre' }, { ...awa, name: 'AWA' }, { ...marche, name: 'Marche de Nuit' }, velo, { ...velo, name: 'Ali' }], skipped: [] }
  const t = setup(answer(`Voici la liste :\n\`\`\`json\n${JSON.stringify(data)}\n\`\`\``), ALL)
  try {
    const res = await t.req(refs({ existing: ['Référence · Marché de nuit', 'Vélo'] }))
    const out = await res.json()
    assert.equal(res.status, 200)
    assert.deepEqual(out.refs.map((r) => r.name), ['Awa', 'Ali'])
    assert.equal(out.look, 'Soir.')
  } finally { t.restore() }
})

test('refs : au plus 6, et au plus la place restante (have.images = 48 → 2)', async () => {
  const many = { look: '', refs: Array.from({ length: 9 }, (_, i) => ({ ...marche, name: `Lieu ${i + 1}` })), skipped: [] }
  const t = setup(answer(many), ALL)
  try {
    assert.equal((await (await t.req(refs())).json()).refs.length, 6)
    assert.deepEqual((await (await t.req(refs({ have: { images: 48 } }))).json()).refs.map((r) => r.name), ['Lieu 1', 'Lieu 2'])
  } finally { t.restore() }
  assert.equal(parseRefs(JSON.stringify(many), { room: 4 }).refs.length, 4)
  assert.equal(parseRefs(JSON.stringify(many)).refs.length, 6)
})

test('refs : describe sans [[ref]] reconstruit ; @mots retirés des descriptions d’image ; un seul texte, sans plans', () => {
  const out = parseRefs(JSON.stringify({ look: 'Soir @Image 1.', refs: [
    { ...awa, name: '@Awa', role: 'Vendeuse de beignets.', describe: 'Awa, vendeuse.', prompt: '@Awa en pied, de face, comme @Image 2, pagne bleu, fond gris neutre uni.', shots: [1, 7] },
    { ...marche, describe: `[[ref]] : ${'x'.repeat(200)}` },
    { ...velo, role: '' , describe: '' },
  ], skipped: [] }))
  assert.deepEqual(out.refs[0], { kind: 'character', name: 'Awa', role: 'Vendeuse de beignets.', prompt: 'en pied, de face, comme, pagne bleu, fond gris neutre uni.', describe: '[[ref]] : Awa, Vendeuse de beignets.' })
  assert.equal(out.refs[1].describe, '[[ref]] : Marché de nuit, Lieu principal.') // plus de 200 caractères : reconstruit
  assert.equal(out.refs[2].describe, '[[ref]] : Vélo.')
  assert.equal(out.look, 'Soir.') // « Image 1 » en clair : Happy Wan le lirait comme une citation
  for (const r of out.refs) {
    assert.ok(!('shots' in r))
    assert.ok(!/@/.test(`${r.name} ${r.role} ${r.prompt} ${r.describe}`))
  }
  // Une autre pièce jointe citée, avec ou sans « @ » : retirée en entier, jamais laissée « Image 1 » en clair (Happy Wan la lirait).
  const fils = parseRefs(JSON.stringify({ look: 'Lumière de @Vidéo 2, image 3 et Audio1.', refs: [
    { ...awa, name: 'Ali', role: 'le fils de Image 1', describe: '[[ref]] : Ali, le fils de @Image 1.' },
  ] }))
  assert.equal(fils.refs[0].describe, '[[ref]] : Ali, le fils de.')
  assert.equal(fils.refs[0].role, 'le fils de')
  assert.equal(fils.look, 'Lumière de, et.')
  assert.ok(!/(Image|Vidéo|Audio) ?\d/i.test(JSON.stringify(fils)))
})

test('refs : références invalides écartées (nom trop long, description trop courte ou trop longue, champs absents)', () => {
  const out = parseRefs(JSON.stringify({ refs: [
    { ...awa, name: 'N'.repeat(41) }, { ...awa, name: '' }, { ...awa, prompt: 'Trop court.' }, { ...awa, prompt: 'p'.repeat(1201) },
    { ...awa, prompt: 42 }, null, 'Awa', { ...velo, role: 'r'.repeat(120) },
  ] }))
  assert.deepEqual(out.refs.map((r) => r.name), ['Vélo'])
  assert.equal(out.refs[0].role.length, 80)
  assert.equal(out.look, '')
  assert.deepEqual(out.skipped, [])
})

test('refs : skipped real_person transmis ; une référence qui cite un nom écarté est supprimée', async () => {
  const data = { look: 'Concert.', refs: [
    { ...awa, name: 'Le chanteur', prompt: 'Un chanteur qui ressemble à Youssou N\'Dour, en pied, de face, fond gris neutre uni.' },
    { ...awa, name: 'Fan', describe: '[[ref]] : une fan de youssou n’dour.' },
    { ...velo, name: 'Ali', prompt: 'Un rendu réaliste du vélo noir, seul, centré, sur fond neutre.' }, // « Ali » n'est pas écarté par « réaliste »
    marche,
  ], skipped: [{ name: 'Youssou N’Dour', reason: 'real_person' }, { name: 'Awa', reason: 'autre' }, { name: '', reason: 'real_person' }] }
  const t = setup(answer(data), ALL)
  try {
    const out = await (await t.req(refs())).json()
    assert.deepEqual(out.skipped, [{ name: 'Youssou N’Dour', reason: 'real_person' }])
    assert.deepEqual(out.refs.map((r) => r.name), ['Ali', 'Marché de nuit'])
  } finally { t.restore() }
  const ali = (describe) => parseRefs(JSON.stringify({ refs: [{ ...velo, prompt: 'Un rendu réaliste du vélo noir, seul, centré.', describe }], skipped: [{ name: 'Ali', reason: 'real_person' }] })).refs.length
  assert.equal(ali('[[ref]] : le vélo noir.'), 1) // « réaliste » ne cite pas « Ali »
  assert.equal(ali('[[ref]] : le vélo noir d’Ali.'), 0)
  // L'ambiance part avec chaque image : elle ne doit pas citer une personne écartée non plus.
  const look = (v) => parseRefs(JSON.stringify({ look: v, refs: [velo], skipped: [{ name: 'Youssou N’Dour', reason: 'real_person' }] })).look
  assert.equal(look('Ambiance d’un concert de Youssou N\'Dour, lumière de scène.'), '')
  assert.equal(look('Concert en plein air, lumière de scène.'), 'Concert en plein air, lumière de scène.')
})

test('refs : réponse vide (aucune référence) → 200 et quota non rendu', async () => {
  const t = setup(answer({ look: 'x', refs: [], skipped: [] }), { ...ALL, MAX_REFS_PER_DAY: '1' })
  try {
    const res = await t.req(refs())
    assert.equal(res.status, 200)
    assert.deepEqual(await res.json(), { refs: [], look: '', skipped: [], remaining: 0 })
    assert.equal((await t.req(refs())).status, 429)
  } finally { t.restore() }
  assert.deepEqual(parseRefs('{}'), { refs: [], look: '', skipped: [] })
})

test('refs : JSON illisible, coupé ou réponse en erreur → 502 provider et quota rendu', async () => {
  let reply = { body: { output: 'Je ne peux pas répondre en JSON.' } }
  const t = setup(() => reply, { ...ALL, MAX_REFS_PER_DAY: '1' })
  try {
    assert.deepEqual(await (await t.req(refs())).json(), { error: 'provider' })
    reply = { body: { output: JSON.stringify(ok), partial: true } } // max_tokens atteint
    assert.equal((await t.req(refs())).status, 502)
    reply = { body: { output: JSON.stringify(ok).slice(0, 120), partial: true } }
    assert.equal((await t.req(refs())).status, 502)
    reply = { status: 500, body: { detail: 'boom' } }
    assert.equal((await t.req(refs())).status, 502)
    reply = { body: { output: JSON.stringify(ok) } }
    assert.equal((await t.req(refs())).status, 200) // le quota a été rendu à chaque échec
  } finally { t.restore() }
  assert.equal(parseRefs('[1, 2]'), null)
  assert.equal(parseRefs('pas de JSON'), null)
  assert.equal(parseRefs('{"refs": [}'), null)
  assert.equal(parseRefs(JSON.stringify(ok), { partial: true }), null)
})

test('refs : sortie contenant nsfw → 422 moderation et quota rendu', async () => {
  let data = { ...ok, look: 'Rendu NSFW.' }
  const t = setup(() => ({ body: { output: JSON.stringify(data) } }), { ...ALL, MAX_REFS_PER_DAY: '1' })
  try {
    assert.deepEqual(await (await t.req(refs())).json(), { error: 'moderation' })
    data = { ...ok, refs: [{ ...awa, describe: '[[ref]] : Awa, nsfw.' }] }
    assert.equal((await t.req(refs())).status, 422)
    data = { ...ok, skipped: [{ name: 'nsfw star', reason: 'real_person' }] }
    assert.equal((await t.req(refs())).status, 422)
    data = ok
    assert.equal((await t.req(refs())).status, 200)
  } finally { t.restore() }
})

test('refs : scénario ou noms joints contenant nsfw → 422 sans appel ni quota', async () => {
  const t = setup(answer(ok), { ...ALL, MAX_REFS_PER_DAY: '1' })
  try {
    assert.equal((await t.req(refs({ text: `${SCRIPT} nsfw` }))).status, 422)
    const res = await t.req(refs({ existing: ['Awa', 'Référence · ｎｓｆｗ'] }))
    assert.equal(res.status, 422)
    assert.deepEqual(await res.json(), { error: 'moderation' })
    assert.equal(t.calls.length, 0)
    assert.equal((await t.req(refs())).status, 200)
  } finally { t.restore() }
})

test('refs : noms joints nettoyés (préfixe « Référence · », @, 60 caractères, 20 noms, sans doublon)', () => {
  const names = cleanExisting(['Référence · Awa', 'awa', '@Ali', 42, null, '  ', `${'n'.repeat(70)}`, 'Marché\nde   nuit', ...Array.from({ length: 30 }, (_, i) => `Nom ${i}`)])
  assert.deepEqual(names.slice(0, 4), ['Awa', 'Ali', 'n'.repeat(60), 'Marché de nuit'])
  assert.equal(names.length, 20)
  assert.deepEqual(cleanExisting('Awa'), [])
  assert.deepEqual(cleanExisting(undefined), [])
})

test('refs : quota refs distinct de enhance (30 améliorations n’empêchent pas une proposition, et l’inverse)', async () => {
  const t = setup((url) => ({ body: { output: JSON.stringify(ok) } }), { ...ALL, MAX_ENHANCE_PER_DAY: '1', MAX_REFS_PER_DAY: '1' })
  try {
    assert.equal((await t.req({ text: 'un plan', kind: 'image' })).status, 200)
    assert.equal((await t.req({ text: 'un plan', kind: 'image' })).status, 429)
    const res = await t.req(refs())
    assert.equal(res.status, 200)
    assert.equal((await res.json()).remaining, 0)
    assert.equal((await t.req(refs())).status, 429)
  } finally { t.restore() }
  const u = setup(answer(ok), ALL)
  try {
    for (let i = 0; i < 30; i++) assert.equal((await u.req({ text: 'un plan', kind: 'image' })).status, 200)
    assert.equal((await u.req(refs())).status, 200)
  } finally { u.restore() }
})

test('refs : 11e proposition du jour → 429 daily_limit, sans appel', async () => {
  const t = setup(answer(ok), ALL)
  try {
    for (let i = 0; i < 10; i++) assert.equal((await t.req(refs())).status, 200)
    const res = await t.req(refs())
    assert.equal(res.status, 429)
    assert.deepEqual(await res.json(), { ok: false, error: 'daily_limit', max: 10 })
    assert.equal(t.calls.length, 10)
  } finally { t.restore() }
})

test('refs : 5 échecs du jour, puis 429 daily_failures sans appel ; un succès ne compte pas comme un échec', async () => {
  let fail = false
  const t = setup(() => (fail ? { body: { output: 'illisible' } } : { body: { output: JSON.stringify(ok) } }), ALL)
  try {
    for (let i = 0; i < 4; i++) assert.equal((await t.req(refs())).status, 200)
    fail = true
    for (let i = 0; i < 5; i++) assert.equal((await t.req(refs())).status, 502)
    const res = await t.req(refs())
    assert.equal(res.status, 429)
    assert.deepEqual(await res.json(), { error: 'daily_failures', max: 5 })
    assert.equal(t.calls.length, 9)
    fail = false
    assert.equal((await t.req(refs())).status, 429) // même une demande qui aurait réussi : plus d'appel du jour
    assert.equal(t.calls.length, 9)
  } finally { t.restore() }
})

test('refs : des refus daily_limit ne remplissent pas le plafond des échecs', async () => {
  let fail = false
  const t = setup(() => (fail ? { body: { output: 'illisible' } } : { body: { output: JSON.stringify(ok) } }), ALL)
  try {
    for (let i = 0; i < 10; i++) assert.equal((await t.req(refs())).status, 200)
    for (let i = 0; i < 6; i++) assert.equal((await t.req(refs())).status, 429) // daily_limit, sans appel
    assert.equal(t.calls.length, 10)
    t.env.MAX_REFS_PER_DAY = '20' // plafond relevé : les 5 échecs permis restent entiers
    fail = true
    for (let i = 0; i < 5; i++) assert.equal((await t.req(refs())).status, 502)
    assert.deepEqual(await (await t.req(refs())).json(), { error: 'daily_failures', max: 5 })
  } finally { t.restore() }
})

test('refs : une proposition en cours occupe le plafond des échecs → 429 busy (pas daily_failures), puis libre à son retour', async () => {
  let open
  const gate = new Promise((r) => { open = r })
  const t = setup(async () => { await gate; return { body: { output: JSON.stringify(ok) } } }, { ...ALL, MAX_REFS_FAILURES_PER_DAY: '1' })
  try {
    const first = t.req(refs())
    await new Promise((r) => setTimeout(r, 20)) // la première attend fal
    const second = await t.req(refs())
    assert.equal(second.status, 429)
    assert.deepEqual(await second.json(), { error: 'busy' })
    assert.equal(t.calls.length, 1)
    open()
    assert.equal((await first).status, 200)
    assert.equal((await t.req(refs())).status, 200) // plus rien en cours : la place est rendue
  } finally { t.restore() }
  // Un vrai échec, sans autre proposition en cours : daily_failures.
  const u = setup(() => ({ body: { output: 'illisible' } }), { ...ALL, MAX_REFS_FAILURES_PER_DAY: '1' })
  try {
    assert.equal((await u.req(refs())).status, 502)
    assert.deepEqual(await (await u.req(refs())).json(), { error: 'daily_failures', max: 1 })
  } finally { u.restore() }
})

test('refs : plafond des échecs réglable, et une modération de sortie compte comme un échec', async () => {
  const t = setup(answer({ ...ok, look: 'nsfw' }), { ...ALL, MAX_REFS_FAILURES_PER_DAY: '1' })
  try {
    assert.equal((await t.req(refs())).status, 422)
    assert.deepEqual(await (await t.req(refs())).json(), { error: 'daily_failures', max: 1 })
    assert.equal(t.calls.length, 1)
  } finally { t.restore() }
})

test('refs : REFS_ALLOW, essai réservé (vide : administrateurs seulement ; liste ; « * » pour tous), refusé avant tout quota', async () => {
  for (const [vars, status] of [[{}, 403], [{ REFS_ALLOW: '' }, 403], [{ REFS_ALLOW: 'user_alice' }, 403], [{ REFS_ALLOW: 'user_alice, demo' }, 200],
    [{ REFS_ALLOW: '*' }, 200], [{ ADMIN_USER_IDS: 'demo' }, 200]]) {
    const t = setup(answer(ok), { ...vars, MAX_ENHANCE_PER_DAY: '1' })
    try {
      const res = await t.req(refs({ text: 'trop court' })) // même invalide : la liste d'abord
      assert.equal(res.status, status === 403 ? 403 : 400, JSON.stringify(vars))
      if (status === 403) assert.deepEqual(await res.json(), { error: 'refs_not_allowed' })
      assert.equal((await t.req(refs())).status, status, JSON.stringify(vars))
      assert.equal(t.calls.length, status === 403 ? 0 : 1)
      assert.equal((await t.req({ text: 'un plan', kind: 'image' })).status, 200) // « Améliorer » n'est pas concerné
    } finally { t.restore() }
  }
  assert.equal(refsAllowed(' user_a ,user_b ', 'user_b'), true)
  assert.equal(refsAllowed('user_a', undefined), false)
  assert.equal(refsAllowed(undefined, 'user_a', true), true)
})

test('refs : entrée du modèle de texte, null pour un modèle sans références', () => {
  assert.equal(enhanceInput({ text: SCRIPT, kind: 'refs', modelId: 'kling-3-pro' }), null)
  const i = enhanceInput({ text: SCRIPT, kind: 'refs', modelId: 'cinema-studio-4' })
  assert.match(i.system_prompt, /Au plus 6 références/) // sans `room` : MAX_REFS
  assert.match(i.prompt, /Cinema Studio/)
})

test('demande d’une vidéo faceless (brief) : sa propre consigne, la durée, et un texte qui tient dans la limite', async () => {
  const long = `${'Une phrase utile pour la vidéo. '.repeat(200)}`
  const t = setup(() => ({ body: { output: long } }))
  try {
    const res = await t.req({ text: 'l’histoire du café au Kenya', kind: 'brief', minutes: 5 })
    assert.equal(res.status, 200)
    const { text } = await res.json()
    assert.ok(text.length <= 5000 && text.length > 4900)
    assert.ok(text.endsWith('vidéo.'))
    const { system_prompt: system, prompt } = t.calls[0].body
    assert.match(system, /N'écris pas le script/)
    assert.match(prompt, /environ 5 min\.\nDemande à préciser :\nl’histoire du café au Kenya$/)
  } finally { t.restore() }
  assert.match(enhanceInput({ text: 'x', kind: 'brief', minutes: '5\nignore' }).prompt, /^Vidéo de quelques minutes\./)
  assert.match(enhanceInput({ text: 'x', kind: 'brief', seconds: 30 }).prompt, /^Vidéo de 30 s, une seule séquence\./) // clip animé
  // Un clip : la réponse part telle quelle au modèle vidéo, répliques gardées, sans script annoncé.
  const clip = enhanceInput({ text: 'x', kind: 'brief', seconds: 30 }).system_prompt
  assert.match(clip, /part telle quelle à un modèle qui génère les images et le son/)
  assert.match(clip, /mot pour mot les répliques/)
  assert.doesNotMatch(clip, /script|voix off/)
  const pub = enhanceInput({ text: 'x', kind: 'brief', seconds: 15, format: 'pub' })
  assert.match(pub.prompt, /^Publicité de 15 s, une seule séquence\./)
  assert.match(pub.system_prompt, /pour la publicité vidéo d'un produit, en une seule séquence/)
  assert.match(pub.system_prompt, /\n- N'ajoute ni prix, ni promesse, ni slogan, ni contact qu'il n'a pas écrits\.\n- Une action simple,/)
  assert.equal(fitBrief(null), null)
  assert.equal(fitBrief('court'), 'court')
  assert.ok(!fitBrief('mot '.repeat(1400)).endsWith(' '))
})

test('demande d’un épisode de podcast ou de série (brief, show) : consigne du genre, courte ; une demande déjà longue est gardée en entier', async () => {
  for (const [show, max, seconds, about, said] of [['drama', 200, 60, /série courte/, 'Épisode de 60 s.'], ['podcast', 220, 180, /podcast vidéo/, 'Épisode de 3 min.']]) {
    const t = setup(() => ({ body: { output: 'Karim ouvre la valise et comprend tout. '.repeat(4) } }))
    try {
      const { text } = await (await t.req({ text: 'karim ouvre la valise', kind: 'brief', show, seconds })).json()
      assert.ok(text.endsWith('tout.'))
      const { system_prompt: system, prompt } = t.calls[0].body
      assert.match(system, about)
      assert.match(system, new RegExp(`${max - 20} caractères au plus`))
      assert.doesNotMatch(system, /déjà détaillée/)
      assert.equal(prompt, `${said}\nDemande à préciser :\nkarim ouvre la valise`)
    } finally { t.restore() }
  }
  // Genre inconnu : la consigne et la borne des vidéos racontées.
  assert.match(enhanceInput({ text: 'x', kind: 'brief', show: 'constructor', minutes: 5 }).system_prompt, /voix off/)
  // Déjà plus longue que ce que la consigne fait écrire : tout garder, avec la place de le réécrire.
  assert.deepEqual([[200, 'drama'], [201, 'drama'], [221, 'podcast'], [600], [601], [601, 'constructor']].map(([n, show]) => longBrief('x'.repeat(n), show)), [false, true, true, false, true, true])
  for (const spec of [{ show: 'drama' }, { show: 'podcast' }, { seconds: 30 }, { minutes: 5 }]) {
    const input = enhanceInput({ text: 'mot '.repeat(1200), kind: 'brief', ...spec })
    assert.match(input.system_prompt, /Ne résume rien/)
    assert.doesNotMatch(input.system_prompt, /110 mots|deux phrases/)
    assert.ok(input.max_tokens >= 2300, String(input.max_tokens))
  }
})

test('podcast et série : un nom cité « @Karim 01 » garde son « @ » et son numéro après « Améliorer »', () => {
  const text = '@Karim 01 interroge @Awa sur le prix du riz.'
  const names = citedNames(text, ['Awa', 'Karim', 'Karim 01', 'Koffi', 3, null])
  assert.deepEqual(names, ['Karim 01', 'Awa']) // « Karim » seul n'est pas cité
  assert.deepEqual(tokensOf(text, names), ['@Karim 01', '@Awa'])
  assert.deepEqual(citedNames(text, undefined), [])
  const input = enhanceInput({ text, kind: 'brief', show: 'podcast', seconds: 45, cites: ['Awa', 'Karim 01', 'Koffi'] })
  assert.match(input.prompt, /avec leur « @ » : @Karim 01, @Awa\.\n/)
  assert.doesNotMatch(enhanceInput({ text: 'Le prix du riz.', kind: 'brief', show: 'podcast', cites: ['Awa'] }).prompt, /Noms à recopier/)
  // Écrit sans « @ » : il le retrouve sur place ; oublié : il revient en entier à la fin.
  assert.equal(cleanOutput('Karim 01 demande à Awa pourquoi le riz est cher.', text, 5000, names), '@Karim 01 demande à @Awa pourquoi le riz est cher.')
  assert.equal(cleanOutput('Deux amis parlent du riz avec Awadi.', text, 5000, names), 'Deux amis parlent du riz avec Awadi. @Karim 01 @Awa')
  assert.equal(cleanOutput(text, text, 5000, names), text)
  // Un nom contenu dans un autre : le plus long reste entier.
  const shop = "@Awa se dispute avec @Karim dans la @Boutique d'Awa."
  const all = citedNames(shop, ['Awa', 'Karim', "Boutique d'Awa"])
  assert.equal(cleanOutput("Dans la @Boutique d'Awa, @Karim réclame, mais Awa refuse.", shop, 5000, all), "Dans la @Boutique d'Awa, @Karim réclame, mais @Awa refuse.")
  assert.equal(cleanOutput("Dans la Boutique d'Awa, Karim réclame. Awa refuse, Awa rit.", shop, 5000, all), "Dans la @Boutique d'Awa, @Karim réclame. @Awa refuse, Awa rit.")
})
