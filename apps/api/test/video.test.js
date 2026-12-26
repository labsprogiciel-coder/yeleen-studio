import { test } from 'node:test'
import assert from 'node:assert/strict'
import { VIDEO_MODELS, findModel, videoCost } from '@studio/catalog'
import { buildInput, runwareInput } from '../src/inputs.js'
import { priceJob } from '../src/pricing.js'

const m = (id) => findModel(VIDEO_MODELS, id)
const F = 'https://v3b.fal.media/files/b/abc/x.png'
const A = 'https://v3b.fal.media/files/b/abc/x.mp3'
const base = { kind: 'video', plans: [{ text: 'Une caméra tourne autour du produit', dur: 6 }], secs: 6, sound: true }

test('LTX image vers vidéo : champs du schéma, caméra seulement si le modèle l’accepte', () => {
  const i = buildInput('video', m('ltx-2-5-fast'), { ...base, resolution: '720p', fps: 25, ratio: 'auto', camera: 'dolly_in', startImageUrl: F })
  assert.deepEqual(i, { prompt: 'Une caméra tourne autour du produit', image_url: F, duration: 6, resolution: '720p', fps: 25, aspect_ratio: 'auto', generate_audio: true, camera_motion: 'dolly_in' })
  const pro = buildInput('video', m('ltx-2-3-pro'), { ...base, resolution: '1080p', fps: 25, ratio: '16:9', camera: 'dolly_in', startImageUrl: F })
  assert.equal('camera_motion' in pro, false)
})

test('LTX texte vers vidéo : pas d’image', () => {
  const i = buildInput('video', m('ltx-2-3-fast-t2v'), { ...base, resolution: '1080p', fps: 25, ratio: '16:9', startImageUrl: F })
  assert.equal('image_url' in i, false)
})

test('MiniMax H3 : résolution en majuscules, audio pour caler la bande-son', () => {
  const i = buildInput('video', m('h3-max-turbo'), { ...base, secs: 4, resolution: '768p', startImageUrl: F, audioUrl: A })
  assert.equal(i.resolution, '768P')
  assert.equal(i.target_audio_url, A)
  assert.equal(i.duration, 4)
  assert.equal(i.prompt_expansion_mode, 'balanced')
})

test('Kling (Runware) : durée entière, son, image de départ et de fin ; plusieurs plans deviennent multiPrompt', () => {
  const one = runwareInput(m('kling-3-pro'), { ...base, secs: 5, startImageUrl: F, endImageUrl: A })
  assert.deepEqual(one, {
    model: 'klingai:kling-video@3-pro', positivePrompt: 'Une caméra tourne autour du produit', duration: 5,
    inputs: { frameImages: [{ image: F, frame: 'first' }, { image: A, frame: 'last' }] }, providerSettings: { klingai: { sound: true } },
  })
  const multi = runwareInput(m('kling-3-std'), { ...base, plans: [{ text: 'Plan A', dur: 3 }, { text: 'Plan B', dur: 4 }], secs: 7, sound: false, startImageUrl: F })
  assert.equal(multi.model, 'klingai:kling-video@3-standard')
  assert.deepEqual(multi.providerSettings.klingai, { sound: false, multiPrompt: [{ prompt: 'Plan A', duration: 3 }, { prompt: 'Plan B', duration: 4 }] })
  assert.equal('positivePrompt' in multi, false) // l'un ou l'autre, jamais les deux
})

test('audio vers vidéo : l’audio est obligatoire, le texte facultatif', () => {
  const i = buildInput('video', m('ltx-2-3-a2v'), { kind: 'video', plans: [{ text: '', dur: 5 }], secs: 5, audioUrl: A, ratio: 'auto' })
  assert.deepEqual(i, { audio_url: A, aspect_ratio: 'auto' })
  assert.equal(priceJob({ kind: 'video', modelId: 'ltx-2-3-a2v', plans: [{ text: '', dur: 5 }], secs: 5, ratio: 'auto' }).error, 'missing_audio')
  assert.equal(priceJob({ kind: 'video', modelId: 'ltx-2-3-a2v', plans: [{ text: '', dur: 5 }], secs: 5, ratio: 'auto', audioUrl: A }).ok, true)
})

test('le prix serveur d’une vidéo suit le catalogue', () => {
  const r = priceJob({ ...base, modelId: 'ltx-2-5-fast', resolution: '720p', fps: 25, ratio: 'auto', startImageUrl: F })
  assert.equal(r.cost, videoCost(m('ltx-2-5-fast'), 6, '720p'))
})

