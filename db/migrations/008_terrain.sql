-- Positions relevées sur place, et bureaux absents de la liste ELECAM ajoutés par les partis.
CREATE TABLE position_relevee (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  site_id     integer NOT NULL REFERENCES site_vote(id),
  auteur_id   integer NOT NULL REFERENCES utilisateur(id),
  parti_id    integer REFERENCES parti(id),
  geom        geometry(Point, 4326) NOT NULL,
  precision_m real NOT NULL,
  le          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (site_id, auteur_id)
);
GRANT SELECT, INSERT, UPDATE ON position_relevee TO vote_app;
GRANT USAGE ON SEQUENCE position_relevee_id_seq TO vote_app;
-- Le déplacement d'un site ne passe que par la fonction ci-dessous : l'API ne peut pas écrire une position à la main.
CREATE FUNCTION appliquer_positions(s integer) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n int; centre geometry; actuelle precision_position;
BEGIN
  SELECT precision INTO actuelle FROM site_vote WHERE id = s;
  -- Relevés concordants : à moins de 150 m de leur centre commun.
  SELECT ST_Centroid(ST_Collect(geom)) INTO centre FROM position_relevee WHERE site_id = s;
  SELECT count(*) INTO n FROM position_relevee WHERE site_id = s AND ST_DWithin(geom::geography, centre::geography, 150);
  -- Un seul relevé suffit pour un site dont on ne connaissait que la commune ; sinon il en faut deux, de deux personnes.
  IF n >= 2 OR (n = 1 AND actuelle = 'commune') THEN
    UPDATE site_vote SET geom = (SELECT ST_Centroid(ST_Collect(geom)) FROM position_relevee WHERE site_id = s AND ST_DWithin(geom::geography, centre::geography, 150)), precision = 'terrain' WHERE id = s;
    RETURN 'appliquee';
  END IF;
  RETURN 'en_attente';
END $$;
REVOKE ALL ON FUNCTION appliquer_positions(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION appliquer_positions(integer) TO vote_app;

ALTER TABLE bureau_vote ADD COLUMN provisoire boolean NOT NULL DEFAULT false, ADD COLUMN ajoute_par integer REFERENCES parti(id), ADD COLUMN ajoute_le timestamptz;
CREATE FUNCTION ajouter_bureau(p_commune text, p_site text, p_lettre text, p_inscrits int, p_ressorts text[], p_lon float8, p_lat float8, p_precision real, p_parti int, p_auteur int)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s int; n int; code text;
BEGIN
  INSERT INTO site_vote (commune, nom, geom, precision) VALUES (p_commune, p_site, ST_SetSRID(ST_MakePoint(p_lon, p_lat), 4326), 'terrain')
    ON CONFLICT (commune, nom) DO UPDATE SET nom = excluded.nom RETURNING id INTO s;
  IF EXISTS (SELECT 1 FROM bureau_vote WHERE site_id = s AND lettre = p_lettre) THEN RAISE EXCEPTION 'bureau_existe'; END IF;
  SELECT count(*) + 1 INTO n FROM bureau_vote b JOIN site_vote x ON x.id = b.site_id WHERE x.commune = p_commune AND b.provisoire;
  code := substr(p_commune, 5) || '-P' || lpad(n::text, 3, '0');
  INSERT INTO bureau_vote (code, site_id, numero, lettre, ressorts, inscrits, source, provisoire, ajoute_par, ajoute_le) VALUES (code, s, 9000 + n, p_lettre, p_ressorts, p_inscrits, 'ajout parti', true, p_parti, now());
  INSERT INTO position_relevee (site_id, auteur_id, parti_id, geom, precision_m) VALUES (s, p_auteur, p_parti, ST_SetSRID(ST_MakePoint(p_lon, p_lat), 4326), p_precision) ON CONFLICT DO NOTHING;
  RETURN code;
END $$;
REVOKE ALL ON FUNCTION ajouter_bureau FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ajouter_bureau TO vote_app;
