-- Épisodes d'une production (podcast, série courte) : le script de chaque épisode et sa génération (« Générer l'épisode N »), voir
-- src/episodes.js. Gardés ici plutôt que dans `productions.data` (32 Ko au plus, réécrit en entier par la sauvegarde automatique du site).
-- Une ligne par épisode (`ep_id` : l'identifiant de `data.season[]`, « ep3 »). `run_id` : l'exécution en cours ou la dernière ; toute
-- écriture d'une exécution est conditionnée à son `run_id` (et à `request_id`, la demande qui l'a lancée ou reprise) : une lecture
-- en retard n'écrase jamais une exécution plus récente.
CREATE TABLE IF NOT EXISTS episodes (
  production_id TEXT NOT NULL,              -- productions.id
  ep_id         TEXT NOT NULL,              -- data.season[].id
  user_id       TEXT NOT NULL,              -- users.id (toutes les lectures sont bornées au compte)
  script        TEXT NOT NULL DEFAULT '',   -- écrit par l'utilisateur ou par l'IA, 6 000 caractères au plus
  script_at     INTEGER,                    -- dernière écriture du script (millisecondes)
  run_id        TEXT,                       -- exécution (uuid) ; préfixe des clés de demande de ses générations
  request_id    TEXT,                       -- clé de la demande qui a lancé ou repris l'exécution : rejouée, elle rend l'exécution
  status        TEXT NOT NULL DEFAULT 'idle', -- idle | busy (clips) | assembling (fusions) | ready | failed
  model         TEXT,                       -- figés pour l'exécution : modèle, résolution, format, durée (secondes)
  resolution    TEXT,
  ratio         TEXT,
  seconds       INTEGER,
  source_hash   TEXT,                       -- empreinte du titre et du résumé au lancement (saison réécrite depuis)
  video_job_id  TEXT,                       -- vidéo finale (dernière fusion, ou le clip unique), copiée dans R2
  video_key     TEXT,
  video_url     TEXT,
  cost          REAL NOT NULL DEFAULT 0,    -- cauris payés par l'exécution prête (débits moins remboursements)
  failure       TEXT,                       -- part_failed | merge_failed | missing | insufficient | lost | …
  failed_part   INTEGER,                    -- rang du clip en cause (0 = premier)
  polled_at     INTEGER,                    -- dernier suivi chez le fournisseur par la lecture (au plus une fois par minute)
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL,
  PRIMARY KEY (production_id, ep_id)
);
CREATE INDEX IF NOT EXISTS episodes_user ON episodes (user_id, production_id);

-- Une ligne par tentative d'un morceau d'exécution : clip `p<i>` ou fusion `m<k>`, numérotées `attempt` (1, 2…). Écrite AVANT la
-- réservation (INSERT OR IGNORE : deux lectures simultanées n'en créent qu'une), avec l'identifiant choisi pour la génération.
-- `inputs` (fusions) : les générations fusionnées, en JSON ; une fusion ne vaut que pour ces entrées-là.
-- Pas de clé étrangère : la suppression d'une production efface ses épisodes et leurs tentatives (removeProduction, src/episodes.js), jamais pendant une exécution.
CREATE TABLE IF NOT EXISTS episode_parts (
  production_id TEXT NOT NULL,
  ep_id         TEXT NOT NULL,
  run_id        TEXT NOT NULL,
  slot          TEXT NOT NULL,              -- p0, p1… (clips), m0, m1… (fusions)
  attempt       INTEGER NOT NULL,
  user_id       TEXT NOT NULL,
  job_id        TEXT NOT NULL,              -- génération (Durable Object du compte, table jobs)
  request_id    TEXT,                       -- demande (episodes.request_id) sous laquelle la tentative a été écrite : une reprise refait
                                            -- une fusion échouée sous une demande précédente, jamais deux fois sous la même
  secs          INTEGER,                    -- durée d'un clip
  cost          REAL NOT NULL DEFAULT 0,    -- prix au lancement
  inputs        TEXT,
  text_hash     TEXT,                       -- clips : empreinte de leur partie du script ; refusé par le modèle pour son contenu, le
                                            -- clip n'est pas relancé tant que cette partie n'a pas changé
  created_at    INTEGER NOT NULL,
  PRIMARY KEY (production_id, ep_id, run_id, slot, attempt)
);