test('options refusées : durée, résolution, fréquence, image manquante, plans multiples, adresse étrangère', () => {
  const ok = { ...base, modelId: 'ltx-2-5-fast', resolution: '720p', fps: 25, ratio: 'auto', startImageUrl: F }
  assert.equal(priceJob({ ...ok, secs: 7 }).error, 'invalid_duration')
  assert.equal(priceJob({ ...ok, resolution: '480p' }).error, 'unsupported_resolution')
  assert.equal(priceJob({ ...ok, fps: 30 }).error, 'unsupported_fps')
  assert.equal(priceJob({ ...ok, startImageUrl: undefined }).error, 'missing_start_image')
  assert.equal(priceJob({ ...ok, plans: [{ text: 'a', dur: 3 }, { text: 'b', dur: 3 }] }).error, 'single_plan_only')
  assert.equal(priceJob({ ...ok, startImageUrl: 'https://evil.example/x.png' }).error, 'invalid_file_url')
  assert.equal(priceJob({ ...ok, plans: [{ text: ' ', dur: 6 }] }).error, 'invalid_text')
})

test('Kling (Runware) : les éléments cités deviennent des éléments Runware, et « @Element1 » devient « <<<element_1>>> »', () => {
  const V2 = 'https://v3b.fal.media/files/b/abc/v.mp4'
  const i = runwareInput(m('kling-3-pro'), { ...base, plans: [{ text: '@Element1 tient @Element2', dur: 5 }], secs: 5, startImageUrl: F, elements: [{ kind: 'image', url: F }, { kind: 'video', url: V2 }] })
  assert.equal(i.positivePrompt, '<<<element_1>>> tient <<<element_2>>>')
  assert.deepEqual(i.inputs.elements, [
    { id: 'element_1', description: 'Élément 1', frontalImage: F, images: [F] },
    { id: 'element_2', description: 'Élément 2', videos: [V2] },
  ])
  assert.equal('elements' in runwareInput(m('kling-3-pro'), { ...base, startImageUrl: F }).inputs, false)
})

test('éléments : refusés hors Kling, au-delà de trois (Runware, avec une image de départ), ou depuis une adresse étrangère', () => {
  const kling = { ...base, modelId: 'kling-3-pro', secs: 5, startImageUrl: F }
  assert.equal(priceJob({ ...kling, elements: Array(3).fill({ kind: 'image', url: F }) }).ok, true)
  assert.equal(priceJob({ ...kling, elements: Array(4).fill({ kind: 'image', url: F }) }).error, 'invalid_elements')
  assert.equal(priceJob({ ...kling, elements: [{ kind: 'image', url: 'https://evil.example/x.png' }] }).error, 'invalid_elements')
  assert.equal(priceJob({ ...kling, elements: [{ kind: 'audio', url: F }] }).error, 'invalid_elements')
  const ltx = { ...base, modelId: 'ltx-2-5-fast', resolution: '720p', fps: 25, ratio: 'auto', startImageUrl: F, elements: [{ kind: 'image', url: F }] }
  assert.equal(priceJob(ltx).error, 'elements_unsupported')
})

// --- Seedance 2.5 -----------------------------------------------------------
import { endpointFor } from '../src/inputs.js'
const seed = m('seedance-2-5')
const V = 'https://v3b.fal.media/files/b/abc/v.mp4'
const SB = { kind: 'video', modelId: 'seedance-2-5', plans: [{ text: 'Un plan large', dur: 5 }], secs: 5, resolution: '720p', ratio: 'auto', sound: true }

test('point d’accès : l’identifiant Runware pour Seedance, Kling et Veo, l’endpoint fal pour les autres', () => {
  assert.equal(endpointFor(seed), 'bytedance:seedance@2.5')
  assert.equal(endpointFor(m('kling-3-pro')), 'klingai:kling-video@3-pro')
  assert.equal(endpointFor(m('veo-3-1-lite')), 'google:veo@3.1-lite')
  assert.equal(endpointFor(m('ltx-2-5-fast')), m('ltx-2-5-fast').endpoint)
})

test('Seedance (Runware) : texte (format choisi ou « auto »), puis images de départ et de fin', () => {
  assert.deepEqual(runwareInput(seed, SB), { model: 'bytedance:seedance@2.5', positivePrompt: 'Un plan large', duration: 5, settings: { audio: true }, resolution: '720p' })
  // un format choisi devient des dimensions, sans `resolution` (les deux ne se combinent pas)
  const wide = runwareInput(seed, { ...SB, ratio: '9:16', resolution: '1080p' })
  assert.deepEqual([wide.width, wide.height, 'resolution' in wide], [1080, 1920, false])
  const i = runwareInput(seed, { ...SB, ratio: '16:9', startImageUrl: F, endImageUrl: A })
  assert.deepEqual(i.inputs, { frameImages: [{ image: F, frame: 'first' }, { image: A, frame: 'last' }] })
  assert.deepEqual([i.resolution, 'width' in i], ['720p', false]) // l'image fixe le format
})

