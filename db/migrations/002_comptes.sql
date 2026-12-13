-- L'API se connecte avec ce rôle : il n'est ni propriétaire ni superutilisateur,
-- donc les politiques de cloisonnement ci-dessous s'appliquent à toutes ses requêtes.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vote_app') THEN CREATE ROLE vote_app LOGIN; END IF;
END $$;

CREATE TABLE utilisateur (
  id           integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  telephone    text NOT NULL UNIQUE CHECK (telephone ~ '^\+[1-9][0-9]{7,14}$'),
  nom          text NOT NULL,
  mot_de_passe text NOT NULL,
  plateforme   boolean NOT NULL DEFAULT false,
  cree_le      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE session (
  jeton_hash     bytea PRIMARY KEY,
  utilisateur_id integer NOT NULL REFERENCES utilisateur(id) ON DELETE CASCADE,
  expire_le      timestamptz NOT NULL
);
CREATE INDEX ON session (utilisateur_id);

CREATE TYPE statut_parti AS ENUM ('en_attente', 'actif', 'refuse', 'suspendu');
CREATE TABLE parti (
  id         integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sigle      text NOT NULL,
  nom        text NOT NULL,
  recepisse  text NOT NULL,
  statut     statut_parti NOT NULL DEFAULT 'en_attente',
  motif      text,
  contact_id integer NOT NULL REFERENCES utilisateur(id),
  cree_le    timestamptz NOT NULL DEFAULT now(),
  decide_le  timestamptz,
  decide_par integer REFERENCES utilisateur(id)
);
-- Plusieurs demandes peuvent viser un sigle (usurpation) ; une seule peut être active.
CREATE UNIQUE INDEX parti_sigle_actif ON parti (upper(sigle)) WHERE statut IN ('actif', 'suspendu');

CREATE TYPE role_membre AS ENUM ('admin', 'superviseur', 'controleur');
CREATE TABLE membre (
  id             integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  parti_id       integer NOT NULL REFERENCES parti(id),
  utilisateur_id integer NOT NULL REFERENCES utilisateur(id),
  role           role_membre NOT NULL,
  territoire     text REFERENCES territoire(code),
  bureau         text REFERENCES bureau_vote(code),
  actif          boolean NOT NULL DEFAULT true,
  cree_le        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT membre_perimetre CHECK (CASE role
    WHEN 'admin' THEN territoire IS NULL AND bureau IS NULL
    WHEN 'superviseur' THEN territoire IS NOT NULL AND bureau IS NULL
    ELSE num_nonnulls(territoire, bureau) = 1 END)
);
-- Une personne n'agit que pour un seul parti à la fois.
CREATE UNIQUE INDEX membre_unique_actif ON membre (utilisateur_id) WHERE actif;
CREATE INDEX ON membre (parti_id) WHERE actif;

CREATE TABLE invitation (
  id         integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  parti_id   integer NOT NULL REFERENCES parti(id),
  jeton_hash bytea NOT NULL UNIQUE,
  telephone  text NOT NULL,
  nom        text NOT NULL,
  role       role_membre NOT NULL,
  territoire text REFERENCES territoire(code),
  bureau     text REFERENCES bureau_vote(code),
  cree_par   integer NOT NULL REFERENCES utilisateur(id),
  cree_le    timestamptz NOT NULL DEFAULT now(),
  expire_le  timestamptz NOT NULL DEFAULT now() + interval '14 days',
  CONSTRAINT invitation_perimetre CHECK (CASE role
    WHEN 'admin' THEN territoire IS NULL AND bureau IS NULL
    WHEN 'superviseur' THEN territoire IS NOT NULL AND bureau IS NULL
    ELSE num_nonnulls(territoire, bureau) = 1 END),
  UNIQUE (parti_id, telephone)
);

CREATE TABLE reinitialisation (
  jeton_hash     bytea PRIMARY KEY,
  utilisateur_id integer NOT NULL UNIQUE REFERENCES utilisateur(id) ON DELETE CASCADE,
  expire_le      timestamptz NOT NULL DEFAULT now() + interval '24 hours'
);

-- Trace des décisions : l'API peut ajouter, jamais modifier ni effacer.
CREATE TABLE journal (
  id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  parti_id  integer NOT NULL REFERENCES parti(id),
  auteur_id integer NOT NULL REFERENCES utilisateur(id),
  action    text NOT NULL,
  detail    jsonb NOT NULL DEFAULT '{}',
  le        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON journal (parti_id, id DESC);

GRANT SELECT ON territoire, site_vote, bureau_vote TO vote_app;
GRANT SELECT, INSERT, UPDATE ON utilisateur, parti, membre TO vote_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON session, invitation, reinitialisation TO vote_app;
GRANT SELECT, INSERT ON journal TO vote_app;
-- Le droit d'administrer la plateforme ne s'accorde que par db/scripts/admin.mjs.
REVOKE INSERT, UPDATE ON utilisateur FROM vote_app;
GRANT INSERT (telephone, nom, mot_de_passe), UPDATE (nom, mot_de_passe) ON utilisateur TO vote_app;

-- Cloisonnement : sans contexte de parti, aucune ligne n'est visible.
CREATE FUNCTION ctx_int(cle text) RETURNS integer LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting(cle, true), '')::integer $$;

ALTER TABLE membre ENABLE ROW LEVEL SECURITY;
CREATE POLICY membre_parti ON membre USING (parti_id = ctx_int('app.parti'));
CREATE POLICY membre_soi ON membre FOR SELECT USING (utilisateur_id = ctx_int('app.utilisateur'));

ALTER TABLE invitation ENABLE ROW LEVEL SECURITY;
CREATE POLICY invitation_parti ON invitation USING (parti_id = ctx_int('app.parti'));
CREATE POLICY invitation_porteur ON invitation FOR SELECT
  USING (jeton_hash = decode(nullif(current_setting('app.jeton', true), ''), 'hex'));

ALTER TABLE journal ENABLE ROW LEVEL SECURITY;
CREATE POLICY journal_parti ON journal USING (parti_id = ctx_int('app.parti'));
