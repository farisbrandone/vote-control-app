import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, HttpCode, NotFoundException, Param, Post } from '@nestjs/common';
import { GRAVES } from '@vote/commun';
import { z } from 'zod';
import { Acces, Autoriser, couvre, Membre, Soi, Valider } from './acces';
import { Db, Requete } from './db';
import { Flux } from './flux';

const Suivant = z.object({ passes: z.array(z.string().uuid()).max(500).default([]) });
const Decision = z.object({
  saisie: z.string().uuid(), decision: z.enum(['valide', 'rejete']), motif: z.string().trim().max(500).optional(),
  /** Nombre de décisions vues à l'écran : refuse d'écraser celle qu'un collègue vient de prendre. */
  vues: z.number().int().min(0),
}).refine((d) => d.decision === 'valide' || (d.motif?.length ?? 0) >= 5, 'Indiquez le motif du rejet : le contrôleur le verra.');

@Controller('parti') @Autoriser('admin', 'superviseur')
export class VerificationController {
  constructor(private readonly db: Db, private readonly flux: Flux) {}

  private dans<R>(soi: Acces, fn: (q: Requete, m: Membre) => Promise<R>) {
    return this.db.dans({ parti: soi.membre!.partiId, utilisateur: soi.utilisateurId }, (q) => fn(q, soi.membre!));
  }

  /** Prochain PV à examiner, réservé 5 minutes. Les PV incohérents d'abord, puis les plus anciens. */
  @Post('scrutins/:scrutin/a-verifier') @HttpCode(200)
  suivant(@Soi() soi: Acces, @Param('scrutin') scrutin: string, @Body(new Valider(Suivant)) d: z.infer<typeof Suivant>) {
    return this.dans(soi, async (q, moi) => {
      // Une sélection à la fois par parti : deux vérificateurs n'obtiennent jamais le même PV.
      await q(`SELECT pg_advisory_xact_lock(hashtext('a-verifier'), $1)`, [moi.partiId]);
      await q('DELETE FROM reservation WHERE auteur_id = $1 OR jusqua < now()', [soi.utilisateurId]);
      const l = await q<{ id: string; bureau: string; reste: number }>(`SELECT v.id, v.bureau, count(*) OVER ()::int AS reste
        FROM saisie_courante v JOIN bureau_vote b ON b.code = v.bureau JOIN site_vote s ON s.id = b.site_id
        WHERE v.scrutin = $1 AND v.parti_id = $2 AND v.decision IS NULL AND v.auteur_id <> $3
          AND ($4::text IS NULL OR s.commune = $4 OR s.commune LIKE $4 || '.%') AND v.id <> ALL ($5::uuid[])
          AND EXISTS (SELECT 1 FROM photo_pv p JOIN saisie x ON x.id = p.saisie_id WHERE x.parti_id = v.parti_id AND x.scrutin = v.scrutin AND x.bureau = v.bureau)
          AND NOT EXISTS (SELECT 1 FROM reservation r WHERE r.saisie_id = v.id)
        ORDER BY NOT v.alertes && $6::text[], v.recu_le, v.id LIMIT 1`, [scrutin, moi.partiId, soi.utilisateurId, moi.territoire, d.passes, GRAVES]);
      if (!l[0]) return { bureau: null, reste: 0 };
      await q(`INSERT INTO reservation VALUES ($1, $2, $3, now() + interval '5 minutes')`, [l[0].id, moi.partiId, soi.utilisateurId]);
      return { bureau: l[0].bureau, reste: l[0].reste };
    });
  }

  @Post('verifications')
  async decider(@Soi() soi: Acces, @Body(new Valider(Decision)) d: z.infer<typeof Decision>) {
    const r = await this.dans(soi, async (q, moi) => {
      await q('SELECT pg_advisory_xact_lock(hashtext($1))', [d.saisie]);
      const [v] = await q<{ scrutin: string; bureau: string; commune: string; auteur_id: number; courante: boolean; photos: number; decisions: number }>(`
        SELECT v.scrutin, v.bureau, s.commune, v.auteur_id,
          NOT EXISTS (SELECT 1 FROM saisie n WHERE n.parti_id = v.parti_id AND n.scrutin = v.scrutin AND n.bureau = v.bureau AND n.version > v.version) AS courante,
          (SELECT count(*) FROM photo_pv p JOIN saisie x ON x.id = p.saisie_id WHERE x.parti_id = v.parti_id AND x.scrutin = v.scrutin AND x.bureau = v.bureau)::int AS photos,
          (SELECT count(*) FROM verification k WHERE k.saisie_id = v.id)::int AS decisions
        FROM saisie v JOIN bureau_vote b ON b.code = v.bureau JOIN site_vote s ON s.id = b.site_id WHERE v.id = $1 AND v.parti_id = $2`, [d.saisie, moi.partiId]);
      if (!v) throw new NotFoundException('Saisie introuvable.');
      if (!couvre(moi.territoire, v.commune)) throw new ForbiddenException('Ce bureau est hors de votre périmètre.');
      if (v.auteur_id === soi.utilisateurId) throw new ForbiddenException('Vous avez saisi ce résultat : une autre personne doit le vérifier.');
      if (!v.courante) throw new ConflictException('Ce résultat vient d’être corrigé. Examinez la nouvelle version.');
      if (v.decisions !== d.vues) throw new ConflictException('Un collègue vient de se prononcer sur ce PV.');
      if (d.decision === 'valide' && !v.photos) throw new BadRequestException('Sans photo du PV, ce résultat ne peut pas être validé.');
      await q('INSERT INTO verification (saisie_id, parti_id, auteur_id, decision, motif) VALUES ($1, $2, $3, $4, $5)',
        [d.saisie, moi.partiId, soi.utilisateurId, d.decision, d.decision === 'rejete' ? d.motif : null]);
      await q('DELETE FROM reservation WHERE saisie_id = $1', [d.saisie]);
      await q('INSERT INTO journal (parti_id, auteur_id, action, detail) VALUES ($1, $2, $3, $4)',
        [moi.partiId, soi.utilisateurId, d.decision === 'valide' ? 'resultat_valide' : 'resultat_rejete', { scrutin: v.scrutin, bureau: v.bureau, motif: d.motif }]);
      return { decision: d.decision };
    });
    this.flux.annoncer(soi.membre!.partiId);
    return r;
  }
}
