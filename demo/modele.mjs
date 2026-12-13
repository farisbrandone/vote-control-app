// Démonstration : tirages reproductibles. Les forces des listes viennent d'un hasard fondé sur leur nom, sans lien avec la réalité.
import commun from '../packages/commun/index.js';
import { execFile } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

export const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
export const PHOTOS = join(RACINE, 'data/photos-demo');
export const SERVEUR = process.env.DEMO_PG ?? 'postgres://vote:vote_dev@127.0.0.1:5460';
export const BASE = 'vote_demo';
const executer = promisify(execFile);

export function hasard(graine) {
  let a = createHash('sha256').update(graine).digest().readUInt32LE(0);
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const normale = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

/** Chiffres « vrais » d'un bureau : les mêmes à chaque appel. */
export function tirer(scrutin, b, listes) {
  const r = hasard(`${scrutin}|${b.code}`);
  const inscrits = Math.max(20, Math.min(500, b.inscrits + Math.round(normale(r) * 4)));
  const votants = Math.round(inscrits * Math.min(0.92, Math.max(0.25, 0.58 + normale(r) * 0.09))), nuls = Math.min(votants, Math.round(votants * r() * 0.05)), exprimes = votants - nuls;
  const poids = listes.map((l) => Math.exp(0.7 * normale(hasard(`${l.sigle}|${b.commune}`)) + 0.5 * normale(hasard(`${l.sigle}|${b.commune.slice(0, 11)}`)) + 0.25 * normale(r)));
  const total = poids.reduce((x, y) => x + y, 0), voix = poids.map((p) => Math.floor(exprimes * p / total));
  voix[poids.indexOf(Math.max(...poids))] += exprimes - voix.reduce((x, y) => x + y, 0);
  return { inscrits, votants, nuls, exprimes, voix };
}
export const alertes = (c, attendus) => commun.controler(c, attendus).map((a) => a.code);

/** PV de démonstration : volontairement différent du document officiel, et marqué SPECIMEN. */
export async function dessinerPv(cle, b, scrutin, listes, c) {
  const f = join(PHOTOS, cle);
  mkdirSync(dirname(f), { recursive: true });
  const g = [['Inscrits', c.inscrits], ['Votants', c.votants], ['Suffrages valablement exprimés', c.exprimes], ['Bulletins nuls', c.nuls]], v = listes.map((l, i) => [l.sigle, c.voix[i]]);
  const t = (x, y, taille, texte, plus = []) => [...plus, '-pointsize', String(taille), '-annotate', `+${x}+${y}`, String(texte).replace(/%/g, '%%')];
  const lignes = (l, y) => l.flatMap(([k, n], i) => [...t(90, y + i * 58, 34, k, ['-fill', '#222']), ...t(780, y + i * 58, 40, n, ['-fill', '#1d3f9a'])]);
  await executer('convert', ['-size', '1000x1400', 'xc:#f6f3ea', '-gravity', 'NorthWest', '-fill', '#b3261e', ...t(90, 60, 40, 'SPECIMEN - PV FICTIF DE DÉMONSTRATION'), '-fill', '#222', ...t(90, 140, 32, `${scrutin}`), ...t(90, 190, 32, `${b.nom} / ${b.lettre}`.slice(0, 48)), ...t(90, 236, 28, `${b.communeNom}, code ${b.code}`),
    '-fill', '#222', ...t(90, 330, 36, 'RÉCAPITULATIF'), ...lignes(g, 400), '-fill', '#222', ...t(90, 680, 36, 'SUFFRAGES OBTENUS'), ...lignes(v, 750), '-fill', '#222', ...t(90, 770 + v.length * 58, 34, 'Total'), ...t(780, 770 + v.length * 58, 40, c.voix.reduce((x, y) => x + y, 0)),
    '-rotate', (hasard(b.code)() * 2 - 1).toFixed(2), '-quality', '70', f]);
  const image = await readFile(f);
  return { octets: image.length, sha: createHash('sha256').update(image).digest('hex') };
}