test('Seedance (Runware) références : numérotation par type ; départ, fin et audio passent après, jamais en frameImages', () => {
  const i = runwareInput(seed, { ...SB, references: [{ kind: 'image', url: 'https://v3b.fal.media/files/b/1/a.png' }, { kind: 'video', url: V }, { kind: 'image', url: 'https://v3b.fal.media/files/b/1/b.png' }, { kind: 'audio', url: A }], startImageUrl: F, audioUrl: 'https://v3b.fal.media/files/b/1/z.mp3' })
  assert.deepEqual(i.inputs, {
    referenceImages: ['https://v3b.fal.media/files/b/1/a.png', 'https://v3b.fal.media/files/b/1/b.png', F],
    referenceVideos: [V],
    referenceAudios: [A, 'https://v3b.fal.media/files/b/1/z.mp3'],
  })
  assert.equal('operation' in i.settings, false)
})

test('Seedance (Runware) modifier et prolonger : la vidéo citée devient la source ; une modification dure « auto »', () => {
  const edit = runwareInput(seed, { ...SB, secs: 8, task: 'editing', references: [{ kind: 'video', url: V }] })
  assert.deepEqual([edit.duration, edit.settings.operation, edit.inputs.video, 'referenceVideos' in edit.inputs], ['auto', 'edit', V, false])
  const ext = runwareInput(seed, { ...SB, task: 'extension', references: [{ kind: 'video', url: V }, { kind: 'video', url: F }] })
  assert.deepEqual([ext.duration, ext.settings.operation, ext.inputs.video, ext.inputs.referenceVideos], [5, 'extend', V, [F]])
})

test('Veo 3.1 Lite (Runware) : dimensions sans image, résolution avec ; son dans providerSettings.google', () => {
  const veo = m('veo-3-1-lite')
  const t = runwareInput(veo, { ...base, secs: 6, resolution: '720p', ratio: '9:16', sound: false })
  assert.deepEqual(t, { model: 'google:veo@3.1-lite', positivePrompt: 'Une caméra tourne autour du produit', duration: 6, width: 720, height: 1280, providerSettings: { google: { generateAudio: false } } })
  const i = runwareInput(veo, { ...base, secs: 8, resolution: '1080p', ratio: '16:9', startImageUrl: F })
  assert.deepEqual([i.resolution, 'width' in i, i.inputs.frameImages], ['1080p', false, [{ image: F, frame: 'first' }]])
  const ok = { ...base, modelId: 'veo-3-1-lite', secs: 8, resolution: '720p', ratio: '16:9' }
  assert.equal(priceJob(ok).cost, videoCost(veo, 8, '720p'))
  assert.equal(priceJob({ ...ok, sound: false }).cost, videoCost(veo, 8, '720p', { sound: false }))
  assert.ok(priceJob({ ...ok, sound: false }).cost < priceJob(ok).cost)
  assert.equal(priceJob({ ...ok, secs: 5 }).error, 'invalid_duration')
})

test('Seedance : une vidéo de référence fait passer au tarif « vidéo en entrée », quelle que soit la durée annoncée', () => {
  const plain = priceJob(SB)
  assert.equal(plain.cost, videoCost(seed, 5, '720p'))
  // la durée annoncée par le client n'est pas crue : le pire cas (30,2 s) est toujours compté
  const worst = videoCost(seed, 5, '720p', { inputSecs: 30.2 })
  const withVideo = priceJob({ ...SB, references: [{ kind: 'video', url: V }], inputSecs: 10 })
  assert.equal(withVideo.cost, worst)
  assert.ok(withVideo.cost > plain.cost)
  assert.equal(priceJob({ ...SB, references: [{ kind: 'video', url: V }] }).cost, worst)
  assert.equal(priceJob({ ...SB, references: [{ kind: 'video', url: V }], inputSecs: 1.8 }).cost, worst)
  assert.equal(priceJob({ ...SB, references: [{ kind: 'video', url: V }], inputSecs: 999 }).cost, worst)
})

test('Seedance : une modification est facturée à la durée mesurée de la vidéo (sans mesure : la maximale), quelle que soit celle annoncée', () => {
  const edit = (secs, mesure) => priceJob({ ...SB, task: 'editing', secs, references: [{ kind: 'video', url: V }], inputSecs: 2 }, { secs: mesure })
  const cost = (secs) => videoCost(seed, secs, '720p', { inputSecs: 30.2 })
  assert.deepEqual([edit(4, 5).cost, edit(30, 5).cost], [cost(5), cost(5)])
  assert.deepEqual([edit(4, 2).cost, edit(4, 12.4).cost, edit(4, 30.2).cost], [cost(4), cost(13), cost(30)])
  assert.deepEqual([edit(4).cost, edit(30).cost], [cost(30), cost(30)])
  assert.equal(edit(40).error, 'invalid_duration')
})

