// Comptes, rôles et cloisonnement. Prérequis : npm run db:up && npm run build -w @vote/api
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { demarrer, MDP, ok, tel } from './outils.mjs';

const YAOUNDE6 = 'CMR.002.007.006', MFOUNDI = 'CMR.002.007', LEKIE = 'CMR.002.002';
const BUREAU6 = '002.007.006-0119', BUREAU_LEKIE = '002.002.001-0001';
let b, appel, inviter, accepter, owner, app, plateforme, mdpPlateforme, A, B, idA;
before(async () => {
  b = await demarrer('vote_test', 4199);
  ({ appel, inviter, accepter, owner, app, plateforme, mdpPlateforme } = b);
  A = await b.demander('PA', 10); B = await b.demander('PB', 20);
});
after(() => b?.arreter());

test('un parti non validé ne peut rien faire, puis est activé par la plateforme', async () => {
  assert.equal((await inviter(A, { nom: 'X Y', telephone: tel(11), role: 'admin' })).s, 403);
  assert.equal((await appel('GET', '/plateforme/partis', { jeton: A })).s, 403);
  const partis = ok(await appel('GET', '/plateforme/partis', { jeton: plateforme }));
  idA = partis.find((p) => p.sigle === 'PA').id;
  for (const p of partis) ok(await appel('POST', `/plateforme/partis/${p.id}/decision`, { jeton: plateforme, corps: { statut: 'actif' } }), 201);
  assert.equal(ok(await appel('GET', '/moi', { jeton: A })).membre.statut, 'actif');
});

test('un second parti ne peut pas prendre un sigle actif', async () => {
  ok(await appel('POST', '/partis', { corps: { sigle: 'pa', parti: 'Faux', recepisse: 'REC-9', nom: 'Usurpateur', telephone: tel(30), motDePasse: MDP } }), 201);
  const faux = ok(await appel('GET', '/plateforme/partis', { jeton: plateforme })).find((p) => p.sigle === 'pa');
  assert.equal((await appel('POST', `/plateforme/partis/${faux.id}/decision`, { jeton: plateforme, corps: { statut: 'actif' } })).s, 409);
});

let superviseur, controleur;
test('invitation, acceptation et lien à usage unique', async () => {
  const [s, c] = ok(await inviter(A, { nom: 'Super Mfoundi', telephone: '670 00 00 12', role: 'superviseur', perimetre: MFOUNDI },
    { nom: 'Controle Six', telephone: tel(13), role: 'controleur', perimetre: BUREAU6 }), 201);
  assert.equal(s.telephone, tel(12));
  const lu = ok(await appel('POST', '/invitations/lire', { corps: { jeton: c.jeton } }));
  assert.equal(lu.sigle, 'PA'); assert.equal(lu.compteExistant, false);
  superviseur = await accepter(s); controleur = await accepter(c);
  assert.equal((await appel('POST', '/invitations/accepter', { corps: { jeton: c.jeton, nom: 'Voleur', motDePasse: MDP } })).s, 410);
});

test('le contrôleur ne voit que son bureau et aucune page de gestion', async () => {
  const b = ok(await appel('GET', '/parti/mes-bureaux', { jeton: controleur }));
  assert.deepEqual(b.map((x) => x.code), [BUREAU6]);
  for (const c of ['/parti/equipe', '/parti/couverture', '/parti/journal']) assert.equal((await appel('GET', c, { jeton: controleur })).s, 403, c);
  assert.equal((await inviter(controleur, { nom: 'X Y', telephone: tel(99), role: 'controleur', perimetre: BUREAU6 })).s, 403);
});

