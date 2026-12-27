import { test } from 'node:test'
import assert from 'node:assert/strict'

const box = new Map()
globalThis.sessionStorage = { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => { box.set(k, v) }, removeItem: (k) => { box.delete(k) } }
const { carryEnglish, englishFor, englishOf, englishPairs, forgetEnglish, rememberEnglish } = await import('../src/lib/english.js')
const { renumber } = await import('../src/lib/attachments.js')
const { resolveAttachments } = await import('../src/lib/mentions.js')

test('version anglaise retrouvée par le texte exact, perdue dès qu’il change', () => {
  rememberEnglish('Un marché  à Abidjan.\n', 'A market in Abidjan.')
  assert.equal(englishOf('Un marché à Abidjan.'), 'A market in Abidjan.')
  assert.equal(englishOf('Un marché à Abidjan, la nuit.'), null)
  rememberEnglish('Sans traduction', undefined)
  assert.equal(englishOf('Sans traduction'), null)
})

test('demande : paires du prompt, des plans et des champs ; rien si aucun texte n’a été amélioré', () => {
  rememberEnglish('Plan un.', 'Shot one.')
  assert.deepEqual(englishFor({ plans: [{ text: 'Plan un.', dur: 5 }, { text: 'Autre.', dur: 3 }] }), [{ from: 'Plan un.', to: 'Shot one.' }])
  assert.deepEqual(englishFor({ inputs: { prompt: 'Plan un.', n: 3, images: ['x'] } }), [{ from: 'Plan un.', to: 'Shot one.' }])
  assert.equal(englishFor({ prompt: 'Jamais vu.' }), undefined)
})

test('citations : l’anglais vise les mêmes fichiers que le texte, même cités dans un autre ordre', () => {
  const [a, b] = [{ id: 'a', kind: 'image', name: 'a' }, { id: 'b', kind: 'image', name: 'b' }]
  const fr = '@Image 1 suit @Image 2.'
  rememberEnglish(fr, '@Image 2 is followed by @Image 1.')
  const ref = resolveAttachments({ attached: [{ token: 'Image 1', asset: a }, { token: 'Image 2', asset: b }], texts: [fr], caps: { references: { images: 9, videos: 0, audios: 0 } } })
  assert.deepEqual(englishPairs([fr], { sent: ref.texts, rewrite: ref.send }), [{ from: '@Image1 suit @Image2.', to: '@Image2 is followed by @Image1.' }])
})

test('au plus 40 traductions gardées, dans l’onglet', () => {
  for (let i = 0; i < 45; i++) rememberEnglish(`texte ${i}`, `text ${i}`)
  assert.equal(englishOf('texte 0'), null)
  assert.equal(englishOf('texte 44'), 'text 44')
  assert.equal(JSON.parse(box.get('qreativ.english')).length, 40)
})

test('pièce retirée : l’anglais suit la renumérotation du texte', () => {
  rememberEnglish('@Image 1 puis @Image 2.', '@Image 1 then @Image 2.')
  const next = carryEnglish('@Image 1 puis @Image 2.', (t) => renumber(t, [{ id: 'a', token: 'Image 1' }, { id: 'b', token: 'Image 2' }], [{ id: 'b', token: 'Image 1' }]))
  assert.equal(next, 'puis @Image 1.')
  assert.equal(englishOf(next), 'then @Image 1.')
})

test('changement de compte : plus aucune traduction, ni en mémoire ni dans l’onglet', () => {
  rememberEnglish('Texte de A.', 'Text of A.')
  forgetEnglish()
  assert.equal(englishOf('Texte de A.'), null)
  assert.equal(box.has('qreativ.english'), false)
})
