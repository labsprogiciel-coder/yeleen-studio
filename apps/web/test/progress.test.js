import test from 'node:test'
import assert from 'node:assert/strict'
import { VIDEO_MODELS } from '@studio/catalog'
import { episodePercent, estimate, liveProgress, partPercent, percentText, readEpisode, reportedPercent, typicalMs } from '../src/lib/progress.js'

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} au lieu de ${b}`)

test('estimation : avance toujours, ralentit après la durée habituelle, jamais 100 %', () => {
  let prev = -1
  for (let ms = 0; ms <= 20 * 60_000; ms += 1000) {
    const p = estimate(ms, 90_000)
    assert.ok(p >= prev && p <= 99, `${ms} : ${p}`)
    prev = p
  }
  assert.equal(estimate(45_000, 90_000), 45)
  assert.equal(estimate(90_000, 90_000), 90)
  assert.equal(estimate(-5, 90_000), 0)
  assert.equal(percentText(estimate(1e9, 90_000)), '99\u00a0%')
})

test('durée habituelle : celle du modèle mesuré, sinon celle du type', () => {
  assert.equal(typicalMs('video', 'happy-wan'), 300_000)
  assert.equal(typicalMs('video', 'autre'), 90_000)
  assert.equal(typicalMs('image', 'happy-wan'), 16_000)
  for (const id of ['happy-wan', 'kling-4-5']) assert.ok(VIDEO_MODELS.some((m) => m.id === id), id)
})

test('pourcentage donné par le fournisseur', () => {
  assert.equal(reportedPercent(['12 %', 'Enregistrement du résultat', '42 %']), 42)
  assert.equal(reportedPercent(['100 %']), 99)
  assert.equal(reportedPercent(['Génération en cours']), null)
  assert.equal(reportedPercent(undefined), null)
  assert.equal(percentText(null), '')
})

test('épisode en clips : les clips prêts, l’âge des autres, puis l’assemblage', () => {
  const readAt = 1_000_000
  const e = (x) => ({ status: 'busy', readAt, run: { model: 'happy-wan' }, merges: [], ...x })
  near(episodePercent(e({ parts: [{ status: 'running', age: 150_000 }] }), readAt), 45)
  near(episodePercent(e({ parts: [{ status: 'running', age: 150_000 }] }), readAt + 60_000), 63) // sans nouvelle lecture
  const two = { parts: [{ status: 'done' }, { status: 'queued', age: 0 }], merges: [{ status: 'waiting' }] }
  near(episodePercent(e(two), readAt), 45)
  const last = { status: 'assembling', parts: [{ status: 'done' }, { status: 'done' }], merges: [{ status: 'running', age: 15_000 }] }
  near(episodePercent(e(last), readAt), 94.5)
  near(episodePercent(e({ ...last, merges: [{ status: 'done' }] }), readAt), 99)
})

test('épisode en images : images et voix prêtes', () => {
  const e = { status: 'busy', readAt: 1, images: { done: 11, total: 18, replaced: 1 }, voices: { done: 0, total: 2 }, parts: [{ status: 'running' }], merges: [{ status: 'todo' }] }
  near(episodePercent(e, 1), 54)
})

test('épisode : rien à dire hors génération, ou avant la première lecture', () => {
  assert.equal(episodePercent(null), null)
  assert.equal(episodePercent({ status: 'ready', readAt: 1, parts: [{ status: 'done' }] }), null)
  assert.equal(episodePercent({ status: 'busy', readAt: null, parts: [{ status: 'done' }] }), null)
  assert.equal(episodePercent({ status: 'busy', readAt: 1 }), null)
})

test('génération acceptée déjà en cours, sans début connu : part de 0, puis suit le fournisseur sans reculer', () => {
  let j = liveProgress({ progress: 0, startedAt: null, duration: 90_000 }, 5_000_000)
  assert.deepEqual([j.progress, j.startedAt], [0, 5_000_000])
  j = liveProgress(j, 5_045_000)
  near(j.progress, 45)
  near(liveProgress({ ...j, reported: 12 }, 5_050_000).progress, 45)
  near(liveProgress({ ...j, reported: 70 }, 5_050_000).progress, 70)
})

test('épisode : âge inconnu (API d’avant), aucun chiffre', () => {
  const e = { status: 'busy', readAt: 1, parts: [{ status: 'done' }, { status: 'running' }], merges: [] }
  assert.equal(episodePercent(e, 1), null)
})

test('épisode : une lecture lente ne fait pas reculer le pourcentage ; une relance repart de zéro', () => {
  const view = (age, requestId = 'q1') => ({ status: 'busy', run: { id: 'r1', model: 'kling-4-5' }, requestId, parts: [{ status: 'running', age }], merges: [] })
  const first = readEpisode(view(60_000), undefined, 1_000_000)
  near(episodePercent(first, 1_000_000), 45)
  const second = readEpisode(view(72_000), first, 1_018_000) // 6 s de retard
  near(episodePercent(second, 1_018_000), 58.5)
  near(episodePercent(second, 1_030_000), 63)
  near(episodePercent(readEpisode(view(0, 'q2'), second, 1_040_000), 1_040_000), 0)
})

test('séquences : chacune son pourcentage ; refaire une séquence repart de zéro, sans compter celles gardées', () => {
  const now = 1_000_000
  const half = typicalMs('video', 'happy-wan') / 2
  const parts = [{ index: 0, status: 'done' }, { index: 1, status: 'running', age: half }]
  const e = { status: 'busy', readAt: now, run: { model: 'happy-wan', sequences: 2 }, parts, merges: [{ index: 0, status: 'waiting' }] }
  assert.equal(partPercent(e, parts[0], now), '')
  assert.equal(partPercent(e, { ...parts[1], age: null }, now), '')
  assert.equal(partPercent(e, parts[1], now), percentText(estimate(half, half * 2)))
  const fresh = [parts[0], { index: 1, status: 'running', age: 0 }]
  assert.ok(episodePercent({ ...e, parts: fresh }, now) >= 40)
  assert.equal(episodePercent({ ...e, parts: fresh, redo: 1 }, now), 0)
})
