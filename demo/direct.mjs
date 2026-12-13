// Continue la soirée : un nouveau PV toutes les quelques secondes pour le Parti Alpha, jusqu'à épuisement des contrôleurs.
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { alertes, BASE, dessinerPv, SERVEUR, tirer } from './modele.mjs';

const db = new pg.Client({ connectionString: `${SERVEUR}/${BASE}` });
await db.connect();
const q = async (sql, p) => (await db.query(sql, p)).rows;
const [{ id: parti }] = await q(`SELECT id FROM parti WHERE sigle = 'ALPHA'`);
let n = 0;
for (;;) {
  const [b] = await q(`SELECT b.code, b.lettre, b.inscrits, s.nom, s.commune, t.nom AS "communeNom", m.utilisateur_id AS auteur, x.id AS scrutin, x.nom AS "scrutinNom", cc.circonscription_id AS c
    FROM membre m JOIN bureau_vote b ON b.code = m.bureau JOIN site_vote s ON s.id = b.site_id JOIN territoire t ON t.code = s.commune CROSS JOIN scrutin x JOIN circonscription_commune cc ON cc.scrutin = x.id AND cc.commune = s.commune
    WHERE m.parti_id = $1 AND m.actif AND m.bureau <> '002.007.006-0119' AND NOT EXISTS (SELECT 1 FROM saisie v WHERE v.parti_id = $1 AND v.scrutin = x.id AND v.bureau = b.code) ORDER BY random() LIMIT 1`, [parti]);
  if (!b) break;
  const l = await q('SELECT id, sigle FROM liste WHERE circonscription_id = $1 ORDER BY sigle', [b.c]), vrai = tirer(b.scrutin, b, l), c = structuredClone(vrai);
  if (Math.random() < 0.08) { const i = c.voix.indexOf(Math.max(...c.voix)); c.voix[i] = Math.floor(c.voix[i] / 10); }
  const id = randomUUID(), photo = randomUUID(), cle = `demo/${photo}.jpg`, i = await dessinerPv(cle, b, b.scrutinNom, l, vrai);
  await q('BEGIN');
  await q('INSERT INTO saisie (id, parti_id, scrutin, bureau, version, auteur_id, inscrits, votants, nuls, exprimes, alertes, saisi_le) VALUES ($1, $2, $3, $4, 1, $5, $6, $7, $8, $9, $10, now())', [id, parti, b.scrutin, b.code, b.auteur, c.inscrits, c.votants, c.nuls, c.exprimes, alertes(c, b.inscrits)]);
  await q('INSERT INTO saisie_voix SELECT $1, $2, * FROM unnest($3::int[], $4::int[])', [id, parti, l.map((x) => x.id), c.voix]);
  await q(`INSERT INTO photo_pv (id, saisie_id, parti_id, auteur_id, cle, octets, sha256) VALUES ($1, $2, $3, $4, $5, $6, decode($7, 'hex'))`, [photo, id, parti, b.auteur, cle, i.octets, i.sha]);
  await q('COMMIT'); await q(`SELECT pg_notify('saisie', $1)`, [String(parti)]);
  if (++n % 25 === 0) console.log(`${n} PV arrivés en direct`);
  await new Promise((ok) => setTimeout(ok, 800 + Math.random() * 1200));
}
console.log('Tous les PV sont arrivés.'); await db.end();
