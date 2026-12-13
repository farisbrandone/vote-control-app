// Totaux, sièges, flux en direct.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { demarrer, ok, tel } from './outils.mjs';

const S = 'essai-legislatives', M = 'CMR.002.007', L = 'CMR.002.002';
let b, appel, A, B, sup;
before(async () => {
  b = await demarrer('vote_test_totaux', 4196); appel = b.appel;
  A = await b.demander('PA', 10); B = await b.demander('PB', 20); await b.activer();
  const [i] = ok(await b.inviter(A, { nom: 'Super Mfoundi', telephone: tel(12), role: 'superviseur', perimetre: M }), 201);
  sup = await b.accepter(i);
});
after(() => b?.arreter());
const totaux = async (j, q = '', s = S) => ok(await appel('GET', `/parti/totaux/${s}${q}`, { jeton: j }));
async function envoyer(jeton, bureau, voix, plus = {}) {
  const f = ok(await appel('GET', `/parti/scrutins/${S}/bureaux/${bureau}`, { jeton }));
  const exprimes = Object.values(voix).reduce((a, c) => a + c, 0);
  return ok(await appel('POST', '/parti/saisies', { jeton, corps: {
    id: randomUUID(), scrutin: S, bureau, base: f.versions.length, motif: 'Correction test', inscrits: f.bureau.inscrits, votants: exprimes + 2, nuls: 2, exprimes, confirme: true,
    voix: f.listes.map((l) => ({ liste: l.id, voix: voix[l.sigle] ?? 0 })), saisiLe: new Date().toISOString(), ...plus } }), 201);
}

test('cumul sur la dernière version, à tous les niveaux', async () => {
  await envoyer(A, '002.007.006-0119', { RDPC: 10, MRC: 5 });
  await envoyer(A, '002.007.006-0119', { RDPC: 40, MRC: 60 });
  await envoyer(A, '002.007.001-0001', { RDPC: 50, PCRN: 10 });
  const t = await totaux(A, `?territoire=${M}`);
  assert.equal(t.total.recus, 2); assert.equal(t.total.bureaux, 2477); assert.equal(t.total.exprimes, 160); assert.equal(t.total.votants, 164);
  assert.deepEqual(Object.fromEntries(Object.entries(t.total.voix).filter(([, n]) => n)), { RDPC: 90, MRC: 60, PCRN: 10 });
  assert.equal(t.enfants.find((e) => e.code === `${M}.006`).voix.MRC, 60);
  assert.equal((await totaux(A)).enfants.find((e) => e.code === 'CMR.002').voix.RDPC, 90);
  const c = await totaux(A, `?territoire=${M}.006`);
  assert.equal(c.enfants.length, 371); assert.equal(c.enfants[0].voix.MRC, 60);
  assert.deepEqual(t.evolution.at(-1).voix.RDPC, 90); assert.equal(t.evolution.at(-1).recus, 2);
});

test('sièges : circonscription complète seulement, Lekié séparée', async () => {
  const t = await totaux(A, `?territoire=${M}`);
  assert.deepEqual(t.sieges.map((s) => [s.nom, s.total, s.methode, s.sieges]), [['Mfoundi', 7, 'majorite_absolue', { RDPC: 7 }]]);
  assert.deepEqual((await totaux(A, `?territoire=${M}.006`)).sieges, []);
  assert.deepEqual((await totaux(A, `?territoire=${L}`)).sieges.map((s) => s.nom), ['Lekié-Est', 'Lekié-Ouest']);
  assert.equal((await totaux(A)).sieges.reduce((s, c) => s + c.total, 0), 28);
});

test('option « sans les PV à vérifier »', async () => {
  await envoyer(A, '002.007.001-0002', { RDPC: 100 }, { exprimes: 90, votants: 92 });
  assert.equal((await totaux(A, `?territoire=${M}`)).total.voix.RDPC, 190);
  assert.equal((await totaux(A, `?territoire=${M}`)).total.aVerifier, 1);
  assert.equal((await totaux(A, `?territoire=${M}&filtre=coherents`)).total.voix.RDPC, 90);
});

test('cloisonnement et périmètre, y compris après mise en mémoire', async () => {
  assert.equal((await totaux(B, `?territoire=${M}`)).total.recus, 0);
  assert.equal((await appel('GET', `/parti/totaux/${S}?territoire=${L}`, { jeton: sup })).s, 403);
  assert.equal((await appel('GET', `/parti/totaux/${S}?territoire=CMR.002`, { jeton: sup })).s, 403);
  assert.equal((await totaux(sup)).total.bureaux, 2477);
});

test('flux : prévient le parti concerné, pas les autres', async () => {
  const ecoute = async (jeton) => {
    const c = new AbortController(), recu = [];
    const r = await fetch('http://127.0.0.1:4196/parti/flux', { headers: { authorization: `Bearer ${jeton}` }, signal: c.signal });
    (async () => { for await (const x of r.body) recu.push(Buffer.from(x).toString()); })().catch(() => {});
    return { recu, fin: () => c.abort() };
  };
  const a = await ecoute(A), z = await ecoute(B);
  await new Promise((r) => setTimeout(r, 300));
  await envoyer(A, '002.007.001-0003', { PSG: 7 });
  await new Promise((r) => setTimeout(r, 1500));
  assert.match(a.recu.join(''), /data: saisie/); assert.doesNotMatch(z.recu.join(''), /saisie/);
  a.fin(); z.fin();
  assert.equal((await totaux(A, `?territoire=${M}`)).total.voix.PSG, 7);
});
