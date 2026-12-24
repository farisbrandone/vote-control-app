// Saisie des résultats et photos de PV.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { demarrer, ok, tel } from './outils.mjs';

const BUREAU = '002.007.006-0119', AUTRE = '002.007.006-0120', LEKIE = '002.002.001-0001', S = 'essai-municipales';
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(5000, 7)]);
let b, appel, A, B, controleur, superviseur, sups, listes;

before(async () => {
  b = await demarrer('vote_test_saisie', 4197); appel = b.appel;
  A = await b.demander('PA', 10); B = await b.demander('PB', 20); await b.activer();
  const [c, s, l] = ok(await b.inviter(A, { nom: 'Contro Leur', telephone: tel(11), role: 'controleur', perimetre: BUREAU },
    { nom: 'Super Viseur', telephone: tel(12), role: 'superviseur', perimetre: 'CMR.002.007' }, { nom: 'Super Lekie', telephone: tel(13), role: 'superviseur', perimetre: 'CMR.002.002' }), 201);
  controleur = await b.accepter(c); superviseur = await b.accepter(s); sups = await b.accepter(l);
  listes = (await fiche(controleur)).listes;
});
after(() => b?.arreter());

const fiche = async (jeton, bureau = BUREAU, s = S) => ok(await appel('GET', `/parti/scrutins/${s}/bureaux/${bureau}`, { jeton }));
/** 331 inscrits, 200 votants, 10 nuls, 190 exprimés : tout à la première liste sauf 40 à la deuxième. */
const pv = (plus = {}) => ({
  id: randomUUID(), scrutin: S, bureau: BUREAU, base: 0, inscrits: 331, votants: 200, nuls: 10, exprimes: 190,
  voix: listes.map((l, i) => ({ liste: l.id, voix: [150, 40][i] ?? 0 })), saisiLe: new Date().toISOString(), ...plus,
});
const envoyer = (jeton, corps) => appel('POST', '/parti/saisies', { jeton, corps });

test('référentiel : 858 listes municipales, Lekié coupée en deux aux législatives', async () => {
  const q = async (s) => (await b.owner.query(`SELECT count(*)::int AS n FROM liste l JOIN circonscription c ON c.id = l.circonscription_id WHERE c.scrutin = $1`, [s])).rows[0].n;
  assert.equal(await q('municipales-2027'), 858); assert.equal(await q('legislatives-2027'), 33);
  assert.equal((await fiche(sups, LEKIE, 'essai-legislatives')).bureau.circonscriptionNom, 'Lekié-Est');
  assert.ok(listes.length >= 2);
});

test('périmètre : hors de son bureau, rien', async () => {
  for (const [j, bureau] of [[controleur, AUTRE], [sups, BUREAU]]) {
    assert.equal((await appel('GET', `/parti/scrutins/${S}/bureaux/${bureau}`, { jeton: j })).s, 403);
    assert.equal((await envoyer(j, pv({ bureau }))).s, 403);
  }
  assert.equal((await appel('GET', `/parti/resultats/${S}`, { jeton: controleur })).s, 403);
});

test('scrutin réel fermé avant le 7 février', async () => {
  const f = await fiche(controleur, BUREAU, 'municipales-2027');
  assert.equal(f.scrutin.ouvert, false);
  assert.equal((await envoyer(controleur, pv({ scrutin: 'municipales-2027', voix: f.listes.map((l, i) => ({ liste: l.id, voix: i ? 0 : 190 })) }))).s, 403);
});

test('chiffres incohérents : signalés, puis acceptés si confirmés', async () => {
  const faux = pv({ bureau: AUTRE, exprimes: 180, votants: 400 });
  const r = await envoyer(superviseur, faux);
  assert.equal(r.s, 422);
  assert.deepEqual(r.d.alertes.map((a) => a.code), ['somme_voix', 'votants_total', 'votants_inscrits']);
  ok(await envoyer(superviseur, { ...faux, confirme: true }), 201);
  assert.deepEqual((await fiche(superviseur, AUTRE)).versions[0].alertes, ['somme_voix', 'votants_total', 'votants_inscrits']);
});

test('voix manquantes, négatives ou en double refusées', async () => {
  const p = pv();
  assert.equal((await envoyer(controleur, { ...p, voix: p.voix.slice(1) })).s, 409);
  assert.equal((await envoyer(controleur, { ...p, voix: [p.voix[0], ...p.voix.slice(0, -1)] })).s, 409);
  assert.equal((await envoyer(controleur, { ...p, nuls: -1 })).s, 400);
  assert.equal((await envoyer(controleur, { ...p, voix: p.voix.map((v) => ({ ...v, voix: 1.5 })) })).s, 400);
});

