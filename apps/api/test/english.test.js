import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Account } from '../src/account-do.js'
import app from '../src/index.js'
import { englishPairs, englishRequest, inEnglish } from '../src/english.js'
import { MAX_CHARS, cleanEnglish, enhanceInput, parseShots, shotModel, splitEnglish, wantsEnglish } from '../src/enhance.js'
import { BRIEF_CHARS } from '@studio/catalog/text'
import { findWorkflow } from '@studio/catalog/workflows'
import { prepareJob } from '../src/createJob.js'
import { clipPrompt } from '../src/episodes.js'
import { normalizeFaceless } from '../src/productions.js'

/** L'API entière, avec le vrai Account et un faux fal ; `sent` : ce que fal reçoit. */
function setup(answer, vars = {}) {
  const store = new Map()
  const storage = { get: async (k) => structuredClone(store.get(k)), put: async (k, v) => { store.set(k, structuredClone(v)) } }
  const account = new Account({ storage }, { ENV: 'dev' })
  const env = {
    FAL_KEY: 'test', ENV: 'dev', ALLOWED_ORIGINS: 'http://localhost:5174', ...vars,
    ACCOUNT: { idFromName: (n) => n, get: () => ({ fetch: (url, init) => account.fetch(new Request(url, init)) }) },
  }
  const sent = []
  const real = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    sent.push(JSON.parse(init.body))
    return new Response(JSON.stringify(answer(String(url))), { status: 200 })
  }
  const post = (path, body) => app.fetch(new Request(`http://api${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), env)
  return { post, sent, store, restore: () => { globalThis.fetch = real } }
}
const queued = () => ({ request_id: 'r1', status_url: 'https://queue.fal.run/x/requests/r1/status', response_url: 'https://queue.fal.run/x/requests/r1', cancel_url: 'https://queue.fal.run/x/requests/r1/cancel' })
const FR = 'Un marché à Abidjan au lever du jour, lumière dorée.'
const EN = 'A market in Abidjan at sunrise, golden light.'

test('améliorer : le texte de l’utilisateur et sa version anglaise, sans le séparateur', async () => {
  const t = setup(() => ({ output: `${FR}\n===ENGLISH===\n${EN}` }))
  try {
    const out = await (await t.post('/enhance', { text: 'un marché', kind: 'video', modelId: 'kling-3-pro' })).json()
    assert.equal(out.text, FR)
    assert.equal(out.english, EN)
    assert.match(t.sent[0].system_prompt, /===ENGLISH===/)
    assert.match(t.sent[0].system_prompt, /speaking in French/)
  } finally { t.restore() }
})

test('améliorer : sans version anglaise, ou coupée, le texte seul ; un refus dans l’anglais refuse tout', async () => {
  for (const [answer, status, text] of [[{ output: FR }, 200, FR], [{ output: `${FR}\n===ENGLISH===\nA mark`, partial: true }, 200, FR], [{ output: `${FR}\n===ENGLISH===\nnsfw market` }, 422, undefined]]) {
    const t = setup(() => answer)
    try {
      const res = await t.post('/enhance', { text: 'un marché', kind: 'image' })
      const out = await res.json()
      assert.equal(res.status, status)
      assert.equal(out.text, text)
      assert.equal('english' in out, false)
    } finally { t.restore() }
  }
})

test('séparateur : ses variantes sur une ligne à part ; le mot « english » dans une phrase n’en est pas un', () => {
  for (const line of ['===ENGLISH===', '**English:**', 'ENGLISH', '=== English ===', '===ANGLAIS===', '2. ===ENGLISH===']) assert.deepEqual([splitEnglish(`a\n${line}\nb`).text.trim(), splitEnglish(`a\n${line}\nb`).english], ['a', 'b'])
  assert.deepEqual(splitEnglish('1. Une femme marche.\n2. ===ENGLISH===\n3. A woman walks.'), { text: 'Une femme marche.', english: 'A woman walks.' })
  assert.deepEqual(splitEnglish('Une femme.\n===ENGLISH=== A woman.'), { text: 'Une femme.', english: 'A woman.' })
  assert.equal(splitEnglish('Un panneau « English school » au loin.').english, null)
  assert.equal(splitEnglish('Avec @Vidéo 1.\n===ENGLISH===\nWith @Video 1.').english, 'With @Vidéo 1.')
})

test('anglais demandé seulement pour un texte qui part tel quel à un modèle d’image ou de vidéo', () => {
  for (const s of [{ kind: 'video' }, { kind: 'image' }, { kind: 'edit' }, { kind: 'template' }, { kind: 'shots' }, { kind: 'brief', seconds: 10 }]) assert.equal(wantsEnglish(s), true, JSON.stringify(s))
  for (const s of [{ kind: 'voice' }, { kind: 'refs' }, { kind: 'brief', minutes: 5 }, { kind: 'brief', show: 'podcast', seconds: 30 }]) assert.equal(wantsEnglish(s), false, JSON.stringify(s))
  assert.doesNotMatch(enhanceInput({ text: 'x', kind: 'voice' }).system_prompt, /ENGLISH/)
  assert.doesNotMatch(enhanceInput({ text: 'x', kind: 'brief', minutes: 5 }).system_prompt, /ENGLISH/)
})

test('plans : chaque plan porte son anglais, références comprises', () => {
  const ps = parseShots(JSON.stringify([{ text: 'Awa ouvre.', english: 'Awa opens.', dur: 5 }, { text: 'Gros plan.', dur: 3 }]), 'avec @Image 1', shotModel('kling-3-pro'))
  assert.deepEqual(ps, [{ text: 'Awa ouvre. @Image 1', dur: 5, english: 'Awa opens. @Image 1' }, { text: 'Gros plan.', dur: 3 }])
})

test('paires : même texte aux espaces près, mêmes fichiers cités, sinon écartées', () => {
  const pairs = englishPairs([{ from: `  ${FR}\n`, to: EN }, { from: 'avec @Image1', to: 'without it' }, { from: 'x', to: 'y'.repeat(2001) }, null, { from: 3, to: 'z' }])
  assert.deepEqual(pairs, [{ from: FR, to: EN }])
  assert.equal(inEnglish(FR, pairs), EN)
  assert.equal(inEnglish(`${FR} Et la pluie.`, pairs), `${FR} Et la pluie.`)
  assert.equal(englishRequest({ prompt: 'autre' }, pairs), null)
  assert.deepEqual(englishRequest({ inputs: { a: FR, b: FR } }, pairs, ['a']), { inputs: { a: EN, b: FR } })
  assert.deepEqual(englishPairs('non'), [])
})

test('génération : le modèle reçoit l’anglais, l’historique garde le texte de l’utilisateur', async () => {
  const image = { kind: 'image', modelId: 'nano-banana-pro', prompt: FR, resolution: '1K', count: 1 }
  for (const [body, status, prompt] of [
    [{ ...image, english: [{ from: FR, to: EN }] }, 202, EN],
    [{ ...image, prompt: `${FR} Modifié.`, english: [{ from: FR, to: EN }] }, 202, `${FR} Modifié.`],
    [{ ...image, english: 'n’importe quoi' }, 202, FR],
    [{ ...image, english: [{ from: FR, to: 'nsfw' }] }, 422, null],
  ]) {
    const t = setup(queued)
    try {
      const res = await t.post('/jobs', body)
      assert.equal(res.status, status)
      if (!prompt) { assert.equal(t.sent.length, 0); continue } // refusée avant tout envoi
      assert.equal(t.sent[0].prompt, prompt)
      assert.ok(!('english' in t.sent[0]))
      const kept = JSON.stringify([...t.store.values()])
      assert.ok(kept.includes(body.prompt) && !kept.includes(EN) && !kept.includes('"english"') && !kept.includes('\\"english\\"'))
    } finally { t.restore() }
  }
})

test('clip faceless sans script : la demande en anglais, les réglages décidés sur le texte de l’utilisateur', () => {
  const production = { kind: 'faceless', title: 'T', data: normalizeFaceless({}) }
  const ask = 'Une voix grave raconte l’or du Mali, musique de kora.'
  const of = (english) => clipPrompt({ production, ep: { title: 'T', summary: ask }, epNumber: 1, index: 0, count: 1, secs: 10, text: ask, english })
  const en = of([{ from: ask, to: 'A deep narration tells of Mali’s gold, speaking in French.' }])
  assert.ok(en.startsWith('A deep narration'))
  assert.equal(en.split('\n').slice(1).join('\n'), of([]).split('\n').slice(1).join('\n'))
})

test('outil « Parler » : payé au texte et dit à voix haute, jamais traduit ; un outil d’image, si', async () => {
  const ctx = { env: {}, uid: 'u', origin: 'http://api', admin: false, read: async () => null, acct: async () => ({}) }
  const image = 'https://v3.fal.media/files/a/x.png'
  const said = await prepareJob(ctx, { kind: 'tool', modelId: 'speak-text', inputs: { image, text: 'Oui', resolution: '720p' }, english: [{ from: 'Oui', to: 'yes '.repeat(90) }] })
  assert.equal(said.error, undefined, JSON.stringify(said.error))
  assert.equal(said.sent.inputs.text, 'Oui')
  // Musique, ambiances, effets : le texte est une description, elle part en anglais
  const song = await prepareJob(ctx, { kind: 'tool', modelId: 'music-generator', inputs: { prompt: FR, length: '60', vocals: 'instrumental' }, english: [{ from: FR, to: EN }] })
  assert.equal(song.sent.inputs.prompt, EN)
  const made = await prepareJob(ctx, { kind: 'tool', modelId: 'template-image', inputs: { model: 'krea-3', images: [image], prompt: FR, ratio: '1:1' }, english: [{ from: FR, to: EN }] })
  assert.equal(made.error, undefined, JSON.stringify(made.error))
  assert.deepEqual([made.req.inputs.prompt, made.sent.inputs.prompt], [FR, EN])
})

test('consigne : ce qui est dit ou écrit à l’image reste mot pour mot dans la langue de l’utilisateur', () => {
  for (const s of [{ kind: 'video' }, { kind: 'edit' }, { kind: 'shots', modelId: 'kling-3-pro' }, { kind: 'brief', seconds: 10 }]) {
    const { system_prompt: p } = enhanceInput({ text: 'x', ...s })
    assert.match(p, /mots exacts que quelqu'un dit ou chante/)
    assert.match(p, /même si l'utilisateur n'a pas mis de guillemets/)
  }
})

// Réponses réelles du modèle par défaut (27 décembre 2026).
test('réponse réelle : le français amélioré, puis l’anglais, la réplique gardée', () => {
  const fr = 'La vendeuse de @Image 1, souriante, présente un savon à la caméra et dit « Achetez mon savon, il est doux comme le karité ».'
  const en = 'The female vendor from @Image 1, smiling, presents a soap to the camera and says in French « Achetez mon savon, il est doux comme le karité ».'
  assert.deepEqual(splitEnglish(`${fr}\n===ENGLISH===\n${en}`), { text: fr, english: en })
})

test('réponse réelle, découpage : ni « Plan 1 : » ni « speaking in French » dans le texte français', () => {
  const plans = parseShots(JSON.stringify([
    { text: 'Plan 1 : Une vendeuse souriante plonge des boules de pâte dans l’huile.', english: 'Shot 1: A smiling vendor drops balls of dough into the oil.', dur: 5 },
    { text: 'Plan 2 : Gros plan sur un client qui dit en souriant « c’est trop bon tantie », speaking in French. Cadrage serré.', english: 'Shot 2: Close-up on a customer who says smiling « c’est trop bon tantie », speaking in French. Tight framing.', dur: 5 },
  ]), 'x', shotModel('kling-3-pro'))
  assert.deepEqual(plans, [
    { text: 'Une vendeuse souriante plonge des boules de pâte dans l’huile.', dur: 5, english: 'A smiling vendor drops balls of dough into the oil.' },
    { text: 'Gros plan sur un client qui dit en souriant « c’est trop bon tantie ». Cadrage serré.', dur: 5, english: 'Close-up on a customer who says smiling « c’est trop bon tantie », speaking in French. Tight framing.' },
  ])
})

test('traduction écartée si elle, ou le texte affiché, a été coupée', async () => {
  assert.equal(cleanEnglish('A market.', 'Un marché.', 'Un marché.'), 'A market.')
  assert.equal(cleanEnglish('A market.', 'Un marché.', 'Un marché. @Image 1'), 'A market. @Image 1')
  assert.equal(cleanEnglish('a'.repeat(MAX_CHARS + 1), 'Un marché.', 'Un marché.'), null)
  assert.equal(cleanEnglish('a'.repeat(MAX_CHARS - 3), 'Un marché.', 'Un marché. @Image 1'), null) // la référence rajoutée la couperait
  assert.equal(cleanEnglish('A market.', 'é'.repeat(MAX_CHARS + 1), 'é'.repeat(MAX_CHARS)), null)
  assert.equal(cleanEnglish(null, 'Un marché.', 'Un marché.'), null)
  // Demande d'un clip ramenée à BRIEF_CHARS : son anglais, entier, dirait plus que ce que l'utilisateur lit.
  const long = 'Une phrase sur le marché. '.repeat(250)
  for (const [text, kept] of [[long, false], [FR, true]]) {
    const t = setup(() => ({ output: `${text}\n===ENGLISH===\n${EN}` }))
    try {
      const out = await (await t.post('/enhance', { text: 'un marché', kind: 'brief', seconds: 10 })).json()
      assert.ok(out.text && text.startsWith(out.text))
      assert.equal('english' in out, kept)
    } finally { t.restore() }
  }
})

test('demande longue (brief) : gardée en entier avec son anglais, jamais refusée ni résumée ; une réponse coupée est refusée, sans compter', async () => {
  const text = 'Plan 1 : la reine lève les bras face au fleuve.\n'.repeat(90).trim() // 4 300 caractères
  const en = 'Shot 1: the queen raises her arms facing the river.\n'.repeat(80).trim()
  let output = `${text}\n===ENGLISH===\n${en}`, partial
  const t = setup(() => ({ output, partial }))
  try {
    const ask = (body) => t.post('/enhance', { text, kind: 'brief', seconds: 10, ...body })
    const ok = await (await ask()).json()
    assert.deepEqual([ok.text, ok.english, ok.remaining], [text, en, 29])
    // Seul l'anglais est coupé : le texte reste bon.
    partial = true
    const half = await (await ask()).json()
    assert.deepEqual([half.text, 'english' in half, half.remaining], [text, false, 28])
    output = text.slice(0, 3000)
    assert.equal((await ask()).status, 502)
    partial = false
    output = 'Trop long. '.repeat(600)
    assert.deepEqual([(await ask()).status, (await (await ask()).json()).error], [422, 'brief_full'])
    output = 'La reine lève les bras, puis l’arbre tombe.' // résumée malgré la consigne
    assert.equal((await ask()).status, 502)
    output = text
    assert.equal((await (await ask({ show: 'drama', seconds: 30 })).json()).remaining, 27) // les échecs n'ont rien coûté
    assert.equal((await ask({ text: 'x'.repeat(5001) })).status, 400)
    // « Voici … : » écrit par l'utilisateur, le premier « : » loin plus bas : rien ne disparaît.
    for (const start of ['Voici une vidéo en trois scènes sur le fleuve.\n\n', 'Voici l’histoire d’Awa : ']) {
      const own = `${start}${text}`
      output = `${own}\n===ENGLISH===\n${en}`
      const kept = await (await ask({ text: own })).json()
      assert.deepEqual([kept.text, kept.english], [own, en])
    }
    output = `Voici la version améliorée :\n${text}`
    assert.equal((await (await ask()).json()).text, text)
  } finally { t.restore() }
  assert.equal(englishPairs([{ from: text, to: en }]).length, 0) // hors épisodes : la limite d'avant
  assert.equal(englishPairs([{ from: text, to: en }], BRIEF_CHARS).length, 1)
})

test('plans : « speaking in French » entre guillemets reste, la précision seule s’en va', () => {
  const texts = ['Un panneau affiche « Speaking in French ».', 'Il dit "speaking in French" à Awa, speaking in French.']
  const plans = parseShots(JSON.stringify(texts.map((text) => ({ text, dur: 5 }))), 'x', shotModel('kling-3-pro'))
  assert.deepEqual(plans.map((p) => p.text), [texts[0], 'Il dit "speaking in French" à Awa.'])
})

test('Kling 4.0 : un plan traduit trop long serait coupé, le texte de l’utilisateur part', async () => {
  const ctx = { env: {}, uid: 'u', origin: 'http://api', admin: false, read: async () => null, acct: async () => ({}) }
  const fr = 'é'.repeat(480)
  for (const [size, english] of [[500, true], [600, false]]) {
    const to = 'e'.repeat(size)
    const r = await prepareJob(ctx, { kind: 'video', modelId: 'kling-4', plans: [{ text: fr, dur: 5 }, { text: FR, dur: 5 }], secs: 10, resolution: '1080p', ratio: '16:9', english: [{ from: fr, to }] })
    assert.equal(r.error, undefined, JSON.stringify(r.error))
    assert.equal(r.sent.plans[0].text, english ? to : fr)
  }
})

test('modèle : ni un fichier ni un texte à garder tel quel ne sont remplacés', async () => {
  const ctx = { env: {}, uid: 'u', origin: 'http://api', admin: false, read: async () => null, acct: async () => ({}) }
  const image = 'https://v3.fal.media/files/a/x.png'
  const w = findWorkflow('replace-anything')
  const inputs = Object.fromEntries(w.inputs.map((f) => [f.key, f.type === 'text' ? 'le sac sur la table' : image]))
  const r = await prepareJob(ctx, { kind: 'workflow', modelId: w.id, inputs, english: [{ from: 'le sac sur la table', to: 'the bag on the table' }, { from: image, to: 'https://v3.fal.media/files/b/y.png' }] })
  assert.equal(r.error, undefined, JSON.stringify(r.error))
  assert.equal(r.sent.inputs.text_prompt, 'le sac sur la table')
  for (const f of w.inputs.filter((f) => f.type !== 'text')) assert.equal(r.sent.inputs[f.key], image)
})

test('paires : la citation « <<<image_1>>> » de Happy Wan compte aussi', () => {
  assert.equal(englishPairs([{ from: 'avec <<<image_1>>>', to: 'with <<<image_2>>>' }]).length, 0)
  assert.equal(englishPairs([{ from: 'avec <<<image_1>>>', to: 'with <<<Image_1>>>' }]).length, 1)
})