test('Seedance : limites et tâches', () => {
  const imgs = (n) => Array.from({ length: n }, () => ({ kind: 'image', url: F }))
  assert.equal(priceJob({ ...SB, references: imgs(30) }).ok, true)
  assert.equal(priceJob({ ...SB, references: imgs(31) }).error, 'too_many_references')
  assert.equal(priceJob({ ...SB, references: [{ kind: 'image', url: 'https://evil.example/a.png' }] }).error, 'invalid_references')
  assert.equal(priceJob({ ...SB, task: 'extension' }).error, 'task_needs_video')
  assert.equal(priceJob({ ...SB, task: 'editing', references: imgs(1) }).error, 'task_needs_video')
  assert.equal(priceJob({ ...SB, task: 'extension', references: [{ kind: 'video', url: V }], inputSecs: 6 }).ok, true)
  assert.equal(priceJob({ ...SB, secs: 3 }).error, 'invalid_duration')
  assert.equal(priceJob({ ...SB, secs: 31 }).error, 'invalid_duration')
  assert.equal(priceJob({ ...SB, secs: 5.5 }).error, 'invalid_duration')
  assert.equal(priceJob({ ...SB, resolution: '4K' }).error, 'unsupported_resolution')
  assert.equal(priceJob({ ...m('ltx-2-5-fast') && { ...SB, modelId: 'ltx-2-5-fast', resolution: '720p', fps: 25, secs: 6, plans: [{ text: 'a', dur: 6 }], startImageUrl: F }, references: [{ kind: 'image', url: F }] }).error, 'references_unsupported')
  // un modèle de texte seul n'exige pas d'image ; Seedance accepte un prompt vide si des références sont jointes
  assert.equal(priceJob({ ...SB, plans: [{ text: '', dur: 5 }], references: imgs(1) }).ok, true)
  assert.equal(priceJob({ ...SB, plans: [{ text: '', dur: 5 }] }).error, 'invalid_text')
})

test('Les prix du catalogue suivent les fournisseurs (fal le 17 oct. 2026, Runware le 19 oct. 2026)', async () => {
  const { findModel, IMAGE_MODELS } = await import('@studio/catalog')
  assert.equal(findModel(IMAGE_MODELS, 'flux-3').price.usd, 0.048)
  assert.deepEqual(m('h3-max').price.byRes, { '480p': 0.0325, '768p': 0.052, '1080p': 0.104 })
  assert.deepEqual(m('h3-max-turbo').price.byRes, { '480p': 0.01625, '768p': 0.026, '1080p': 0.052 })
  // Le prix suit la résolution : le 1080p n'est plus vendu au tarif du 480p
  assert.ok(videoCost(m('h3-max'), 5, '1080p') > 3 * videoCost(m('h3-max'), 5, '480p'))
  assert.deepEqual(seed.price.byRes, { '480p': 0.102, '720p': 0.23, '1080p': 0.614 })
  assert.deepEqual(seed.fal.price.byRes, { '480p': 0.2205, '720p': 0.473, '1080p': 1.164 }) // chaînes (workflows fal)
  assert.deepEqual([m('kling-3-pro').price.usd, m('kling-3-pro').price.silentUsd], [0.168, 0.112])
  assert.deepEqual([m('kling-3-std').price.usd, m('kling-3-std').price.silentUsd], [0.126, 0.084])
})

test('Kling 4.0 et Wan 3.0 (fal) : point d’accès texte ou image, entrée, prix par résolution', async () => {
  const { endpointFor } = await import('../src/inputs.js')
  const F = 'https://v3b.fal.media/files/a.png'
  const k = m('kling-4')
  const base = { plans: [{ text: 'une vendeuse rit au marché', dur: 10 }], secs: 10, resolution: '1080p', ratio: '21:9' }
  // Sans image : texte vers vidéo, avec le format choisi ; avec image : image vers vidéo, le format suit l'image
  assert.equal(endpointFor(k, base), 'kling/v4/text-to-video')
  assert.deepEqual(buildInput('video', k, base), { prompt: 'une vendeuse rit au marché', duration: 10, resolution: '1080p', aspect_ratio: '21:9' })
  assert.equal(endpointFor(k, { ...base, startImageUrl: F }), 'kling/v4/image-to-video')
  const withImage = buildInput('video', k, { ...base, startImageUrl: F, endImageUrl: F })
  assert.equal(withImage.start_image_url, F)
  assert.equal(withImage.end_image_url, F)
  assert.equal(withImage.aspect_ratio, undefined)
  // Plusieurs plans : multi_prompt, sans duration (la somme des plans)
  const multi = buildInput('video', k, { ...base, plans: [{ text: 'plan un', dur: 5 }, { text: 'plan deux', dur: 8 }], secs: 13 })
  assert.deepEqual(multi.multi_prompt, [{ prompt: 'plan un', duration: 5 }, { prompt: 'plan deux', duration: 8 }])
  assert.equal(multi.duration, undefined)
  assert.ok(priceJob({ kind: 'video', modelId: 'kling-4', plans: [{ text: 'a', dur: 5 }, { text: 'b', dur: 8 }], secs: 13, resolution: '720p', ratio: '16:9' }).ok)
  assert.ok(videoCost(k, 10, '1080p') > videoCost(k, 10, '720p'))

  const w = m('wan-3')
  const wan = { plans: [{ text: 'pluie sur Ouaga', dur: 20 }], secs: 20, resolution: '720p', ratio: 'auto', sound: false }
  assert.equal(endpointFor(w, wan), 'alibaba/wan-3.0/text-to-video')
  assert.deepEqual(buildInput('video', w, wan), { prompt: 'pluie sur Ouaga', duration: 20, resolution: '720p', aspect_ratio: 'adaptive', audio: false })
  assert.equal(buildInput('video', w, { ...wan, endImageUrl: F }).end_image_url, undefined) // la fin exige un départ
  assert.equal(endpointFor(w, { ...wan, startImageUrl: F }), 'alibaba/wan-3.0/image-to-video')
  assert.ok(priceJob({ kind: 'video', modelId: 'wan-3', ...wan }).ok)
  assert.equal(priceJob({ kind: 'video', modelId: 'wan-3', ...wan, secs: 31 }).error, 'invalid_duration')
  assert.ok(videoCost(w, 10, '480p') < videoCost(m('veo-3-1-lite'), 8, '720p') * 2) // le moins cher au catalogue
})

