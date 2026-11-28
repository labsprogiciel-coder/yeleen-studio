-- Image d'exemple d'un modèle Genjutsu : la photo qui a servi à fabriquer la vidéo résultat (templates.video_key), montrée avec elle.
-- Table à part plutôt qu'une colonne de `templates` : ALTER TABLE … ADD COLUMN ne se rejoue pas, et chaque migration doit pouvoir l'être.
-- Facultative (la publication ne l'exige pas) ; une ligne par modèle qui en a une. Un modèle du générateur vidéo n'en a pas.
CREATE TABLE IF NOT EXISTS template_photos (
  template_id TEXT PRIMARY KEY,             -- templates.id
  photo_key   TEXT NOT NULL                 -- clé R2 de l'image (sous templates/<id>/, servie par /files/)
);
