// Lance la démonstration sur http://127.0.0.1:3200 (adresse distincte de l'appli réelle : sessions et données séparées).
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { BASE, PHOTOS, RACINE, SERVEUR } from './modele.mjs';

const web = join(RACINE, 'apps/web'), next = join(RACINE, 'node_modules/next/dist/bin/next'), envWeb = { ...process.env, DIST_DIR: '.next-demo', API_URL: 'http://127.0.0.1:4200', NEXT_PUBLIC_DEMO: '1' };
const c = new pg.Client({ connectionString: `${SERVEUR}/postgres` }); await c.connect();
const existe = (await c.query('SELECT 1 FROM pg_database WHERE datname = $1', [BASE])).rowCount; await c.end();
const faire = (cmd, args, o = {}) => { if (spawnSync(cmd, args, { cwd: RACINE, stdio: 'inherit', ...o }).status) process.exit(1); };
if (!existe) faire('node', ['demo/creer.mjs']);
if (!existsSync(join(web, '.next-demo/BUILD_ID'))) faire('node', [next, 'build'], { cwd: web, env: envWeb });
const api = { ...process.env, DATABASE_URL: `${SERVEUR.replace('vote:vote_dev', 'vote_app:vote_app_dev')}/${BASE}`, PHOTOS_DIR: PHOTOS, PORT: '4200' };
const enfants = [spawn('node', ['apps/api/dist/main.js'], { cwd: RACINE, env: api, stdio: ['ignore', 'ignore', 'inherit'] }), spawn('node', [next, 'start', '-p', '3200', '-H', '127.0.0.1'], { cwd: web, env: envWeb, stdio: ['ignore', 'ignore', 'inherit'] }), spawn('node', ['demo/direct.mjs'], { cwd: RACINE, stdio: 'inherit' })];
const fin = () => { enfants.forEach((e) => e.kill()); process.exit(0); };
process.on('SIGINT', fin); process.on('SIGTERM', fin);
console.log('\nDémonstration : http://127.0.0.1:3200   (Ctrl+C pour arrêter)');
