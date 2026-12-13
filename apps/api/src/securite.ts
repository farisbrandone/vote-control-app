import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const deriver = promisify(scrypt) as (m: string, sel: Buffer, n: number) => Promise<Buffer>;

export async function hacher(motDePasse: string) {
  const sel = randomBytes(16);
  return `${sel.toString('hex')}:${(await deriver(motDePasse, sel, 64)).toString('hex')}`;
}
// Compte inexistant : on calcule quand même, pour que la durée ne révèle rien.
const LEURRE = `${'00'.repeat(16)}:${'00'.repeat(64)}`;
export async function verifier(motDePasse: string, stocke = LEURRE) {
  const [sel, hash] = stocke.split(':').map((x) => Buffer.from(x, 'hex'));
  return timingSafeEqual(await deriver(motDePasse, sel, 64), hash);
}

/** Seule l'empreinte est stockée : une fuite de la base ne donne aucun lien ni session utilisable. */
export const empreinte = (jeton: string) => createHash('sha256').update(jeton).digest();
export const nouveauJeton = () => randomBytes(24).toString('base64url');

/** Limite par clé, en mémoire. Suffisant pour une instance ; passer à Redis s'il y en a plusieurs. */
export class Limiteur {
  private readonly vus = new Map<string, { n: number; fin: number }>();
  constructor(private readonly max: number, private readonly ms: number) {}
  bloque(cle: string) {
    const v = this.vus.get(cle);
    return !!v && v.fin > Date.now() && v.n >= this.max;
  }
  compter(cle: string) {
    const t = Date.now();
    if (this.vus.size > 10_000) for (const [k, v] of this.vus) if (v.fin <= t) this.vus.delete(k);
    const v = this.vus.get(cle);
    if (!v || v.fin <= t) this.vus.set(cle, { n: 1, fin: t + this.ms });
    else v.n++;
  }
  oublier(cle: string) { this.vus.delete(cle); }
}