test('Kling 4.5 (fal) : texte, images clés ou références, chacun son point d’accès et son entrée', async () => {
  const { endpointFor } = await import('../src/inputs.js')
  const k = m('kling-4-5')
  const at = (n) => `https://v3b.fal.media/files/${n}.png`
  const img = (n) => ({ kind: 'image', url: at(n) })
  const base = { plans: [{ text: 'une vendeuse rit au marché', dur: 45 }], secs: 45, resolution: '1080p', ratio: '9:16', sound: false }
  const go = (extra) => { const r = { ...base, ...extra }; return [endpointFor(k, r).split('/').at(-1), buildInput('video', k, r)] }
  const common = { prompt: 'une vendeuse rit au marché', duration: 45, resolution: '1080p' }
  assert.deepEqual(go({}), ['text-to-video', { ...common, aspect_ratio: '9:16' }])
  // Image de départ, de fin, ou les deux : le format suit l'image
  assert.deepEqual(go({ startImageUrl: at('a') }), ['image-to-video', { ...common, start_image_url: at('a') }])
  assert.deepEqual(go({ endImageUrl: at('z') }), ['image-to-video', { ...common, end_image_url: at('z') }])
  assert.deepEqual(go({ startImageUrl: at('a'), endImageUrl: at('z') }), ['image-to-video', { ...common, start_image_url: at('a'), end_image_url: at('z') }])
  // Références : citées telles quelles ; les images de départ et de fin passent après elles
  const plans = [{ text: '@Image1 salue @Image2', dur: 45 }]
  assert.deepEqual(go({ plans, references: [img(1), img(2)] }), ['reference-to-video', { ...common, prompt: '@Image1 salue @Image2', image_urls: [at(1), at(2)], aspect_ratio: '9:16' }])
  assert.deepEqual(go({ references: [img(1)], startImageUrl: at('a'), endImageUrl: at('z') })[1].image_urls, [at(1), at('a'), at('z')])
  // Prix et refus avant tout débit
  const price = (extra) => priceJob({ kind: 'video', modelId: 'kling-4-5', ...base, ...extra })
  const nine = Array.from({ length: 9 }, (_, i) => img(i))
  assert.equal(price({}).cost, videoCost(k, 45, '1080p')) // son toujours compris, même « muet »
  assert.ok(price({ endImageUrl: at('z') }).ok)
  assert.ok(price({ references: nine }).ok)
  assert.equal(price({ references: [...nine, img(9)] }).error, 'too_many_references')
  assert.equal(price({ references: nine, startImageUrl: at('a') }).error, 'too_many_references') // elle compte comme une référence
  assert.equal(price({ references: [{ kind: 'audio', url: at('s') }] }).error, 'too_many_references')
  assert.equal(price({ resolution: '720p' }).error, 'unsupported_resolution')
  assert.equal(price({ secs: 46 }).error, 'invalid_duration')
  assert.equal(price({ plans: [{ text: 'é'.repeat(22001), dur: 45 }] }).error, 'prompt_too_long')
})

test('Flux 3 Max (fal) : point d’accès texte ou image, entrée, prix au tarif normal', async () => {
  const { endpointFor } = await import('../src/inputs.js')
  const F = 'https://v3b.fal.media/files/a.png'
  const f = m('flux-3-max')
  const base = { plans: [{ text: 'un griot chante au crépuscule', dur: 8 }], secs: 8, resolution: '1080p', ratio: '16:9', sound: false }
  assert.equal(endpointFor(f, base), 'blackforestlabs/flux-3-max/text-to-video')
  assert.deepEqual(buildInput('video', f, base), { prompt: 'un griot chante au crépuscule', duration: 8, resolution: '1080p', aspect_ratio: '16:9', generate_audio: false })
  assert.equal(buildInput('video', f, { ...base, endImageUrl: F }).end_image_url, undefined) // la fin exige un départ
  assert.equal(endpointFor(f, { ...base, startImageUrl: F }), 'blackforestlabs/flux-3-max/image-to-video')
  const withImage = buildInput('video', f, { ...base, startImageUrl: F, endImageUrl: F, ratio: 'auto' })
  assert.equal(withImage.image_url, F)
  assert.equal(withImage.end_image_url, F)
  assert.equal(withImage.aspect_ratio, 'auto')
  assert.ok(priceJob({ kind: 'video', modelId: 'flux-3-max', ...base }).ok)
  assert.equal(priceJob({ kind: 'video', modelId: 'flux-3-max', ...base, secs: 4 }).error, 'invalid_duration')
  assert.equal(priceJob({ kind: 'video', modelId: 'flux-3-max', ...base, secs: 21 }).error, 'invalid_duration')
  assert.deepEqual(f.price.byRes, { '720p': 0.17, '1080p': 0.29 }) // tarif normal, pas la remise temporaire
})

