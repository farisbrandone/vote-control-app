// Positions relevées sur place et bureaux absents de la liste.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { demarrer, ok, tel } from './outils.mjs';

const BUREAU = '002.007.006-0119', Y6 = 'CMR.002.007.006';
let b, appel, A, B, c1, c2, sup, site;
before(async () => {
  b = await demarrer('vote_test_terrain', 4191); appel = b.appel;
  A = await b.demander('PA', 10); B = await b.demander('PB', 20); await b.activer();
  const i = ok(await b.inviter(A, { nom: 'Un', telephone: tel(11), role: 'controleur', perimetre: Y6 }, { nom: 'Deux', telephone: tel(12), role: 'controleur', perimetre: Y6 }, { nom: 'Super', telephone: tel(13), role: 'superviseur', perimetre: Y6 }), 201);
  [c1, c2, sup] = await Promise.all(i.map((x) => b.accepter(x)));
  [site] = (await b.owner.query(`SELECT s.id, s.precision, ST_X(s.geom) AS lon, ST_Y(s.geom) AS lat FROM site_vote s JOIN bureau_vote v ON v.site_id = s.id WHERE v.code = $1`, [BUREAU])).rows;
});
after(() => b?.arreter());
const ici = { lat: 3.8455, lon: 11.4672 };
const relever = (j, plus = {}, code = BUREAU) => appel('POST', `/parti/bureaux/${code}/position`, { jeton: j, corps: { ...ici, precision: 12, ...plus } });
const etat = async () => (await b.owner.query('SELECT precision, ST_X(geom) AS lon, ST_Y(geom) AS lat FROM site_vote WHERE id = $1', [site.id])).rows[0];

test('position : refusée si imprécise, hors commune ou hors périmètre', async () => {
  assert.equal((await relever(c1, { precision: 400 })).s, 400);
  assert.equal((await relever(c1, { lat: 4.05, lon: 9.7 })).s, 400);
  assert.equal((await appel('POST', `/parti/bureaux/002.002.001-0001/position`, { jeton: c1, corps: { ...ici, precision: 10 } })).s, 403);
});

test('site placé seulement à la commune : un relevé suffit ; sinon il en faut deux concordants', async () => {
  await b.owner.query(`UPDATE site_vote SET precision = 'localite' WHERE id = $1`, [site.id]);
  await b.owner.query('DELETE FROM position_relevee');
  assert.equal(ok(await relever(c1), 201).etat, 'en_attente');
  assert.equal((await etat()).precision, 'localite');
  assert.equal(ok(await relever(c2, { lat: ici.lat + 0.0005 }), 201).etat, 'appliquee');
  const e = await etat();
  assert.equal(e.precision, 'terrain'); assert.ok(Math.abs(e.lat - (ici.lat + 0.00025)) < 0.0001);
  await assert.rejects(b.app.query(`UPDATE site_vote SET precision = 'terrain'`), /permission denied/);
});

test('bureau absent : créé provisoire, doublon refusé, et jamais loin de sa commune', async () => {
  const corps = { commune: Y6, site: 'École des Essais', lettre: 'A', inscrits: 250, ressorts: ['Quartier Test'], ...ici, precision: 15 };
  assert.equal((await appel('POST', '/parti/bureaux', { jeton: c1, corps })).s, 403);
  assert.equal((await appel('POST', '/parti/bureaux', { jeton: sup, corps: { ...corps, lat: 4.05, lon: 9.7 } })).s, 400);
  assert.equal((await appel('POST', '/parti/bureaux', { jeton: sup, corps: { ...corps, commune: 'CMR.002.002.001' } })).s, 400);
  const { code } = ok(await appel('POST', '/parti/bureaux', { jeton: sup, corps }), 201);
  assert.match(code, /^002\.007\.006-P001$/);
  assert.equal((await appel('POST', '/parti/bureaux', { jeton: sup, corps })).s, 409);
  const proches = ok(await appel('GET', `/parti/sites-proches?lat=${ici.lat}&lon=${ici.lon}`, { jeton: sup }));
  assert.equal(proches[0].nom, 'ÉCOLE DES ESSAIS');
  const [v] = (await b.owner.query('SELECT provisoire, ajoute_par FROM bureau_vote WHERE code = $1', [code])).rows;
  assert.equal(v.provisoire, true);
  // Le bureau ajouté sert aussitôt : ses listes sont celles de la commune.
  ok(await appel('GET', `/parti/scrutins/essai-municipales/bureaux/${code}`, { jeton: sup }));
});
