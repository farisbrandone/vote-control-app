CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;

-- Découpage administratif : 1 région, 2 département, 3 arrondissement/commune.
-- Les circonscriptions électorales seront une table distincte : elles ne coïncident pas toujours.
CREATE TABLE territoire (
  code       text PRIMARY KEY,
  niveau     smallint NOT NULL CHECK (niveau BETWEEN 1 AND 3),
  nom        text NOT NULL,
  parent     text REFERENCES territoire(code),
  geom       geometry(MultiPolygon, 4326) NOT NULL,
  CHECK ((niveau = 1) = (parent IS NULL))
);
CREATE INDEX ON territoire (parent);
CREATE INDEX ON territoire USING gist (geom);

CREATE TYPE precision_position AS ENUM ('lieu', 'localite', 'commune', 'terrain');

-- Un site (école, chefferie...) accueille un ou plusieurs bureaux : A, B, C...
CREATE TABLE site_vote (
  id         integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  commune    text NOT NULL REFERENCES territoire(code),
  nom        text NOT NULL,
  geom       geometry(Point, 4326) NOT NULL,
  -- 'commune' = position d'affichage seulement ; 'terrain' = relevée sur place.
  precision  precision_position NOT NULL,
  UNIQUE (commune, nom)
);
CREATE INDEX ON site_vote USING gist (geom);
CREATE INDEX ON site_vote USING gin (nom gin_trgm_ops);

CREATE TABLE bureau_vote (
  code       text PRIMARY KEY,
  site_id    integer NOT NULL REFERENCES site_vote(id),
  numero     integer NOT NULL,
  lettre     text NOT NULL,
  ressorts   text[] NOT NULL,
  inscrits   integer NOT NULL CHECK (inscrits >= 0),
  source     text NOT NULL
);
CREATE INDEX ON bureau_vote (site_id);
