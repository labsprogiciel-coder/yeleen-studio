/**
 * « Écrire la saison avec l’IA » (podcast, série courte, série faceless ou conte animé d'une production) : règles et textes du parcours, sans React ni DOM (testés
 * sous Node, test/seasonWriter.test.js). L'API (POST /productions/:id/season, apps/api/src/season.js) lit la production enregistrée et
 * propose un titre et un résumé par épisode ; gratuit, avec des quotas par jour communs à tous (comme « Améliorer »), aucun cauri
 * débité. Rien n'est enregistré dans la production : le site intègre la saison à son document (`applySeason`) et la sauvegarde
 * automatique l'écrit. L'écriture se fait côté serveur, page ouverte ou non, et le site la suit (lib/aiWrites.js) : `write_pending`
 * quand il cesse d'attendre une écriture qui continue.
 * Les textes qui nomment ce qu'on écrit (émission, série, vidéos, contes) dépendent du `kind` (podcast par défaut).
 * Textes : espace insécable (\u00a0) avant « : » et « ; ».
 */
import { normalizePodcast } from './podcastData.js'
import { normalizeDrama } from './dramaData.js'
import { normalizeFaceless } from './facelessData.js'
import { normalizeConte } from './conteData.js'

// Normalisation de la saison de chaque `kind` qui s'écrit (mêmes bornes que l'API : 24 épisodes pour un podcast, 30 pour une série,
// 20 vidéos pour une série faceless, 20 contes pour un recueil).
const SHAPES = { podcast: normalizePodcast, drama: normalizeDrama, faceless: normalizeFaceless, conte: normalizeConte }
// Ce qui nomme la production dans les messages : refus avant l'envoi, modération, production pas encore enregistrée.
const WORDS = {
  podcast: {
    short: (min) => `Décris ton émission en quelques phrases (${min} caractères au moins) avant de l’écrire.`,
    moderation: 'L’IA ne peut pas écrire cette saison. Reformule le nom, le concept ou le déroulé, puis réessaie.',
    not_saved: 'Ton émission n’est pas encore enregistrée. Vérifie ta connexion, puis réessaie.',
  },
  drama: {
    short: (min) => `Raconte ta série en quelques phrases dans le pitch (${min} caractères au moins) avant de l’écrire.`,
    moderation: 'L’IA ne peut pas écrire cette saison. Reformule le nom, le pitch, les personnages ou les décors, puis réessaie.',
    not_saved: 'Ta série n’est pas encore enregistrée. Vérifie ta connexion, puis réessaie.',
  },
  faceless: {
    short: (min) => `Décris ta série en quelques phrases dans le concept (${min} caractères au moins) avant d’écrire les vidéos.`,
    moderation: 'L’IA ne peut pas écrire ces vidéos. Reformule le nom, le concept, le déroulé ou la voix off, puis réessaie.',
    not_saved: 'Ta série n’est pas encore enregistrée. Vérifie ta connexion, puis réessaie.',
  },
  conte: {
    short: (min) => `Décris ta série en quelques phrases dans le concept (${min} caractères au moins) avant d’écrire les épisodes.`,
    moderation: 'L’IA ne peut pas écrire ces épisodes. Reformule le nom, le concept, le déroulé ou le narrateur, puis réessaie.',
    not_saved: 'Ta série n’est pas encore enregistrée. Vérifie ta connexion, puis réessaie.',
  },
}
const wordsOf = (kind) => (Object.hasOwn(WORDS, kind) ? WORDS[kind] : WORDS.podcast)

/** Concept minimal (caractères, sans les espaces au bord) : en dessous, l'API répond 400 concept_too_short. */
export const SEASON_MIN_CONCEPT = 20

export const WRITING_TEXT = 'Écriture de la saison… une trentaine de secondes.'
/** Annonce pendant l'écriture : celle de la saison, des vidéos d'une série faceless ou des épisodes d'une animation. */
export const writingText = (kind) => (kind === 'faceless' ? 'Écriture des vidéos… une trentaine de secondes.'
  : kind === 'conte' ? 'Écriture des épisodes… une trentaine de secondes.' : WRITING_TEXT)
export const REWRITE_CONFIRM_TEXT = 'Les titres et résumés actuels seront remplacés. Clique encore pour confirmer.'

const ERRORS = {
  daily_failures: 'Trop d’écritures ont échoué aujourd’hui. Reviens demain.',
  busy: 'Une autre écriture de saison est en cours. Réessaie dans un instant.',
  provider: 'L’écriture de la saison n’a pas abouti. Réessaie dans un instant.',
  // La page a cessé d'attendre (relectures sans réponse) : l'écriture continue côté serveur, le panneau la retrouve à sa réouverture.
  write_pending: 'L’écriture prend plus de temps que prévu. Elle continue\u00a0: tu la retrouveras en rouvrant ce projet.',
  unreachable: 'Impossible de joindre le studio. Vérifie ta connexion, puis réessaie.',
  unavailable: 'L’écriture avec l’IA demande d’être connecté.',
  account_blocked: 'Ton compte est suspendu. Contacte le support.',
}

