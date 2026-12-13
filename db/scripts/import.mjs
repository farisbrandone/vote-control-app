// Applique les migrations puis importe limites et bureaux. Relançable sans doublon.
import { readFileSync, readdirSync } from 'node:fs';
import { parse } from 'csv-parse/sync';
import pg from 'pg';

const root = new URL('../../', import.meta.url);
const db = new pg.Client({ connectionString: process.env.OWNER_DATABASE_URL ?? 'postgres://vote:vote_dev@127.0.0.1:5460/vote' });
await db.connect();
try {
  await db.query('BEGIN');
  await db.query('CREATE TABLE IF NOT EXISTS migration (nom text PRIMARY KEY, appliquee timestamptz DEFAULT now())');
  for (const f of readdirSync(new URL('db/migrations/', root)).sort()) {
    const { rowCount } = await db.query('SELECT 1 FROM migration WHERE nom = $1', [f]);
    if (rowCount) continue;
    await db.query(readFileSync(new URL(`db/migrations/${f}`, root), 'utf8'));
    await db.query('INSERT INTO migration (nom) VALUES ($1)', [f]);
    console.log('migration', f);
  }
  const motDePasse = process.env.APP_DB_PASSWORD ?? 'vote_app_dev';
  await db.query(`ALTER ROLE vote_app PASSWORD ${db.escapeLiteral(motDePasse)}`);
  for (const n of [1, 2, 3]) {
    const { features } = JSON.parse(readFileSync(new URL(`data/raw/limites/cmr_admin${n}.geojson`, root)));
    for (const { properties: p, geometry } of features)
      await db.query(
        `INSERT INTO territoire VALUES ($1, $2, $3, $4, ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON($5), 4326)), 3)))
         ON CONFLICT (code) DO UPDATE SET nom = excluded.nom, geom = excluded.geom`,
        [p[`adm${n}_pcode`], n, p[`adm${n}_name`], n > 1 ? p[`adm${n - 1}_pcode`] : null, JSON.stringify(geometry)]);
    console.log('niveau', n, features.length);
  }
  for (const f of readdirSync(new URL('data/out/', root)).filter((f) => f.endsWith('_geo.csv'))) {
    const rows = parse(readFileSync(new URL(`data/out/${f}`, root)), { columns: true });
    await db.query('CREATE TEMP TABLE entree (j jsonb) ON COMMIT DROP');
    await db.query('INSERT INTO entree SELECT jsonb_array_elements($1::jsonb)', [JSON.stringify(rows)]);
    // Une position relevée sur le terrain n'est jamais écrasée par un réimport.
    await db.query(`
      INSERT INTO site_vote (commune, nom, geom, precision)
      SELECT DISTINCT ON (1, 2) j->>'commune_pcode', j->>'lieu',
             ST_SetSRID(ST_MakePoint((j->>'lon')::float8, (j->>'lat')::float8), 4326), (j->>'precision')::precision_position
      FROM entree
      ON CONFLICT (commune, nom) DO UPDATE SET geom = excluded.geom, precision = excluded.precision
      WHERE site_vote.precision <> 'terrain'`);
    const r = await db.query(`
      INSERT INTO bureau_vote
      SELECT j->>'code', s.id, (j->>'position')::int, j->>'bureau', string_to_array(j->>'ressorts', ' | '), (j->>'inscrits')::int, $1
      FROM entree JOIN site_vote s ON s.commune = j->>'commune_pcode' AND s.nom = j->>'lieu'
      ON CONFLICT (code) DO UPDATE SET site_id = excluded.site_id, numero = excluded.numero, lettre = excluded.lettre,
        ressorts = excluded.ressorts, inscrits = excluded.inscrits, source = excluded.source`, [f]);
    await db.query('DROP TABLE entree');
    if (r.rowCount !== rows.length) throw new Error(`${f} : ${rows.length} lignes lues, ${r.rowCount} importées`);
    console.log(f, r.rowCount, 'bureaux');
  }
  const lire = (f) => parse(readFileSync(new URL(`data/out/${f}`, root)), { columns: true });
  const communes = (await db.query('SELECT code, parent, nom FROM territoire WHERE niveau = 3')).rows;
  const departements = (await db.query('SELECT code, nom FROM territoire WHERE niveau = 2')).rows;
  for (const sc of JSON.parse(readFileSync(new URL('data/scrutins.json', root)))) {
    await db.query(`INSERT INTO scrutin VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (id) DO UPDATE SET type = excluded.type, nom = excluded.nom,
      essai = excluded.essai, ouvre = excluded.ouvre, ferme = excluded.ferme`, [sc.id, sc.type, sc.nom, sc.essai, sc.ouvre, sc.ferme]);
    const circ = new Map();
    for (const l of lire(sc.listes)) {
      if (l.commune_pcode) {
        const c = circ.get(l.commune_pcode) ?? { nom: l.commune, sieges: l.sieges, communes: [l.commune_pcode], partis: [] };
        c.partis.push(l.parti); circ.set(l.commune_pcode, c);
      } else {
        // Territoires : un département entier, ou des communes quand la circonscription le découpe.
        const couvertes = l.territoires.split('|').flatMap((nom) => {
          const d = departements.find((x) => x.nom === nom);
          const t = communes.filter((x) => (d ? x.parent === d.code : x.nom === nom));
          if (!t.length || (!d && t.length > 1)) throw new Error(`Territoire inconnu ou ambigu : ${nom}`);
          return t.map((x) => x.code);
        });
        circ.set(l.circonscription, { nom: l.circonscription, sieges: l.sieges, communes: couvertes, partis: l.partis.split('|') });
      }
    }
    let total = 0;
    for (const [cle, c] of circ) {
      const { rows: [{ id }] } = await db.query(`INSERT INTO circonscription (scrutin, nom, cle, sieges) VALUES ($1, $2, $3, $4)
        ON CONFLICT (scrutin, cle) DO UPDATE SET nom = excluded.nom, sieges = excluded.sieges RETURNING id`, [sc.id, c.nom, cle, c.sieges]);
      await db.query(`INSERT INTO circonscription_commune SELECT $1, unnest($2::text[]), $3
        ON CONFLICT (scrutin, commune) DO UPDATE SET circonscription_id = excluded.circonscription_id`, [sc.id, c.communes, id]);
      await db.query(`INSERT INTO liste (circonscription_id, sigle) SELECT $1, unnest($2::text[]) ON CONFLICT (circonscription_id, sigle) DO UPDATE SET active = true`, [id, c.partis]);
      await db.query('UPDATE liste SET active = false WHERE circonscription_id = $1 AND sigle <> ALL ($2::text[])', [id, c.partis]);
      total += c.partis.length;
    }
    console.log(sc.id, circ.size, 'circonscriptions,', total, 'listes');
  }
  await db.query('COMMIT');
} catch (e) {
  await db.query('ROLLBACK');
  throw e;
} finally {
  await db.end();
}
