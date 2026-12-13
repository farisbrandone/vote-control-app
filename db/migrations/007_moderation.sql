-- Décisions de la plateforme sur la saisie citoyenne : écarter (ou rétablir) une saisie ou toutes celles d'une personne.
-- La dernière décision compte ; toutes restent en mémoire et leur nombre est affiché au public.
CREATE TABLE moderation (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  contribution_id uuid REFERENCES contribution(id),
  utilisateur_id  integer REFERENCES utilisateur(id),
  ecarte          boolean NOT NULL,
  motif           text NOT NULL,
  auteur_id       integer NOT NULL REFERENCES utilisateur(id),
  le              timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(contribution_id, utilisateur_id) = 1)
);
CREATE INDEX ON moderation (contribution_id, id DESC);
CREATE INDEX ON moderation (utilisateur_id, id DESC);
GRANT SELECT, INSERT ON moderation TO vote_app;

CREATE VIEW contribution_ecartee AS
  SELECT c.id FROM contribution c
  WHERE (SELECT ecarte FROM moderation m WHERE m.contribution_id = c.id ORDER BY id DESC LIMIT 1)
     OR (SELECT ecarte FROM moderation m WHERE m.utilisateur_id = c.auteur_id ORDER BY id DESC LIMIT 1);
GRANT SELECT ON contribution_ecartee TO vote_app;

-- Même règle qu'avant, sans les saisies écartées.
CREATE OR REPLACE VIEW bureau_citoyen AS
  WITH derniere AS (
    SELECT DISTINCT ON (scrutin, bureau, auteur_id) * FROM contribution c
    WHERE NOT EXISTS (SELECT 1 FROM contribution_ecartee e WHERE e.id = c.id) ORDER BY scrutin, bureau, auteur_id, recu_le DESC),
  version AS (
    SELECT scrutin, bureau, empreinte, count(*) AS n, (array_agg(d.id ORDER BY d.recu_le))[1] AS id, max(d.recu_le) AS recu_le, bool_or(p.contribution_id IS NOT NULL) AS photo
    FROM derniere d LEFT JOIN photo_contribution p ON p.contribution_id = d.id GROUP BY 1, 2, 3),
  rang AS (
    SELECT v.*, row_number() OVER w AS r, coalesce(lead(n) OVER w, 0) AS suivante, sum(n) OVER (PARTITION BY scrutin, bureau) AS total
    FROM version v WINDOW w AS (PARTITION BY scrutin, bureau ORDER BY n DESC, recu_le))
  SELECT scrutin, bureau, id, recu_le, n::int AS concordantes, total::int AS contributions, photo,
    CASE WHEN n >= 4 AND photo AND n >= 2 * suivante THEN 'concordant' WHEN suivante > 0 THEN 'divergent' ELSE 'en_cours' END AS statut
  FROM rang WHERE r = 1;