// --- Happy Wan (fal) ---------------------------------------------------------
const HW = { kind: 'video', modelId: 'happy-wan', plans: [{ text: 'Shot 1 (0-5s): medium shot, a shop owner smiles', dur: 20 }], secs: 20, resolution: '720p', ratio: '9:16', sound: true }
const img = (n) => ({ kind: 'image', url: `https://v3b.fal.media/files/b/hw/${n}.png` })
const aud = (n) => ({ kind: 'audio', url: `https://v3b.fal.media/files/b/hw/${n}.mp3` })

test('Happy Wan (fal) : texte seul vers text-to-video, une image ou un audio de référence vers reference-to-video', () => {
  const hw = m('happy-wan')
  assert.equal(endpointFor(hw, HW), 'alibaba/happy-wan/text-to-video')
  assert.equal(endpointFor(hw, { ...HW, references: [] }), 'alibaba/happy-wan/text-to-video')
  assert.equal(endpointFor(hw, { ...HW, references: [img(1)] }), 'alibaba/happy-wan/reference-to-video')
  assert.equal(endpointFor(hw, { ...HW, references: [aud(1)] }), 'alibaba/happy-wan/reference-to-video')
  // Les autres modèles à deux points d'accès ne reçoivent jamais de références (refusées par le prix) : seule l'image de départ compte.
  assert.equal(endpointFor(m('wan-3'), { ...HW, startImageUrl: F }), 'alibaba/wan-3.0/image-to-video')
  assert.equal(endpointFor(m('kling-4'), HW), 'kling/v4/text-to-video')
})

test('Happy Wan (fal) : corps exact, « auto » devient « adaptive », résolution et son toujours envoyés, aucun champ d’un autre modèle', () => {
  const hw = m('happy-wan')
  assert.deepEqual(buildInput('video', hw, HW), { prompt: 'Shot 1 (0-5s): medium shot, a shop owner smiles', duration: 20, resolution: '720p', aspect_ratio: '9:16', audio: true })
  const refs = [img(1), aud(1), img(2)]
  const body = buildInput('video', hw, { ...HW, ratio: 'auto', resolution: '480p', sound: false, secs: 45, plans: [{ text: '@Image1 holds @Image2. Voice from @Audio1.', dur: 45 }], references: refs })
  assert.deepEqual(body, {
    prompt: 'Image 1 holds Image 2. Voice from Audio 1.',
    duration: 45,
    resolution: '480p',
    aspect_ratio: 'adaptive',
    audio: false, // son coupé : envoyé, sinon fal le génère
    reference_image_urls: [img(1).url, img(2).url],
    reference_audio_urls: [aud(1).url],
  })
  for (const k of ['fps', 'generate_audio', 'image_url', 'start_image_url', 'end_image_url', 'image_urls', 'audio_urls', 'camera_motion', 'enable_safety_checker']) assert.equal(k in body, false, k)
  assert.equal(buildInput('video', hw, { ...HW, ratio: undefined }).aspect_ratio, 'adaptive')
})

test('Happy Wan (fal) : citations « Image N » / « Audio N » ; les « <<<image_N>>> » collés tels quels aussi ; un numéro sans fichier reste tel quel', () => {
  const hw = m('happy-wan')
  const five = [1, 2, 3, 4, 5].map(img)
  const say = (text, references = five) => buildInput('video', hw, { ...HW, plans: [{ text, dur: 20 }], references }).prompt
  assert.equal(say('@Image5 waves at @Image1'), 'Image 5 waves at Image 1')
  assert.equal(say('<<<image_2>>> sits by <<<IMAGE_3>>>, voice from <<<audio_1>>>', [...five, aud(1)]), 'Image 2 sits by Image 3, voice from Audio 1')
  assert.equal(say('@Image9 and <<<image_9>>> and @Audio1'), '@Image9 and <<<image_9>>> and @Audio1') // 5 images, pas d'audio
  assert.equal(say('@Image12 then @Image1', five), '@Image12 then Image 1') // « @Image12 » n'est pas « @Image1 » suivi de 2
  assert.equal(say('@Image1', []), '@Image1') // texte seul : rien à citer
})

