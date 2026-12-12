import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { SERIES, episodesLabel, playable, serieById, tagLabel, tileSizes } from '../src/components/originals/series.js'

const pub = (p) => new URL(`../public${p}`, import.meta.url)

test('séries : identifiants uniques, champs attendus', () => {
  assert.ok(SERIES.length > 0)
  assert.equal(new Set(SERIES.map((s) => s.id)).size, SERIES.length)
  for (const s of SERIES) {
    assert.match(s.id, /^[a-z0-9-]+$/, s.id)
    for (const k of ['title', 'tag', 'pitch', 'poster', 'thumb', 'trailer']) assert.ok(typeof s[k] === 'string' && s[k].length > 0, `${s.id}.${k}`)
    assert.ok(['live', 'soon'].includes(s.status), s.id)
    assert.ok(Array.isArray(s.episodes) && s.episodes.length > 0, s.id)
  }
})

test('séries : toute série en ligne a au moins un épisode avec sa vidéo', () => {
  for (const s of SERIES.filter((x) => x.status === 'live')) assert.ok(playable(s).length >= 1, s.id)
})

test('épisodes : numéros 1, 2, 3… ; ceux annoncés n’ont pas de vidéo, les autres en ont une', () => {
  for (const s of SERIES) {
    assert.deepEqual(s.episodes.map((e) => e.n), s.episodes.map((_, i) => i + 1), s.id)
    for (const e of s.episodes) {
      assert.ok(e.title, `${s.id} ép. ${e.n}`)
      if (e.soon) assert.equal(e.src, undefined, `${s.id} ép. ${e.n}`)
      else {
        assert.match(e.src, /^\/originals\/.+\.mp4$/, `${s.id} ép. ${e.n}`)
        assert.ok(e.thumb && Number.isFinite(e.duration) && e.duration > 0, `${s.id} ép. ${e.n}`)
      }
    }
  }
})

test('médias : chaque fichier cité existe dans public/', () => {
  for (const s of SERIES) {
    for (const p of [s.poster, s.thumb, s.trailer, ...playable(s).flatMap((e) => [e.src, e.thumb])]) assert.ok(existsSync(pub(p)), p)
  }
})

test('libellés : nombre d’épisodes regardables, pastille, recherche par identifiant', () => {
  const g = serieById('la-guerriere')
  assert.equal(episodesLabel(g), '1 épisode')
  assert.equal(tagLabel(g), 'Nouveau · 1 épisode')
  assert.equal(episodesLabel({ episodes: [{ src: 'a' }, { src: 'b' }] }), '2 épisodes')
  assert.equal(tagLabel({ status: 'soon', tag: 'x', episodes: [{ n: 1, soon: true }] }), 'Bientôt')
  assert.equal(serieById('inconnue'), null)
})

test('mosaïque : une tuile par série, deux séries en deux grandes tuiles', () => {
  assert.deepEqual(tileSizes(0), [])
  assert.deepEqual(tileSizes(1), ['f'])
  assert.deepEqual(tileSizes(2), ['l', 'l'])
  assert.deepEqual(tileSizes(3), ['l', 'w', 'w'])
  assert.deepEqual(tileSizes(4), ['l', 'w', 's', 's'])
  assert.equal(tileSizes(6).length, 6)
  assert.equal(tileSizes(SERIES.length).length, SERIES.length)
})
