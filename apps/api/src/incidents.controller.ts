import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, ParseUUIDPipe, Post, Put, StreamableFile } from '@nestjs/common';
import { INCIDENTS } from '@vote/commun';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { Acces, Autoriser, Membre, Soi, Valider } from './acces';
import { Db, Requete } from './db';
import { Flux } from './flux';
import { exigerBureau } from './perimetre';
import { Stockage } from './stockage';

const Signalement = z.object({
  id: z.string().uuid(), scrutin: z.string().max(60), bureau: z.string().max(40),
  categorie: z.string().refine((c) => Object.hasOwn(INCIDENTS, c), 'Choisissez le type de fait.'),
  description: z.string().trim().min(10, 'Décrivez les faits en quelques mots.').max(3000, 'Description trop longue.'),
  mentionnePv: z.boolean(), survenuLe: z.string().datetime({ offset: true }),
});
const PHOTOS_MAX = 6;

@Controller('parti') @Autoriser('admin', 'superviseur', 'controleur')
export class IncidentsController {
  constructor(private readonly db: Db, private readonly stockage: Stockage, private readonly flux: Flux) {}

  private dans<R>(soi: Acces, fn: (q: Requete, m: Membre) => Promise<R>) {
    return this.db.dans({ parti: soi.membre!.partiId, utilisateur: soi.utilisateurId }, (q) => fn(q, soi.membre!));
  }

  @Post('incidents')
  async signaler(@Soi() soi: Acces, @Body(new Valider(Signalement)) d: z.infer<typeof Signalement>) {
    const r = await this.dans(soi, async (q, moi) => {
      await exigerBureau(q, moi, d.bureau);
      const [deja] = await q('SELECT id FROM incident WHERE id = $1 AND auteur_id = $2', [d.id, soi.utilisateurId]);
      if (deja) return deja;
      // Les faits ont lieu dans la journée, avant l'ouverture de la saisie des résultats.
      const [s] = await q(`SELECT 1 FROM scrutin WHERE id = $1 AND now() >= ouvre - interval '14 hours' AND now() < ferme`, [d.scrutin]);
      if (!s) throw new ForbiddenException("Le signalement n'est pas ouvert pour ce scrutin.");
      if (Date.parse(d.survenuLe) > Date.now() + 10 * 60_000) throw new BadRequestException("L'heure indiquée est dans le futur.");
      await q('INSERT INTO incident (id, parti_id, scrutin, bureau, auteur_id, categorie, description, mentionne_pv, survenu_le) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)',
        [d.id, moi.partiId, d.scrutin, d.bureau, soi.utilisateurId, d.categorie, d.description, d.mentionnePv, d.survenuLe]);
      await q('INSERT INTO journal (parti_id, auteur_id, action, detail) VALUES ($1, $2, $3, $4)', [moi.partiId, soi.utilisateurId, 'incident_signale', { scrutin: d.scrutin, bureau: d.bureau }]);
      return { id: d.id };
    });
    this.flux.annoncer(soi.membre!.partiId);
    return r;
  }

  @Put('incidents/:incident/photos/:id')
  async photo(@Soi() soi: Acces, @Param('incident', ParseUUIDPipe) incident: string, @Param('id', ParseUUIDPipe) id: string, @Body() image: unknown) {
    if (!Buffer.isBuffer(image) || image.length < 100 || image.readUInt16BE(0) !== 0xffd8) throw new BadRequestException('Photo illisible : image JPEG attendue.');
    const sha = createHash('sha256').update(image).digest();
    let ecrite = '';
    try {
      return await this.dans(soi, async (q, moi) => {
        const [i] = await q<{ scrutin: string }>('SELECT scrutin FROM incident WHERE id = $1 AND auteur_id = $2', [incident, soi.utilisateurId]);
        if (!i) throw new NotFoundException('Signalement introuvable.');
        const photos = await q<{ id: string; sha256: Buffer }>('SELECT id, sha256 FROM photo_incident WHERE incident_id = $1', [incident]);
        const deja = photos.find((p) => p.id === id);
        if (deja) { if (deja.sha256.equals(sha)) return { id }; throw new ConflictException('Cette photo a déjà été envoyée avec un autre contenu.'); }
        if (photos.length >= PHOTOS_MAX) throw new BadRequestException(`${PHOTOS_MAX} photos au maximum.`);
        const cle = `${moi.partiId}/${i.scrutin}/incidents/${id}.jpg`;
        await this.stockage.ecrire(cle, image); ecrite = cle;
        await q('INSERT INTO photo_incident (id, incident_id, parti_id, cle, octets, sha256) VALUES ($1, $2, $3, $4, $5, $6)', [id, incident, moi.partiId, cle, image.length, sha]);
        return { id };
      });
    } catch (e) {
      if (ecrite) await this.stockage.effacer(ecrite);
      if (['23505', 'EEXIST'].includes((e as { code?: string }).code ?? '')) throw new ConflictException('Cette photo est déjà en cours d’envoi. Réessayez.');
      throw e;
    }
  }

  @Get('scrutins/:scrutin/incidents')
  liste(@Soi() soi: Acces, @Param('scrutin') scrutin: string) {
    return this.dans(soi, (q, moi) => q(`SELECT i.id, i.bureau, s.nom || ' / ' || b.lettre AS nom, t.nom AS commune, i.categorie, i.description, i.mentionne_pv AS "mentionnePv",
        i.survenu_le AS "survenuLe", i.recu_le AS "recuLe", u.nom AS auteur, ARRAY(SELECT p.id FROM photo_incident p WHERE p.incident_id = i.id ORDER BY p.recu_le) AS photos
      FROM incident i JOIN bureau_vote b ON b.code = i.bureau JOIN site_vote s ON s.id = b.site_id JOIN territoire t ON t.code = s.commune JOIN utilisateur u ON u.id = i.auteur_id
      WHERE i.scrutin = $1 AND i.parti_id = $2 AND ($3::text IS NULL OR s.commune = $3 OR s.commune LIKE $3 || '.%') AND ($4::text IS NULL OR i.bureau = $4)
      ORDER BY i.recu_le DESC LIMIT 500`, [scrutin, moi.partiId, moi.territoire, moi.bureau]));
  }

  @Get('photos-incident/:id')
  async lire(@Soi() soi: Acces, @Param('id', ParseUUIDPipe) id: string) {
    const cle = await this.dans(soi, async (q, moi) => {
      const [p] = await q<{ cle: string; bureau: string }>('SELECT p.cle, i.bureau FROM photo_incident p JOIN incident i ON i.id = p.incident_id WHERE p.id = $1', [id]);
      if (!p) throw new NotFoundException('Photo introuvable.');
      await exigerBureau(q, moi, p.bureau);
      return p.cle;
    });
    return new StreamableFile(this.stockage.lire(cle), { type: 'image/jpeg', disposition: 'inline' });
  }
}
