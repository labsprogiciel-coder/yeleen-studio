import { test } from 'node:test'
import assert from 'node:assert/strict'
import { IMAGE_MODELS, VIDEO_MODELS, AUDIO_MODELS, imageCost, videoCost, voiceCost, toJetons, findModel } from '../src/models.js'
import * as cat from '../src/models.js'
import * as text from '../src/text.js'

test('toJetons applique la marge ×2 et un plancher de 0,1', () => {
  assert.equal(toJetons(0), 0.1)
  assert.ok(toJetons(0.14) > toJetons(0.07))
})

test('chaque modèle a un identifiant unique et un prix', () => {
  for (const list of [IMAGE_MODELS, VIDEO_MODELS, AUDIO_MODELS]) {
    assert.equal(new Set(list.map((m) => m.id)).size, list.length)
    for (const m of list) assert.ok(m.price && (m.provider === 'runware' ? /^[a-z]+:[\w.-]+@[\w.-]+$/.test(m.air) : m.endpoint), m.id)
  }
})

test('Runware : le son et une vidéo en entrée changent le prix ; sans précision, le tarif le plus haut', () => {
  const kling = findModel(VIDEO_MODELS, 'kling-3-pro')
  assert.equal(videoCost(kling, 5, undefined), toJetons(0.168 * 5))
  assert.equal(videoCost(kling, 5, undefined, { sound: false }), toJetons(0.112 * 5))
  const veo = findModel(VIDEO_MODELS, 'veo-3-1-lite')
  assert.equal(videoCost(veo, 8, '720p', { sound: false }), toJetons(0.03 * 8))
  assert.equal(videoCost(veo, 8, '1080p'), toJetons(0.08 * 8))
  const seed = findModel(VIDEO_MODELS, 'seedance-2-5')
  assert.equal(videoCost(seed, 5, '480p'), toJetons(0.102 * 5))
  assert.equal(videoCost(seed, 5, '480p', { sound: false }), videoCost(seed, 5, '480p')) // Seedance : même prix avec ou sans son
  assert.equal(videoCost(seed, 5, '720p', { inputSecs: 30.2 }), toJetons(0.295 * 5)) // tarif « vidéo en entrée », durée produite seule
})

test('chaînes : les modèles Runware y gardent leur point d’accès et leur prix fal, ou n’y figurent pas', async () => {
  const { ENTRIES } = await import('../src/chainDefs.js')
  const vid = (id) => ENTRIES.find((e) => e.id === `vid:${id}`)?.model
  assert.equal(vid('kling-3-pro').endpoint, 'fal-ai/kling-video/v3/pro/image-to-video')
  assert.equal(vid('seedance-2-5').price.byRes['720p'], 0.473)
  assert.equal(vid('veo-3-1-lite'), undefined)
  assert.equal(vid('kling-3-std'), undefined)
  for (const e of ENTRIES) assert.ok(e.model.endpoint, e.id)
  // Higgsfield (image comme vidéo) : pas de point d'accès fal, donc absent des chaînes ; les images fal y restent.
  for (const e of ENTRIES) assert.equal(e.model.provider === 'higgsfield', false, e.id)
  for (const id of ['soul-2', 'soul-cinema', 'soul-standard']) assert.equal(ENTRIES.some((e) => e.id === `img:${id}`), false, id)
  assert.deepEqual(ENTRIES.filter((e) => e.kind === 'image').map((e) => e.model.id), IMAGE_MODELS.filter((m) => !m.provider).map((m) => m.id))
  assert.ok(ENTRIES.some((e) => e.kind === 'image'))
})

test('les coûts sont positifs et croissent avec la quantité', () => {
  const img = IMAGE_MODELS[0]
  assert.ok(imageCost(img, img.caps.resolutions[0], 2) > imageCost(img, img.caps.resolutions[0], 1))
  const vid = findModel(VIDEO_MODELS, 'ltx-2-5-fast')
  assert.ok(videoCost(vid, 10, '720p') > videoCost(vid, 5, '720p'))
  assert.ok(voiceCost(AUDIO_MODELS[0], 2500) > voiceCost(AUDIO_MODELS[0], 900))
})

test('les voix ont des identifiants uniques et findVoice retombe sur la première', async () => {
  const { VOICES, findVoice } = await import('../src/voices.js')
  assert.equal(new Set(VOICES.map((v) => v.id)).size, VOICES.length)
  assert.equal(findVoice('inconnue').id, VOICES[0].id)
})

