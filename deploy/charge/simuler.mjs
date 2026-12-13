// Simule la soirée électorale. Usage : node deploy/charge/simuler.mjs https://DOMAINE SECRET [envois/s=60] [secondes=60] [écrans=40]
// Chaque contrôleur ouvre son bureau, envoie ses chiffres puis une photo de 300 Ko. Les écrans suivent les totaux en direct.
import { randomBytes, randomUUID } from 'node:crypto';

const [url, secret, debit = 60, duree = 60, ecrans = 40] = process.argv.slice(2).map((x, i) => (i > 1 ? Number(x) : x));
const jeton = (n) => `charge-${secret}-${n}`, SCRUTIN = 'essai-municipales';
const image = (n) => { const b = randomBytes(300_000); b.writeUInt16BE(0xffd8, 0); b.writeUInt32BE(n, 4); return b; };
const temps = {}, erreurs = {};
async function appel(nom, n, chemin, methode = 'GET', corps) {
  const t = performance.now();
  try {
    const r = await fetch(`${url}/api${chemin}`, { method: methode, body: corps instanceof Buffer ? corps : corps && JSON.stringify(corps),
      headers: { authorization: `Bearer ${jeton(n)}`, ...(corps && { 'content-type': corps instanceof Buffer ? 'image/jpeg' : 'application/json' }) }, signal: AbortSignal.timeout(60_000) });
    const d = await r.json();
    if (!r.ok) throw new Error(`${r.status} ${d.message}`);
    (temps[nom] ??= []).push(performance.now() - t);
    return d;
  } catch (e) { const k = `${nom} : ${e.cause?.code ?? e.message}`; erreurs[k] = (erreurs[k] ?? 0) + 1; return null; }
}
async function controleur(n) {
  const [b] = (await appel('mes bureaux', n, '/parti/mes-bureaux')) ?? [];
  const f = b && await appel('ouvrir un bureau', n, `/parti/scrutins/${SCRUTIN}/bureaux/${b.code}`);
  if (!f) return false;
  const voix = f.listes.map((l) => ({ liste: l.id, voix: Math.floor(Math.random() * 40) })), exprimes = voix.reduce((s, v) => s + v.voix, 0), id = randomUUID();
  if (!await appel('envoyer les chiffres', n, '/parti/saisies', 'POST', { id, scrutin: SCRUTIN, bureau: b.code, base: f.versions.length, motif: 'Test de charge', inscrits: Math.max(exprimes + 3, f.bureau.inscrits), votants: exprimes + 3, nuls: 3, exprimes, voix, confirme: true, saisiLe: new Date().toISOString() })) return false;
  return !!await appel('envoyer une photo', n, `/parti/saisies/${id}/photos/${randomUUID()}`, 'PUT', image(n));
}
let fini = false;
async function ecran(n) {
  const c = new AbortController();
  let nouveau = true;
  fetch(`${url}/api/parti/flux`, { headers: { authorization: `Bearer ${jeton(n)}` }, signal: c.signal }).then(async (r) => { for await (const x of r.body) if (Buffer.from(x).includes('saisie')) nouveau = true; }).catch(() => {});
  while (!fini) {
    if (nouveau) { nouveau = false; await appel('écran en direct', n, `/parti/totaux/${SCRUTIN}${n % 2 ? '' : '?territoire=CMR.002.007'}`); }
    await new Promise((ok) => setTimeout(ok, 3000));
  }
  c.abort();
}
const suivis = Array.from({ length: ecrans }, (_, i) => ecran(i + 1)), envois = [], total = Math.min(6363, debit * duree), depart = performance.now();
for (let i = 0; i < total; i++) {
  const attente = depart + (i / debit) * 1000 - performance.now();
  if (attente > 0) await new Promise((ok) => setTimeout(ok, attente));
  envois.push(controleur(51 + i));
}
const reussis = (await Promise.all(envois)).filter(Boolean).length, s = (performance.now() - depart) / 1000;
fini = true; await Promise.all(suivis);
console.log(`\n${reussis}/${total} PV complets en ${s.toFixed(0)} s, soit ${(reussis / s).toFixed(0)} par seconde (visé : ${debit})`);
const q = (l, p) => Math.round(l[Math.min(l.length - 1, Math.floor(l.length * p))]);
console.table(Object.fromEntries(Object.entries(temps).map(([k, l]) => { l.sort((a, b) => a - b); return [k, { appels: l.length, 'médiane ms': q(l, 0.5), '95 % ms': q(l, 0.95), 'max ms': q(l, 1) }]; })));
console.log(Object.keys(erreurs).length ? erreurs : 'Aucune erreur');
process.exit(reussis === total ? 0 : 1);