test('le superviseur reste dans son département', async () => {
  const essai = (role, perimetre) => inviter(superviseur, { nom: 'Nouveau', telephone: tel(14), role, perimetre });
  assert.equal((await essai('controleur', BUREAU_LEKIE)).s, 400);
  assert.equal((await essai('controleur', LEKIE)).s, 400);
  assert.equal((await essai('superviseur', YAOUNDE6)).s, 400);
  assert.equal((await essai('admin')).s, 400);
  ok(await essai('controleur', YAOUNDE6), 201);
  assert.equal((await appel('GET', `/parti/couverture?parent=${LEKIE}`, { jeton: superviseur })).s, 403);
  assert.equal((await appel('GET', `/parti/couverture?parent=CMR.002`, { jeton: superviseur })).s, 403);
  const p = ok(await appel('GET', '/parti/perimetres?q=batchenga', { jeton: superviseur }));
  assert.equal(p.territoires.length + p.bureaux.length, 0);
  const chef = ok(await appel('GET', '/parti/equipe', { jeton: A })).membres.find((m) => m.role === 'admin');
  assert.equal((await appel('DELETE', `/parti/membres/${chef.id}`, { jeton: superviseur })).s, 403);
});

test('couverture : le bureau affecté est compté', async () => {
  const l = ok(await appel('GET', `/parti/couverture?parent=${MFOUNDI}`, { jeton: A }));
  assert.equal(l.find((t) => t.code === YAOUNDE6).couverts, 1);
  assert.equal(l.find((t) => t.code === YAOUNDE6).bureaux, 371);
  assert.equal(ok(await appel('GET', `/parti/couverture?parent=${MFOUNDI}`, { jeton: B })).reduce((s, t) => s + t.couverts, 0), 0);
});

test('un parti ne voit ni ne modifie rien chez un autre', async () => {
  const eqA = ok(await appel('GET', '/parti/equipe', { jeton: A }));
  const eqB = ok(await appel('GET', '/parti/equipe', { jeton: B }));
  assert.equal(eqA.membres.length, 3); assert.equal(eqB.membres.length, 1); assert.equal(eqB.invitations.length, 0);
  for (const m of eqA.membres) {
    assert.equal((await appel('DELETE', `/parti/membres/${m.id}`, { jeton: B })).s, 404);
    assert.equal((await appel('POST', `/parti/membres/${m.id}/mot-de-passe`, { jeton: B })).s, 404);
  }
  assert.equal((await appel('DELETE', `/parti/invitations/${eqA.invitations[0].id}`, { jeton: B })).s, 404);
  assert.equal((await appel('GET', '/parti/equipe', { jeton: plateforme })).s, 403);
});

test('la base refuse aussi, même si une requête oublie le filtre', async () => {
  for (const t of ['membre', 'invitation', 'journal']) assert.equal((await app.query(`SELECT * FROM ${t}`)).rowCount, 0, t);
  await app.query(`SELECT set_config('app.parti', $1, false)`, [String(idA)]);
  const ids = new Set((await app.query('SELECT parti_id FROM membre')).rows.map((r) => r.parti_id));
  assert.deepEqual([...ids], [idA]);
  await assert.rejects(app.query(`INSERT INTO journal (parti_id, auteur_id, action) VALUES (${idA + 1}, 1, 'x')`), /row-level security/);
  await assert.rejects(app.query('DELETE FROM journal'), /permission denied/);
  await assert.rejects(app.query('UPDATE journal SET action = $1', ['x']), /permission denied/);
  await assert.rejects(app.query('UPDATE utilisateur SET plateforme = true'), /permission denied/);
});

test('import en lot : tout ou rien, avec le numéro de ligne', async () => {
  const bon = { nom: 'Bonne Ligne', telephone: tel(40), role: 'controleur', perimetre: YAOUNDE6 };
  const r = await inviter(A, bon, { ...bon, telephone: 'abc' }, bon, { ...bon, telephone: tel(41), perimetre: 'ZZZ' });
  assert.equal(r.s, 400);
  assert.deepEqual(r.d.erreurs.map((e) => e.ligne), [2, 3, 4]);
  assert.equal((await owner.query('SELECT 1 FROM invitation WHERE telephone = $1', [tel(40)])).rowCount, 0);
});

