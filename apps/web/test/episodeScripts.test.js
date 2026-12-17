import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LEAVE_WAIT, SCRIPT_SAVE_DELAY, leaveGate, scriptSaver } from '../src/lib/episodeScripts.js'

/** Horloge à la main : `tick()` déclenche les minuteries en attente. */
function clock() {
  let id = 0
  const timers = new Map()
  return {
    setTimer: (fn) => { timers.set(++id, fn); return id },
    clearTimer: (t) => { timers.delete(t) },
    tick() { const fns = [...timers.values()]; timers.clear(); for (const fn of fns) fn() },
    get pending() { return timers.size },
  }
}
const flushAsync = () => new Promise((r) => setImmediate(r))

/** Envoi factice : note chaque texte envoyé ; `gate` retient l'envoi jusqu'à `release()`. */
function server({ fail = false } = {}) {
  const sent = []
  let release = null
  const api = {
    sent,
    gate: false,
    fail,
    save: (ep, text) => {
      sent.push([ep, text])
      if (api.gate) return new Promise((resolve, reject) => { release = () => (api.fail ? reject(new Error('down')) : resolve()) })
      return api.fail ? Promise.reject(new Error('down')) : Promise.resolve()
    },
    release: () => release?.(),
  }
  return api
}

test('une frappe attend le calme, puis part une seule fois ; l’état suit (modifié, enregistrement, enregistré)', async () => {
  const c = clock()
  const srv = server()
  const states = []
  const s = scriptSaver({ save: srv.save, onChange: (ep, st) => states.push(st.state), setTimer: c.setTimer, clearTimer: c.clearTimer })
  s.edit('ep1', 'K')
  s.edit('ep1', 'Ka')
  s.edit('ep1', 'Kar')
  assert.equal(c.pending, 1)
  assert.equal(s.get('ep1').state, 'pending')
  assert.deepEqual(srv.sent, [])
  c.tick()
  await flushAsync()
  assert.deepEqual(srv.sent, [['ep1', 'Kar']])
  assert.deepEqual(s.get('ep1'), { text: 'Kar', state: 'saved', error: null })
  assert.deepEqual(states, ['pending', 'pending', 'pending', 'saving', 'saved'])
  // Revenir au texte enregistré : rien à envoyer.
  s.edit('ep1', 'Kar')
  assert.equal(c.pending, 0)
  assert.equal(s.get('ep1').state, 'saved')
  assert.equal(SCRIPT_SAVE_DELAY, 800)
})

test('ce qui est tapé pendant un envoi part juste après, un seul envoi à la fois', async () => {
  const c = clock()
  const srv = server()
  srv.gate = true
  const s = scriptSaver({ save: srv.save, setTimer: c.setTimer, clearTimer: c.clearTimer })
  s.edit('ep1', 'A')
  c.tick()
  await flushAsync()
  s.edit('ep1', 'AB')
  assert.equal(c.pending, 0) // pas de minuterie pendant l'envoi
  assert.equal(s.get('ep1').state, 'pending')
  srv.gate = false
  srv.release()
  await s.flush('ep1')
  assert.deepEqual(srv.sent, [['ep1', 'A'], ['ep1', 'AB']])
  assert.equal(s.get('ep1').state, 'saved')
})

test('échec : état « error » gardé avec l’erreur ; une nouvelle frappe ou flush réessaie', async () => {
  const c = clock()
  const srv = server({ fail: true })
  const s = scriptSaver({ save: srv.save, setTimer: c.setTimer, clearTimer: c.clearTimer })
  s.edit('ep1', 'A')
  const r = await s.flush('ep1')
  assert.equal(r.state, 'error')
  assert.equal(r.error.message, 'down')
  srv.fail = false
  assert.deepEqual(await s.flush('ep1'), { state: 'saved', error: null })
  assert.deepEqual(srv.sent, [['ep1', 'A'], ['ep1', 'A']])
  // flush sans rien en attente : aucun envoi.
  await s.flush('ep1')
  assert.equal(srv.sent.length, 2)
})

