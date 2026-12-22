import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ApiError } from '../src/lib/api.js'
import { appliedStore, seasonArrival } from '../src/lib/aiWrites.js'
import { normalizeDrama } from '../src/lib/dramaData.js'
import { normalizePodcast } from '../src/lib/podcastData.js'
import { normalizeFaceless } from '../src/lib/facelessData.js'
import { normalizeConte } from '../src/lib/conteData.js'
import { writeSeason } from '../src/lib/productions.js'
import {
  CONFIRM_DELAY, REWRITE_CONFIRM_TEXT, SEASON_MIN_CONCEPT, WRITING_TEXT, applySeason, confirmable, lateSeasons, mismatchText, seasonBlocker,
  seasonErrorText, seasonInbox, seasonLabels, writingText, writtenText,
} from '../src/lib/seasonWriter.js'

test('messages d’échec : chaque code de la route, avec les bornes du corps, en français', () => {
  assert.equal(seasonErrorText(new ApiError(400, { error: 'concept_too_short', min: 20 })),
    'Décris ton émission en quelques phrases (20 caractères au moins) avant de l’écrire.')
  assert.equal(seasonErrorText('concept_too_short'), seasonErrorText(new ApiError(400, { error: 'concept_too_short', min: 20 })))
  assert.equal(seasonErrorText(new ApiError(429, { ok: false, error: 'daily_limit', max: 5 })), 'Limite du jour atteinte\u00a0: 5 écritures de saison. Reviens demain.')
  assert.equal(seasonErrorText(new ApiError(429, { error: 'daily_limit', max: 1 })), 'Limite du jour atteinte\u00a0: 1 écriture de saison. Reviens demain.')
  assert.equal(seasonErrorText('daily_limit'), 'Limite du jour atteinte. Reviens demain.')
  assert.match(seasonErrorText(new ApiError(429, { error: 'daily_failures', max: 5 })), /échoué aujourd’hui/)
  assert.match(seasonErrorText(new ApiError(429, { error: 'busy' })), /en cours/)
  assert.match(seasonErrorText(new ApiError(422, { error: 'moderation' })), /ne peut pas écrire/)
  assert.match(seasonErrorText(new ApiError(502, { error: 'provider' })), /n’a pas abouti/)
  assert.match(seasonErrorText(new ApiError(0, { error: 'unreachable' })), /Vérifie ta connexion/)
  assert.equal(seasonErrorText(new ApiError(0, { error: 'unavailable' })), 'L’écriture avec l’IA demande d’être connecté.')
  assert.equal(seasonErrorText(new ApiError(401, { error: 'unauthorized' })), 'L’écriture avec l’IA demande d’être connecté.')
  assert.equal(seasonErrorText(new ApiError(404, { error: 'not_found' })), seasonErrorText('not_saved'))
  // Inconnu, ou une erreur sans corps : la panne du fournisseur.
  assert.equal(seasonErrorText(new ApiError(500, {})), seasonErrorText('provider'))
  assert.equal(seasonErrorText(new Error('boom')), seasonErrorText('provider'))
  // Typographie : apostrophe typographique, espace insécable avant « : » et « ; » (jamais une espace ordinaire).
  const texts = [
    'daily_limit', 'daily_failures', 'busy', 'moderation', 'provider', 'unreachable', 'unavailable', 'not_saved', 'account_blocked', 'concept_too_short', 'write_pending',
  ].map(seasonErrorText).concat(seasonErrorText(new ApiError(429, { error: 'daily_limit', max: 5 })), WRITING_TEXT, REWRITE_CONFIRM_TEXT,
    writtenText(12, 3), mismatchText(12, 6), ...Object.values(seasonLabels({ episodes: 12, written: 12, confirming: true })))
  for (const t of texts) { assert.doesNotMatch(t, /'/, t); assert.doesNotMatch(t, / [:;?!]/, t) }
})

test('avant l’envoi : concept de moins de 20 caractères (sans les espaces au bord) refusé', () => {
  assert.equal(SEASON_MIN_CONCEPT, 20)
  assert.equal(seasonBlocker({ concept: '   court   ' }), 'concept_too_short')
  assert.equal(seasonBlocker({ concept: ` ${'x'.repeat(19)} ` }), 'concept_too_short')
  assert.equal(seasonBlocker({ concept: 'x'.repeat(20) }), null)
  assert.equal(seasonBlocker({}), 'concept_too_short')
  assert.equal(seasonBlocker(null), 'concept_too_short')
})

test('applySeason : la saison reçue est normalisée, le reste des données ne bouge pas', () => {
  const data = normalizePodcast({ concept: 'Deux amis, un thé, et les questions d’argent.', format: { episodes: 6 } })
  const out = applySeason(data, [
    { id: 'ep1', title: 'Le prix\ndu riz', summary: 'Ils comparent les marchés.', extra: 1 },
    'x',
    { id: 'ep2', title: 'é'.repeat(90), summary: 's'.repeat(300) },
  ])
  assert.deepEqual(out.season[0], { id: 'ep1', title: 'Le prixdu riz', summary: 'Ils comparent les marchés.' })
  assert.deepEqual([out.season.length, [...out.season[1].title].length, out.season[1].summary.length], [2, 70, 220])
  assert.deepEqual({ ...out, season: [] }, data)
  assert.deepEqual(applySeason(data, null).season, [])
  assert.deepEqual(applySeason(data, Array.from({ length: 30 }, () => ({ title: 'T' }))).season.map((e) => e.id).slice(-1), ['ep24'])
})

test('annonces : succès avec les écritures restantes, note de format, libellés écrire / réécrire / confirmer', () => {
  assert.equal(writtenText(12, 4), 'Saison écrite\u00a0: 12 épisodes. Encore 4 écritures aujourd’hui.')
  assert.equal(writtenText(6, 1), 'Saison écrite\u00a0: 6 épisodes. Encore 1 écriture aujourd’hui.')
  assert.equal(writtenText(6, 0), 'Saison écrite\u00a0: 6 épisodes. Plus d’écriture possible aujourd’hui.')
  assert.equal(writtenText(8), 'Saison écrite\u00a0: 8 épisodes.')
  assert.equal(mismatchText(12, 6), 'La saison écrite compte 12 épisodes\u00a0; réécris-la pour passer à 6.')
  assert.equal(mismatchText(12, 12), null)
  assert.equal(mismatchText(0, 12), null)
  assert.deepEqual(seasonLabels({ episodes: 12 }), { button: 'Écrire les 12 épisodes avec l’IA', cta: 'Écrire la saison' })
  assert.deepEqual(seasonLabels({ episodes: 12, written: 12 }), { button: 'Réécrire la saison avec l’IA', cta: 'Réécrire la saison' })
  assert.deepEqual(seasonLabels({ episodes: 12, written: 12, confirming: true }), { button: 'Confirmer\u00a0: réécrire la saison', cta: 'Confirmer\u00a0: réécrire la saison' })
  assert.deepEqual(seasonLabels({ episodes: 8, confirming: true }), seasonLabels({ episodes: 8 })) // rien à confirmer sans saison
  assert.equal(REWRITE_CONFIRM_TEXT, 'Les titres et résumés actuels seront remplacés. Clique encore pour confirmer.')
  assert.equal(WRITING_TEXT, 'Écriture de la saison… une trentaine de secondes.')
})

test('sans API (moteur simulé) : pas de fausse saison, refus `unavailable`', async () => {
  await assert.rejects(writeSeason('prod-1'), (e) => e instanceof ApiError && e.body.error === 'unavailable')
  assert.equal(seasonErrorText(await writeSeason('prod-1').catch((e) => e)), 'L’écriture avec l’IA demande d’être connecté.')
})

test('réécriture : le second clic d’un double clic ne confirme pas, un clic plus tard si', () => {
  assert.equal(CONFIRM_DELAY, 500)
  const t0 = 1_000_000
  assert.equal(confirmable(t0, t0 + 5), false) // double clic : quelques millisecondes
  assert.equal(confirmable(t0, t0 + CONFIRM_DELAY - 1), false)
  assert.equal(confirmable(t0, t0 + CONFIRM_DELAY), true)
  assert.equal(confirmable(t0, t0 + 4000), true)
})

test('saison arrivée après le départ du panneau : gardée par production, rendue une seule fois, annoncée', () => {
  const inbox = seasonInbox()
  const heard = []
  const stop = inbox.listen((id) => heard.push(id))
  const season = [{ id: 'ep1', title: 'Le prix du riz', summary: 'Awa et Koffi parlent du marché.' }]
  assert.equal(inbox.take('p1'), null)
  inbox.put('p1', { season, remaining: 3 })
  assert.deepEqual(heard, ['p1'])
  assert.equal(inbox.take('p2'), null) // une autre production ne la prend pas
  assert.deepEqual(inbox.take('p1'), { season, remaining: 3 })
  assert.equal(inbox.take('p1'), null) // une seule fois : pas de seconde application
  inbox.put('p1', { season: [], remaining: 2 })
  inbox.put('p1', { season, remaining: 1 }) // la dernière reçue l'emporte
  assert.deepEqual(inbox.take('p1'), { season, remaining: 1 })
  inbox.put(null, { season, remaining: 0 }) // sans production : rien
  assert.equal(heard.length, 3)
  stop()
  inbox.put('p1', { season, remaining: 0 })
  assert.equal(heard.length, 3) // désabonné
  assert.equal(typeof lateSeasons.take, 'function') // celle de la page
})

test('saison en retard d’une demande plus ancienne : n’écrase pas une saison plus récente déjà intégrée', () => {
  const inbox = seasonInbox()
  const older = [{ id: 'ep1', title: 'Ancienne', summary: 'X' }]
  const newer = [{ id: 'ep1', title: 'Récente', summary: 'Y' }]
  // X demandée, panneau quitté ; panneau rouvert, Y demandée et intégrée directement ; X arrive ensuite : ignorée.
  const x = inbox.ticket()
  const y = inbox.ticket()
  assert.ok(y > x)
  assert.equal(inbox.claim('p1', y), true)
  inbox.put('p1', { season: older, remaining: 3, token: x })
  assert.equal(inbox.take('p1'), null)
  // Même ordre, mais X déjà en attente quand Y est intégrée : rendue nulle à la prise.
  const x2 = inbox.ticket()
  const y2 = inbox.ticket()
  inbox.put('p1', { season: older, remaining: 2, token: x2 })
  assert.equal(inbox.claim('p1', y2), true)
  assert.equal(inbox.take('p1'), null)
  assert.equal(inbox.claim('p1', x2), false) // chemin direct : une plus ancienne n'est pas intégrée non plus
  // Toutes deux en retard (Y arrivée d'abord) : la plus récente reste en attente.
  const x3 = inbox.ticket()
  const y3 = inbox.ticket()
  inbox.put('p1', { season: newer, remaining: 1, token: y3 })
  inbox.put('p1', { season: older, remaining: 0, token: x3 })
  assert.deepEqual(inbox.take('p1'), { season: newer, remaining: 1, token: y3 })
  // Sans demande plus récente, la livraison en retard marche toujours (X arrivée avant Y : intégrée, puis Y l'emporte).
  const x4 = inbox.ticket()
  const y4 = inbox.ticket()
  inbox.put('p2', { season: older, remaining: 4, token: x4 })
  assert.deepEqual(inbox.take('p2'), { season: older, remaining: 4, token: x4 })
  assert.equal(inbox.claim('p2', y4), true)
  // Une autre production n'est pas concernée.
  inbox.put('p3', { season: older, remaining: 4, token: x })
  assert.deepEqual(inbox.take('p3')?.season, older)
})

test('série courte : messages qui nomment la série, le reste commun au podcast ; typographie', () => {
  assert.equal(seasonErrorText(new ApiError(400, { error: 'concept_too_short', min: 20 }), 'drama'),
    'Raconte ta série en quelques phrases dans le pitch (20 caractères au moins) avant de l’écrire.')
  assert.match(seasonErrorText(new ApiError(422, { error: 'moderation' }), 'drama'), /le nom, le pitch, les personnages ou les décors/)
  assert.match(seasonErrorText(new ApiError(404, { error: 'not_found' }), 'drama'), /^Ta série n’est pas encore enregistrée\./)
  for (const code of ['daily_limit', 'daily_failures', 'busy', 'provider', 'unreachable', 'unavailable', 'account_blocked']) {
    assert.equal(seasonErrorText(code, 'drama'), seasonErrorText(code), code)
  }
  assert.equal(seasonErrorText('moderation', 'inconnu'), seasonErrorText('moderation')) // kind inconnu : les mots du podcast
  assert.notEqual(seasonErrorText('moderation', 'drama'), seasonErrorText('moderation'))
  for (const t of ['concept_too_short', 'moderation', 'not_saved'].map((c) => seasonErrorText(c, 'drama'))) { assert.doesNotMatch(t, /'/, t); assert.doesNotMatch(t, / [:;?!]/, t) }
})

test('série courte : applySeason garde 30 épisodes (titre 60, résumé 200), le reste de la série ne bouge pas', () => {
  const data = normalizeDrama({ concept: 'Le jour de son mariage, Awa découvre un secret.', cast: [{ name: 'Awa', role: 'la mariée' }], format: { episodes: 30 } })
  const out = applySeason(data, Array.from({ length: 40 }, (_, i) => ({ title: `${'T'.repeat(80)}${i}`, summary: 'é'.repeat(300) })), 'drama')
  assert.equal(out.season.length, 30)
  assert.deepEqual([out.season[29].id, [...out.season[0].title].length, [...out.season[0].summary].length], ['ep30', 60, 200])
  assert.deepEqual({ ...out, season: [] }, data)
  assert.equal(applySeason(data, Array.from({ length: 40 }, () => ({ title: 'T' }))).season.length, 24) // sans kind : bornes du podcast
})

test('faceless : messages qui nomment les vidéos, libellés « Écrire les 20 vidéos », annonces ; podcast et série inchangés', () => {
  assert.equal(seasonErrorText(new ApiError(400, { error: 'concept_too_short', min: 20 }), 'faceless'),
    'Décris ta série en quelques phrases dans le concept (20 caractères au moins) avant d’écrire les vidéos.')
  assert.equal(seasonErrorText('moderation', 'faceless'), 'L’IA ne peut pas écrire ces vidéos. Reformule le nom, le concept, le déroulé ou la voix off, puis réessaie.')
  assert.equal(seasonErrorText('not_saved', 'faceless'), 'Ta série n’est pas encore enregistrée. Vérifie ta connexion, puis réessaie.')
  for (const code of ['daily_limit', 'daily_failures', 'busy', 'provider', 'unreachable', 'unavailable', 'account_blocked']) {
    assert.equal(seasonErrorText(code, 'faceless'), seasonErrorText(code), code)
  }
  assert.deepEqual(seasonLabels({ episodes: 20, kind: 'faceless' }), { button: 'Écrire les 20 vidéos avec l’IA', cta: 'Écrire les 20 vidéos' })
  assert.deepEqual(seasonLabels({ episodes: 20, written: 20, kind: 'faceless' }), { button: 'Réécrire les vidéos avec l’IA', cta: 'Réécrire les vidéos' })
  assert.deepEqual(seasonLabels({ episodes: 20, written: 20, confirming: true, kind: 'faceless' }), { button: 'Confirmer\u00a0: réécrire les vidéos', cta: 'Confirmer\u00a0: réécrire les vidéos' })
  assert.deepEqual(seasonLabels({ episodes: 12, kind: 'drama' }), seasonLabels({ episodes: 12 }))
  assert.equal(writtenText(20, 4, 'faceless'), '20 vidéos écrites. Encore 4 écritures aujourd’hui.')
  assert.equal(writtenText(1, 0, 'faceless'), '1 vidéo écrite. Plus d’écriture possible aujourd’hui.')
  assert.equal(writtenText(12, 4, 'drama'), writtenText(12, 4))
  assert.equal(mismatchText(12, 20, 'faceless'), 'La série écrite compte 12 vidéos\u00a0; réécris-la pour passer à 20.')
  assert.equal(mismatchText(20, 20, 'faceless'), null)
  assert.equal(mismatchText(12, 6, 'drama'), mismatchText(12, 6))
  assert.equal(writingText('faceless'), 'Écriture des vidéos… une trentaine de secondes.')
  assert.equal(writingText('podcast'), WRITING_TEXT)
  assert.equal(writingText('drama'), WRITING_TEXT)
  for (const t of ['concept_too_short', 'moderation', 'not_saved'].map((c) => seasonErrorText(c, 'faceless'))) { assert.doesNotMatch(t, /'/, t); assert.doesNotMatch(t, / [:;?!]/, t) }
})

test('faceless : applySeason garde 20 vidéos (titre 70, résumé 220), le reste de la série ne bouge pas', () => {
  const data = normalizeFaceless({ concept: 'L’histoire des grands empires d’Afrique.', narrator: { name: 'Ibrahim' }, style: 'gravure' })
  const out = applySeason(data, Array.from({ length: 30 }, (_, i) => ({ title: `${'T'.repeat(80)}${i}`, summary: 'é'.repeat(300) })), 'faceless')
  assert.equal(out.season.length, 20)
  assert.deepEqual([out.season[19].id, [...out.season[0].title].length, [...out.season[0].summary].length], ['ep20', 70, 220])
  assert.deepEqual({ ...out, season: [] }, data)
})

test('animation (id conte) : messages qui nomment la série et les épisodes, libellés « Écrire les 10 épisodes », annonces accordées', () => {
  assert.equal(seasonErrorText(new ApiError(400, { error: 'concept_too_short', min: 20 }), 'conte'),
    'Décris ta série en quelques phrases dans le concept (20 caractères au moins) avant d’écrire les épisodes.')
  assert.equal(seasonErrorText('moderation', 'conte'), 'L’IA ne peut pas écrire ces épisodes. Reformule le nom, le concept, le déroulé ou le narrateur, puis réessaie.')
  assert.equal(seasonErrorText('not_saved', 'conte'), 'Ta série n’est pas encore enregistrée. Vérifie ta connexion, puis réessaie.')
  assert.equal(seasonErrorText('not_found', 'conte'), seasonErrorText('not_saved', 'conte'))
  for (const code of ['daily_limit', 'daily_failures', 'busy', 'provider', 'unreachable', 'unavailable', 'account_blocked']) {
    assert.equal(seasonErrorText(code, 'conte'), seasonErrorText(code), code)
  }
  assert.deepEqual(seasonLabels({ episodes: 10, kind: 'conte' }), { button: 'Écrire les 10 épisodes avec l’IA', cta: 'Écrire les 10 épisodes' })
  assert.deepEqual(seasonLabels({ episodes: 10, written: 10, kind: 'conte' }), { button: 'Réécrire les épisodes avec l’IA', cta: 'Réécrire les épisodes' })
  assert.deepEqual(seasonLabels({ episodes: 10, written: 10, confirming: true, kind: 'conte' }), { button: 'Confirmer\u00a0: réécrire les épisodes', cta: 'Confirmer\u00a0: réécrire les épisodes' })
  assert.equal(writtenText(10, 4, 'conte'), '10 épisodes écrits. Encore 4 écritures aujourd’hui.')
  assert.equal(writtenText(1, 0, 'conte'), '1 épisode écrit. Plus d’écriture possible aujourd’hui.')
  assert.equal(writtenText(3, undefined, 'conte'), '3 épisodes écrits.')
  assert.equal(mismatchText(6, 10, 'conte'), 'La série écrite compte 6 épisodes\u00a0; réécris-la pour passer à 10.')
  assert.equal(mismatchText(1, 10, 'conte'), 'La série écrite compte 1 épisode\u00a0; réécris-la pour passer à 10.')
  assert.equal(mismatchText(10, 10, 'conte'), null)
  assert.equal(writingText('conte'), 'Écriture des épisodes… une trentaine de secondes.')
  for (const t of ['concept_too_short', 'moderation', 'not_saved'].map((c) => seasonErrorText(c, 'conte'))) { assert.doesNotMatch(t, /'/, t); assert.doesNotMatch(t, / [:;?!]/, t) }
})

test('animation (id conte) : applySeason garde 20 épisodes (titre 70, résumé 220), le reste de la série ne bouge pas', () => {
  const data = normalizeConte({ concept: 'Les contes de la savane racontés aux enfants.', narrator: { name: 'Moussa' }, style: 'ombres' })
  const out = applySeason(data, Array.from({ length: 30 }, (_, i) => ({ title: `${'T'.repeat(80)}${i}`, summary: 'é'.repeat(300) })), 'conte')
  assert.equal(out.season.length, 20)
  assert.deepEqual([out.season[19].id, [...out.season[0].title].length, [...out.season[0].summary].length], ['ep20', 70, 220])
  assert.deepEqual({ ...out, season: [] }, data)
})

test('écriture suivie : texte de l’attente dépassée (`write_pending`), le même pour chaque format ; les échecs gardent leurs textes', () => {
  const pending = new ApiError(0, { error: 'write_pending' })
  const text = 'L’écriture prend plus de temps que prévu. Elle continue\u00a0: tu la retrouveras en rouvrant ce projet.'
  assert.equal(seasonErrorText(pending), text)
  assert.equal(seasonErrorText('write_pending'), text)
  for (const kind of ['drama', 'faceless', 'conte']) assert.equal(seasonErrorText(pending, kind), text)
  // Pas « Impossible de joindre le studio » : le statut 0 de cette erreur n'est pas une coupure, l'écriture continue.
  assert.notEqual(text, seasonErrorText(new ApiError(0, { error: 'unreachable' })))
  assert.doesNotMatch(text, /'/)
  assert.doesNotMatch(text, / [:;?!]/)
  // L'échec d'une écriture suivie arrive comme celui de l'ancienne route (statut et corps du serveur) : mêmes textes.
  assert.equal(seasonErrorText(new ApiError(422, { error: 'moderation', status: 422 }), 'drama'), seasonErrorText('moderation', 'drama'))
  assert.equal(seasonErrorText(new ApiError(502, { error: 'provider', status: 502 })), seasonErrorText('provider'))
})

test('saison en retard : elle garde l’id de son écriture, et le panneau qui a déjà intégré cette écriture ne l’intègre pas une seconde fois', () => {
  const s1 = [{ id: 'ep1', title: 'A', summary: '' }]
  // Ce que fait le panneau d'une saison prise dans la boîte (components/project/useSeasonWriter.js) : intégrée, sauf si son écriture
  // l'a déjà été (`applied` : les écritures intégrées, lib/aiWrites.js `appliedWrites`).
  const panel = (box, applied) => {
    const doc = []
    return {
      doc,
      take(id) {
        const late = box.take(id)
        if (!late) return null
        const what = seasonArrival({ write: late.write, integrated: (w) => applied.has(w) })
        if (what === 'apply') { if (late.write != null) applied.add(late.write); doc.push(late.season) }
        return what
      },
    }
  }
  // Le premier panneau lance l'écriture w1 puis est fermé ; le second la reprend (même écriture, demande suivante) et l'intègre.
  const box = seasonInbox()
  const applied = appliedStore({ storage: () => null })
  const first = box.ticket()
  const second = box.ticket()
  assert.equal(box.claim('prod-w', second, 'w1'), true)
  applied.add('w1')
  // La dernière relecture du premier panneau, déjà partie à sa fermeture, rend la même saison : elle arrive dans la boîte avec l'id de
  // son écriture (c'est lui qui la fait reconnaître, son numéro de demande étant plus ancien)…
  const heard = []
  box.listen((id) => heard.push(id))
  box.put('prod-w', { season: s1, remaining: 2, token: first, write: 'w1', at: 500 })
  assert.deepEqual(heard, ['prod-w'])
  // … et le panneau ouvert ne l'intègre pas une seconde fois (ce qui a été modifié depuis serait écrasé).
  const open = panel(box, applied)
  assert.deepEqual([open.take('prod-w'), open.doc, open.take('prod-w')], ['already', [], null])
  // Dans l'autre ordre (la saison en retard arrive avant la fin du suivi du second panneau) : intégrée par la boîte, une seule fois.
  const box2 = seasonInbox()
  const applied2 = appliedStore({ storage: () => null })
  const [t1, t2] = [box2.ticket(), box2.ticket()]
  box2.put('prod-w', { season: s1, remaining: 2, token: t1, write: 'w1', at: 500 })
  const open2 = panel(box2, applied2)
  assert.deepEqual([open2.take('prod-w'), open2.doc], ['apply', [s1]])
  // Le suivi du second panneau rend ensuite la même écriture : elle y est déjà, quel que soit le rang de sa demande.
  assert.equal(seasonArrival({ write: 'w1', integrated: (w) => applied2.has(w), claim: () => box2.claim('prod-w', t2, 'w1') }), 'already')
  // Une saison en retard d'une AUTRE écriture, plus ancienne que la dernière intégrée, reste ignorée ; sans id (API d'avant les
  // écritures suivies), seul l'ordre des demandes décide, comme avant.
  box.put('prod-w', { season: s1, remaining: 1, token: first, write: 'w0' })
  assert.equal(box.take('prod-w'), null)
  box.put('prod-w', { season: s1, remaining: 1, token: first })
  assert.equal(box.take('prod-w'), null)
  const newer = box.ticket()
  box.put('prod-w', { season: s1, remaining: 1, token: newer })
  assert.deepEqual([open.take('prod-w'), open.doc], ['apply', [s1]])
})

test('ordre des demandes : la même écriture suivie par deux demandes n’est pas « plus ancienne » qu’elle-même, son rang ne recule pas', () => {
  const box = seasonInbox()
  const [clicked, resumed, next] = [box.ticket(), box.ticket(), box.ticket()]
  // Un panneau a lancé l'écriture w1 (demande 1), un autre l'a reprise (demande 2) et la reçoit le premier.
  assert.equal(box.claim('p', resumed, 'w1'), true)
  // Le premier la reçoit ensuite : c'est la même saison, elle n'est pas dépassée…
  assert.equal(box.claim('p', clicked, 'w1'), true)
  // … mais une autre écriture, plus ancienne, l'est toujours (le rang retenu est resté celui de la demande 2),
  assert.equal(box.claim('p', clicked, 'w0'), false)
  assert.equal(box.claim('p', clicked), false)
  // et une demande plus récente passe, puis dépasse w1 à son tour.
  assert.equal(box.claim('p', next, 'w2'), true)
  assert.equal(box.claim('p', resumed, 'w1'), false)
  // Sans rang (saison plus ancienne posée pendant qu'une écriture est suivie) : intégrée sans rien retenir, la suivante passe.
  const other = seasonInbox()
  const mine = other.ticket()
  assert.equal(other.claim('p', null, 'w0'), true)
  assert.equal(other.claim('p', mine, 'w1'), true)
  assert.equal(other.claim(null, mine, 'w1'), false)
})
