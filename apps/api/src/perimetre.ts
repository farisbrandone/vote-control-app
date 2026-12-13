import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { couvre, Membre } from './acces';
import { Requete } from './db';

/** Un contrôleur affecté à un bureau n'a que celui-là ; sinon, les bureaux de son territoire. */
export const peutAgir = (m: Membre, b: { code: string; commune: string }) =>
  m.role === 'admin' || (m.bureau ? m.bureau === b.code : m.territoire !== null && couvre(m.territoire, b.commune));

export async function exigerBureau(q: Requete, moi: Membre, code: string) {
  const [b] = await q<{ code: string; commune: string }>('SELECT b.code, s.commune FROM bureau_vote b JOIN site_vote s ON s.id = b.site_id WHERE b.code = $1', [code]);
  if (!b) throw new NotFoundException('Bureau introuvable.');
  if (!peutAgir(moi, b)) throw new ForbiddenException('Ce bureau est hors de votre périmètre.');
  return b;
}
