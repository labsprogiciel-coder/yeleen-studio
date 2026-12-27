import { test } from 'node:test'
import assert from 'node:assert/strict'
import { VIDEO_MODELS, findModel, toJetons, videoCost } from '../src/models.js'
import { findTool, toolCost } from '../src/tools.js'
import {
  scriptBrief,
  EPISODE_DEFAULT_MODEL, CLIP_SECONDS, EPISODE_LIMITS, EPISODE_MODELS, EPISODE_PROMPT_MAX, MERGE_MAX, MERGE_TOOL, allowedSeconds, clipCost, clipSeconds, clipSecondsFor,
  defaultResolution, episodeModelView, episodePlan, episodeQuotes, episodeSeconds, findEpisodeModel, isEpisodeModel, mergeCost, mergeStages, PODCAST_SEQUENCES, sequenceSeconds, sequencesOf,
  NARRATED_KINDS, promptLimit, SCRIPT_MAX_BY_KIND, STILLS_SECONDS, isNarrated, scriptMax, splitSecs, stillsSecondsFor, fileCaps, sortFiles,
} from '../src/episodes.js'
import { photoSlots, stillsQuote } from '../src/stills.js'

const m = (id) => findModel(VIDEO_MODELS, id)

test('modèles d’épisode : texte → vidéo, son natif, durée en plage, 9:16 et 16:9, vérifiés ; Happy Wan d’abord', () => {
  assert.equal(EPISODE_MODELS[0].id, EPISODE_DEFAULT_MODEL)
  assert.deepEqual(EPISODE_MODELS.map((x) => x.id).sort(), ['flux-3-max', 'happy-wan', 'kling-4', 'kling-4-5', 'seedance-2-5', 'wan-3'])
  for (const x of EPISODE_MODELS) {
    assert.ok(['toggle', 'always'].includes(x.caps.audio), x.id)
    assert.ok(x.caps.startFrame !== 'required' && ['text', 'both'].includes(x.input), x.id)
    assert.ok(Number.isFinite(x.caps.duration.min) && Number.isFinite(x.caps.duration.max) && !x.caps.duration.values, x.id)
    assert.ok(x.caps.ratios.includes('9:16') && x.caps.ratios.includes('16:9'), x.id)
  }
  // Exclus : image de départ obligatoire (Kling 3.0), durée en liste (Veo, LTX), son venu d'un audio, capacités non vérifiées, sans format.
  for (const id of ['kling-3-pro', 'kling-3-std', 'veo-3-1-lite', 'ltx-2-5-fast-t2v', 'ltx-2-3-a2v', 'cinema-studio-4', 'h3-max', 'h3-max-turbo']) {
    assert.equal(isEpisodeModel(m(id)), false, id)
    assert.equal(findEpisodeModel(id), null, id)
  }
  assert.equal(isEpisodeModel(null), false)
  assert.equal(isEpisodeModel({ ...m('happy-wan'), verified: false }), false)
  assert.equal(isEpisodeModel({ ...m('happy-wan'), caps: { ...m('happy-wan').caps, audio: false } }), false) // muet
})

test('vue d’un modèle, limite de texte, résolution par défaut', () => {
  assert.deepEqual(episodeModelView(m('happy-wan')), { id: 'happy-wan', name: 'Happy Wan', provider: 'fal', resolutions: ['480p', '720p'], clip: { min: 2, max: 45 }, seconds: [10, 15, 20, 30, 45], promptMax: 25000, files: { images: 50, audios: 10 } })
  assert.equal(episodeModelView(m('seedance-2-5')).provider, 'runware')
  assert.equal(promptLimit(m('wan-3')), EPISODE_PROMPT_MAX)
  assert.equal(defaultResolution('drama', m('happy-wan')), '720p')
  assert.equal(defaultResolution('podcast', m('happy-wan')), '480p')
  assert.equal(defaultResolution('podcast', m('kling-4')), '720p') // pas de 480p : la plus basse
  assert.equal(defaultResolution('faceless', m('happy-wan')), '480p') // comme le podcast : plus long, donc plus cher
  assert.equal(defaultResolution('faceless', m('kling-4')), '720p')
})

