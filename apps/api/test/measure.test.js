import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MEASURE_PAD_MS, fixedSecs, measureAudio } from '../src/createJob.js'

/** Trames MP3 MPEG-1 couche III, 128 kbit/s, 44,1 kHz (1152 échantillons chacune), sans en-tête Xing : durée lue trame par trame. */
const FRAME = Math.floor((144 * 128 * 1000) / 44100)
const mp3 = (n) => {
  const out = new Uint8Array(FRAME * n)
  for (let i = 0; i < n; i++) out.set([0xff, 0xfb, 0x90, 0x00], i * FRAME)
  return out
}
const secsOf = (n) => Math.round(((n * 1152) / 44100) * 10) / 10 // ce que rend mediaInfo (arrondi au dixième)
const msOf = (secs) => Math.ceil(secs * 1000) + MEASURE_PAD_MS

/** Faux bucket R2 : get (corps et type), head (taille) ; `broken.get` fait échouer la lecture. */
function bucket(files, broken = {}) {
  return {
    get: async (k) => {
      if (broken.get) throw new Error('R2 indisponible')
      const f = files[k]
      return f ? { body: new Blob([f.bytes]).stream(), httpMetadata: { contentType: f.type } } : null
    },
    head: async (k) => (files[k] ? { size: files[k].bytes.byteLength } : null),
  }
}
const noFetch = async () => { throw new Error('aucun appel attendu') }

test('durée d’une voix : en-tête du fichier copié dans R2, arrondie à la ms au-dessus plus la marge', async () => {
  const env = { FILES: bucket({ 'outputs/u/j/0.mp3': { bytes: mp3(2600), type: 'audio/mpeg' } }) }
  const r = await measureAudio(env, { url: 'https://api/files/outputs/u/j/0.mp3', key: 'outputs/u/j/0.mp3', contentType: 'audio/mpeg' }, { fetch: noFetch })
  assert.deepEqual(r, { ms: msOf(secsOf(2600)) })
  assert.ok(Number.isInteger(r.ms) && r.ms > (2600 * 1152 * 1000) / 44100)
})

test('durée d’une voix sans copie dans R2 : lue à son adresse (fal)', async () => {
  const seen = []
  const fetch = async (url) => { seen.push(url); return new Response(mp3(1300), { headers: { 'content-type': 'audio/mpeg' } }) }
  const r = await measureAudio({ FILES: bucket({}) }, { url: 'https://v3.fal.media/files/v.mp3', contentType: 'audio/mpeg', stored: false }, { fetch })
  assert.deepEqual(r, { ms: msOf(secsOf(1300)) })
  assert.deepEqual(seen, ['https://v3.fal.media/files/v.mp3'])
})

test('durée d’une voix : en-tête illisible → taille du fichier au débit constant (128 kbit/s)', async () => {
  const junk = new Uint8Array(160_000) // 10 s à 128 kbit/s, sans trame lisible
  const env = { FILES: bucket({ k: { bytes: junk, type: 'audio/mpeg' } }) }
  assert.deepEqual(await measureAudio(env, { url: 'https://api/files/k', key: 'k', contentType: 'audio/mpeg' }, { fetch: noFetch }), { ms: 10_000 + MEASURE_PAD_MS })
  // Lecture de R2 en panne : la taille vient de head.
  const down = { FILES: bucket({ k: { bytes: junk, type: 'audio/mpeg' } }, { get: true }) }
  assert.deepEqual(await measureAudio(down, { url: 'https://api/files/k', key: 'k', contentType: 'audio/mpeg' }, { fetch: noFetch }), { ms: 10_000 + MEASURE_PAD_MS })
})

test('durée d’une voix : en dernier recours, les métadonnées de fal ; tout échoue → { ms: null, bad: 1 }', async () => {
  const calls = []
  const fetch = async (url, init) => {
    calls.push({ url, body: init?.body ? JSON.parse(init.body) : null })
    return Response.json({ media: { media_type: 'audio', duration: 58.84 } })
  }
  // Absente de R2 (ni lecture ni taille) : fal lit l'adresse publique /files.
  const env = { FILES: bucket({}), FAL_KEY: 'test' }
  const out = { url: 'https://api/files/outputs/u/j/0.mp3', key: 'outputs/u/j/0.mp3', contentType: 'audio/mpeg' }
  assert.deepEqual(await measureAudio(env, out, { fetch }), { ms: 58_840 + MEASURE_PAD_MS })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, 'https://fal.run/fal-ai/ffmpeg-api/metadata')
  assert.deepEqual(calls[0].body, { media_url: out.url, extract_frames: false })
  // fal en panne aussi, ou sans clé : échec gardé tel quel, jamais levé.
  const down = async () => new Response('{"detail":"down"}', { status: 500 })
  assert.deepEqual(await measureAudio(env, out, { fetch: down }), { ms: null, bad: 1 })
  assert.deepEqual(await measureAudio({ FILES: bucket({}) }, out, { fetch: noFetch }), { ms: null, bad: 1 })
  assert.deepEqual(await measureAudio({}, null, { fetch: noFetch }), { ms: null, bad: 1 })
})

test('durée d’un fichier fixe (R2) : exportée, null s’il manque', async () => {
  const env = bucket({ a: { bytes: mp3(441), type: 'audio/mpeg' } })
  assert.equal(await fixedSecs(env, 'a'), secsOf(441))
  assert.equal(await fixedSecs(env, 'absent'), null)
})
