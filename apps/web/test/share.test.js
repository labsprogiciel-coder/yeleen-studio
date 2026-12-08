import { test } from 'node:test'
import assert from 'node:assert/strict'
import { caption, facebookHref, markable, shareUrl, touchOf, whatsappHref } from '../src/lib/share.js'
import { markLayout, markedName } from '../src/lib/watermarkLayout.js'

test('lien suivi : code du compte, source « share » et canal', () => {
  assert.equal(shareUrl('https://qreativ.app/', 'k7m2qa', 'whatsapp'), 'https://qreativ.app/?ref=k7m2qa&utm_source=share&utm_medium=whatsapp')
  assert.equal(shareUrl('https://qreativ.app', null, 'copy'), 'https://qreativ.app/?utm_source=share&utm_medium=copy')
  assert.equal(caption('https://x/?a=1'), 'Fait avec Qreativ ✨ https://x/?a=1')
  assert.equal(whatsappHref('a b&c'), 'https://wa.me/?text=a%20b%26c')
  assert.equal(facebookHref('https://x/?a=1&b=2'), 'https://www.facebook.com/sharer/sharer.php?u=https%3A%2F%2Fx%2F%3Fa%3D1%26b%3D2')
})

test('première source : utm_* et ref valables seulement', () => {
  assert.equal(touchOf(''), null)
  assert.equal(touchOf('?foo=1'), null)
  assert.deepEqual(touchOf('?utm_source=TikTok&utm_campaign=launch&ref=Awa-K&utm_content=<b>', 7), { source: 'tiktok', medium: null, campaign: 'launch', content: null, ref: 'awa-k', landedAt: 7 })
  assert.equal(touchOf('?ref=a'), null) // code trop court
})

test('filigrane : images générées seulement', () => {
  assert.equal(markable({ kind: 'image', source: 'generated' }), true)
  assert.equal(markable({ kind: 'image' }), true)
  assert.equal(markable({ kind: 'image', source: 'upload' }), false)
  assert.equal(markable({ kind: 'image', source: 'yeleen' }), false)
  assert.equal(markable({ kind: 'video', source: 'generated' }), false)
  assert.equal(markable(null), false)
})

test('filigrane : pastille en bas à droite, dans l’image, proportionnée', () => {
  for (const [w, h] of [[1024, 1024], [720, 1280], [1920, 1080], [256, 256]]) {
    const L = markLayout(w, h)
    assert.ok(L.x > 0 && L.y > 0 && L.x + L.width < w && L.y + L.height < h, `${w}×${h}`)
    assert.ok(L.width < w * 0.6, `${w}×${h} : pas plus de 60 % de la largeur`)
  }
  assert.ok(markLayout(2048, 2048).size > markLayout(512, 512).size)
  assert.equal(markedName('a.jpg', 'image/jpeg'), 'a.jpg')
  assert.equal(markedName('a.gif', 'image/gif'), 'a.png')
})
