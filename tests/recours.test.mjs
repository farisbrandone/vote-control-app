// Incidents et dossier de recours en PDF.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { demarrer, ok, tel } from './outils.mjs';

const S = 'essai-legislatives', KIM = 'CMR.002.004', code = (c, n) => `002.004.00${c}-${String(n).padStart(4, '0')}`;
// JPEG valide de 8 × 8 pixels.
const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAAIAAgBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAA//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AN//Z', 'base64');
let b, appel, A, B, controleur, sup, commune, circ;
before(async () => {
  b = await demarrer('vote_test_recours', 4194); appel = b.appel;
  A = await b.demander('PA', 10); B = await b.demander('PB', 20); await b.activer();
  const i = ok(await b.inviter(A, { nom: 'Contro Leur', telephone: tel(11), role: 'controleur', perimetre: code(1, 1) }, { nom: 'Super Kim', telephone: tel(12), role: 'superviseur', perimetre: KIM },
    { nom: 'Super Commune', telephone: tel(13), role: 'superviseur', perimetre: KIM + '.001' }), 201);
  [controleur, sup, commune] = [await b.accepter(i[0]), await b.accepter(i[1]), await b.accepter(i[2])];
  for (const [n, rdpc, jcp, ex] of [[1, 60, 40, 100], [2, 80, 20, 100], [3, 10, 70, 95]]) {
    const f = ok(await appel('GET', `/parti/scrutins/${S}/bureaux/${code(1, n)}`, { jeton: sup }));
    const id = randomUUID(), v = { RDPC: rdpc, 'JOUVENCE-JCP': jcp };
    ok(await appel('POST', '/parti/saisies', { jeton: sup, corps: { id, scrutin: S, bureau: code(1, n), base: 0, inscrits: f.bureau.inscrits, votants: ex, nuls: 0, exprimes: ex, confirme: true, voix: f.listes.map((l) => ({ liste: l.id, voix: v[l.sigle] })), saisiLe: new Date().toISOString() } }), 201);
    ok(await appel('PUT', `/parti/saisies/${id}/photos/${randomUUID()}`, { jeton: sup, image: JPEG }));
  }
});
after(() => b?.arreter());

const fait = (plus = {}) => ({ id: randomUUID(), scrutin: S, bureau: code(1, 1), categorie: 'pv_refuse', description: 'Le président a refusé de remettre la copie du PV.', mentionnePv: false, survenuLe: new Date().toISOString(), ...plus });
const signaler = (jeton, corps) => appel('POST', '/parti/incidents', { jeton, corps });

test('signalement : périmètre, contrôles, renvoi sans doublon, photo', async () => {
  const f = fait();
  ok(await signaler(controleur, f), 201); ok(await signaler(controleur, f), 201);
  assert.equal((await signaler(controleur, fait({ bureau: code(1, 2) }))).s, 403);
  assert.equal((await signaler(controleur, fait({ categorie: 'constructor' }))).s, 400);
  assert.equal((await signaler(controleur, fait({ description: 'court' }))).s, 400);
  assert.equal((await signaler(controleur, fait({ survenuLe: new Date(Date.now() + 3600e3).toISOString() }))).s, 400);
  assert.equal((await signaler(controleur, fait({ scrutin: 'legislatives-2027' }))).s, 403);
  const p = randomUUID();
  ok(await appel('PUT', `/parti/incidents/${f.id}/photos/${p}`, { jeton: controleur, image: JPEG }));
  assert.equal((await appel('PUT', `/parti/incidents/${f.id}/photos/${randomUUID()}`, { jeton: B, image: JPEG })).s, 404);
  ok(await appel('GET', `/parti/photos-incident/${p}`, { jeton: sup }));
  assert.equal((await appel('GET', `/parti/photos-incident/${p}`, { jeton: B })).s, 404);
  assert.equal(ok(await appel('GET', `/parti/scrutins/${S}/incidents`, { jeton: sup })).length, 1);
  assert.equal(ok(await appel('GET', `/parti/scrutins/${S}/incidents`, { jeton: B })).length, 0);
  await assert.rejects(b.app.query('DELETE FROM incident'), /permission denied/);
});

test('synthèse : écart, bureaux signalés, circonscription entière seulement', async () => {
  const r = ok(await appel('GET', `/parti/recours/${S}`, { jeton: sup }));
  assert.equal(r.circonscriptions.length, 1);
  circ = r.circonscriptions[0];
  // 150 à 130 ; signalés : le bureau 1 (incident) et le 3 (somme des voix ≠ exprimés).
  assert.deepEqual([circ.nom, circ.recus, circ.ecart, circ.signales, circ.voixSignalees, circ.incidents, circ.incoherents], ['Mbam-et-Kim', 3, 20, 2, 195, 1, 1]);
  assert.equal(ok(await appel('GET', `/parti/recours/${S}`, { jeton: commune })).circonscriptions.length, 0);
  assert.equal((await appel('GET', `/parti/recours/${S}`, { jeton: controleur })).s, 403);
});

async function pdf(jeton, q = '') {
  const r = await fetch(`http://127.0.0.1:4194/parti/recours/${S}/${circ.id}/dossier.pdf${q}`, { headers: { authorization: `Bearer ${jeton}` } });
  if (r.status !== 200) return { s: r.status };
  const d = join(tmpdir(), 'vote-recours-test'); mkdirSync(d, { recursive: true });
  const f = join(d, 'd.pdf'); writeFileSync(f, Buffer.from(await r.arrayBuffer()));
  return { s: 200, texte: spawnSync('pdftotext', ['-layout', f, '-'], { encoding: 'utf8' }).stdout, infos: spawnSync('pdfinfo', [f], { encoding: 'utf8' }).stdout, f };
}

test('dossier : contenu, incidence, annexes et accès', async () => {
  const r = await pdf(sup);
  assert.equal(r.s, 200);
  for (const x of ['ESSAI', '72 heures', 'Écart entre RDPC et JOUVENCE-JCP : 20 voix', 'bureaux signalés : 195', 'dépassent', 'Copie du PV refusée', 'a refusé de remettre', `Annexe ${code(1, 1)}`, `Annexe ${code(1, 3)}`, 'Empreinte SHA-256'])
    assert.ok(r.texte.includes(x), `absent : ${x}`);
  assert.ok(!r.texte.includes(`Annexe ${code(1, 2)}`));
  assert.ok((await pdf(sup, '?tous=1')).texte.includes(`Annexe ${code(1, 2)}`));
  assert.ok(!(await pdf(sup, '?photos=0')).texte.includes('Empreinte'));
  for (const j of [commune, controleur]) assert.equal((await pdf(j)).s, 403);
  assert.ok(!r.texte.includes('Contro Leur') && r.texte.includes('Représentant 1'));
  assert.ok((await pdf(sup, '?noms=1')).texte.includes('Contro Leur'));
  // Un autre parti obtient un dossier vide, jamais les données de PA.
  const vide = await pdf(B);
  assert.ok(!vide.texte.includes('a refusé de remettre') && !vide.texte.includes('Annexe'));
});

test('téléchargements interrompus : la place est rendue', async () => {
  for (let i = 0; i < 6; i++) {
    const c = new AbortController();
    const r = await fetch(`http://127.0.0.1:4194/parti/recours/${S}/${circ.id}/dossier.pdf?tous=1`, { headers: { authorization: `Bearer ${sup}` }, signal: c.signal });
    assert.equal(r.status, 200, `essai ${i}`);
    c.abort(); await new Promise((ok) => setTimeout(ok, 400));
  }
  assert.equal((await pdf(sup)).s, 200);
});