let premiere;
test('envoi, renvoi sans doublon, photo', async () => {
  premiere = pv({ position: { lat: 3.83, lon: 11.47, precision: 12 } });
  assert.equal(ok(await envoyer(controleur, premiere), 201).version, 1);
  assert.equal(ok(await envoyer(controleur, premiere), 201).version, 1);
  const id = randomUUID(), url = `/parti/saisies/${premiere.id}/photos/${id}`;
  ok(await appel('PUT', url, { jeton: controleur, image: JPEG })); ok(await appel('PUT', url, { jeton: controleur, image: JPEG }));
  assert.equal((await appel('PUT', url, { jeton: controleur, image: Buffer.concat([JPEG, JPEG]) })).s, 409);
  assert.equal((await appel('PUT', `/parti/saisies/${premiere.id}/photos/${randomUUID()}`, { jeton: controleur, image: Buffer.alloc(500, 1) })).s, 400);
  // Photo trop lourde : refusée (413), ou connexion coupée par le serveur avant la fin de l'envoi.
  const lourde = await appel('PUT', `/parti/saisies/${premiere.id}/photos/${randomUUID()}`, { jeton: controleur, image: Buffer.concat([JPEG, Buffer.alloc(5e6)]) }).catch((e) => ({ s: e.cause?.code }));
  assert.ok([413, 'EPIPE', 'ECONNRESET'].includes(lourde.s), String(lourde.s));
  const f = await fiche(controleur);
  assert.equal(f.versions.length, 1); assert.equal(f.photos.length, 1);
  assert.ok(JPEG.equals(ok(await appel('GET', `/parti/photos/${id}`, { jeton: superviseur }))));
  assert.equal(readdirSync(b.photos, { recursive: true }).filter((x) => x.endsWith('.jpg')).length, 1);
  for (const j of [B, sups]) assert.notEqual((await appel('GET', `/parti/photos/${id}`, { jeton: j })).s, 200);
  assert.equal((await appel('GET', `/parti/photos/${id}`)).s, 401);
});

test('correction : motif exigé, ancienne version gardée, conflit détecté', async () => {
  assert.equal((await envoyer(superviseur, pv())).s, 409);
  assert.equal((await envoyer(superviseur, pv({ base: 1 }))).s, 400);
  assert.equal(ok(await envoyer(superviseur, pv({ base: 1, motif: 'Chiffre mal lu' })), 201).version, 2);
  assert.equal((await envoyer(controleur, pv({ base: 1, motif: 'Trop tard' }))).s, 409);
  const course = await Promise.all([1, 2, 3].map(() => envoyer(superviseur, pv({ base: 2, motif: 'Envoi simultané' }))));
  assert.deepEqual(course.map((r) => r.s).sort(), [201, 409, 409]);
  assert.deepEqual((await fiche(controleur)).versions.map((v) => v.version), [3, 2, 1]);
});

test('résultats : dernière version seulement, limités au périmètre et au parti', async () => {
  const r = ok(await appel('GET', `/parti/resultats/${S}`, { jeton: superviseur }));
  assert.deepEqual(r.totaux, { bureaux: 2477, recus: 2, alertes: 1, aVerifier: 2, rejetes: 0, valides: 0, sansPhoto: 1 });
  assert.equal(r.lignes.find((l) => l.code === BUREAU).version, 3);
  assert.deepEqual(ok(await appel('GET', `/parti/resultats/${S}?filtre=sans-photo`, { jeton: A })).lignes.map((l) => l.code), [AUTRE]);
  assert.equal(ok(await appel('GET', `/parti/resultats/${S}`, { jeton: B })).totaux.recus, 0);
  assert.equal(ok(await appel('GET', `/parti/resultats/${S}`, { jeton: sups })).totaux.recus, 0);
  assert.equal((await fiche(B)).versions.length, 0);
});

test('la base cloisonne et rend les saisies inaltérables', async () => {
  for (const t of ['saisie', 'saisie_voix', 'photo_pv']) {
    assert.equal((await b.app.query(`SELECT * FROM ${t}`)).rowCount, 0, t);
    await assert.rejects(b.app.query(`DELETE FROM ${t}`), /permission denied/);
  }
  await assert.rejects(b.app.query('UPDATE saisie SET votants = 0'), /permission denied/);
  await assert.rejects(b.app.query('UPDATE saisie_voix SET voix = 0'), /permission denied/);
});

test('paquet hors ligne : limité au périmètre, avec les listes et la version en cours', async () => {
  const p = ok(await appel('GET', '/parti/hors-ligne', { jeton: controleur }));
  assert.deepEqual(p.bureaux.map((x) => x.code), [BUREAU]);
  assert.equal(p.bureaux[0].versions[S], 3);
  const c = p.circonscriptions.find((x) => x.id === p.bureaux[0].circonscriptions[S]);
  assert.deepEqual(c.listes.map((l) => l.id), listes.map((l) => l.id));
  assert.equal(ok(await appel('GET', '/parti/hors-ligne', { jeton: superviseur })).complet, false);
});