test('un clip animé : chaque modèle propose ce qu’il fait en un seul clip, jamais plus', () => {
  assert.deepEqual(CLIP_SECONDS, [10, 15, 20, 30, 45])
  for (const id of ['happy-wan', 'kling-4-5']) assert.deepEqual(clipSecondsFor(id), [10, 15, 20, 30, 45], id)
  for (const id of ['wan-3', 'kling-4', 'seedance-2-5']) assert.deepEqual(clipSecondsFor(id), [10, 15, 20, 30], id)
  assert.deepEqual(clipSecondsFor('flux-3-max'), [10, 15, 20])
  for (const x of EPISODE_MODELS) {
    assert.deepEqual(episodeModelView(x).seconds, clipSecondsFor(x.id), x.id)
    for (const seconds of clipSecondsFor(x.id)) for (const resolution of x.caps.resolutions) {
      const p = episodePlan({ modelId: x.id, resolution, seconds })
      assert.deepEqual([p.ok, p.parts.length, p.merges.length], [true, 1, 0], `${x.id} ${resolution} ${seconds} s`)
    }
  }
})

test('durée choisie : ramenée à la plus longue que le modèle fait, et retrouvée avec un autre', () => {
  const data = { format: { seconds: 45 } }
  assert.deepEqual(['happy-wan', 'kling-4', 'flux-3-max', 'happy-wan'].map((id) => episodeSeconds('drama', data, id)), [45, 30, 20, 45])
  assert.equal(data.format.seconds, 45)
  // Projet d'avant : une durée trop longue devient 45 s ; sans durée, celle par défaut du genre.
  assert.deepEqual([60, 90, 45, 30, '30', 12].map((v) => clipSeconds(v, 'drama')), [45, 45, 45, 30, 30, 10])
  assert.deepEqual(['drama', 'podcast', 'faceless', 'conte'].map((k) => clipSeconds(undefined, k)), [30, 45, 30, 30])
  for (const v of [null, true, ['30'], {}, 'x', 4]) assert.equal(clipSeconds(v, 'podcast'), 45, String(v))
  assert.equal(episodeSeconds('podcast', { format: { minutes: 5 } }, 'happy-wan'), 45)
  assert.equal(episodeSeconds('faceless', { format: { minutes: 8 } }, 'happy-wan'), 30)
  assert.equal(episodeSeconds('faceless', { format: { minutes: 8, seconds: 45 } }, 'stills'), 480)
  assert.equal(episodeSeconds('faceless', { format: { minutes: '3' } }, 'stills'), 180)
  assert.equal(episodeSeconds('conte', { format: { minutes: 5 } }, 'stills'), 300)
  assert.equal(episodeSeconds('clip', data, 'happy-wan'), null)
  // Pub produit : 15 s sans choix, toujours en clip (jamais « Images + voix off »).
  assert.deepEqual([episodeSeconds('pub', {}, 'happy-wan'), episodeSeconds('pub', data, 'happy-wan'), allowedSeconds('pub', 180, 'stills')], [15, 45, false])
  assert.deepEqual(EPISODE_LIMITS, { cost: 2000, parts: 30, script: 6000, stills: 80 })
})

test('durées acceptées : celles du modèle en clip, 3 à 10 min en « Images + voix off » (5 au plus pour un conte)', () => {
  assert.deepEqual(STILLS_SECONDS, [180, 300, 480, 600])
  for (const s of STILLS_SECONDS) assert.ok(allowedSeconds('faceless', s, 'stills'), s)
  for (const s of [30, 45, 120, 900]) assert.equal(allowedSeconds('faceless', s, 'stills'), false, s)
  for (const kind of ['podcast', 'drama']) assert.equal(allowedSeconds(kind, 180, 'stills'), false, kind)
  for (const kind of ['drama', 'podcast', 'faceless', 'conte']) {
    assert.equal(allowedSeconds(kind, 45, 'happy-wan'), true, kind)
    assert.equal(allowedSeconds(kind, 45, 'kling-4'), false, kind)
    for (const s of [60, 180, 300]) assert.equal(allowedSeconds(kind, s, 'happy-wan'), false, `${kind} ${s}`)
  }
  assert.equal(allowedSeconds('constructor', 30, 'happy-wan'), false)
})