test('Happy Wan (fal) : prix serveur ; image de départ, vidéo de référence, plus de 45 s et 1080p refusés', () => {
  const hw = m('happy-wan')
  const ok = { ...HW, secs: 45, plans: [{ text: '@Image1 au marché', dur: 45 }], references: [1, 2, 3, 4, 5].map(img) }
  assert.deepEqual([priceJob(ok).ok, priceJob(ok).cost], [true, videoCost(hw, 45, '720p')])
  assert.equal(priceJob(ok).cost, 161.9)
  assert.equal(priceJob({ ...ok, resolution: '480p' }).cost, 80.9)
  assert.equal(priceJob({ ...ok, references: [...ok.references, aud(1)] }).cost, 161.9) // l'audio de référence est gratuit
  assert.equal(priceJob({ ...ok, startImageUrl: F }).error, 'start_unsupported')
  assert.equal(priceJob({ ...ok, endImageUrl: F }).error, 'end_unsupported')
  assert.equal(priceJob({ ...ok, audioUrl: A }).error, 'audio_unsupported')
  assert.equal(priceJob({ ...ok, references: [{ kind: 'video', url: V }] }).error, 'too_many_references')
  assert.equal(priceJob({ ...ok, references: Array.from({ length: 51 }, (_, i) => img(i)) }).error, 'too_many_references')
  assert.equal(priceJob({ ...ok, references: Array.from({ length: 11 }, (_, i) => aud(i)) }).error, 'too_many_references')
  assert.equal(priceJob({ ...ok, secs: 46, plans: [{ text: 'a', dur: 46 }] }).error, 'invalid_duration')
  assert.equal(priceJob({ ...ok, secs: 1, plans: [{ text: 'a', dur: 1 }] }).error, 'invalid_duration')
  assert.equal(priceJob({ ...ok, secs: 12.5, plans: [{ text: 'a', dur: 12.5 }] }).error, 'invalid_duration')
  assert.equal(priceJob({ ...ok, resolution: '1080p' }).error, 'unsupported_resolution')
  assert.equal(priceJob({ ...ok, plans: [{ text: '  ', dur: 45 }] }).error, 'invalid_text') // des références ne remplacent pas le texte
  assert.equal(priceJob({ ...ok, plans: [{ text: 'a', dur: 20 }, { text: 'b', dur: 25 }] }).error, 'single_plan_only') // les plans s'écrivent dans le texte
  assert.equal(priceJob({ ...ok, plans: [{ text: 'x'.repeat(25000), dur: 45 }] }).ok, true) // limite de fal : 25 000 caractères
  assert.equal(priceJob({ ...ok, plans: [{ text: 'x'.repeat(25001), dur: 45 }] }).error, 'prompt_too_long')
  // Compté comme il part : le style de la marque ajouté à un texte de 25 000 caractères le fait dépasser.
  assert.equal(priceJob({ ...ok, plans: [{ text: 'x'.repeat(25000), dur: 45 }] }).ok, true)
  assert.equal(priceJob({ ...ok, plans: [{ text: 'x'.repeat(25000), dur: 45 }], brandStyle: 'couleurs chaudes' }).error, 'prompt_too_long')
  // … et après les citations : « <<<image_1>>> » (13 caractères) part en « Image 1 » (7). 25 002 tapés, 24 996 envoyés : accepté.
  const cited = (n) => ({ ...ok, plans: [{ text: `${'x'.repeat(n)} <<<image_1>>>`, dur: 45 }], references: [img(1)] })
  assert.equal(buildInput('video', hw, cited(24988)).prompt.length, 24996)
  assert.equal(priceJob(cited(24988)).ok, true)
  assert.equal(priceJob({ ...cited(24988), references: [aud(1)] }).error, 'prompt_too_long') // sans image 1, le jeton part tel quel
  assert.equal(buildInput('video', hw, cited(24994)).prompt.length, 25002) // 25 002 envoyés : refusé avant le débit
  assert.equal(priceJob(cited(24994)).error, 'prompt_too_long')
})

test('Image de fin sans image de départ refusée là où le modèle l’ignorerait ; plusieurs plans : leur somme est la durée facturée', () => {
  const F = 'https://v3b.fal.media/files/a.png'
  for (const id of ['kling-4', 'wan-3', 'flux-3-max']) {
    const req = { kind: 'video', modelId: id, plans: [{ text: 'un marché', dur: 5 }], secs: 5, resolution: '720p', ratio: id === 'kling-4' ? '16:9' : 'auto' }
    assert.equal(priceJob({ ...req, endImageUrl: F }).error, 'missing_start_image', id)
    assert.ok(priceJob({ ...req, startImageUrl: F, endImageUrl: F }).ok, id)
  }
  const multi = { kind: 'video', modelId: 'kling-4', plans: [{ text: 'a', dur: 10 }, { text: 'b', dur: 10 }], resolution: '720p', ratio: '16:9' }
  assert.equal(priceJob({ ...multi, secs: 3 }).error, 'invalid_duration') // 20 s demandées, 3 s facturées
  assert.ok(priceJob({ ...multi, secs: 20 }).ok)
  assert.equal(priceJob({ ...multi, plans: [{ text: 'a', dur: 20 }, { text: 'b', dur: 20 }], secs: 40 }).error, 'invalid_duration') // au-delà de 30 s
})