test('mot de passe oublié, puis retrait immédiat', async () => {
  const m = ok(await appel('GET', '/parti/equipe', { jeton: superviseur })).membres.find((x) => x.role === 'controleur');
  const { jeton } = ok(await appel('POST', `/parti/membres/${m.id}/mot-de-passe`, { jeton: superviseur }), 201);
  ok(await appel('POST', '/mot-de-passe', { corps: { jeton, motDePasse: 'nouveau-secret' } }), 204);
  assert.equal((await appel('GET', '/moi', { jeton: controleur })).s, 401);
  assert.equal((await appel('POST', '/mot-de-passe', { corps: { jeton, motDePasse: 'nouveau-secret' } })).s, 410);
  const c = ok(await appel('POST', '/connexion', { corps: { telephone: tel(13), motDePasse: 'nouveau-secret' } })).jeton;
  ok(await appel('DELETE', `/parti/membres/${m.id}`, { jeton: superviseur }), 204);
  assert.equal((await appel('GET', '/moi', { jeton: c })).s, 401);
  // La personne peut ensuite rejoindre un autre parti, avec son mot de passe actuel seulement.
  const [i] = ok(await inviter(B, { nom: 'Transfuge', telephone: tel(13), role: 'controleur', perimetre: BUREAU_LEKIE }), 201);
  assert.equal((await appel('POST', '/invitations/accepter', { corps: { jeton: i.jeton, nom: 'Transfuge', motDePasse: 'faux-mot' } })).s, 401);
  const t = ok(await appel('POST', '/invitations/accepter', { corps: { jeton: i.jeton, nom: 'Transfuge', motDePasse: 'nouveau-secret' } })).jeton;
  assert.equal(ok(await appel('GET', '/moi', { jeton: t })).membre.sigle, 'PB');
});

test('une personne ne peut pas être dans deux partis, ni un administrateur de plateforme dans un parti', async () => {
  const [x, y] = ok(await inviter(B, { nom: 'Super Mfoundi', telephone: tel(12), role: 'admin' }, { nom: 'Admin P', telephone: tel(1), role: 'admin' }), 201);
  assert.equal((await appel('POST', '/invitations/accepter', { corps: { jeton: x.jeton, nom: 'Super', motDePasse: MDP } })).s, 409);
  assert.equal((await appel('POST', '/invitations/accepter', { corps: { jeton: y.jeton, nom: 'Admin', motDePasse: MDP } })).s, 401);
  assert.equal((await appel('POST', '/invitations/accepter', { corps: { jeton: y.jeton, nom: 'Admin', motDePasse: mdpPlateforme } })).s, 409);
});

test('lien expiré, parti suspendu, sessions et tentatives limitées', async () => {
  const [i] = ok(await inviter(A, { nom: 'Trop Tard', telephone: tel(50), role: 'admin' }), 201);
  await owner.query(`UPDATE invitation SET expire_le = now() - interval '1 minute' WHERE telephone = $1`, [tel(50)]);
  assert.equal((await appel('POST', '/invitations/lire', { corps: { jeton: i.jeton } })).s, 410);
  assert.equal((await appel('POST', `/plateforme/partis/${idA}/decision`, { jeton: plateforme, corps: { statut: 'suspendu' } })).s, 400);
  ok(await appel('POST', `/plateforme/partis/${idA}/decision`, { jeton: plateforme, corps: { statut: 'suspendu', motif: 'Vérification' } }), 201);
  assert.equal((await appel('GET', '/parti/equipe', { jeton: A })).s, 403);
  const r = await appel('POST', '/connexion', { corps: { telephone: tel(20), motDePasse: MDP } });
  assert.match(r.cookie, /HttpOnly; SameSite=Lax/);
  ok(await appel('POST', '/deconnexion', { jeton: r.d.jeton }), 204);
  assert.equal((await appel('GET', '/moi', { jeton: r.d.jeton })).s, 401);
  let s; for (let n = 0; n < 11; n++) s = (await appel('POST', '/connexion', { ip: '10.9.9.9', corps: { telephone: tel(20), motDePasse: 'faux' } })).s;
  assert.equal(s, 429);
  ok(await appel('POST', '/connexion', { ip: '10.0.0.2', corps: { telephone: tel(20), motDePasse: MDP } }));
});
