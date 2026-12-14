-- Mesure publicitaire (API Conversions de Meta, voir src/meta.js) : événements qui ne doivent partir qu'une fois par compte
-- (aujourd'hui l'inscription, `CompleteRegistration`). Écrite seulement avec l'accord donné dans le navigateur. Table à part plutôt
-- qu'une colonne de `users` : ALTER TABLE … ADD COLUMN ne se rejoue pas, et chaque migration doit pouvoir l'être.
CREATE TABLE IF NOT EXISTS meta_events (
  user_id    TEXT NOT NULL,                 -- users.id
  event      TEXT NOT NULL,                 -- nom de l'événement Meta (CompleteRegistration)
  event_id   TEXT NOT NULL,                 -- identifiant partagé avec le pixel du site (dédoublonnage chez Meta)
  created_at INTEGER NOT NULL,              -- millisecondes
  PRIMARY KEY (user_id, event)
);
