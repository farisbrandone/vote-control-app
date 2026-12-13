-- Test de charge : parti fictif « CHARGE », un contrôleur par bureau et 50 administrateurs, déjà connectés.
-- UNIQUEMENT sur un serveur sans données réelles. Refuse de s'exécuter si un vrai scrutin a déjà des résultats.
BEGIN;
DO $$ BEGIN IF EXISTS (SELECT 1 FROM saisie s JOIN scrutin c ON c.id = s.scrutin WHERE NOT c.essai) THEN RAISE EXCEPTION 'Des résultats réels existent : test refusé.'; END IF; END $$;
INSERT INTO utilisateur (telephone, nom, mot_de_passe) SELECT '+2379' || lpad(g::text, 8, '0'), 'Charge ' || g, 'x' FROM generate_series(1, 6413) g;
CREATE TEMP TABLE u AS SELECT id, row_number() OVER (ORDER BY telephone) AS n FROM utilisateur WHERE telephone LIKE '+2379%';
INSERT INTO parti (sigle, nom, recepisse, statut, contact_id) SELECT 'CHARGE', 'Parti fictif de test', 'TEST', 'actif', id FROM u WHERE n = 1;
CREATE TEMP TABLE b AS SELECT code, row_number() OVER (ORDER BY code) AS n FROM bureau_vote;
INSERT INTO membre (parti_id, utilisateur_id, role) SELECT (SELECT id FROM parti WHERE sigle = 'CHARGE'), id, 'admin' FROM u WHERE n <= 50;
INSERT INTO membre (parti_id, utilisateur_id, role, bureau) SELECT (SELECT id FROM parti WHERE sigle = 'CHARGE'), u.id, 'controleur', b.code FROM u JOIN b ON b.n = u.n - 50;
INSERT INTO session SELECT sha256(('charge-' || :'secret' || '-' || n)::bytea), id, now() + interval '1 day' FROM u;
COMMIT;