test('texte du serveur : remplace le champ, sauf une saisie pas encore envoyée (sauf `force`, écriture par l’IA)', async () => {
  const c = clock()
  const srv = server()
  const s = scriptSaver({ save: srv.save, setTimer: c.setTimer, clearTimer: c.clearTimer })
  s.server('ep1', 'du serveur')
  assert.deepEqual(s.get('ep1'), { text: 'du serveur', state: 'saved', error: null })
  s.edit('ep1', 'tapé')
  s.server('ep1', 'relu') // relecture pendant la saisie : la saisie gagne
  assert.equal(s.get('ep1').text, 'tapé')
  await s.hold('ep1') // avant l'IA : l'envoi prévu est abandonné
  assert.equal(c.pending, 0)
  s.server('ep1', 'écrit par l’IA', { force: true })
  assert.deepEqual(s.get('ep1'), { text: 'écrit par l’IA', state: 'saved', error: null })
  c.tick()
  await flushAsync()
  assert.deepEqual(srv.sent, []) // rien n'a écrasé le script de l'IA
  assert.deepEqual(s.get('ep9'), { text: '', state: 'saved', error: null })
})

test('démontage : ce qui attend part tout de suite ; épisodes indépendants', async () => {
  const c = clock()
  const srv = server()
  const s = scriptSaver({ save: srv.save, setTimer: c.setTimer, clearTimer: c.clearTimer })
  s.edit('ep1', 'un')
  s.edit('ep2', 'deux')
  assert.equal(c.pending, 2)
  s.stop()
  await flushAsync()
  assert.deepEqual(srv.sent, [['ep1', 'un'], ['ep2', 'deux']])
  assert.equal(c.pending, 0)
})

test('démontage : un envoi qui avait échoué est retenté (le texte tapé n’est pas abandonné)', async () => {
  const c = clock()
  const srv = server({ fail: true })
  const s = scriptSaver({ save: srv.save, setTimer: c.setTimer, clearTimer: c.clearTimer })
  s.edit('ep1', 'perdu ?')
  c.tick()
  await flushAsync()
  assert.equal(s.get('ep1').state, 'error')
  assert.equal(c.pending, 0) // plus de minuterie : avant, stop() l'ignorait
  srv.fail = false
  s.stop()
  await flushAsync()
  assert.deepEqual(srv.sent, [['ep1', 'perdu ?'], ['ep1', 'perdu ?']])
  assert.deepEqual(s.get('ep1'), { text: 'perdu ?', state: 'saved', error: null })
})

test('flushAll : envoie tout ce qui n’est pas enregistré, attend, et rend les épisodes encore en échec', async () => {
  const c = clock()
  const srv = server({ fail: true })
  const s = scriptSaver({ save: srv.save, setTimer: c.setTimer, clearTimer: c.clearTimer })
  s.server('ep0', 'déjà là')
  s.edit('ep1', 'un')
  c.tick()
  await flushAsync()
  assert.equal(s.get('ep1').state, 'error')
  s.edit('ep2', 'deux') // modifié, minuterie en attente
  assert.deepEqual(await s.flushAll(), ['ep1', 'ep2']) // toujours en panne : rien n'est remplacé
  assert.equal(c.pending, 0)
  assert.equal(s.get('ep1').text, 'un')
  s.server('ep1', 'relu') // une relecture ne remplace pas une saisie en échec
  assert.equal(s.get('ep1').text, 'un')
  srv.fail = false
  srv.sent.length = 0
  assert.deepEqual(await s.flushAll(), [])
  assert.deepEqual(srv.sent, [['ep1', 'un'], ['ep2', 'deux']]) // ep0 (enregistré) n'est pas renvoyé
  assert.equal(s.get('ep2').state, 'saved')
  assert.deepEqual(await s.flushAll(), []) // rien à faire
})

