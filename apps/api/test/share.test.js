import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hasPaid, newCode, recordSource, referralCode, sourceOf } from '../src/share.js'
import { ensureUser, resetUserCache } from '../src/users.js'
import { testD1 } from './d1.js'

test('code de partage : six caractères lisibles, créé une fois puis stable', async () => {
  resetUserCache()
  const db = testD1()
  await ensureUser(db, 'user_a', {}, 1000)
  const code = await referralCode(db, 'user_a')
  assert.match(code, /^[a-hjkmnp-z2-9]{6}$/)
  assert.equal(await referralCode(db, 'user_a'), code)
  assert.match(newCode(), /^[a-hjkmnp-z2-9]{6}$/)
})

test('code de partage : une collision fait tirer un autre code', async () => {
  const db = testD1()
  const seq = ['aaaaaa', 'aaaaaa', 'bbbbbb']
  assert.equal(await referralCode(db, 'user_a', { make: () => seq.shift() }), 'aaaaaa')
  assert.equal(await referralCode(db, 'user_b', { make: () => seq.shift() }), 'bbbbbb')
})

test('filigrane : tant qu’aucune recharge n’a abouti', async () => {
  const db = testD1()
  const topup = (ref, status) => db.raw.prepare('INSERT INTO topups (reference, account, pack, amount_fcfa, jetons, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, 1)').run(ref, 'user_a', 'decouverte', 1000, 30, status)
  assert.equal(await hasPaid(db, 'user_a'), false)
  topup('yl_1', 'failed'); topup('yl_2', 'pending')
  assert.equal(await hasPaid(db, 'user_a'), false)
  topup('yl_3', 'completed')
  assert.equal(await hasPaid(db, 'user_a'), true)
  assert.equal(await hasPaid(db, 'user_b'), false)
})

test('source : nettoyée, la première seulement, dans les 24 h, jamais son propre code', async () => {
  resetUserCache()
  const db = testD1()
  assert.equal(sourceOf({}), null)
  assert.equal(sourceOf({ source: 'tik tok<script>' }), null)
  assert.deepEqual(sourceOf({ source: 'TikTok', medium: 'social', ref: 'AWA-K', landedAt: 5 }), { source: 'tiktok', medium: 'social', campaign: null, content: null, ref: 'awa-k', landedAt: 5 })
  await ensureUser(db, 'user_a', {}, 1000)
  const own = await referralCode(db, 'user_a', { make: () => 'mine22' })
  assert.deepEqual(await recordSource(db, 'user_a', sourceOf({ source: 'share', ref: own }), 2000), { ok: true, recorded: true })
  assert.equal(db.raw.prepare('SELECT ref FROM signup_sources WHERE user_id = ?').get('user_a').ref, null)
  assert.deepEqual(await recordSource(db, 'user_a', sourceOf({ source: 'other' }), 3000), { ok: true, recorded: false })
  assert.equal(db.raw.prepare('SELECT source FROM signup_sources WHERE user_id = ?').get('user_a').source, 'share')
  await ensureUser(db, 'user_old', {}, 1000)
  assert.equal((await recordSource(db, 'user_old', sourceOf({ source: 'x' }), 1000 + 25 * 3600_000)).reason, 'too_late')
  assert.equal((await recordSource(db, 'user_none', sourceOf({ source: 'x' }))).error, 'not_found')
})
