-- Partage : le code de chaque compte (porté par ses liens partagés, `?ref=<code>`) et la première source connue de chaque compte
-- (paramètres utm_* et `ref` du premier lien suivi, gardés par le navigateur jusqu'à l'inscription). Tables à part plutôt que des
-- colonnes de `users` : ALTER TABLE … ADD COLUMN ne se rejoue pas, et chaque migration doit pouvoir l'être.
CREATE TABLE IF NOT EXISTS referral_codes (
  code       TEXT PRIMARY KEY,              -- minuscules et chiffres ; aussi le `ref` des créateurs partenaires
  user_id    TEXT NOT NULL UNIQUE,          -- users.id
  created_at INTEGER NOT NULL               -- millisecondes
);
-- Première source seulement (jamais réécrite). Enregistrée dans les 24 h qui suivent la création du compte : au-delà, un lien suivi
-- plus tard ne dit rien de l'inscription.
CREATE TABLE IF NOT EXISTS signup_sources (
  user_id     TEXT PRIMARY KEY,             -- users.id
  source      TEXT,                         -- utm_source
  medium      TEXT,                         -- utm_medium
  campaign    TEXT,                         -- utm_campaign
  content     TEXT,                         -- utm_content
  ref         TEXT,                         -- code du lien (referral_codes.code, ou code d'un créateur partenaire), jamais le sien
  landed_at   INTEGER,                      -- arrivée sur le site par ce lien (navigateur), millisecondes
  recorded_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS signup_sources_ref ON signup_sources (ref);
CREATE INDEX IF NOT EXISTS signup_sources_source ON signup_sources (source, campaign);