test('vidéos avec narrateur : faceless et conte', () => {
  assert.deepEqual(NARRATED_KINDS, ['faceless', 'conte'])
  for (const kind of NARRATED_KINDS) assert.equal(isNarrated(kind), true, kind)
  for (const kind of ['podcast', 'drama', 'constructor', 'hasOwnProperty', '', undefined, null, 42]) assert.equal(isNarrated(kind), false, String(kind))
  assert.deepEqual(stillsSecondsFor('faceless'), STILLS_SECONDS)
  assert.deepEqual(stillsSecondsFor('conte'), [180, 300])
  for (const kind of ['podcast', 'drama', 'constructor', undefined]) assert.deepEqual(stillsSecondsFor(kind), [], String(kind))
  assert.equal(defaultResolution('conte', m('happy-wan')), '480p')
})

test('longueur maximale du script par kind : 15 000 pour la vidéo faceless et le conte, 6 000 sinon', () => {
  assert.deepEqual(SCRIPT_MAX_BY_KIND, { faceless: 15000, conte: 15000 })
  assert.equal(scriptMax('faceless'), 15000)
  assert.equal(scriptMax('conte'), 15000)
  for (const kind of ['podcast', 'drama', 'constructor', undefined]) assert.equal(scriptMax(kind), EPISODE_LIMITS.script, String(kind))
  assert.equal(scriptMax('hasOwnProperty'), EPISODE_LIMITS.script)
})

test('splitSecs : parts entières, égales à une seconde près, dans les bornes, somme exacte', () => {
  const hw = { min: 2, max: 45 }
  assert.deepEqual(splitSecs(30, hw), [30])
  assert.deepEqual(splitSecs(45, hw), [45])
  assert.deepEqual(splitSecs(60, hw), [30, 30])
  assert.deepEqual(splitSecs(90, hw), [45, 45])
  assert.deepEqual(splitSecs(180, hw), [45, 45, 45, 45])
  assert.deepEqual(splitSecs(300, hw), [43, 43, 43, 43, 43, 43, 42])
  for (const total of [30, 45, 60, 90, 180, 300, 600, 1200]) {
    for (const x of EPISODE_MODELS) {
      const parts = splitSecs(total, x.caps.duration)
      assert.equal(parts.reduce((a, b) => a + b, 0), total, `${x.id} ${total}`)
      assert.ok(parts.every((s) => Number.isInteger(s) && s >= x.caps.duration.min && s <= x.caps.duration.max), `${x.id} ${total}`)
      assert.ok(Math.max(...parts) - Math.min(...parts) <= 1)
    }
  }
  assert.equal(splitSecs(3, { min: 5, max: 20 }), null) // trop court pour le modèle
  assert.equal(splitSecs(60.5, hw), null)
  assert.equal(splitSecs(0, hw), null)
  assert.equal(splitSecs(-30, hw), null)
})

test('mergeStages : 6 vidéos par fusion, chaque fusion reprend la précédente', () => {
  assert.equal(MERGE_TOOL, 'video-project-editor')
  assert.equal(MERGE_MAX, 6)
  assert.deepEqual(mergeStages(0), [])
  assert.deepEqual(mergeStages(1), [])
  assert.deepEqual(mergeStages(2), [{ clips: [0, 1], previous: false }])
  assert.deepEqual(mergeStages(6), [{ clips: [0, 1, 2, 3, 4, 5], previous: false }])
  assert.deepEqual(mergeStages(7), [{ clips: [0, 1, 2, 3, 4, 5], previous: false }, { clips: [6], previous: true }])
  assert.equal(mergeStages(14).length, 3)
  for (let n = 2; n <= 30; n++) {
    const st = mergeStages(n)
    assert.equal(st.length, Math.ceil((n - 1) / 5), n)
    assert.deepEqual(st.flatMap((s) => s.clips), Array.from({ length: n }, (_, i) => i)) // chaque clip une fois, dans l'ordre
    for (const s of st) {
      const inputs = s.clips.length + (s.previous ? 1 : 0)
      assert.ok(inputs >= 2 && inputs <= MERGE_MAX, `${n}`)
    }
  }
})

