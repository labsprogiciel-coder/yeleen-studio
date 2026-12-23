import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findTool } from '@studio/catalog/tools'
import { VIDEO_MODELS, findModel } from '@studio/catalog'
import { VIDEO_ACTIONS, taskPlaceholder, videoAction, videoActions } from '../src/lib/videoActions.js'

test('les cinq actions, dans l’ordre du menu', () => {
  assert.deepEqual(VIDEO_ACTIONS.map((a) => a.id), ['refs', 'frame', 'next', 'edit', 'swap'])
  assert.equal(videoAction('frame').frame, 'last')
  assert.equal(videoAction('inconnue'), undefined)
})

test('chaque mode existe sur Seedance 2.5, qui accepte une vidéo en référence', () => {
  const caps = findModel(VIDEO_MODELS, 'seedance-2-5').caps
  const task = { refs: 'reference', next: 'extension', edit: 'editing' }
  for (const a of VIDEO_ACTIONS.filter((x) => x.task)) assert.ok(caps.tasks.includes(task[a.task]), a.id)
  assert.ok(caps.references.videos > 0)
})

test('« Remplacer un personnage » suit les durées de l’outil au catalogue', () => {
  const { minSecs, maxSecs } = findTool('motion-transfer')
  const off = (secs) => videoActions({ secs }).filter((a) => a.disabled).map((a) => a.id)
  assert.deepEqual([off(minSecs), off(maxSecs), off(null), off(undefined)], [[], [], [], []])
  assert.deepEqual([off(minSecs - 0.5), off(maxSecs + 1)], [['swap'], ['swap']])
  assert.match(videoActions({ secs: 30 }).at(-1).desc, /De 4 à 20 s : celle-ci dure 30 s/)
  assert.match(videoActions({ secs: 3.5 }).at(-1).desc, /3,5 s/)
})

test('l’invite suit le mode, et cite la pièce jointe par le menu', () => {
  assert.equal(taskPlaceholder('refs', 'Vidéo 1'), 'La nouvelle scène. @ pour citer Vidéo 1.')
  assert.equal(taskPlaceholder('next', 'Vidéo 1'), 'Ce qui se passe ensuite.')
  assert.equal(taskPlaceholder('edit'), 'Ce qui doit changer : le décor, la lumière, un objet.')
  assert.equal(taskPlaceholder('refs'), null)
})