test('modèles : un par workflow, au prix du catalogue, avec ce qui manque pour lancer', async () => {
  const { RECIPES, recipeCost, recipeIssue } = await import('../src/recipes.js')
  const { WORKFLOWS, workflowCost } = await import('../src/workflows.js')
  assert.equal(RECIPES.length, WORKFLOWS.length)
  for (const r of RECIPES) assert.equal(recipeCost(r.id), workflowCost(r.workflow))
  assert.match(recipeIssue('wf-weather', { photos: {} }), /Ajoutez/)
  assert.match(recipeIssue('wf-weather', { texts: { weather: '' }, photos: { image_urls: 1 } }), /météo/i)
  assert.equal(recipeIssue('wf-weather', { texts: { weather: 'pluie' }, photos: { image_urls: 1 } }), null)
  assert.equal(recipeIssue('wf-photo-to-video', { photos: { person1: 1, person2: 1 } }), null)
  assert.equal(recipeIssue('wf-kling-multi-shot-creator', { texts: { prompt: 'idée' } }), null)
  // deux textes (Changer un objet) et une liste de villes (Voyage de ville en ville)
  assert.match(recipeIssue('wf-replace-anything', { texts: { text_prompt: 'le sac' }, photos: { image_url: 1 } }), /par quoi/i)
  assert.equal(recipeIssue('wf-replace-anything', { texts: { text_prompt: 'le sac', prompt: 'un sac rouge' }, photos: { image_url: 1 } }), null)
  assert.match(recipeIssue('wf-city-journey', { texts: { cities: 'Dakar\nParis' }, photos: { image_urls: 1 } }), /3 villes/)
  assert.match(recipeIssue('wf-city-journey', { texts: { cities: 'a\nb\nc\nd\ne\nf\ng\nh' }, photos: { image_urls: 1 } }), /7 villes/)
  assert.equal(recipeIssue('wf-city-journey', { texts: { cities: 'Dakar\nParis\nTokyo' }, photos: { image_urls: 1 } }), null)
})

test('workflows : une liste de villes est répartie sur les sept entrées de fal', async () => {
  const { findWorkflow, workflowInputIssue } = await import('../src/workflows.js')
  const w = findWorkflow('city-journey')
  const expand = w.inputs.find((f) => f.key === 'cities').expand
  assert.deepEqual(expand(['Dakar', 'Paris', 'Tokyo']), { prompt: 'Dakar', prompt_2: 'Paris', prompt_3: 'Tokyo', prompt_4: 'Dakar', prompt_5: 'Paris', prompt_6: 'Tokyo', prompt_7: 'Dakar' })
  assert.equal(Object.keys(expand(['a', 'b', 'c', 'd', 'e', 'f', 'g'])).length, 7)
  assert.equal(workflowInputIssue(w, { image_urls: ['x'], cities: 'Dakar\nParis' }), 'invalid_cities')
  assert.equal(workflowInputIssue(w, { image_urls: ['x'], cities: ' ' }), 'missing_cities')
  assert.equal(workflowInputIssue(w, { image_urls: ['x'], cities: 'Dakar\n\nParis\nTokyo' }), null) // lignes vides ignorées
})

test('workflows fal : champs, prix et contrôle des entrées', async () => {
  const { WORKFLOWS, workflowCost, workflowInputIssue } = await import('../src/workflows.js')
  assert.equal(new Set(WORKFLOWS.map((w) => w.id)).size, WORKFLOWS.length)
  for (const w of WORKFLOWS) {
    assert.match(w.endpoint, /^workflows\/[\w-]+\/[\w-]+$/)
    assert.ok(workflowCost(w) > 0)
  }
  const weather = WORKFLOWS.find((w) => w.id === 'weather')
  assert.equal(workflowInputIssue(weather, { image_urls: ['a'], weather: 'pluie' }), null)
  assert.equal(workflowInputIssue(weather, { image_urls: ['a'], weather: ' ' }), 'missing_weather')
  assert.equal(workflowInputIssue(weather, { image_urls: [], weather: 'pluie' }), 'missing_image_urls')
  assert.equal(workflowInputIssue(weather, { image_urls: ['a', 'b'], weather: 'pluie' }), 'missing_image_urls')
  const p2v = WORKFLOWS.find((w) => w.id === 'photo-to-video')
  assert.equal(workflowInputIssue(p2v, { person1: 'a' }), 'missing_person2')
  assert.equal(workflowInputIssue(WORKFLOWS.find((w) => w.id === 'fan-cam'), { image_urls: ['a'] }), null) // détails facultatifs
})