test('devis : somme des clips arrondis un à un et des fusions, comme la facturation', () => {
  const hw = m('happy-wan')
  assert.equal(mergeCost(), toolCost(findTool(MERGE_TOOL), {}))
  assert.equal(mergeCost(), 0.4)
  assert.equal(clipCost(hw, 30, '720p'), videoCost(hw, 30, '720p', { sound: true }))
  // Tableau du plan (Happy Wan).
  const cost = (seconds, resolution) => episodePlan({ modelId: 'happy-wan', resolution, seconds }).cost
  assert.deepEqual([cost(30, '480p'), cost(30, '720p')], [54, 107.9])
  assert.deepEqual([cost(45, '480p'), cost(45, '720p')], [80.9, 161.9])
  assert.deepEqual([cost(60, '480p'), cost(60, '720p')], [108.4, 216.2])
  assert.deepEqual([cost(90, '480p'), cost(90, '720p')], [162.2, 324.2])
  assert.deepEqual([cost(180, '480p'), cost(180, '720p')], [324, 648])
  assert.deepEqual([cost(300, '480p'), cost(300, '720p')], [540.1, 1080.1])
  const p = episodePlan({ modelId: 'happy-wan', resolution: '480p', seconds: 300 })
  assert.deepEqual(p.parts.map((x) => x.secs), [43, 43, 43, 43, 43, 43, 42])
  assert.deepEqual(p.parts.map((x) => x.cost), [...Array(6).fill(toJetons(0.05 * 43)), toJetons(0.05 * 42)])
  assert.equal(p.merges.length, 2)
  assert.equal(p.cost, Math.round((6 * toJetons(0.05 * 43) + toJetons(0.05 * 42) + 0.8) * 10) / 10)
  // Le modèle change le prix : Kling 4.0 (son toujours), Seedance (Runware).
  const k = episodePlan({ modelId: 'kling-4', resolution: '720p', seconds: 60 })
  assert.deepEqual(k.parts.map((x) => x.secs), [30, 30])
  assert.equal(k.cost, Math.round((2 * videoCost(m('kling-4'), 30, '720p') + 0.4) * 10) / 10)
})

test('episodePlan : modèle, résolution et durée refusés', () => {
  assert.deepEqual(episodePlan({ modelId: 'kling-3-pro', resolution: '720p', seconds: 60 }), { ok: false, error: 'unknown_model' })
  assert.deepEqual(episodePlan({ modelId: 'happy-wan', resolution: '1080p', seconds: 60 }), { ok: false, error: 'unsupported_resolution' })
  assert.deepEqual(episodePlan({ modelId: 'happy-wan', resolution: '720p', seconds: 1 }), { ok: false, error: 'invalid_duration' })
  assert.deepEqual(episodePlan({ modelId: 'happy-wan', resolution: '720p', seconds: '60' }), { ok: false, error: 'invalid_duration' })
})

test('episodeQuotes : chaque modèle et chaque résolution, même prix que episodePlan', () => {
  const q = episodeQuotes(60)
  assert.deepEqual(Object.keys(q), EPISODE_MODELS.map((x) => x.id))
  assert.deepEqual(q['happy-wan'], { '480p': 108.4, '720p': 216.2 })
  for (const x of EPISODE_MODELS) for (const r of x.caps.resolutions) assert.equal(q[x.id][r], episodePlan({ modelId: x.id, resolution: r, seconds: 60 }).cost)
})

test('devis figés : ceux d’une vidéo d’avant (8 min, plusieurs clips), et chaque durée d’un clip sous les plafonds à la résolution par défaut', () => {
  const hw = episodePlan({ modelId: 'happy-wan', resolution: '480p', seconds: 480 })
  assert.deepEqual([hw.cost, hw.parts.length, hw.merges.length], [863.7, 11, 2])
  const wan = episodePlan({ modelId: 'wan-3', resolution: '480p', seconds: 480 })
  assert.deepEqual([wan.cost, wan.parts.length], [865.2, 16])
  for (const x of EPISODE_MODELS) for (const secs of clipSecondsFor(x.id)) {
    const p = episodePlan({ modelId: x.id, resolution: defaultResolution('faceless', x), seconds: secs })
    assert.ok(p.ok && p.cost <= EPISODE_LIMITS.cost, `${x.id} ${secs}`)
  }
})

