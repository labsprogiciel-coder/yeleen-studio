import { test } from 'node:test'
import assert from 'node:assert/strict'
import { AUDIO_MODELS, IMAGE_MODELS, imageCost, voiceCost } from '@studio/catalog'
import { FAL_FILE, priceJob } from '../src/pricing.js'

test('le prix serveur vient du catalogue', () => {
  const m = IMAGE_MODELS[0]
  const r = priceJob({ kind: 'image', modelId: m.id, prompt: 'un chat', resolution: '2K', count: 2 })
  assert.equal(r.cost, imageCost(m, '2K', 2))
})

test('modèle, type, résolution, format et voix inconnus sont refusés', () => {
  const m = IMAGE_MODELS[0]
  assert.equal(priceJob({ kind: 'gif', modelId: 'x' }).error, 'unknown_kind')
  assert.equal(priceJob({ kind: 'image', modelId: 'nope', prompt: 'a' }).error, 'unknown_model')
  assert.equal(priceJob({ kind: 'image', modelId: m.id, prompt: 'a', resolution: '16K' }).error, 'unsupported_resolution')
  assert.equal(priceJob({ kind: 'image', modelId: m.id, prompt: 'a', ratio: '7:3' }).error, 'unsupported_ratio')
  assert.equal(priceJob({ kind: 'image', modelId: m.id, prompt: '   ' }).error, 'invalid_text')
  assert.equal(priceJob({ kind: 'audio', modelId: AUDIO_MODELS[0].id, prompt: 'Bonjour', voice: 'Inconnue' }).error, 'unknown_voice')
})

test('le nombre d’images est borné par le modèle', () => {
  const m = IMAGE_MODELS[0]
  const r = priceJob({ kind: 'image', modelId: m.id, prompt: 'a', resolution: '1K', count: 99 })
  assert.equal(r.cost, imageCost(m, '1K', m.caps.maxImages))
  const flux = IMAGE_MODELS.find((x) => x.id === 'flux-3')
  assert.equal(priceJob({ kind: 'image', modelId: flux.id, prompt: 'a', resolution: '1K', count: 4 }).count, 1)
})

test('le prix d’une voix suit le nombre de caractères', () => {
  const m = AUDIO_MODELS[0]
  assert.equal(priceJob({ kind: 'audio', modelId: m.id, prompt: 'x'.repeat(1500) }).cost, voiceCost(m, 1500))
})

test('essayage : deux photos déposées chez fal, prix du catalogue', async () => {
  const { TRYON_MODEL, tryonCost } = await import('@studio/catalog')
  const { buildInput, outputsOf } = await import('../src/inputs.js')
  const ok = { kind: 'tryon', modelId: TRYON_MODEL.id, modelImageUrl: 'https://v3.fal.media/files/a.png', garmentImageUrl: 'https://v3.fal.media/files/b.png' }
  assert.equal(priceJob(ok).cost, tryonCost())
  assert.equal(priceJob({ ...ok, garmentImageUrl: 'https://evil.example/b.png' }).error, 'invalid_file_url')
  assert.equal(priceJob({ ...ok, modelImageUrl: undefined }).error, 'invalid_file_url')
  assert.equal(priceJob({ ...ok, modelId: 'x' }).error, 'unknown_model')
  assert.deepEqual(buildInput('tryon', TRYON_MODEL, ok), { model_image: ok.modelImageUrl, garment_image: ok.garmentImageUrl, num_samples: 1, output_format: 'png' })
  assert.equal(outputsOf('tryon', { images: [{ url: 'https://v3.fal.media/x.png', content_type: 'image/png' }] })[0].url, 'https://v3.fal.media/x.png')
})

test('workflow fal : liste fermée, entrées contrôlées, prix du catalogue, sortie lue sans connaître sa forme', async () => {
  const { WORKFLOWS, workflowCost } = await import('@studio/catalog/workflows')
  const { buildInput, outputsOf } = await import('../src/inputs.js')
  const f = 'https://v3.fal.media/files/a.png'
  const weather = WORKFLOWS.find((w) => w.id === 'weather')
  const ok = { kind: 'workflow', modelId: 'weather', inputs: { image_urls: [f], weather: 'pluie' } }
  assert.equal(priceJob(ok).cost, workflowCost(weather))
  assert.equal(priceJob({ ...ok, modelId: 'labsprogiciel-coder/logomaker' }).error, 'unknown_model')
  assert.equal(priceJob({ ...ok, inputs: { image_urls: ['https://evil.example/a.png'], weather: 'pluie' } }).error, 'invalid_file_url')
  assert.equal(priceJob({ ...ok, inputs: { image_urls: [f], weather: '' } }).error, 'invalid_text')
  assert.deepEqual(buildInput('workflow', priceJob(ok).model, ok), { image_urls: [f], weather: 'pluie' })
  const out = outputsOf('workflow', { video: { url: 'https://v3.fal.media/v.mp4', content_type: 'video/mp4' }, extra: { images: [{ url: 'https://v3.fal.media/i.png', content_type: 'image/png' }] }, note: 'texte' })
  assert.deepEqual(out.map((o) => o.url), ['https://v3.fal.media/v.mp4', 'https://v3.fal.media/i.png'])
})

