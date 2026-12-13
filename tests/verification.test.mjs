// Validation des PV par une seconde personne.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { demarrer, ok, tel } from './outils.mjs';

const S = 'essai-municipales', Y6 = 'CMR.002.007.006', code = (n) => `002.007.006-${String(n).padStart(4, '0')}`;
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2000, 7)]);
let b, appel, A, B, controleur, s1, s2, lekie;
before(async () => {
  b = await demarrer('vote_test_verif', 4195); appel = b.appel;
  A = await b.demander('PA', 10); B = await b.demander('PB', 20); await b.activer();
  const i = ok(await b.inviter(A, { nom: 'Contro Leur', telephone: tel(11), role: 'controleur', perimetre: Y6 }, { nom: 'Verif Un', telephone: tel(12), role: 'superviseur', perimetre: Y6 },
    { nom: 'Verif Deux', telephone: tel(13), role: 'superviseur', perimetre: 'CMR.002' }, { nom: 'Super Lekie', telephone: tel(14), role: 'superviseur', perimetre: 'CMR.002.002' }), 201);
  [controleur, s1, s2, lekie] = await Promise.all(i.map((x) => b.accepter(x)));
});
after(() => b?.arreter());

const fiche = async (j, n) => ok(await appel('GET', `/parti/scrutins/${S}/bureaux/${code(n)}`, { jeton: j }));
async function envoyer(j, n, { photo = true, faux = false } = {}) {
  const f = await fiche(j, n), id = randomUUID();
  ok(await appel('POST', '/parti/saisies', { jeton: j, corps: { id, scrutin: S, bureau: code(n), base: f.versions.length, motif: 'Correction test', inscrits: f.bureau.inscrits, votants: 102, nuls: 2, exprimes: faux ? 90 : 100,
    voix: f.listes.map((l, k) => ({ liste: l.id, voix: k ? 0 : 100 })), confirme: true, saisiLe: new Date().toISOString() } }), 201);
  if (photo) ok(await appel('PUT', `/parti/saisies/${id}/photos/${randomUUID()}`, { jeton: j, image: JPEG }));
  return id;
}
const suivant = async (j, passes = []) => ok(await appel('POST', `/parti/scrutins/${S}/a-verifier`, { jeton: j, corps: { passes } }));
const decider = (j, saisie, decision, plus = {}) => appel('POST', '/parti/verifications', { jeton: j, corps: { saisie, decision, vues: 0, ...plus } });
const total = async (filtre = 'tous') => ok(await appel('GET', `/parti/totaux/${S}?territoire=${Y6}&filtre=${filtre}`, { jeton: A })).total;

test('file : incohérents d’abord, jamais deux fois le même PV, ni sans photo, ni les siens', async () => {
  await envoyer(controleur, 1); await envoyer(controleur, 2, { faux: true }); await envoyer(controleur, 3, { photo: false }); await envoyer(s1, 4);
  const a = await suivant(s1), c = await suivant(s2);
  assert.equal(a.bureau, code(2)); assert.equal(a.reste, 2);
  assert.equal(c.bureau, code(1));
  assert.equal((await suivant(A)).bureau, code(4));
  assert.equal((await suivant(lekie)).bureau, null);
  assert.equal((await suivant(B)).bureau, null);
  assert.equal((await appel('POST', `/parti/scrutins/${S}/a-verifier`, { jeton: controleur, corps: {} })).s, 403);
  const p = (await fiche(s1, 2)).versions[0].id;
  assert.notEqual((await suivant(s1, [p])).bureau, code(2));
});

test('demandes simultanées : PV tous différents', async () => {
  for (let n = 10; n < 14; n++) await envoyer(controleur, n);
  const r = await Promise.all([suivant(s1), suivant(s2), suivant(A)]);
  assert.equal(new Set(r.map((x) => x.bureau)).size, 3);
});

test('règles de décision', async () => {
  const bon = (await fiche(A, 1)).versions[0].id, sien = (await fiche(A, 4)).versions[0].id, sans = (await fiche(A, 3)).versions[0].id;
  assert.equal((await decider(s1, sien, 'valide')).s, 403);
  assert.equal((await decider(lekie, bon, 'valide')).s, 403);
  assert.equal((await decider(controleur, bon, 'valide')).s, 403);
  assert.equal((await decider(B, bon, 'valide')).s, 404);
  assert.equal((await decider(s1, sans, 'valide')).s, 400);
  assert.equal((await decider(s1, bon, 'rejete')).s, 400);
  ok(await decider(s1, bon, 'valide'), 201);
  assert.equal((await decider(s2, bon, 'rejete', { motif: 'Photo floue' })).s, 409);
  assert.equal((await total()).valides, 1); assert.equal((await total('valides')).recus, 1);
});

test('rejet : sort des totaux, revient au contrôleur, la correction repart en vérification', async () => {
  const avant = await total(), id = (await fiche(A, 2)).versions[0].id;
  ok(await decider(s1, id, 'rejete', { motif: 'Chiffres différents du PV' }), 201);
  assert.equal((await total()).recus, avant.recus - 1);
  const mien = ok(await appel('GET', '/parti/mes-bureaux', { jeton: controleur })).find((x) => x.code === code(2));
  assert.deepEqual(mien.rejetes, [S]);
  assert.equal((await fiche(controleur, 2)).verifications[0].motif, 'Chiffres différents du PV');
  const n = await envoyer(controleur, 2);
  assert.equal((await total()).recus, avant.recus);
  assert.equal((await decider(s1, id, 'valide', { vues: 1 })).s, 409);
  ok(await decider(s1, n, 'valide'), 201);
  // Une décision peut être revue ; l'ancienne reste dans l'historique.
  ok(await decider(s2, n, 'rejete', { vues: 1, motif: 'Mauvais bureau' }), 201);
  assert.deepEqual((await fiche(A, 2)).verifications.map((v) => v.decision), ['rejete', 'valide', 'rejete']);
});

test('compteurs des PV reçus, et décisions inaltérables en base', async () => {
  const { totaux } = ok(await appel('GET', `/parti/resultats/${S}`, { jeton: A }));
  assert.deepEqual([totaux.recus, totaux.valides, totaux.rejetes, totaux.aVerifier], [8, 1, 1, 6]);
  assert.deepEqual(ok(await appel('GET', `/parti/resultats/${S}?filtre=rejetes`, { jeton: A })).lignes.map((l) => [l.code, l.motifDecision]), [[code(2), 'Mauvais bureau']]);
  assert.equal((await b.app.query('SELECT * FROM verification')).rowCount, 0);
  assert.equal((await b.app.query('SELECT * FROM saisie_courante')).rowCount, 0);
  await assert.rejects(b.app.query('DELETE FROM verification'), /permission denied/);
});
