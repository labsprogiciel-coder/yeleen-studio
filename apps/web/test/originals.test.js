import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { SERIES, episodesLabel, offsetOf, playable, serieById, shortLabel, wrapIndex } from '../src/components/originals/series.js'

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

test('libellés : nombre d’épisodes regardables, recherche par identifiant', () => {
  const g = serieById('la-guerriere')
  assert.equal(episodesLabel(g), '3 épisodes')
  assert.equal(episodesLabel(serieById('la-vague')), '2 épisodes')
  assert.equal(episodesLabel({ episodes: [{ src: 'a' }] }), '1 épisode')
  assert.equal(episodesLabel({ episodes: [{ src: 'a' }, { src: 'b' }] }), '2 épisodes')
  assert.equal(shortLabel(g), '3 épisodes')
  assert.equal(shortLabel(serieById('la-vague')), '2 épisodes')
  assert.equal(shortLabel({ status: 'soon', episodes: [{ n: 1, soon: true }] }), 'Bientôt')
  assert.equal(shortLabel({ status: 'live', episodes: [{ n: 1, soon: true }] }), 'Bientôt')
  assert.equal(serieById('inconnue'), null)
})

test('La Vague : deux épisodes à regarder, dans l’ordre', () => {
  const v = serieById('la-vague')
  assert.deepEqual(playable(v).map((e) => e.title), ['Le Port', 'La Deuxième Vague'])
})

test('carrousel : série précédente et suivante en boucle', () => {
  assert.equal(wrapIndex(0, 2), 0)
  assert.equal(wrapIndex(2, 2), 0)
  assert.equal(wrapIndex(-1, 2), 1)
  assert.equal(wrapIndex(-1, 3), 2)
  assert.equal(wrapIndex(7, 3), 1)
  assert.equal(wrapIndex(5, 1), 0)
  assert.equal(wrapIndex(1, 0), 0)
})

test('carrousel : la série choisie au centre, une voisine de chaque côté, en boucle', () => {
  const places = (cur, n) => Array.from({ length: n }, (_, k) => offsetOf(k, cur, n))
  assert.deepEqual(places(0, 3), [0, 1, -1])
  assert.deepEqual(places(2, 3), [1, -1, 0])
  assert.deepEqual(places(0, 5), [0, 1, 2, -2, -1])
  assert.deepEqual(places(0, 1), [0])
  for (const n of [3, 4, 5]) for (let cur = 0; cur < n; cur++) {
    const p = places(cur, n)
    for (const off of [-1, 0, 1]) assert.equal(p.filter((x) => x === off).length, 1, `${n} séries, ${cur} au centre`)
  }
})

test('La Guerrière : trois épisodes à regarder, dans l’ordre', () => {
  assert.deepEqual(playable(serieById('la-guerriere')).map((e) => e.title), ['La Tempête', 'La Fuite', 'La Colonne'])
})

test('Reporter Bagni : trois épisodes à regarder, dans l’ordre', () => {
  const b = serieById('reporter-bagni')
  assert.deepEqual(playable(b).map((e) => e.title), ['Le Direct', 'Le Raz-de-marée', 'Le Portail'])
})