test('outil du studio : liste fermée, fichiers déposés chez fal, choix connus, prix du catalogue', async () => {
  const { findTool, toolCost } = await import('@studio/catalog/tools')
  const { buildInput, outputsOf } = await import('../src/inputs.js')
  const f = 'https://v3.fal.media/files/a.png'
  const ok = { kind: 'tool', modelId: 'relight', inputs: { image: f, light: 'neon' } }
  assert.equal(priceJob(ok).cost, toolCost(findTool('relight'), ok.inputs))
  assert.equal(priceJob({ ...ok, modelId: 'nope' }).error, 'unknown_model')
  assert.equal(priceJob({ ...ok, inputs: { image: 'https://ailleurs.com/a.png' } }).error, 'invalid_file_url')
  assert.equal(priceJob({ ...ok, inputs: { image: f, light: 'laser' } }).error, 'invalid_option')
  assert.deepEqual(buildInput('tool', priceJob(ok).model, ok), { image_url: f, lighting_style: 'neon' })
  // Choix par défaut : le premier de la liste.
  assert.deepEqual(buildInput('tool', findTool('relight'), { inputs: { image: f } }), { image_url: f, lighting_style: 'natural' })
  // Sortie lue sans connaître sa forme, type déduit du nom de fichier s'il manque.
  assert.deepEqual(outputsOf('tool', { audio: { url: 'https://v3.fal.media/s.mp3', file_name: 's.mp3' } }).map((o) => o.contentType), ['audio/mpeg'])
})

test('outil du studio : texte requis, plage de nombres et règle entre champs', () => {
  const v = 'https://v3.fal.media/files/c.mp4'
  assert.equal(priceJob({ kind: 'tool', modelId: 'music-generator', inputs: { prompt: '  ' } }).error, 'invalid_text')
  assert.equal(priceJob({ kind: 'tool', modelId: 'clip-editor', inputs: { video: v, start: 4, end: 2 } }).error, 'invalid_option')
  assert.equal(priceJob({ kind: 'tool', modelId: 'clip-editor', inputs: { video: v, start: -1, end: 2 } }).error, 'invalid_option')
  assert.equal(priceJob({ kind: 'tool', modelId: 'clip-editor', inputs: { video: v, start: 1, end: 3 } }).ok, true)
  assert.equal(priceJob({ kind: 'tool', modelId: 'video-project-editor', inputs: { videos: [v] } }).error, 'invalid_file_url') // deux clips au moins
})

test('outil du studio : le prix suit la durée et la taille choisies, au pire cas pour un fichier fourni', async () => {
  const { findTool, toolCost } = await import('@studio/catalog/tools')
  const { toJetons } = await import('@studio/catalog')
  const music = findTool('music-generator')
  assert.equal(toolCost(music, { prompt: 'a', length: '30' }), toJetons(0.6)) // minute entamée
  assert.equal(toolCost(music, { prompt: 'a', length: '120' }), toJetons(1.2))
  assert.equal(toolCost(findTool('video-upscaler'), { target: '4k' }), toJetons(0.0288 * 30))
  assert.equal(toolCost(findTool('speak-text'), { text: 'x'.repeat(95), resolution: '720p' }), toJetons(10 * 0.15)) // 10 s de parole
  for (const t of (await import('@studio/catalog/tools')).TOOLS) assert.ok(toolCost(t, {}) <= 250, `${t.id} dépasse le plafond d'une génération`)
})

test('outils ajoutés : prix au pire cas affiché (durée ajoutée, images créées, durée maximale)', async () => {
  const { findTool, toolCost } = await import('@studio/catalog/tools')
  const { EXTEND_MODEL, toJetons } = await import('@studio/catalog')
  assert.equal(toolCost(findTool('video-extend'), { duration: '20' }), toJetons(EXTEND_MODEL.price.usd * 20))
  assert.equal(toolCost(findTool('video-fps'), { fps: '60' }), toJetons((60 - 24) * 10 * 0.002))
  assert.equal(toolCost(findTool('video-reframe'), { resolution: '1080p' }), toJetons(2))
  assert.equal(toolCost(findTool('video-reframe-2-5'), { resolution: '720p' }), toJetons(1)) // LTX 2.5 : même prix que la 2.3
  assert.equal(findTool('video-hdr').maxP, 1080)
})

test('sortie d’un outil sans type ni nom de fichier : reconnue à l’extension de son adresse', async () => {
  const { outputsOf } = await import('../src/inputs.js')
  assert.deepEqual(outputsOf('tool', { video: { url: 'https://v3.fal.media/files/out.mp4' } }).map((o) => o.contentType), ['video/mp4'])
  assert.deepEqual(outputsOf('tool', { video: { url: 'https://v3.fal.media/files/out' } }), [])
})

