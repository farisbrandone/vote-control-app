-- Faits constatés dans un bureau : une requête doit « préciser les faits et les moyens » (art. 133). Inaltérables, comme les saisies.
CREATE TABLE incident (
  id           uuid PRIMARY KEY,
  parti_id     integer NOT NULL REFERENCES parti(id),
  scrutin      text NOT NULL REFERENCES scrutin(id),
  bureau       text NOT NULL REFERENCES bureau_vote(code),
  auteur_id    integer NOT NULL REFERENCES utilisateur(id),
  categorie    text NOT NULL,
  description  text NOT NULL,
  mentionne_pv boolean NOT NULL,
  survenu_le   timestamptz NOT NULL,
  recu_le      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, parti_id)
);
CREATE INDEX ON incident (parti_id, scrutin, bureau);
CREATE TABLE photo_incident (
  id          uuid PRIMARY KEY,
  incident_id uuid NOT NULL,
  parti_id    integer NOT NULL,
  cle         text NOT NULL,
  octets      integer NOT NULL,
  sha256      bytea NOT NULL,
  recu_le     timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (incident_id, parti_id) REFERENCES incident(id, parti_id)
);
CREATE INDEX ON photo_incident (incident_id);
GRANT SELECT, INSERT ON incident, photo_incident TO vote_app;
ALTER TABLE incident ENABLE ROW LEVEL SECURITY;
CREATE POLICY incident_parti ON incident USING (parti_id = ctx_int('app.parti'));
ALTER TABLE photo_incident ENABLE ROW LEVEL SECURITY;
CREATE POLICY photo_incident_parti ON photo_incident USING (parti_id = ctx_int('app.parti'));