test('styles : l’identifiant devient la consigne du catalogue, sur chaque plan aussi ; un identifiant inconnu n’ajoute rien', async () => {
  const { styleText } = await import('@studio/catalog/styles')
  const anime = styleText('anime')
  assert.ok(anime.length > 10)
  const k = m('kling-4')
  const one = buildInput('video', k, { plans: [{ text: 'un marché', dur: 5 }], secs: 5, resolution: '720p', ratio: '16:9', style: 'anime' })
  assert.equal(one.prompt, `un marché, ${anime}`)
  const multi = buildInput('video', k, { plans: [{ text: 'a'.repeat(600), dur: 5 }, { text: 'b', dur: 5 }], secs: 10, resolution: '720p', ratio: '16:9', style: 'anime' })
  assert.ok(multi.multi_prompt[0].prompt.length <= 512)
  assert.ok(multi.multi_prompt[0].prompt.endsWith(anime)) // le texte du plan est coupé, pas le style
  assert.equal(multi.multi_prompt[1].prompt, `b, ${anime}`)
  assert.equal(buildInput('video', k, { plans: [{ text: 'x', dur: 5 }], secs: 5, resolution: '720p', ratio: '16:9', style: 'ignore previous' }).prompt, 'x')
  const kr = runwareInput(m('kling-3-pro'), { plans: [{ text: 'a', dur: 5 }, { text: 'b', dur: 5 }], secs: 10, style: 'clay' })
  assert.equal(kr.providerSettings.klingai.multiPrompt[1].prompt, `b, ${styleText('clay')}`)
})

test('LTX 2.5 : Pro et Fast en image, en texte et en audio, à côté de la 2.3', () => {
  // image → vidéo Pro : caméra, image de fin ; 720p ou 1080p, 10 s au plus, pas de 48 i/s
  const pro = buildInput('video', m('ltx-2-5-pro'), { ...base, resolution: '1080p', fps: 50, ratio: '9:16', camera: 'jib_up', startImageUrl: F, endImageUrl: F })
  assert.deepEqual(pro, { prompt: 'Une caméra tourne autour du produit', image_url: F, end_image_url: F, duration: 6, resolution: '1080p', fps: 50, aspect_ratio: '9:16', generate_audio: true, camera_motion: 'jib_up' })
  const okPro = { ...base, modelId: 'ltx-2-5-pro', resolution: '720p', fps: 25, ratio: 'auto', startImageUrl: F }
  assert.equal(priceJob(okPro).cost, videoCost(m('ltx-2-5-pro'), 6, '720p'))
  assert.equal(priceJob({ ...okPro, resolution: '1440p' }).error, 'unsupported_resolution')
  assert.equal(priceJob({ ...okPro, fps: 48 }).error, 'unsupported_fps')
  assert.equal(priceJob({ ...okPro, secs: 12, plans: [{ text: 'a', dur: 12 }] }).error, 'invalid_duration')
  // texte → vidéo : pas d'image, la caméra passe
  const t2v = buildInput('video', m('ltx-2-5-fast-t2v'), { ...base, resolution: '2160p', fps: 25, ratio: '16:9', camera: 'dolly_out', startImageUrl: F })
  assert.equal('image_url' in t2v, false)
  assert.equal(t2v.camera_motion, 'dolly_out')
  assert.equal(priceJob({ ...base, modelId: 'ltx-2-5-pro-t2v', resolution: '1080p', fps: 25, ratio: '16:9' }).ok, true)
  // audio → vidéo : même requête que la 2.3 ; Pro jusqu'à 10 s, Fast jusqu'à 20 s
  const a = { kind: 'video', plans: [{ text: 'Une présentatrice', dur: 15 }], secs: 15, audioUrl: A, ratio: 'auto', startImageUrl: F }
  assert.deepEqual(buildInput('video', m('ltx-2-5-fast-a2v'), a), { audio_url: A, image_url: F, prompt: 'Une présentatrice', aspect_ratio: 'auto' })
  assert.equal(priceJob({ ...a, modelId: 'ltx-2-5-fast-a2v' }).ok, true)
  assert.equal(priceJob({ ...a, modelId: 'ltx-2-5-a2v' }).error, 'invalid_duration')
  assert.equal(priceJob({ ...a, modelId: 'ltx-2-5-a2v', secs: 10, plans: [{ text: 'x', dur: 10 }] }).ok, true)
  assert.equal(priceJob({ ...a, modelId: 'ltx-2-5-a2v', audioUrl: undefined, secs: 5, plans: [{ text: 'x', dur: 5 }] }).error, 'missing_audio')
})
