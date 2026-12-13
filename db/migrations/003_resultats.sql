CREATE TABLE scrutin (
  id    text PRIMARY KEY,
  type  text NOT NULL CHECK (type IN ('municipales', 'legislatives', 'presidentielle')),
  nom   text NOT NULL,
  essai boolean NOT NULL,
  ouvre timestamptz NOT NULL,
  ferme timestamptz NOT NULL CHECK (ferme > ouvre)
);
CREATE TABLE circonscription (
  id      integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  scrutin text NOT NULL REFERENCES scrutin(id),
  nom     text NOT NULL,
  cle     text NOT NULL,
  sieges  integer NOT NULL CHECK (sieges > 0),
  UNIQUE (scrutin, cle)
);
CREATE TABLE circonscription_commune (
  scrutin            text NOT NULL REFERENCES scrutin(id),
  commune            text NOT NULL REFERENCES territoire(code),
  circonscription_id integer NOT NULL REFERENCES circonscription(id),
  PRIMARY KEY (scrutin, commune)
);
-- Liste en lice. `active` passe à faux si elle est écartée (décision de justice) : les voix déjà saisies restent.
CREATE TABLE liste (
  id                 integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  circonscription_id integer NOT NULL REFERENCES circonscription(id),
  sigle              text NOT NULL,
  active             boolean NOT NULL DEFAULT true,
  UNIQUE (circonscription_id, sigle)
);

-- Une correction crée une nouvelle version ; rien n'est jamais modifié ni effacé.
CREATE TABLE saisie (
  id        uuid PRIMARY KEY,
  parti_id  integer NOT NULL REFERENCES parti(id),
  scrutin   text NOT NULL REFERENCES scrutin(id),
  bureau    text NOT NULL REFERENCES bureau_vote(code),
  version   integer NOT NULL CHECK (version > 0),
  auteur_id integer NOT NULL REFERENCES utilisateur(id),
  inscrits  integer NOT NULL CHECK (inscrits >= 0),
  votants   integer NOT NULL CHECK (votants >= 0),
  nuls      integer NOT NULL CHECK (nuls >= 0),
  exprimes  integer NOT NULL CHECK (exprimes >= 0),
  alertes   text[] NOT NULL,
  motif     text,
  position  geometry(Point, 4326),
  precision_m real,
  saisi_le  timestamptz NOT NULL,
  recu_le   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (parti_id, scrutin, bureau, version),
  UNIQUE (id, parti_id),
  CHECK (version = 1 OR motif IS NOT NULL)
);
CREATE TABLE saisie_voix (
  saisie_id uuid NOT NULL,
  parti_id  integer NOT NULL,
  liste_id  integer NOT NULL REFERENCES liste(id),
  voix      integer NOT NULL CHECK (voix >= 0),
  PRIMARY KEY (saisie_id, liste_id),
  FOREIGN KEY (saisie_id, parti_id) REFERENCES saisie(id, parti_id)
);
CREATE TABLE photo_pv (
  id        uuid PRIMARY KEY,
  saisie_id uuid NOT NULL,
  parti_id  integer NOT NULL,
  auteur_id integer NOT NULL REFERENCES utilisateur(id),
  cle       text NOT NULL,
  octets    integer NOT NULL,
  sha256    bytea NOT NULL,
  recu_le   timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (saisie_id, parti_id) REFERENCES saisie(id, parti_id)
);
CREATE INDEX ON photo_pv (saisie_id);

GRANT SELECT ON scrutin, circonscription, circonscription_commune, liste TO vote_app;
GRANT SELECT, INSERT ON saisie, saisie_voix, photo_pv TO vote_app;

ALTER TABLE saisie ENABLE ROW LEVEL SECURITY;
CREATE POLICY saisie_parti ON saisie USING (parti_id = ctx_int('app.parti'));
ALTER TABLE saisie_voix ENABLE ROW LEVEL SECURITY;
CREATE POLICY saisie_voix_parti ON saisie_voix USING (parti_id = ctx_int('app.parti'));
ALTER TABLE photo_pv ENABLE ROW LEVEL SECURITY;
CREATE POLICY photo_pv_parti ON photo_pv USING (parti_id = ctx_int('app.parti'));
