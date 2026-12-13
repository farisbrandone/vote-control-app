import {
  BadRequestException, CanActivate, createParamDecorator, ExecutionContext, ForbiddenException, Injectable, PipeTransform,
  SetMetadata, UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { z, ZodTypeAny } from 'zod';
import { Db } from './db';
import { empreinte } from './securite';

export type Role = 'admin' | 'superviseur' | 'controleur';
export type Membre = {
  id: number; partiId: number; sigle: string; parti: string; statut: string; motif: string | null;
  role: Role; territoire: string | null; bureau: string | null; perimetre: string | null;
};
export type Acces = { utilisateurId: number; nom: string; telephone: string; plateforme: boolean; membre: Membre | null; jeton: string };

export const COOKIE = 'vc_session';
export function lireJeton(entetes: Record<string, string | string[] | undefined>) {
  const auth = String(entetes.authorization ?? '');
  if (auth.startsWith('Bearer ')) return auth.slice(7);
  return new RegExp(`(?:^|; )${COOKIE}=([\\w-]+)`).exec(String(entetes.cookie ?? ''))?.[1];
}

/** `plateforme` : administrateur de la plateforme. Rôles : membre d'un parti ACTIF. Sans argument : être connecté. */
export const Autoriser = (...roles: (Role | 'plateforme')[]) => SetMetadata('roles', roles);
export const Soi = createParamDecorator((_: unknown, c: ExecutionContext): Acces => c.switchToHttp().getRequest().acces);

@Injectable()
export class Garde implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly db: Db) {}

  async canActivate(c: ExecutionContext) {
    const roles = this.reflector.getAllAndOverride<(Role | 'plateforme')[] | undefined>('roles', [c.getHandler(), c.getClass()]);
    if (!roles) return true;
    const req = c.switchToHttp().getRequest();
    const jeton = lireJeton(req.headers);
    const acces = jeton && (await chargerAcces(this.db, jeton));
    if (!acces) throw new UnauthorizedException('Connectez-vous pour continuer.');
    req.acces = acces;
    if (!roles.length) return true;
    if (roles.includes('plateforme')) {
      if (acces.plateforme) return true;
    } else if (acces.membre && roles.includes(acces.membre.role)) {
      if (acces.membre.statut === 'actif') return true;
      throw new ForbiddenException("Votre parti n'est pas encore actif sur la plateforme.");
    }
    throw new ForbiddenException("Votre rôle ne permet pas cette action.");
  }
}

async function chargerAcces(db: Db, jeton: string): Promise<Acces | null> {
  const [u] = await db.query<{ id: number; nom: string; telephone: string; plateforme: boolean }>(
    `SELECT u.id, u.nom, u.telephone, u.plateforme FROM session s JOIN utilisateur u ON u.id = s.utilisateur_id
     WHERE s.jeton_hash = $1 AND s.expire_le > now()`, [empreinte(jeton)]);
  if (!u) return null;
  const [membre] = await db.dans({ utilisateur: u.id }, (q) => q<Membre>(
    `SELECT m.id, m.parti_id AS "partiId", p.sigle, p.nom AS parti, p.statut, p.motif, m.role, m.territoire, m.bureau,
            coalesce(t.nom, s.nom || ' / ' || b.lettre) AS perimetre
     FROM membre m JOIN parti p ON p.id = m.parti_id LEFT JOIN territoire t ON t.code = m.territoire
     LEFT JOIN bureau_vote b ON b.code = m.bureau LEFT JOIN site_vote s ON s.id = b.site_id
     WHERE m.utilisateur_id = $1 AND m.actif`, [u.id]));
  return { utilisateurId: u.id, nom: u.nom, telephone: u.telephone, plateforme: u.plateforme, membre: membre ?? null, jeton };
}

/** Un périmètre couvre un territoire s'il est égal à lui ou l'un de ses parents. `null` = tout le pays. */
export const couvre = (perimetre: string | null, code: string) => !perimetre || code === perimetre || code.startsWith(perimetre + '.');

export class Valider<T extends ZodTypeAny> implements PipeTransform {
  constructor(private readonly schema: T) {}
  transform(v: unknown): z.infer<T> {
    const r = this.schema.safeParse(v);
    if (r.success) return r.data;
    throw new BadRequestException(r.error.issues[0].message);
  }
}

const texte = (champ: string, max = 120) => z.string({ required_error: `${champ} : champ obligatoire.` }).trim()
  .min(2, `${champ} : trop court.`).max(max, `${champ} : trop long.`);
/** Accepte 6XXXXXXXX, 237…, 00237… ou +… ; renvoie toujours le format international. */
export const telephone = z.string({ required_error: 'Téléphone : champ obligatoire.' }).transform((v, c) => {
  let t = v.replace(/[\s.()-]/g, '').replace(/^00/, '+');
  if (/^[26]\d{8}$/.test(t)) t = '+237' + t;
  else if (/^237\d{9}$/.test(t)) t = '+' + t;
  if (!/^\+[1-9]\d{7,14}$/.test(t)) {
    c.addIssue({ code: 'custom', message: 'Numéro de téléphone invalide. Exemple : 677 12 34 56.' });
    return z.NEVER;
  }
  return t;
});
export const motDePasse = z.string({ required_error: 'Mot de passe : champ obligatoire.' })
  .min(8, 'Le mot de passe doit contenir au moins 8 caractères.').max(200, 'Mot de passe trop long.');
export { texte };