test('fichiers joints : ce que prend chaque modèle, tri, places des photos', () => {
  assert.deepEqual(fileCaps('stills', 180), { images: 18, audios: 0 })
  assert.deepEqual(fileCaps('stills:Brian', 600), { images: 60, audios: 0 })
  assert.deepEqual(fileCaps('happy-wan', 180), { images: 50, audios: 10 })
  assert.deepEqual(fileCaps('wan-3', 180), { images: 0, audios: 0 })
  const files = [{ id: 1, kind: 'video' }, { id: 2, kind: 'image' }, { id: 3, kind: 'audio' }]
  assert.deepEqual(sortFiles(files, 'stills', 180), { used: [files[1]], unused: [files[0], files[2]] })
  assert.deepEqual(sortFiles(files, 'happy-wan', 180), { used: [files[1], files[2]], unused: [files[0]] })
  for (let n = 0; n <= 20; n++) {
    const at = photoSlots(180, n)
    assert.equal(at.length, Math.min(n, 18))
    assert.equal(new Set(at.map(([p, k]) => p * 6 + k)).size, at.length) // au plus une photo par place
  }
  assert.deepEqual(photoSlots(180, 3), [[0, 3], [1, 3], [2, 3]]) // réparties sur toute la vidéo
  const q = stillsQuote({ seconds: 180, resolution: '1K', photos: 18 })
  assert.deepEqual([q.ok, q.items, q.images], [true, 3, 18])
})

test('empreinte de la demande : le récit d’une animation en fait partie ; sans récit (faceless), rien ne change', () => {
  const data = { concept: 'Contes', outline: [], format: { minutes: 3 } }
  const of = (kind, extra) => scriptBrief({ kind, data: { ...data, ...extra }, ep: { summary: 'Leuk et le puits' }, modelId: 'stills' })
  assert.notEqual(of('conte', { recit: 'conte' }), of('conte', { recit: 'libre' }))
  assert.equal(of('conte', { recit: 'conte' }), of('conte', { recit: 'conte' }))
  assert.equal(of('faceless', {}), of('faceless', { recit: undefined }))
})

test('podcast en séquences : une par défaut, autant de clips que demandé, une seule fusion, prix du tout', () => {
  assert.deepEqual(PODCAST_SEQUENCES, [1, 2, 4, 6])
  const d = (sequences, seconds = 45) => ({ format: { seconds, sequences } })
  assert.equal(sequencesOf('podcast', {}), 1)
  for (const bad of [0, 3, '4', 8, null]) assert.equal(sequencesOf('podcast', d(bad)), 1, String(bad))
  for (const kind of ['drama', 'faceless', 'conte', 'pub']) assert.equal(sequencesOf(kind, d(4)), 1, kind)
  assert.equal(sequencesOf('podcast', d(4)), 4)
  // Chaque séquence garde la durée que le modèle fait d'une traite ; l'épisode en a autant de fois.
  assert.equal(sequenceSeconds('podcast', d(4), 'happy-wan'), 45)
  assert.equal(episodeSeconds('podcast', d(4), 'happy-wan'), 180)
  assert.equal(episodeSeconds('podcast', d(1), 'happy-wan'), 45)
  for (const n of PODCAST_SEQUENCES) {
    const p = episodePlan({ modelId: 'happy-wan', resolution: '480p', seconds: 45 * n, clips: n })
    const one = clipCost(m('happy-wan'), 45, '480p')
    assert.ok(p.ok)
    assert.deepEqual(p.parts.map((x) => x.secs), Array(n).fill(45))
    assert.ok(Math.abs(p.cost - (one * n + (n > 1 ? mergeCost() : 0))) < 0.05, `${n} : ${p.cost}`)
  }
  // Le nombre demandé l'emporte sur le découpage habituel : 2 × 20 s, pas 40 s d'un coup.
  assert.deepEqual(episodePlan({ modelId: 'happy-wan', resolution: '480p', seconds: 40, clips: 2 }).parts.map((x) => x.secs), [20, 20])
})
