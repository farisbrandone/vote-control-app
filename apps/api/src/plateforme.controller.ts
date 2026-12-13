import { Body, ConflictException, Controller, Get, NotFoundException, Param, ParseIntPipe, Post } from '@nestjs/common';
import { z } from 'zod';
import { Acces, Autoriser, Soi, Valider } from './acces';
import { Db } from './db';

const Decision = z.object({ statut: z.enum(['actif', 'refuse', 'suspendu']), motif: z.string().trim().max(500).optional() })
  .refine((d) => d.statut === 'actif' || (d.motif?.length ?? 0) >= 5, 'Indiquez le motif : le parti le verra.');

/** Validation des partis. Ne donne aucun accès à leurs équipes ni à leurs données. */
@Controller('plateforme') @Autoriser('plateforme')
export class PlateformeController {
  constructor(private readonly db: Db) {}

  @Get('partis')
  partis() {
    return this.db.query(`SELECT p.id, p.sigle, p.nom, p.recepisse, p.statut, p.motif, p.cree_le AS "creeLe", u.nom AS contact, u.telephone
      FROM parti p JOIN utilisateur u ON u.id = p.contact_id ORDER BY p.statut, p.cree_le`);
  }

  @Post('partis/:id/decision')
  async decider(@Param('id', ParseIntPipe) id: number, @Body(new Valider(Decision)) d: z.infer<typeof Decision>, @Soi() soi: Acces) {
    return this.db.dans({ parti: id }, async (q) => {
      const [p] = await q<{ sigle: string; statut: string }>('SELECT sigle, statut FROM parti WHERE id = $1 FOR UPDATE', [id]);
      if (!p) throw new NotFoundException('Parti introuvable.');
      const [pris] = await q(`SELECT 1 FROM parti WHERE upper(sigle) = upper($1) AND id <> $2 AND statut IN ('actif', 'suspendu')`, [p.sigle, id]);
      if (pris && d.statut !== 'refuse') throw new ConflictException(`Un parti actif utilise déjà le sigle ${p.sigle}.`);
      await q('UPDATE parti SET statut = $2, motif = $3, decide_le = now(), decide_par = $4 WHERE id = $1',
        [id, d.statut, d.statut === 'actif' ? null : d.motif, soi.utilisateurId]);
      await q(`INSERT INTO journal (parti_id, auteur_id, action, detail) VALUES ($1, $2, 'decision_plateforme', $3)`,
        [id, soi.utilisateurId, { de: p.statut, vers: d.statut, motif: d.motif }]);
      return { id, statut: d.statut };
    });
  }
}