// Code d'un échec : une chaîne, ou l'ApiError (code de son corps ; 401 : session absente ou expirée, réseau coupé : `unreachable`).
const codeOf = (err) => {
  if (typeof err === 'string') return err
  if (err?.status === 401) return 'unavailable'
  return err?.body?.error ?? (err?.status === 0 ? 'unreachable' : err?.message)
}

/**
 * Message d'un échec de l'écriture. `err` : le code, ou l'`ApiError` (son corps donne `min` pour concept_too_short, `max` pour
 * daily_limit). Code inconnu : le message de la panne du fournisseur. `kind` : 'podcast' (par défaut), 'drama', 'faceless' ou 'conte',
 * pour nommer l'émission, la série, les vidéos ou les contes.
 */
export function seasonErrorText(err, kind = 'podcast') {
  const code = codeOf(err)
  const d = typeof err === 'string' ? {} : err?.body ?? {}
  const w = wordsOf(kind)
  if (code === 'concept_too_short') return w.short(Number.isFinite(d.min) ? d.min : SEASON_MIN_CONCEPT)
  if (code === 'daily_limit') {
    return Number.isFinite(d.max)
      ? `Limite du jour atteinte\u00a0: ${d.max} écriture${d.max > 1 ? 's' : ''} de saison. Reviens demain.`
      : 'Limite du jour atteinte. Reviens demain.'
  }
  if (code === 'not_found' || code === 'not_saved') return w.not_saved // production pas encore créée, ou supprimée ailleurs
  if (code === 'moderation') return w.moderation
  return (Object.hasOwn(ERRORS, code) ? ERRORS[code] : null) ?? ERRORS.provider
}

/** Vérification avant tout envoi : null si la saison peut être demandée, sinon le code de l'échec (`concept_too_short`). */
export const seasonBlocker = (data) => (String(data?.concept ?? '').trim().length < SEASON_MIN_CONCEPT ? 'concept_too_short' : null)

/**
 * Données avec la saison reçue, normalisée comme par l'API (podcast : 24 épisodes au plus, titres 70, résumés 220 ; série : 30, 60, 200 ;
 * faceless et conte : 20, 70, 220) ; le reste tel quel. `kind` : 'podcast' (par défaut), 'drama', 'faceless' ou 'conte'.
 */
export const applySeason = (data, season, kind = 'podcast') => ({ ...data, season: (Object.hasOwn(SHAPES, kind) ? SHAPES[kind] : SHAPES.podcast)({ season }).season })

/**
 * Annonce du succès : « Saison écrite : 12 épisodes. Encore 4 écritures aujourd’hui. » (`remaining` : écritures restantes du jour) ;
 * faceless : « 20 vidéos écrites. … » ; animation : « 10 épisodes écrits. … ».
 */
export function writtenText(n, remaining, kind = 'podcast') {
  const s = n > 1 ? 's' : ''
  const done = kind === 'faceless' ? `${n} vidéo${s} écrite${s}.` : kind === 'conte' ? `${n} épisode${s} écrit${s}.` : `Saison écrite\u00a0: ${n} épisode${s}.`
  if (!Number.isFinite(remaining)) return done
  if (remaining <= 0) return `${done} Plus d’écriture possible aujourd’hui.`
  return `${done} Encore ${remaining} écriture${remaining > 1 ? 's' : ''} aujourd’hui.`
}

/**
 * Saison écrite pour un autre nombre d'épisodes que le format choisi : la note de l'étape Épisodes (Vidéos), sinon null. Faceless :
 * « La série écrite compte 12 vidéos ; réécris-la pour passer à 20. » Animation : « La série écrite compte 6 épisodes ; réécris-la… ».
 */
export function mismatchText(written, wanted, kind = 'podcast') {
  if (!(written > 0 && written !== wanted)) return null
  const [what, noun, it] = kind === 'faceless' ? ['La série écrite', 'vidéo', 'la'] : kind === 'conte' ? ['La série écrite', 'épisode', 'la'] : ['La saison écrite', 'épisode', 'la']
  return `${what} compte ${written} ${noun}${written > 1 ? 's' : ''}\u00a0; réécris-${it} pour passer à ${wanted}.`
}

/**
 * Libellés des deux déclencheurs de l'étape Émission (bouton en pointillé, action tangerine) : écrire, réécrire (une saison existe
 * déjà) ou confirmer la réécriture (premier clic fait). Faceless (`kind`) : « Écrire les 20 vidéos avec l’IA », « Réécrire les vidéos »… ;
 * animation : « Écrire les 10 épisodes avec l’IA », « Réécrire les épisodes »…
 */