test('outils : identifiants uniques, un point d’accès, des choix et un prix pour chacun', async () => {
  const { TOOLS, toolCost, toolEndpoint, toolInputIssue } = await import('../src/tools.js')
  assert.equal(new Set(TOOLS.map((t) => t.id)).size, TOOLS.length)
  for (const t of TOOLS) {
    assert.match(toolEndpoint(t, {}), /^[\w-]+\/[\w./-]+$/, t.id)
    for (const f of t.inputs.filter((x) => x.type === 'model')) for (const o of f.options) assert.match(toolEndpoint(t, { [f.key]: o.id }), /^[\w-]+\/[\w./-]+$/, `${t.id} ${o.id}`)
    assert.ok(['image', 'video', 'audio'].includes(t.output), t.id)
    for (const f of t.inputs.filter((x) => x.type === 'select')) assert.ok(f.options.length > 0, `${t.id}.${f.key}`)
    assert.ok(toolCost(t, {}) >= 0.1, t.id)
    assert.ok(toolInputIssue(t, {}) !== null || t.inputs.every((f) => f.type === 'select' || (f.type === 'text' && !f.required)), `${t.id} : entrées vides acceptées`)
  }
})

test('outils image au modèle choisi : point d’accès, entrée et prix du modèle choisi', async () => {
  const { findTool, toolCost, toolEndpoint, toolInput, toolInputIssue } = await import('../src/tools.js')
  const { EDIT_MODELS, dims } = await import('../src/editModels.js')
  const photo = findTool('product-photo')
  const img = 'https://v3b.fal.media/files/p.png'
  // Krea 3 par défaut : taille exacte au format choisi, prix à la surface (sortie + référence)
  assert.equal(toolEndpoint(photo, {}), 'krea/v3/edit')
  const krea = toolInput(photo, { image: img, ratio: '4:5' })
  assert.deepEqual(krea.image_urls, [img])
  assert.deepEqual(krea.image_size, dims('4:5', 2.1))
  assert.ok(krea.image_size.width % 16 === 0 && krea.image_size.width * krea.image_size.height <= 2.1e6)
  assert.ok(toolCost(photo, { image: img, ratio: '4:5' }) > toolCost(photo, { ratio: '4:5' })) // la référence compte
  // Nano Banana Pro au choix : son point d'accès et son schéma
  const nb = { image: img, model: 'nano-banana-pro', ratio: '1:1' }
  assert.equal(toolEndpoint(photo, nb), 'fal-ai/nano-banana-pro/edit')
  assert.deepEqual({ ...toolInput(photo, nb), prompt: '' }, { prompt: '', image_urls: [img], aspect_ratio: '1:1', resolution: '2K', num_images: 1, output_format: 'png' })
  assert.equal(toolInputIssue(photo, { image: img, model: 'inconnu' }), 'invalid_model')
  // Variations : seulement des modèles à plusieurs images par appel
  const vari = findTool('variations').inputs.find((f) => f.key === 'model').options.map((o) => o.id)
  assert.ok(!vari.includes('krea-3') && vari.length > 1)
  // Un modèle sans 4K est ramené à sa plus grande taille, et chaque modèle donne un prix positif
  const ed = findTool('editor')
  assert.equal(toolInput(ed, { images: [img], prompt: 'x', model: 'seedream-5-pro', resolution: '4K' }).image_size, 'auto_2K')
  for (const m of EDIT_MODELS) assert.ok(toolCost(ed, { images: [img], prompt: 'x', model: m.id }) >= 0.1, m.id)
  // Qwen Image 3 : 3 images de référence au plus ; les autres modèles en gardent 4 dans l'éditeur
  const { toolCheck } = await import('../src/tools.js')
  const four = { images: [img, img, img, img], prompt: 'x' }
  assert.equal(toolCheck(ed, { ...four, model: 'qwen-image-3' }), 'too_many_images')
  assert.equal(toolCheck(ed, { ...four, images: four.images.slice(0, 3), model: 'qwen-image-3' }), null)
  assert.equal(toolCheck(ed, four), null)
})

