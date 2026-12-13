-- Tout est fermé par défaut : la plateforme ouvre un scrutin au public, puis chaque parti choisit de publier.
ALTER TABLE scrutin ADD COLUMN public boolean NOT NULL DEFAULT false, ADD COLUMN communes_pilotes text[] NOT NULL DEFAULT '{}';
GRANT UPDATE (public, communes_pilotes) ON scrutin TO vote_app;

CREATE TABLE publication (
  parti_id  integer NOT NULL REFERENCES parti(id),
  scrutin   text NOT NULL REFERENCES scrutin(id),
  filtre    text NOT NULL CHECK (filtre IN ('valides', 'coherents')),
  auteur_id integer NOT NULL REFERENCES utilisateur(id),
  le        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (parti_id, scrutin)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON publication TO vote_app;
ALTER TABLE publication ENABLE ROW LEVEL SECURITY;
CREATE POLICY publication_lecture ON publication FOR SELECT USING (true);
CREATE POLICY publication_parti ON publication USING (parti_id = ctx_int('app.parti'));

-- Saisie citoyenne. Inaltérable ; seule la dernière de chaque personne compte pour un bureau.
CREATE TABLE contribution (
  id        uuid PRIMARY KEY,
  scrutin   text NOT NULL REFERENCES scrutin(id),
  bureau    text NOT NULL REFERENCES bureau_vote(code),
  auteur_id integer NOT NULL REFERENCES utilisateur(id),
  inscrits  integer NOT NULL CHECK (inscrits >= 0),
  votants   integer NOT NULL CHECK (votants >= 0),
  nuls      integer NOT NULL CHECK (nuls >= 0),
  exprimes  integer NOT NULL CHECK (exprimes >= 0),
  -- Empreinte de tous les chiffres : deux saisies concordent si elle est identique.
  empreinte bytea NOT NULL,
  recu_le   timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX ON contribution (scrutin, bureau, auteur_id, recu_le DESC);
CREATE INDEX ON contribution (auteur_id, scrutin);
CREATE TABLE contribution_voix (
  contribution_id uuid NOT NULL REFERENCES contribution(id),
  liste_id        integer NOT NULL REFERENCES liste(id),
  voix            integer NOT NULL CHECK (voix >= 0),
  PRIMARY KEY (contribution_id, liste_id)
);
CREATE TABLE photo_contribution (
  contribution_id uuid PRIMARY KEY REFERENCES contribution(id),
  cle    text NOT NULL,
  octets integer NOT NULL,
  sha256 bytea NOT NULL UNIQUE
);
GRANT SELECT, INSERT ON contribution, contribution_voix, photo_contribution TO vote_app;

-- Un bureau est « concordant » si 4 personnes donnent les mêmes chiffres, dont une avec photo du PV,
-- et si cette version a au moins deux fois plus de voix que toute autre.
CREATE VIEW bureau_citoyen AS
  WITH derniere AS (SELECT DISTINCT ON (scrutin, bureau, auteur_id) * FROM contribution ORDER BY scrutin, bureau, auteur_id, recu_le DESC),
  version AS (
    SELECT scrutin, bureau, empreinte, count(*) AS n, (array_agg(d.id ORDER BY d.recu_le))[1] AS id, max(d.recu_le) AS recu_le, bool_or(p.contribution_id IS NOT NULL) AS photo
    FROM derniere d LEFT JOIN photo_contribution p ON p.contribution_id = d.id GROUP BY 1, 2, 3),
  rang AS (
    SELECT v.*, row_number() OVER w AS r, coalesce(lead(n) OVER w, 0) AS suivante, sum(n) OVER (PARTITION BY scrutin, bureau) AS total
    FROM version v WINDOW w AS (PARTITION BY scrutin, bureau ORDER BY n DESC, recu_le))
  SELECT scrutin, bureau, id, recu_le, n::int AS concordantes, total::int AS contributions, photo,
    CASE WHEN n >= 4 AND photo AND n >= 2 * suivante THEN 'concordant' WHEN suivante > 0 THEN 'divergent' ELSE 'en_cours' END AS statut
  FROM rang WHERE r = 1;
GRANT SELECT ON bureau_citoyen TO vote_app;
