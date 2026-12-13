// Base jetable + API réelle. Fichiers exécutés un par un : le rôle vote_app est commun à toutes les bases du serveur.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';

const SERVEUR = process.env.TEST_PG ?? 'postgres://vote:vote_dev@127.0.0.1:5460';
export const MDP = 'motdepasse-test';
export const tel = (n) => `+23767000${String(n).padStart(4, '0')}`;
export const ok = (r, s = 200) => { assert.equal(r.s, s, JSON.stringify(r.d)); return r.d; };

export async function demarrer(nom, port) {
  const racine = new pg.Client({ connectionString: `${SERVEUR}/postgres` });
  await racine.connect();
  await racine.query(`DROP DATABASE IF EXISTS ${nom} WITH (FORCE)`);
  await racine.query(`CREATE DATABASE ${nom}`);
  await racine.end();
  const OWNER = `${SERVEUR}/${nom}`, APP = OWNER.replace('vote:vote_dev', 'vote_app:vote_app_dev'), url = `http://127.0.0.1:${port}`;
  const photos = mkdtempSync(join(tmpdir(), 'vote-photos-'));
  const env = { ...process.env, OWNER_DATABASE_URL: OWNER, DATABASE_URL: APP, PORT: String(port), PHOTOS_DIR: photos };
  const imp = spawnSync('node', ['db/scripts/import.mjs'], { env, encoding: 'utf8' });
  assert.equal(imp.status, 0, imp.stderr);
  const adm = spawnSync('node', ['db/scripts/admin.mjs', tel(1), 'Admin Plateforme'], { env, encoding: 'utf8' });
  const mdpPlateforme = /provisoire : (\S+)/.exec(adm.stdout)[1];
  const api = spawn('node', ['apps/api/dist/main.js'], { env, stdio: ['ignore', 'ignore', 'inherit'] });
  let prete = false;
  for (let i = 0; i < 450 && !prete; i++) { try { await fetch(url + '/moi'); prete = true; } catch { await new Promise((r) => setTimeout(r, 200)); } }
  if (!prete) { api.kill('SIGKILL'); throw new Error("L'API de test n'a pas démarré en 90 s"); }
  const owner = new pg.Client({ connectionString: OWNER }); await owner.connect();
  const app = new pg.Client({ connectionString: APP }); app.on('error', () => {}); await app.connect();

  async function appel(methode, chemin, { jeton, corps, ip, image } = {}) {
    const r = await fetch(url + chemin, {
      method: methode,
      headers: {
        ...(corps && { 'content-type': 'application/json' }), ...(image && { 'content-type': 'image/jpeg' }),
        ...(jeton && { authorization: `Bearer ${jeton}` }), 'x-forwarded-for': ip ?? '10.0.0.1',
      },
      body: image ?? (corps && JSON.stringify(corps)),
    });
    if (r.headers.get('content-type') === 'image/jpeg') return { s: r.status, d: Buffer.from(await r.arrayBuffer()) };
    const t = await r.text();
    return { s: r.status, d: t ? JSON.parse(t) : null, cookie: r.headers.get('set-cookie') };
  }
  const plateforme = ok(await appel('POST', '/connexion', { corps: { telephone: tel(1), motDePasse: mdpPlateforme } })).jeton;
  return {
    appel, owner, app, plateforme, mdpPlateforme, photos,
    inviter: (jeton, ...invitations) => appel('POST', '/parti/invitations', { jeton, corps: { invitations } }),
    accepter: async (i) => ok(await appel('POST', '/invitations/accepter', { corps: { jeton: i.jeton, nom: i.nom, motDePasse: MDP } })).jeton,
    demander: async (sigle, n) => ok(await appel('POST', '/partis', { corps: { sigle, parti: `Parti ${sigle}`, recepisse: 'REC-1', nom: `Chef ${sigle}`, telephone: tel(n), motDePasse: MDP } }), 201).jeton,
    activer: async () => { for (const p of ok(await appel('GET', '/plateforme/partis', { jeton: plateforme }))) ok(await appel('POST', `/plateforme/partis/${p.id}/decision`, { jeton: plateforme, corps: { statut: 'actif' } }), 201); },
    arreter: async () => { await owner.end(); await app.end(); api.kill(); rmSync(photos, { recursive: true, force: true }); },
  };
}