test('fichier déposé chez fal : seulement fal.media et ses sous-domaines', () => {
  for (const ok of ['https://fal.media/files/a.png', 'https://v3.fal.media/files/a.png', 'https://v3b.fal.media/files/a/b.png', 'https://storage.eu-1.fal.media/x']) assert.equal(FAL_FILE.test(ok), true, ok)
  for (const bad of ['https://evilfal.media/x', 'https://fal.media.evil.com/x', 'https://v3.fal.media@evil.com/x', 'https://evil.com/https://v3.fal.media/x', 'http://v3.fal.media/x', 'https://.fal.media/x', 'https://v3.fal.media']) assert.equal(FAL_FILE.test(bad), false, bad)
  const tryon = (u) => priceJob({ kind: 'tryon', modelId: 'fashn-tryon-v1-6', modelImageUrl: u, garmentImageUrl: 'https://v3.fal.media/files/g.png' })
  assert.equal(tryon('https://evilfal.media/p.png').error, 'invalid_file_url')
})

test('outil interne (serverOnly) : refusé à un client, accepté seulement avec des fichiers fournis par le serveur', async () => {
  const { findTool, toolCost } = await import('@studio/catalog/tools')
  const compose = findTool('faceless-compose')
  assert.equal(compose.serverOnly, true)
  const own = (k) => `https://api.example/files/outputs/u/${k}`
  const inputs = { images: [own('i0.jpg'), own('i1.jpg')], audios: [own('v0.mp3')], timeline: { image: [30000, 30800], audio: [[0, 60000]] }, seconds: 180 }
  const trusted = [...inputs.images, ...inputs.audios]
  const r = priceJob({ kind: 'tool', modelId: 'faceless-compose', inputs }, { trusted })
  assert.equal(r.ok, true)
  assert.equal(r.cost, toolCost(compose, inputs))
  // Un client (POST /jobs) : sans `trusted`, même avec des fichiers déposés chez fal, l'outil n'existe pas pour lui.
  const fal = { ...inputs, images: ['https://v3.fal.media/files/a.jpg'], audios: ['https://v3.fal.media/files/a.mp3'] }
  assert.equal(priceJob({ kind: 'tool', modelId: 'faceless-compose', inputs: fal }).error, 'unknown_model')
  assert.equal(priceJob({ kind: 'tool', modelId: 'faceless-compose', inputs }).error, 'unknown_model')
  // Un seul fichier qui ne vient pas du serveur suffit à refuser ; sans fichier non plus.
  assert.equal(priceJob({ kind: 'tool', modelId: 'faceless-compose', inputs: { ...inputs, audios: ['https://v3.fal.media/files/a.mp3'] } }, { trusted }).error, 'unknown_model')
  assert.equal(priceJob({ kind: 'tool', modelId: 'faceless-compose', inputs: { ...inputs, images: [], audios: [] } }, { trusted }).error, 'unknown_model')
  // Fichiers du serveur mais chronologie fausse : refusée par la règle de l'outil.
  assert.equal(priceJob({ kind: 'tool', modelId: 'faceless-compose', inputs: { ...inputs, timeline: { image: [30000], audio: [[0, 60000]] } } }, { trusted }).error, 'invalid_option')
  // Les outils du studio acceptent toujours les fichiers déposés chez fal.
  assert.equal(priceJob({ kind: 'tool', modelId: 'relight', inputs: { image: 'https://v3.fal.media/files/a.png' } }).ok, true)
})

test('image : graine (entier sur 31 bits) et format du fichier (png, jpeg, webp) vérifiés', () => {
  const base = { kind: 'image', modelId: 'nano-banana-2', prompt: 'une carte ancienne du Sahel', resolution: '1K', ratio: '16:9', count: 1 }
  assert.equal(priceJob({ ...base, seed: 0, outputFormat: 'jpeg' }).ok, true)
  assert.equal(priceJob({ ...base, seed: 0x7fffffff, outputFormat: 'webp' }).ok, true)
  for (const seed of [-1, 0x80000000, 1.5, '12']) assert.equal(priceJob({ ...base, seed }).error, 'invalid_option', String(seed))
  for (const outputFormat of ['gif', 'JPEG', '']) assert.equal(priceJob({ ...base, outputFormat }).error, 'invalid_option', outputFormat)
})

test('Nano Banana 2 en 2K : 1,5 fois le prix du 1K (4,3 cauris)', () => {
  const nb2 = IMAGE_MODELS.find((m) => m.id === 'nano-banana-2')
  assert.equal(priceJob({ kind: 'image', modelId: 'nano-banana-2', prompt: 'a', resolution: '2K', count: 1 }).cost, 4.3)
  assert.equal(priceJob({ kind: 'image', modelId: 'nano-banana-2', prompt: 'a', resolution: '1K', count: 1 }).cost, imageCost(nb2, '1K', 1))
})
