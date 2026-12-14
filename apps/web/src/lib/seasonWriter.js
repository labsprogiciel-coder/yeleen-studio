/**
 * « Écrire la saison avec l’IA » (podcast ou série courte d'une production) : règles et textes du parcours, sans React ni DOM (testés
 * sous Node, test/seasonWriter.test.js). L'API (POST /productions/:id/season, apps/api/src/season.js) lit la production enregistrée et
 * propose un titre et un résumé par épisode ; gratuit, avec des quotas par jour communs aux deux (comme « Améliorer »), aucun cauri
 * débité. Rien n'est enregistré par la route : le site intègre la saison à son document (`applySeason`) et la sauvegarde automatique
 * l'écrit. Les textes qui nomment ce qu'on écrit (émission, série) dépendent du `kind` (podcast par défaut).
 * Textes : espace insécable (\u00a0) avant « : » et « ; ».
 */
import { normalizePodcast } from './podcastData.js'
import { normalizeDrama } from './dramaData.js'

// Normalisation de la saison de chaque `kind` qui s'écrit (mêmes bornes que l'API : 24 épisodes pour un podcast, 30 pour une série).
const SHAPES = { podcast: normalizePodcast, drama: normalizeDrama }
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
}
const wordsOf = (kind) => (Object.hasOwn(WORDS, kind) ? WORDS[kind] : WORDS.podcast)

/** Concept minimal (caractères, sans les espaces au bord) : en dessous, l'API répond 400 concept_too_short. */
export const SEASON_MIN_CONCEPT = 20

export const WRITING_TEXT = 'Écriture de la saison… une trentaine de secondes.'
export const REWRITE_CONFIRM_TEXT = 'Les titres et résumés actuels seront remplacés. Clique encore pour confirmer.'

const ERRORS = {
  daily_failures: 'Trop d’écritures ont échoué aujourd’hui. Reviens demain.',
  busy: 'Une autre écriture de saison est en cours. Réessaie dans un instant.',
  provider: 'L’écriture de la saison n’a pas abouti. Réessaie dans un instant.',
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
 * daily_limit). Code inconnu : le message de la panne du fournisseur. `kind` : 'podcast' (par défaut) ou 'drama', pour nommer
 * l'émission ou la série.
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
 * Données avec la saison reçue, normalisée comme par l'API (podcast : 24 épisodes au plus, titres 70, résumés 220 ; série : 30, 60, 200) ;
 * le reste tel quel. `kind` : 'podcast' (par défaut) ou 'drama'.
 */
export const applySeason = (data, season, kind = 'podcast') => ({ ...data, season: (Object.hasOwn(SHAPES, kind) ? SHAPES[kind] : SHAPES.podcast)({ season }).season })

/** Annonce du succès : « Saison écrite : 12 épisodes. Encore 4 écritures aujourd’hui. » (`remaining` : écritures restantes du jour). */
export function writtenText(n, remaining) {
  const done = `Saison écrite\u00a0: ${n} épisode${n > 1 ? 's' : ''}.`
  if (!Number.isFinite(remaining)) return done
  if (remaining <= 0) return `${done} Plus d’écriture possible aujourd’hui.`
  return `${done} Encore ${remaining} écriture${remaining > 1 ? 's' : ''} aujourd’hui.`
}

/** Saison écrite pour un autre nombre d'épisodes que le format choisi : la note de l'étape Épisodes, sinon null. */
export const mismatchText = (written, wanted) => (written > 0 && written !== wanted
  ? `La saison écrite compte ${written} épisode${written > 1 ? 's' : ''}\u00a0; réécris-la pour passer à ${wanted}.`
  : null)

/**
 * Libellés des deux déclencheurs de l'étape Émission (bouton en pointillé, action tangerine) : écrire, réécrire (une saison existe
 * déjà) ou confirmer la réécriture (premier clic fait).
 */
export function seasonLabels({ episodes, written = 0, confirming = false }) {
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
 * projet (podcast ou série) soit de nouveau ouvert sur cette production, qui l'intègre alors à son propre document. En mémoire seulement (la page).
 * `put(id, late)` garde la dernière reçue ({ season, remaining }) et prévient ; `take(id)` la rend une fois (null sinon) ;
 * `listen(fn)` rend de quoi se désabonner.
 */
export function seasonInbox() {
  const waiting = new Map()
  const listeners = new Set()
  return {
    put(id, late) {
      if (id == null) return
      waiting.set(id, late)
      for (const fn of [...listeners]) fn(id)
    },
    take(id) {
      if (id == null || !waiting.has(id)) return null
      const late = waiting.get(id)
      waiting.delete(id)
      return late
    },
    listen(fn) {
      listeners.add(fn)
      return () => { listeners.delete(fn) }
    },
  }
}
/** Celle de la page (une seule pour tous les panneaux, podcast et série : les identifiants de production sont uniques). */
export const lateSeasons = seasonInbox()
