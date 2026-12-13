// Page publique : publication par les partis et saisie citoyenne.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { demarrer, MDP, ok, tel } from './outils.mjs';

const S = 'essai-municipales', Y6 = 'CMR.002.007.006', code = (n) => `002.007.006-${String(n).padStart(4, '0')}`;
const jpeg = (n) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, n]), Buffer.alloc(2000, n)]);
let b, appel, A, gens = [], listes;
before(async () => {
  b = await demarrer('vote_test_public', 4193); appel = b.appel;
  A = await b.demander('PA', 10); await b.activer();
  for (let i = 0; i < 9; i++) gens.push(ok(await appel('POST', '/citoyens', { ip: `10.1.0.${i}`, corps: { nom: `Citoyen ${i}`, telephone: tel(100 + i), motDePasse: MDP } }), 201).jeton);
});
after(() => b?.arreter());
const regler = (scrutin, pub, communesPilotes = []) => appel('PATCH', `/plateforme/scrutins/${scrutin}`, { jeton: b.plateforme, corps: { public: pub, communesPilotes } });
const lire = (source, q = '', s = S) => appel('GET', `/public/totaux/${s}/${source}${q}`);
const corps = (n, premiere = 60) => ({ id: randomUUID(), scrutin: S, bureau: code(n), inscrits: 331, votants: 102, nuls: 2, exprimes: 100, confirme: n >= 10, voix: listes.map((l, i) => ({ liste: l.id, voix: [premiere, 100 - premiere][i] ?? 0 })) });
const contribuer = (j, c) => appel('POST', '/citoyens/contributions', { jeton: j, corps: c });
const etat = async (n) => (await b.owner.query('SELECT statut, concordantes FROM bureau_citoyen WHERE scrutin = $1 AND bureau = $2', [S, code(n)])).rows[0];

test('fermé par défaut', async () => {
  assert.deepEqual(ok(await appel('GET', '/public/scrutins')), []);
  assert.equal((await lire('PA')).s, 404); assert.equal((await lire('citoyens')).s, 404);
  assert.equal((await appel('GET', `/citoyens/scrutins/${S}/bureaux/${code(1)}`, { jeton: gens[0] })).s, 404);
  for (const j of [A, gens[0]]) assert.equal((await appel('PATCH', `/plateforme/scrutins/${S}`, { jeton: j, corps: { public: true, communesPilotes: [] } })).s, 403);
  assert.equal((await regler(S, true, ['ZZZ'])).s, 400);
});

test('un parti choisit de publier, puis retire', async () => {
  const f = ok(await appel('GET', `/parti/scrutins/${S}/bureaux/${code(1)}`, { jeton: A })); listes = f.listes;
  ok(await appel('POST', '/parti/saisies', { jeton: A, corps: { ...corps(1), base: 0, saisiLe: new Date().toISOString() } }), 201);
  ok(await regler(S, true, [Y6]), 204);
  assert.equal((await lire('PA')).s, 404);
  const publier = (filtre) => appel('PUT', `/parti/publications/${S}`, { jeton: A, corps: { filtre } });
  ok(await publier('valides'), 204);
  assert.equal(ok(await lire('PA')).total.recus, 0);
  ok(await publier('coherents'), 204);
  const t = ok(await lire('PA', `?territoire=${Y6}`));
  assert.equal(t.total.recus, 1);
  assert.ok(!('sieges' in t) && !('aVerifier' in t.total) && !('valides' in t.enfants[0]));
  assert.equal((await lire('PA', '?territoire=ZZZ')).s, 404);
  ok(await publier(null), 204);
  assert.equal((await lire('PA')).s, 404);
  assert.equal((await appel('PUT', `/parti/publications/${S}`, { jeton: gens[0], corps: { filtre: 'valides' } })).s, 403);
});

