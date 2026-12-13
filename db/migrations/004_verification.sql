-- Décision d'une seconde personne sur une saisie. La dernière compte ; une correction crée une autre saisie, donc à revérifier.
CREATE TABLE verification (
  id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  saisie_id uuid NOT NULL,
  parti_id  integer NOT NULL,
  auteur_id integer NOT NULL REFERENCES utilisateur(id),
  decision  text NOT NULL CHECK (decision IN ('valide', 'rejete')),
  motif     text CHECK (decision = 'valide' OR motif IS NOT NULL),
  le        timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (saisie_id, parti_id) REFERENCES saisie(id, parti_id)
);
CREATE INDEX ON verification (saisie_id, id DESC);

-- PV en cours d'examen : évite que deux vérificateurs reçoivent le même.
CREATE TABLE reservation (
  saisie_id uuid PRIMARY KEY,
  parti_id  integer NOT NULL,
  auteur_id integer NOT NULL REFERENCES utilisateur(id),
  jusqua    timestamptz NOT NULL,
  FOREIGN KEY (saisie_id, parti_id) REFERENCES saisie(id, parti_id)
);

GRANT SELECT, INSERT ON verification TO vote_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON reservation TO vote_app;
ALTER TABLE verification ENABLE ROW LEVEL SECURITY;
CREATE POLICY verification_parti ON verification USING (parti_id = ctx_int('app.parti'));
ALTER TABLE reservation ENABLE ROW LEVEL SECURITY;
CREATE POLICY reservation_parti ON reservation USING (parti_id = ctx_int('app.parti'));

-- Dernière version de chaque bureau et sa décision. security_invoker : le cloisonnement s'applique à celui qui lit.
CREATE VIEW saisie_courante WITH (security_invoker = true) AS
  SELECT s.*, d.decision, d.motif AS motif_decision
  FROM (SELECT DISTINCT ON (parti_id, scrutin, bureau) * FROM saisie ORDER BY parti_id, scrutin, bureau, version DESC) s
  LEFT JOIN LATERAL (SELECT decision, motif FROM verification v WHERE v.saisie_id = s.id ORDER BY v.id DESC LIMIT 1) d ON true;
GRANT SELECT ON saisie_courante TO vote_app;
