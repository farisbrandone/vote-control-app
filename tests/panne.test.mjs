// La base coupe toutes les connexions (redémarrage) : l'API doit survivre et se reconnecter seule.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { demarrer, ok } from './outils.mjs';

let b;
before(async () => { b = await demarrer('vote_test_panne', 4192); });
after(() => b?.arreter());

test('connexions coupées : l’API répond de nouveau sans redémarrer', async () => {
  await Promise.all(Array.from({ length: 12 }, () => b.appel('GET', '/territoires')));
  const { rowCount } = await b.owner.query(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'vote_test_panne' AND usename = 'vote_app' AND application_name = '' AND pid NOT IN (SELECT pid FROM pg_stat_activity WHERE query LIKE 'SELECT 1 AS garde%')`);
  assert.ok(rowCount >= 2);
  await new Promise((r) => setTimeout(r, 500));
  for (let i = 0; i < 5; i++) ok(await b.appel('GET', '/sante'));
  // Le flux en direct se rebranche aussi.
  await new Promise((r) => setTimeout(r, 2500));
  const { rows } = await b.owner.query(`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = 'vote_test_panne' AND query LIKE '%LISTEN saisie%'`);
  assert.ok(rows[0].n >= 1);
});