test('citoyen : commune pilote seulement, pas de membre de parti, saisie à l’aveugle', async () => {
  assert.equal((await appel('GET', `/citoyens/scrutins/${S}/bureaux/002.007.001-0001`, { jeton: gens[0] })).s, 403);
  assert.equal((await appel('GET', `/citoyens/scrutins/${S}/bureaux/${code(5)}`, { jeton: A })).s, 403);
  assert.equal((await appel('GET', `/citoyens/scrutins/${S}/bureaux/${code(5)}`)).s, 401);
  ok(await contribuer(gens[1], corps(5)), 201);
  assert.equal(ok(await appel('GET', `/citoyens/scrutins/${S}/bureaux/${code(5)}`, { jeton: gens[0] })).etat, null);
  assert.equal(ok(await appel('GET', `/citoyens/scrutins/${S}/bureaux/${code(5)}`, { jeton: gens[1] })).etat.contributions, 1);
  assert.equal((await contribuer(gens[0], { ...corps(5), exprimes: 90 })).s, 422);
});

test('concordant : 4 personnes et une photo, pas une personne quatre fois', async () => {
  const ids = [];
  for (const i of [1, 1, 1, 1]) ids.push(ok(await contribuer(gens[i], corps(6)), 201).id);
  assert.equal((await etat(6)).concordantes, 1);
  for (const i of [2, 3, 4]) ok(await contribuer(gens[i], corps(6)), 201);
  assert.deepEqual(await etat(6), { statut: 'en_cours', concordantes: 4 });
  assert.equal(ok(await lire('citoyens')).total.recus, 0);
  assert.equal((await appel('PUT', `/citoyens/contributions/${ids[3]}/photo`, { jeton: gens[2], image: jpeg(1) })).s, 404);
  ok(await appel('PUT', `/citoyens/contributions/${ids[3]}/photo`, { jeton: gens[1], image: jpeg(1) }));
  assert.equal((await etat(6)).statut, 'concordant');
  const t = ok(await lire('citoyens', `?territoire=${Y6}`));
  assert.equal(t.total.recus, 1); assert.equal(t.total.voix[listes[0].sigle], 60);
});

test('versions différentes : le bureau redevient divergent', async () => {
  for (const i of [5, 6]) ok(await contribuer(gens[i], corps(6, 30)), 201);
  assert.equal((await etat(6)).statut, 'concordant');
  ok(await contribuer(gens[7], corps(6, 30)), 201);
  assert.equal((await etat(6)).statut, 'divergent');
});

test('même photo refusée, 3 bureaux au plus par personne, même en envois simultanés', async () => {
  const c = ok(await contribuer(gens[8], corps(10)), 201);
  assert.equal((await appel('PUT', `/citoyens/contributions/${c.id}/photo`, { jeton: gens[8], image: jpeg(1) })).s, 409);
  const r = await Promise.all([11, 12, 13, 14].map((n) => contribuer(gens[8], corps(n))));
  assert.deepEqual(r.map((x) => x.s).sort(), [201, 201, 403, 403]);
});

test('comparaison et fiche de bureau : accord, désaccord, rien de plus', async () => {
  const B2 = await b.demander('PB', 20); await b.activer();
  const saisir = async (j, n, premiere, base = 0) => ok(await appel('POST', '/parti/saisies', { jeton: j, corps: { ...corps(n, premiere), base, motif: 'Correction', confirme: true, saisiLe: new Date().toISOString() } }), 201);
  await saisir(A, 20, 60); await saisir(A, 21, 60); await saisir(B2, 20, 60); await saisir(B2, 21, 55); await saisir(B2, 22, 50);
  const comparer = async () => ok(await appel('GET', `/public/comparaison/${S}?territoire=${Y6}`));
  for (const j of [A, B2]) ok(await appel('PUT', `/parti/publications/${S}`, { jeton: j, corps: { filtre: 'coherents' } }), 204);
  const c = await comparer();
  assert.deepEqual(c.sources.map((x) => x.source), ['PA', 'PB', 'citoyens']);
  assert.deepEqual([c.communs, c.identiques, c.differents], [2, 1, 1]);
  assert.deepEqual(c.liste.map((x) => [x.code, x.sources]), [[code(21), ['PA', 'PB']]]);
  const f = ok(await appel('GET', `/public/bureaux/${S}/${code(21)}`));
  assert.deepEqual(f.sources.map((x) => [x.source, x.voix[listes[0].sigle]]), [['PA', 60], ['PB', 55]]);
  assert.deepEqual(Object.keys(f.sources[0]).sort(), ['exprimes', 'inscrits', 'nuls', 'source', 'voix', 'votants']);
  // Un parti qui retire sa publication disparaît aussitôt, partout.
  ok(await appel('PUT', `/parti/publications/${S}`, { jeton: B2, corps: { filtre: null } }), 204);
  assert.equal((await comparer()).communs, 0);
  assert.deepEqual(ok(await appel('GET', `/public/bureaux/${S}/${code(21)}`)).sources.map((x) => x.source), ['PA']);
  assert.equal((await appel('GET', `/public/bureaux/${S}/ZZZ`)).s, 404);
  assert.equal((await appel('GET', `/public/bureaux/municipales-2027/${code(21)}`)).s, 404);
  assert.equal(ok(await appel('GET', `/public/recherche/${S}?q=${code(21)}`))[0].code, code(21));
});