test('LTX 2.5 : endpoints lightricks, prix fal, à côté des modèles 2.3 inchangés', async () => {
  const { durationOptions } = await import('../src/models.js')
  const ep = (id) => findModel(VIDEO_MODELS, id)?.endpoint
  assert.equal(ep('ltx-2-5-pro'), 'lightricks/ltx-2.5/image-to-video/pro')
  assert.equal(ep('ltx-2-5-fast'), 'lightricks/ltx-2.5/image-to-video/fast')
  assert.equal(ep('ltx-2-5-pro-t2v'), 'lightricks/ltx-2.5/text-to-video/pro')
  assert.equal(ep('ltx-2-5-fast-t2v'), 'lightricks/ltx-2.5/text-to-video/fast')
  assert.equal(ep('ltx-2-5-a2v'), 'lightricks/ltx-2.5/audio-to-video/pro')
  assert.equal(ep('ltx-2-5-fast-a2v'), 'lightricks/ltx-2.5/audio-to-video/fast')
  for (const id of ['ltx-2-3-pro', 'ltx-2-3-pro-t2v', 'ltx-2-3-fast-t2v', 'ltx-2-3-a2v']) assert.match(ep(id), /^fal-ai\/ltx-2\.3\//)
  const pro = findModel(VIDEO_MODELS, 'ltx-2-5-pro')
  assert.equal(videoCost(pro, 10, '1080p'), toJetons(1.7))
  assert.equal(videoCost(pro, 6, '720p'), toJetons(0.72))
  assert.equal(videoCost(findModel(VIDEO_MODELS, 'ltx-2-5-fast-t2v'), 10, '2160p'), toJetons(3))
  assert.equal(videoCost(findModel(VIDEO_MODELS, 'ltx-2-5-a2v'), 10), toJetons(1.7))
  assert.equal(videoCost(findModel(VIDEO_MODELS, 'ltx-2-5-fast-a2v'), 20), toJetons(2.6))
  // Fast : 20 s en 1080p à 25 i/s, 10 s en 1440p ou à 50 i/s
  const t2v = findModel(VIDEO_MODELS, 'ltx-2-5-fast-t2v').caps
  assert.equal(Math.max(...durationOptions(t2v, '1080p', 25)), 20)
  assert.equal(Math.max(...durationOptions(t2v, '1440p', 25)), 10)
  assert.equal(Math.max(...durationOptions(t2v, '1080p', 50)), 10)
})

test('audio vers vidéo : secondes facturées = durée mesurée arrondie à la seconde au-dessus, dans les limites du modèle', async () => {
  const { audioBilledSecs } = await import('../src/models.js')
  const range = { min: 2, max: 10 }
  assert.deepEqual([5, 5.04, 7.3, 0, 1.9, 10.04, 30].map((s) => audioBilledSecs(range, s)), [5, 5, 8, 2, 2, 10, 10])
})

test('Cinema Studio 4.0 (Higgsfield) : dans la liste vidéo, options du schéma documenté, prix par résolution, absent des chaînes fal', async () => {
  const { ENTRIES } = await import('../src/chainDefs.js')
  const { slotRules } = await import('../src/templateSlots.js')
  const { durationOptions, priceLabel, lowestRate } = await import('../src/models.js')
  const m = VIDEO_MODELS.find((x) => x.id === 'cinema-studio-4')
  assert.deepEqual([m.provider, m.endpoint, m.verified, m.input], ['higgsfield', 'higgsfield/cinema-studio/4.0', false, 'text'])
  assert.deepEqual(m.caps.resolutions, ['480p', '720p'])
  assert.deepEqual(m.caps.ratios, ['16:9', '4:3', '1:1', '3:4', '9:16', '21:9'])
  assert.deepEqual(durationOptions(m.caps, '720p'), [4, 5, 6, 8, 10, 12, 15, 20, 25]) // l'API accepte 30 s : plafonné à 25 s
  assert.equal(m.caps.strictFiles, true)
  assert.match(m.tagline, /25 s/)
  assert.ok(m.tags.includes('Jusqu’à 25 s') && !m.tags.some((t) => /30 s/.test(t)))
  assert.deepEqual([m.caps.audio, m.caps.startFrame, m.caps.endFrame, m.caps.multiShot, m.caps.tasks], ['toggle', 'none', false, false, undefined])
  // Références : images et audio seulement (une vidéo de référence changerait le tarif), pas d'image de départ ni de fin.
  assert.deepEqual(slotRules(m), { start: null, end: false, elements: 0, references: { image: 30, video: 0, audio: 10 }, audio: null, multiShot: false })
  assert.equal(videoCost(m, 5, '720p'), toJetons(0.607 * 5))
  assert.equal(videoCost(m, 5, '480p', { sound: false }), toJetons(0.27 * 5))
  assert.equal(videoCost(m, m.caps.duration.max, '720p'), 545.9) // la plus longue vidéo proposée passe sous le plafond d'une génération
  assert.ok(videoCost(m, m.caps.duration.max, '720p') <= 600) // MAX_JOB_COST par défaut ; 30 s (655 cauris) ne passeraient pas
  assert.deepEqual(lowestRate(m), { usd: 0.27, from: true })
  assert.match(priceLabel(m), /^dès ≈ 9,7 cauris \/ s$/)
  // Une chaîne s'exécute chez fal : un modèle vidéo servi par Higgsfield n'y figure pas.
  assert.equal(ENTRIES.some((e) => e.id === 'vid:cinema-studio-4'), false)
  for (const e of ENTRIES.filter((x) => x.kind === 'video')) assert.notEqual(e.model.provider, 'higgsfield', e.id)
})

test('Happy Wan (fal) : texte ou références, 2 à 45 s, 480p et 720p, prix fal au tarif normal, sous le plafond d’une génération', async () => {
  const { ENTRIES } = await import('../src/chainDefs.js')
  const { slotRules } = await import('../src/templateSlots.js')
  const { durationOptions, priceLabel, lowestRate } = await import('../src/models.js')
  const m = VIDEO_MODELS.find((x) => x.id === 'happy-wan')
  assert.deepEqual([m.provider, m.endpoint, m.textEndpoint, m.input, m.verified], [undefined, 'alibaba/happy-wan/reference-to-video', 'alibaba/happy-wan/text-to-video', 'text', true])
  assert.deepEqual(m.caps.resolutions, ['480p', '720p']) // 1080p : pas en v1
  assert.deepEqual(m.caps.ratios, ['auto', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'])
  assert.deepEqual(durationOptions(m.caps, '720p'), [2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 35, 40, 45])
  assert.deepEqual([m.caps.audio, m.caps.startFrame, m.caps.endFrame, m.caps.strictFiles, m.caps.multiShot, m.caps.promptRequired, m.caps.promptMax], ['toggle', 'none', false, true, false, true, 25000])
  assert.deepEqual(slotRules(m), { start: null, end: false, elements: 0, references: { image: 50, video: 0, audio: 10 }, audio: null, multiShot: false })
  assert.deepEqual(m.renderMins, [5, 15])
  // 0,05 $/s en 480p, 0,10 $/s en 720p : 45 s en 720p = 161,9 cauris, moins de la moitié de Seedance 2.5 à la seconde.
  assert.equal(videoCost(m, 45, '720p'), 161.9)
  assert.equal(videoCost(m, 45, '480p'), 80.9)
  assert.equal(videoCost(m, 20, '720p'), 71.9)
  assert.equal(videoCost(m, 45, '720p', { sound: false }), 161.9) // même prix sans le son
  for (const res of m.caps.resolutions) for (const d of durationOptions(m.caps, res)) assert.ok(videoCost(m, d, res) <= 600, `${d} s ${res}`)
  assert.ok(videoCost(m, 10, '720p') * 2 < videoCost(findModel(VIDEO_MODELS, 'seedance-2-5'), 10, '720p'))
  assert.deepEqual(lowestRate(m), { usd: 0.05, from: true })
  assert.equal(priceLabel(m), 'dès ≈ 1,8 cauri / s')
  // 35 à 45 s : Happy Wan et Kling 4.5 seulement (aucun autre ne dépasse 30 s).
  for (const x of VIDEO_MODELS.filter((v) => !['happy-wan', 'kling-4-5'].includes(v.id))) {
    for (const res of x.caps.resolutions ?? [undefined]) assert.ok(durationOptions(x.caps, res, 25).every((d) => d <= 30), x.id)
  }
  // Chaînes (fal) : présent, en texte seul (pas d'image de départ).
  const e = ENTRIES.find((x) => x.id === 'vid:happy-wan')
  assert.deepEqual([e.kind, e.takes], ['video', ['text']])
})

test('Kling 4.5 (fal, Preview) : texte, images clés ou 9 références, 3 à 45 s, 480p et 1080p, sous le plafond d’une génération', async () => {
  const { slotRules } = await import('../src/templateSlots.js')
  const { durationOptions } = await import('../src/models.js')
  const m = findModel(VIDEO_MODELS, 'kling-4-5')
  assert.deepEqual(['textEndpoint', 'endpoint', 'refEndpoint'].map((k) => m[k]), ['text-to-video', 'image-to-video', 'reference-to-video'].map((x) => `kling/v4.5-preview/${x}`))
  assert.deepEqual(m.caps.resolutions, ['480p', '1080p'])
  const d = durationOptions(m.caps, '1080p')
  assert.deepEqual([d[0], d.at(-1)], [3, 45])
  assert.deepEqual(slotRules(m), { start: 'optional', end: true, elements: 0, references: { image: 9, video: 0, audio: 0 }, audio: null, multiShot: false })
  // 0,066 $/s en 480p, 0,246 $/s en 1080p
  assert.deepEqual([videoCost(m, 10, '480p'), videoCost(m, 10, '1080p'), videoCost(m, 45, '1080p')], [23.7, 88.5, 398.2])
  for (const res of m.caps.resolutions) for (const s of durationOptions(m.caps, res)) assert.ok(videoCost(m, s, res) <= 600, `${s} s ${res}`)
  assert.ok(findModel(VIDEO_MODELS, 'kling-4')) // Kling 4.0 reste au catalogue
})

test('Genjutsu Light : deux outils Higgsfield, 4 à 15 s, trois résolutions, facturés à la seconde de la source', async () => {
  const { findTool, toolCost, toolEndpoint } = await import('../src/tools.js')
  for (const [id, path] of [['motion-transfer-light', 'higgsfield/genjutsu-light/motion-transfer/v1.0'], ['object-swap-light', 'higgsfield/genjutsu-light/object-swap/v1.0']]) {
    const t = findTool(id)
    assert.deepEqual([t.provider, toolEndpoint(t, {}), t.output, t.minSecs, t.maxSecs, t.bySecs], ['higgsfield', path, 'video', 4, 15, 'video'])
    assert.deepEqual(t.inputs.find((f) => f.key === 'resolution').options.map((o) => o.id), ['480p', '720p', '1080p'])
    assert.equal(toolCost(t, { resolution: '480p' }, 5), toJetons(0.0739 * 5))
    assert.equal(toolCost(t, { resolution: '1080p' }), toJetons(0.2936 * 15)) // sans mesure : la durée maximale
  }
  // Changement de version : un choix que l'autre version n'offre pas est oublié (sinon le serveur refuserait la demande).
  const { toolCarry, toolInputIssue } = await import('../src/tools.js')
  const full = findTool('motion-transfer')
  const typed = { prompt: 'garder le décor', resolution: '1080p' }
  assert.equal(toolInputIssue(full, { video: 'v', images: ['i'], ...typed }), 'invalid_resolution')
  assert.deepEqual(toolCarry(full, typed), { prompt: 'garder le décor' })
  assert.deepEqual(toolCarry(findTool('motion-transfer-light'), typed), typed)
  assert.deepEqual(toolCarry(full, { prompt: 'a', resolution: '720p' }), { prompt: 'a', resolution: '720p' })
})

test('images Higgsfield : Soul Cinema et Soul Standard, sur le modèle de Soul 2', async () => {
  const { priceLabel, lowestRate } = await import('../src/models.js')
  const soul = ['9:16', '16:9', '4:3', '3:4', '1:1', '2:3', '3:2']
  const want = {
    'soul-2': ['higgsfield-ai/soul/v2/standard', soul, { '720p': 0.004, '1080p': 0.006 }],
    'soul-cinema': ['higgsfield-ai/soul/cinema', soul, { '720p': 0.004, '1080p': 0.006 }],
    'soul-standard': ['higgsfield-ai/soul/standard', soul, { '720p': 0.094, '1080p': 0.188 }],
  }
  assert.deepEqual(IMAGE_MODELS.filter((m) => m.provider === 'higgsfield').map((m) => m.id), Object.keys(want))
  for (const [id, [endpoint, ratios, usd]] of Object.entries(want)) {
    const m = IMAGE_MODELS.find((x) => x.id === id)
    assert.deepEqual([m.provider, m.endpoint, m.verified, m.caps.maxImages, m.price.per], ['higgsfield', endpoint, false, 1, 'image'], id)
    assert.deepEqual(m.caps.ratios, ratios, id)
    assert.deepEqual(m.caps.resolutions, Object.keys(usd), id)
    assert.deepEqual(Object.keys(m.caps.resUnits), Object.keys(usd), id)
    for (const [res, price] of Object.entries(usd)) assert.equal(imageCost(m, res, 1), toJetons(price), `${id} ${res}`)
    assert.ok(m.tagline && m.tags.length >= 2, id)
    assert.deepEqual(lowestRate(m), { usd: Object.values(usd)[0], from: false }, id)
  }
  // Soul 2 et Soul Cinema : 0,1 et 0,2 cauri (arrondi au dixième de cauri, comme sur main).
  for (const id of ['soul-2', 'soul-cinema']) assert.deepEqual(['720p', '1080p'].map((r) => imageCost(IMAGE_MODELS.find((x) => x.id === id), r, 1)), [0.1, 0.2], id)
  assert.deepEqual(['720p', '1080p'].map((r) => imageCost(IMAGE_MODELS.find((x) => x.id === 'soul-standard'), r, 1)), [3.4, 6.8])
  assert.match(priceLabel(IMAGE_MODELS.find((m) => m.id === 'soul-standard')), /^≈ 3,4 cauris \/ image$/)
})

test('références créées par l’IA : Nano Banana 2 en 1K à 2,9 cauris, 6 au plus, scénario aussi long qu’un texte Happy Wan', () => {
  assert.equal(cat.REF_MODEL, 'nano-banana-2')
  assert.equal(cat.REF_RES, '1K')
  assert.equal(cat.MAX_REFS, 6)
  assert.equal(cat.REF_COST, 2.9)
  assert.equal(cat.REF_COST, imageCost(findModel(IMAGE_MODELS, 'nano-banana-2'), '1K', 1))
  assert.ok(IMAGE_MODELS.some((m) => m.id === cat.REF_MODEL)) // pas le premier de la liste par défaut
  assert.deepEqual(text.REFS_CHARS, { min: 20, max: 25000 })
  assert.equal(text.REFS_CHARS.max, findModel(VIDEO_MODELS, 'happy-wan').caps.promptMax)
  assert.equal(cat.REFS_CHARS, text.REFS_CHARS) // le même objet, par les deux chemins d'import
  assert.equal(cat.REF_IMAGE_RULES, 'Personnes fictives. Aucun texte, lettre, logo, drapeau ni insigne dans l’image.')
})

// Prix 2K de Nano Banana 2 (changement à part : il touche aussi le studio image) : fal facture 0,12 $ l'image en 2K.
test('Nano Banana 2 : 2,9 cauris en 1K, 4,3 en 2K (×1,5, comme l’outil d’édition)', async () => {
  const { EDIT_MODELS } = await import('../src/editModels.js')
  const nano = IMAGE_MODELS.find((m) => m.id === 'nano-banana-2')
  assert.equal(imageCost(nano, '1K', 1), 2.9)
  assert.equal(imageCost(nano, '2K', 1), 4.3)
  assert.equal(imageCost(nano, '2K', 1), toJetons(0.12))
  assert.equal(imageCost(nano, '2K', 2), 8.6)
  const edit = EDIT_MODELS.find((m) => m.id === 'nano-banana-2')
  assert.equal(toJetons(edit.usd({ size: '2K', count: 1 })), imageCost(nano, '2K', 1)) // même prix dans les deux studios
})

test('outils internes : faceless-compose trouvé par findTool, absent de TOOLS, prix sur la durée nominale', async () => {
  const { TOOLS, INTERNAL_TOOLS, findTool, isFileField, toolCost, toolEndpoint, toolInput, toolInputIssue, toolCheck } = await import('../src/tools.js')
  const t = findTool('faceless-compose')
  assert.ok(t && t.serverOnly)
  assert.equal(INTERNAL_TOOLS.includes(t), true)
  assert.equal(TOOLS.some((x) => x.id === 'faceless-compose' || x.serverOnly), false) // le site ne liste que TOOLS
  assert.equal(new Set([...TOOLS, ...INTERNAL_TOOLS].map((x) => x.id)).size, TOOLS.length + INTERNAL_TOOLS.length)
  assert.equal(findTool('editor').serverOnly, undefined)
  assert.equal(findTool('nope'), undefined)
  assert.equal(toolEndpoint(t, {}), 'fal-ai/ffmpeg-api/compose')
  assert.equal(t.output, 'video')
  assert.deepEqual([180, 300, 480, 600].map((s) => toolCost(t, { seconds: s })), [1.9, 3.2, 5.2, 6.5])
  // Liste `audios` : un fichier vérifié comme les images et vidéos.
  assert.equal(isFileField(t.inputs.find((f) => f.key === 'audios')), true)
  const ok = { images: ['i1', 'i2'], audios: ['v1'], timeline: { image: [5000, 6000], audio: [[0, 10000]] }, seconds: 180 }
  assert.equal(toolInputIssue(t, ok), null)
  assert.equal(toolInputIssue(t, { ...ok, audios: [] }), 'missing_audios')
  assert.equal(toolInputIssue(t, { ...ok, audios: [''] }), 'missing_audios')
  assert.equal(toolInputIssue(t, { ...ok, audios: Array(21).fill('v') }), 'missing_audios')
  assert.equal(toolInputIssue(t, ok, (v) => v.startsWith('i')), 'missing_audios') // `isFile` du serveur : adresses de confiance seulement
  assert.equal(toolInputIssue(t, { ...ok, seconds: 30 }), 'invalid_seconds')
  assert.equal(toolCheck(t, ok), null)
  assert.equal(toolCheck(t, { ...ok, timeline: { image: [5000], audio: [[0, 10000]] } }), 'invalid_timeline')
  assert.deepEqual(toolInput(t, ok), { tracks: [
    { id: 'images', type: 'image', keyframes: [{ timestamp: 0, duration: 5000, url: 'i1' }, { timestamp: 5000, duration: 6000, url: 'i2' }] },
    { id: 'voice', type: 'audio', keyframes: [{ timestamp: 0, duration: 10000, url: 'v1' }] },
  ] })
})

test('timelineIssue : longueurs, entiers, chevauchements des voix, durée maximale 2 × nominal + 5 s', async () => {
  const { timelineIssue, timelineMax } = await import('../src/stills.js')
  const v = (timeline, more = {}) => ({ images: ['a', 'b', 'c'], audios: ['x', 'y'], timeline, seconds: 120, ...more })
  const good = { image: [20000, 20000, 21200], audio: [[0, 30000], [30400, 30000]] }
  assert.equal(timelineIssue(v(good)), null)
  assert.equal(timelineMax(120), 245000)
  assert.equal(timelineIssue(v({ ...good, audio: [[0, 30000], [29999, 30000]] })), 'invalid_timeline') // chevauchement
  assert.equal(timelineIssue(v({ ...good, audio: [[0, 30000], [30000, 30000]] })), null) // bout à bout : accepté
  assert.equal(timelineIssue(v({ ...good, audio: [[0, 30000], [31200, 30001]] })), 'invalid_timeline') // dépasse la fin des images
  assert.equal(timelineIssue(v({ ...good, image: [20000, 20000.5, 21200] })), 'invalid_timeline') // non entier
  assert.equal(timelineIssue(v({ ...good, image: [20000, 0, 41200] })), 'invalid_timeline') // durée nulle
  assert.equal(timelineIssue(v({ ...good, audio: [[-1, 30000], [30400, 30000]] })), 'invalid_timeline')
  assert.equal(timelineIssue(v({ ...good, audio: [[0, 30000]] })), 'invalid_timeline') // une voix de moins que d'adresses
  assert.equal(timelineIssue(v({ ...good, image: [20000, 41200] })), 'invalid_timeline') // une image de moins que d'adresses
  assert.equal(timelineIssue(v({ ...good, audio: [[0, 30000], [30400]] })), 'invalid_timeline')
  assert.equal(timelineIssue(v(null)), 'invalid_timeline')
  assert.equal(timelineIssue(v(good, { audios: 'x' })), 'invalid_timeline')
  assert.equal(timelineIssue(v({ image: [], audio: [] }, { images: [], audios: [] })), 'invalid_timeline')
  // 2 min nominales : 245 s au plus ; au-delà, refusé avant le débit.
  const long = { image: [100000, 100000, 45000], audio: [[0, 30000], [30400, 30000]] }
  assert.equal(timelineIssue(v(long)), null)
  assert.equal(timelineIssue(v({ ...long, image: [100000, 100000, 45001] })), 'timeline_too_long')
  assert.equal(timelineIssue(v(good, { seconds: 0 })), 'timeline_too_long')
})

test('editBilledSecs : la durée de la vidéo modifiée, sans seconde de trop pour une fraction, dans les limites du modèle', async () => {
  const { editBilledSecs, editTooLong } = await import('../src/models.js')
  const range = { min: 4, max: 30 }
  assert.deepEqual([5, 5.04, 5.2, 5.25, 5.3, 12.4, 2, 30.4].map((s) => editBilledSecs(range, s)), [5, 5, 5, 6, 6, 13, 4, 30])
  assert.deepEqual([0, null, undefined].map((s) => editBilledSecs(range, s)), [30, 30, 30])
  assert.deepEqual([30, 30.5, 31, null].map((s) => editTooLong(range, s)), [false, false, true, false])
  // Mesurée au dixième par le serveur, à la milliseconde par le navigateur : même prix.
  for (let ms = 1000; ms < 31000; ms += 7) assert.equal(editBilledSecs(range, ms / 1000), editBilledSecs(range, Math.round(ms / 100) / 10), `${ms}`)
})

test('description d’un modèle : courte, elle tient sur une ligne dans la liste, même sur téléphone', async () => {
  const { EDIT_MODELS } = await import('../src/editModels.js')
  for (const m of [...VIDEO_MODELS, ...IMAGE_MODELS, ...EDIT_MODELS].filter((x) => x.tagline)) assert.ok(m.tagline.length <= 32, `${m.name} : ${m.tagline.length}`)
})