test('flushAll attend un envoi déjà en route', async () => {
  const srv = server()
  srv.gate = true
  const s = scriptSaver({ save: srv.save, setTimer: () => 0, clearTimer: () => {} })
  s.edit('ep1', 'lent')
  const sending = s.flush('ep1')
  assert.equal(s.get('ep1').state, 'saving')
  let done = null
  s.flushAll().then((r) => { done = r })
  await flushAsync()
  assert.equal(done, null)
  srv.release()
  await sending
  await flushAsync()
  assert.deepEqual(done, [])
  assert.deepEqual(srv.sent, [['ep1', 'lent']])
})

test('leaveGate : quitte si tout est enregistré ; reste au premier échec ; le Retour suivant quitte ; un succès efface l’avertissement', async () => {
  let failed = ['ep1']
  const leave = leaveGate(async () => failed, { setTimer: () => 0, clearTimer: () => {} })
  assert.equal(await leave(), false) // premier échec : on reste
  assert.equal(await leave(), true) // averti : on quitte
  assert.equal(await leave(), false) // l'avertissement ne dure pas au-delà d'une sortie
  failed = []
  assert.equal(await leave(), true) // le réseau est revenu : enregistré, l'avertissement est effacé
  failed = ['ep2']
  assert.equal(await leave(), false) // une nouvelle panne plus tard avertit de nouveau
})

test('leaveGate : un double clic pendant l’attente est ignoré (pas de sortie sans avertissement)', async () => {
  let release = null
  const leave = leaveGate(() => new Promise((r) => { release = r }), { setTimer: () => 0, clearTimer: () => {} })
  const first = leave()
  assert.equal(await leave(), null) // ignoré
  release(['ep1'])
  assert.equal(await first, false) // l'avertissement est bien montré
})

test('leaveGate : un envoi bloqué compte comme un échec après le délai ; une erreur aussi', async () => {
  const c = clock()
  const leave = leaveGate(() => new Promise(() => {}), { setTimer: c.setTimer, clearTimer: c.clearTimer })
  const r = leave()
  await flushAsync()
  c.tick()
  assert.equal(await r, false)
  assert.equal(LEAVE_WAIT, 10_000)
  const boom = leaveGate(() => Promise.reject(new Error('x')), { setTimer: () => 0, clearTimer: () => {} })
  assert.equal(await boom(), false)
})

test('flushAll : ce qui est tapé pendant l’attente est aussi enregistré ; un échec survenu pendant l’attente est rendu', async () => {
  const calls = [] // [ep, text, resolve, reject]
  const save = (ep, text) => new Promise((resolve, reject) => calls.push({ ep, text, resolve, reject }))
  const s = scriptSaver({ save, setTimer: () => 0, clearTimer: () => {} })
  s.edit('ep1', 'un')
  s.edit('ep2', 'deux')
  let done = null
  s.flushAll().then((r) => { done = r })
  await flushAsync()
  assert.deepEqual(calls.map((c) => c.text), ['un', 'deux'])
  calls[0].resolve() // ep1 enregistré, ep2 encore en route
  await flushAsync()
  s.edit('ep1', 'un, retouché') // pendant l'attente : modifié après son propre envoi
  calls[1].resolve() // ep2 enregistré : le premier tour est fini
  await flushAsync()
  assert.equal(done, null) // flushAll ne s'arrête pas sur l'état d'ep1 d'avant la retouche
  assert.deepEqual(calls.map((c) => c.text), ['un', 'deux', 'un, retouché'])
  calls[2].reject(new Error('down')) // la retouche échoue
  await flushAsync()
  await flushAsync()
  assert.deepEqual(done, ['ep1']) // l'échec actuel est rendu : on reste
  assert.equal(s.get('ep1').text, 'un, retouché')
})