test('modération : écarter une saisie ou une personne, puis rétablir', async () => {
  const J = b.plateforme, mod = (corpsM, j = J) => appel('POST', '/plateforme/moderation', { jeton: j, corps: { personne: false, ecarter: true, motif: 'Chiffres inventés', ...corpsM } });
  for (const j of [A, gens[0]]) { assert.equal((await appel('GET', `/plateforme/moderation/${S}`, { jeton: j })).s, 403); assert.equal((await mod({ contribution: randomUUID() }, j)).s, 403); }
  assert.equal((await mod({ contribution: randomUUID() })).s, 404);
  const l = ok(await appel('GET', `/plateforme/moderation/${S}`, { jeton: J }));
  assert.equal(l[0].code, code(6)); assert.equal(l[0].statut, 'divergent');
  const d = ok(await appel('GET', `/plateforme/moderation/${S}/${code(6)}`, { jeton: J }));
  assert.ok(!JSON.stringify(d).includes('Citoyen') && !JSON.stringify(d).includes('+237'));
  const autres = d.filter((x) => x.voix[listes[0].sigle] === 30);
  assert.equal(autres.length, 3); assert.equal(d.filter((x) => x.remplacee).length, 3);
  assert.equal((await mod({ contribution: autres[0].id, motif: '' })).s, 400);
  ok(await mod({ contribution: autres[0].id }), 204);
  assert.equal((await etat(6)).statut, 'concordant');
  assert.equal(ok(await appel('GET', `/public/bureaux/${S}/${code(6)}`)).ecartees, 1);
  ok(await mod({ contribution: autres[0].id, ecarter: false, motif: 'Erreur de ma part' }), 204);
  assert.equal((await etat(6)).statut, 'divergent');
  // Écarter une personne retire toutes ses saisies, dans tous les bureaux.
  const bon = d.find((x) => x.photo);
  ok(await mod({ contribution: bon.id, personne: true }), 204);
  assert.equal((await etat(6)).concordantes, 3);
  const { rows: [{ n }] } = await b.owner.query('SELECT count(*)::int AS n FROM contribution_ecartee e JOIN contribution c ON c.id = e.id WHERE c.auteur_id = $1', [bon.temoin]);
  assert.ok(n >= 5);
  ok(await appel('GET', `/plateforme/photos-citoyennes/${bon.id}`, { jeton: J }));
  assert.equal((await appel('GET', `/plateforme/photos-citoyennes/${bon.id}`, { jeton: A })).s, 403);
  await assert.rejects(b.app.query('UPDATE moderation SET ecarte = false'), /permission denied/);
});

test('base : contributions inaltérables et réglages protégés', async () => {
  await assert.rejects(b.app.query('DELETE FROM contribution'), /permission denied/);
  await assert.rejects(b.app.query(`UPDATE scrutin SET ferme = now()`), /permission denied/);
  ok(await regler(S, false), 204);
  assert.equal((await lire('citoyens')).s, 404);
});