export function seasonLabels({ episodes, written = 0, confirming = false, kind = 'podcast' }) {
  if (kind === 'conte') {
    if (written > 0 && confirming) return { button: 'Confirmer\u00a0: réécrire les épisodes', cta: 'Confirmer\u00a0: réécrire les épisodes' }
    if (written > 0) return { button: 'Réécrire les épisodes avec l’IA', cta: 'Réécrire les épisodes' }
    return { button: `Écrire les ${episodes} épisodes avec l’IA`, cta: `Écrire les ${episodes} épisodes` }
  }
  if (kind === 'faceless') {
    if (written > 0 && confirming) return { button: 'Confirmer\u00a0: réécrire les vidéos', cta: 'Confirmer\u00a0: réécrire les vidéos' }
    if (written > 0) return { button: 'Réécrire les vidéos avec l’IA', cta: 'Réécrire les vidéos' }
    return { button: `Écrire les ${episodes} vidéos avec l’IA`, cta: `Écrire les ${episodes} vidéos` }
  }
  if (written > 0 && confirming) return { button: 'Confirmer\u00a0: réécrire la saison', cta: 'Confirmer\u00a0: réécrire la saison' }
  if (written > 0) return { button: 'Réécrire la saison avec l’IA', cta: 'Réécrire la saison' }
  return { button: `Écrire les ${episodes} épisodes avec l’IA`, cta: 'Écrire la saison' }
}

/**
 * Délai (ms) avant qu'un second clic confirme la réécriture : en dessous, c'est le même geste (double clic), ignoré, pour que la
 * mise en garde soit lue avant que la saison actuelle ne soit remplacée.
 */
export const CONFIRM_DELAY = 500
/** Second clic accepté comme confirmation ? `armedAt` : heure (ms) du premier clic, `now` : heure de celui-ci. */
export const confirmable = (armedAt, now) => now - armedAt >= CONFIRM_DELAY

/**
 * Saisons reçues après le départ du panneau (retour aux outils pendant l'écriture) : la sauvegarde de ce panneau est arrêtée et une
 * autre a pu enregistrer depuis, la saison n'y est donc pas appliquée. Elle attend ici, par id de production, que le panneau du
 * projet (podcast, série, faceless ou conte) soit de nouveau ouvert sur cette production, qui l'intègre alors à son propre document. En mémoire seulement (la page).
 * Une saison attendue porte aussi l'id de son écriture (`write`, absent d'une API d'avant les écritures suivies) et son âge (`at` :
 * `startedAt`) : le panneau qui la prend ne l'intègre pas si elle l'a déjà été en suivant cette écriture (lib/aiWrites.js
 * `seasonArrival`, `appliedWrites`).
 * Ordre des demandes : `ticket()` numérote chaque écriture à son départ ; une saison porte son numéro (`token`) et n'est intégrée que si
 * aucune demande plus récente n'a déjà été intégrée à cette production (une réponse lente d'une demande ancienne n'écrase pas la
 * suivante). `claim(id, token, write)` : la saison reçue par le panneau qui l'a demandée peut-elle être intégrée ? (oui : notée comme la
 * dernière). `write` (facultatif) : l'id de son écriture ; la même écriture suivie par deux demandes (un panneau l'a lancée, un autre
 * l'a reprise) porte la même saison sous deux numéros : celle de la dernière intégrée n'est pas « plus ancienne » qu'elle-même.
 * `put(id, late)` garde la plus récente reçue ({ season, remaining, token, write, at }) et prévient ; `take(id)` la rend une fois si elle
 * peut encore être intégrée (null sinon) ; `listen(fn)` rend de quoi se désabonner. Sans `token`, la dernière reçue l'emporte.
 */
export function seasonInbox() {
  const waiting = new Map()
  const applied = new Map() // id de production -> { token, write } de la dernière saison intégrée
  const listeners = new Set()
  let issued = 0
  const stale = (id, token, write) => {
    const last = applied.get(id)
    return token != null && last != null && token <= last.token && !(write != null && write === last.write)
  }
  const claim = (id, token, write = null) => {
    if (id == null || stale(id, token, write)) return false
    if (token != null && !(applied.get(id)?.token >= token)) applied.set(id, { token, write })
    return true
  }
  return {
    ticket: () => ++issued,
    claim,
    put(id, late) {
      if (id == null || stale(id, late?.token, late?.write)) return
      const prev = waiting.get(id)
      if (prev?.token != null && late?.token != null && prev.token > late.token) return // une plus récente attend déjà
      waiting.set(id, late)
      for (const fn of [...listeners]) fn(id)
    },
    take(id) {
      if (id == null || !waiting.has(id)) return null
      const late = waiting.get(id)
      waiting.delete(id)
      return claim(id, late?.token, late?.write) ? late : null
    },
    listen(fn) {
      listeners.add(fn)
      return () => { listeners.delete(fn) }
    },
  }
}
/** Celle de la page (une seule pour tous les panneaux, podcast, série, faceless et conte : les identifiants de production sont uniques). */
export const lateSeasons = seasonInbox()
