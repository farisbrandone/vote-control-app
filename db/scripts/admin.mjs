// Crée un administrateur de la plateforme (il valide les partis, sans voir leurs équipes).
// Usage : npm run admin:create -- "+2376XXXXXXXX" "Nom complet"
import { randomBytes, scryptSync } from 'node:crypto';
import pg from 'pg';

const [telephone, nom] = process.argv.slice(2);
if (!/^\+[1-9]\d{7,14}$/.test(telephone ?? '') || !nom) {
  console.error('Usage : npm run admin:create -- "+2376XXXXXXXX" "Nom complet"');
  process.exit(1);
}
const motDePasse = randomBytes(9).toString('base64url');
const sel = randomBytes(16);
const hash = `${sel.toString('hex')}:${scryptSync(motDePasse, sel, 64).toString('hex')}`;
const db = new pg.Client({ connectionString: process.env.OWNER_DATABASE_URL ?? 'postgres://vote:vote_dev@127.0.0.1:5460/vote' });
await db.connect();
const r = await db.query(
  'INSERT INTO utilisateur (telephone, nom, mot_de_passe, plateforme) VALUES ($1, $2, $3, true) ON CONFLICT DO NOTHING', [telephone, nom, hash]);
await db.end();
if (!r.rowCount) { console.error('Ce numéro a déjà un compte.'); process.exit(1); }
console.log(`Compte créé pour ${telephone}\nMot de passe provisoire : ${motDePasse}\nChangez-le après la première connexion.`);