test('hold : ni flushAll ni stop ne renvoient un texte retenu pendant la réécriture IA ; release le libère', async () => {
  const c = clock()
  const srv = server()
  const s = scriptSaver({ save: srv.save, setTimer: c.setTimer, clearTimer: c.clearTimer })
  s.edit('ep1', 'ancien')
  await s.hold('ep1')
  assert.deepEqual(await s.flushAll(), [])
  s.stop()
  await flushAsync()
  assert.deepEqual(srv.sent, []) // rien n'écrase le script de l'IA
  s.release('ep1') // la réécriture a échoué
  assert.deepEqual(await s.flushAll(), [])
  assert.deepEqual(srv.sent, [['ep1', 'ancien']])
  await s.hold('ep1')
  s.server('ep1', 'IA', { force: true }) // réussite : plus retenu, enregistré
  assert.deepEqual(s.get('ep1'), { text: 'IA', state: 'saved', error: null })
  s.edit('ep1', 'IA + retouche')
  assert.deepEqual(await s.flushAll(), [])
  assert.deepEqual(srv.sent.at(-1), ['ep1', 'IA + retouche'])
})

test('lecture du serveur en retard : partie avant une frappe enregistrée, elle ne remplace pas le script (repère `mark`)', async () => {
  const c = clock()
  const srv = server()
  const s = scriptSaver({ save: srv.save, setTimer: c.setTimer, clearTimer: c.clearTimer })
  s.server('ep1', 'ancien')
  s.server('ep2', 'autre')
  const mark = s.mark() // une lecture part (elle rendra « ancien »)
  s.edit('ep1', 'nouveau')
  c.tick()
  await flushAsync()
  assert.deepEqual(s.get('ep1'), { text: 'nouveau', state: 'saved', error: null })
  assert.equal(s.changedSince('ep1', mark), true)
  assert.equal(s.changedSince('ep2', mark), false)
  assert.equal(s.changedSince('ep9', mark), false) // jamais vu
  // La réponse lente arrive : l'épisode modifié garde son texte, l'autre prend celui du serveur.
  assert.equal(s.server('ep1', 'ancien', { since: mark }), false)
  assert.equal(s.server('ep2', 'autre, relu', { since: mark }), true)
  assert.equal(s.get('ep1').text, 'nouveau')
  assert.equal(s.get('ep2').text, 'autre, relu')
  // La frappe suivante n'enregistre donc pas l'ancien texte.
  s.edit('ep1', 'nouveau !')
  c.tick()
  await flushAsync()
  assert.deepEqual(srv.sent, [['ep1', 'nouveau'], ['ep1', 'nouveau !']])
  // Une lecture partie après l'enregistrement est à jour : elle est prise.
  assert.equal(s.server('ep1', 'modifié ailleurs', { since: s.mark() }), true)
  assert.equal(s.get('ep1').text, 'modifié ailleurs')
})

test('lecture du serveur en retard : elle ne remplace ni un script écrit par l’IA entre-temps, ni un texte dont l’envoi a échoué', async () => {
  const c = clock()
  const srv = server({ fail: true })
  const s = scriptSaver({ save: srv.save, setTimer: c.setTimer, clearTimer: c.clearTimer })
  s.server('ep1', 'ancien')
  const mark = s.mark()
  s.server('ep1', 'écrit par l’IA', { force: true })
  assert.equal(s.server('ep1', 'ancien', { since: mark }), false)
  assert.equal(s.get('ep1').text, 'écrit par l’IA')
  // Sans repère (ancien appel) : le comportement d'avant, le texte du serveur est pris quand rien n'attend.
  assert.equal(s.server('ep1', 'relu'), true)
  const later = s.mark()
  s.edit('ep1', 'tapé hors ligne')
  c.tick()
  await flushAsync()
  assert.equal(s.get('ep1').state, 'error')
  assert.equal(s.server('ep1', 'relu', { since: later }), false)
  assert.equal(s.get('ep1').text, 'tapé hors ligne')
})
