-- Productions : les créations en plusieurs étapes d'un compte (un podcast pour commencer ; plus tard une série, une pub, un clip…),
-- gardées côté serveur pour suivre l'utilisateur d'un appareil à l'autre. Sans rapport avec les « projets » du site (dossiers locaux de
-- Créations). `data` : l'état du panneau en JSON, normalisé par productions.js (forme propre à chaque `kind`, 16 Ko au plus).
-- `rev` : numéro de version, +1 à chaque écriture ; une écriture qui ne cite pas la version stockée est refusée (409), jamais écrasée.
CREATE TABLE IF NOT EXISTS productions (
  id         TEXT PRIMARY KEY,              -- aléatoire, non devinable (« prod-<uuid> »)
  user_id    TEXT NOT NULL,                 -- users.id
  kind       TEXT NOT NULL,                 -- 'podcast' (liste dans productions.js)
  title      TEXT NOT NULL DEFAULT '',      -- nom de l'émission
  data       TEXT NOT NULL DEFAULT '{}',
  rev        INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,              -- millisecondes
  updated_at INTEGER NOT NULL               -- millisecondes
);
CREATE INDEX IF NOT EXISTS productions_user ON productions (user_id, kind, updated_at DESC);
