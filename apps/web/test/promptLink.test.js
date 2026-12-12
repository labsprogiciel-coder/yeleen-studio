import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PROMPT_MAX, cleanPrompt, promptMode, readPromptLink, startLink, studioLink } from '../src/lib/promptLink.js'

test('texte : une chaîne sans blanc autour, sans caractère de contrôle, retours à la ligne gardés', () => {
  assert.equal(cleanPrompt('  Mon quartier sous la pluie \n'), 'Mon quartier sous la pluie')
  assert.equal(cleanPrompt('a\r\nb\rc'), 'a\nb\nc')
  assert.equal(cleanPrompt('a\u0000b\u0007c\td'), 'abc\td')
  assert.equal(cleanPrompt('   '), '')
  for (const v of [undefined, null, 42, {}, ['x']]) assert.equal(cleanPrompt(v), '')
})

test('texte : coupé à PROMPT_MAX caractères, sans casser un émoji', () => {
  assert.equal(cleanPrompt('x'.repeat(PROMPT_MAX + 50)).length, PROMPT_MAX)
  const emojis = cleanPrompt('🎬'.repeat(PROMPT_MAX + 5))
  assert.equal(Array.from(emojis).length, PROMPT_MAX)
  assert.ok(emojis.endsWith('🎬'))
  assert.equal(cleanPrompt(`${'a'.repeat(PROMPT_MAX - 1)} b`), 'a'.repeat(PROMPT_MAX - 1), 'pas de blanc final après la coupe')
})

test('mode : image ou video seulement', () => {
  assert.equal(promptMode('image'), 'image')
  assert.equal(promptMode('video'), 'video')
  for (const m of ['Video', 'audio', '', null, undefined, 1]) assert.equal(promptMode(m), null)
})

test('lien du studio : texte et mode, ou le studio seul sans texte', () => {
  assert.equal(studioLink('', 'image'), '/cinema')
  assert.equal(studioLink('   ', 'video'), '/cinema')
  assert.equal(studioLink('Une affiche & un clip ?', 'image'), '/cinema?p=Une+affiche+%26+un+clip+%3F&m=image')
  assert.equal(studioLink('Clip', 'n’importe quoi'), '/cinema?p=Clip&m=video')
})

test('« Créer » : connecté, le studio ; sinon l’inscription qui y renvoie, comme aujourd’hui sans texte', () => {
  assert.equal(startLink('', 'video', true), '/cinema')
  assert.equal(startLink('', 'video', false), '/sign-up')
  assert.equal(startLink('Ma robe en wax', 'image', true), '/cinema?p=Ma+robe+en+wax&m=image')
  const out = startLink('Ma robe en wax', 'image', false)
  assert.match(out, /^\/sign-up\?redirect_url=/)
  const back = new URLSearchParams(out.split('?')[1]).get('redirect_url')
  assert.equal(back, '/cinema?p=Ma+robe+en+wax&m=image')
})

test('aller-retour : le studio relit exactement l’idée envoyée, accents, & et retours à la ligne compris', () => {
  const idea = 'Moi à Dakar & Abidjan ?\nPuis Paris, 100 % en « wax »'
  for (const m of ['image', 'video']) {
    const to = new URL(startLink(idea, m, true), 'https://exemple.test')
    assert.deepEqual(readPromptLink(to.search), { text: idea, mode: m })
    const viaSignUp = new URL(startLink(idea, m, false), 'https://exemple.test')
    const back = new URL(viaSignUp.searchParams.get('redirect_url'), 'https://exemple.test')
    assert.equal(back.pathname, '/cinema')
    assert.deepEqual(readPromptLink(back.search), { text: idea, mode: m })
  }
})

test('lecture : texte nettoyé et borné, mode vérifié, null sans texte', () => {
  assert.equal(readPromptLink(''), null)
  assert.equal(readPromptLink(undefined), null)
  assert.equal(readPromptLink('?m=image'), null)
  assert.equal(readPromptLink('?p=%20%20&m=image'), null)
  assert.deepEqual(readPromptLink('?p=Clip&m=audio'), { text: 'Clip', mode: 'video' })
  assert.deepEqual(readPromptLink('p=Logo&m=image&tpl=x'), { text: 'Logo', mode: 'image' })
  assert.equal(readPromptLink(`?p=${'y'.repeat(PROMPT_MAX * 2)}`).text.length, PROMPT_MAX)
  assert.equal(readPromptLink('?p=a%00b').text, 'ab')
})
