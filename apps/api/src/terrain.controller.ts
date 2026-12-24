import { BadRequestException, Body, ConflictException, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { Acces, Autoriser, couvre, Soi, texte, Valider } from './acces';
import { Db } from './db';
import { exigerBureau } from './perimetre';

const Gps = z.object({ lat: z.number().min(1.5).max(13.2), lon: z.number().min(8.3).max(16.3), precision: z.number().min(0).max(1e5) });
const Ajout = Gps.extend({
  commune: z.string().max(40), site: texte('Nom du lieu de vote', 120), lettre: z.string().trim().regex(/^[A-Z]{1,2}$/, 'Lettre du bureau : A, B, C…'),
  inscrits: z.number().int().min(0).max(500, 'Un bureau compte 500 inscrits au maximum.'), ressorts: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
});
const PRECISION_MAX = 100;

@Controller('parti') @Autoriser('admin', 'superviseur', 'controleur')
export class TerrainController {
  constructor(private readonly db: Db) {}

  /** Position relevée sur place. Elle déplace le site seule s'il n'était placé qu'à la commune, sinon avec un second relevé concordant. */
  @Post('bureaux/:code/position')
  async positionner(@Soi() soi: Acces, @Param('code') code: string, @Body(new Valider(Gps)) d: z.infer<typeof Gps>) {
    if (d.precision > PRECISION_MAX) throw new BadRequestException(`Position trop imprécise (${Math.round(d.precision)} m). Sortez à découvert et réessayez.`);
    const moi = soi.membre!;
    return this.db.dans({ parti: moi.partiId }, async (q) => {
      await exigerBureau(q, moi, code);
      const [{ site, commune, loin }] = await q<{ site: number; commune: string; loin: boolean }>(`SELECT s.id AS site, s.commune,
          NOT EXISTS (SELECT 1 FROM territoire t WHERE t.code = s.commune AND ST_DWithin(t.geom::geography, ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography, 3000)) AS loin
        FROM bureau_vote b JOIN site_vote s ON s.id = b.site_id WHERE b.code = $1`, [code, d.lon, d.lat]);
      if (loin) throw new BadRequestException("Cette position est hors de la commune du bureau. Relevez-la sur place, au bureau de vote.");
      await q(`INSERT INTO position_relevee (site_id, auteur_id, parti_id, geom, precision_m) VALUES ($1, $2, $3, ST_SetSRID(ST_MakePoint($4, $5), 4326), $6)
        ON CONFLICT (site_id, auteur_id) DO UPDATE SET geom = excluded.geom, precision_m = excluded.precision_m, le = now()`, [site, soi.utilisateurId, moi.partiId, d.lon, d.lat, d.precision]);
      const [{ etat }] = await q<{ etat: string }>('SELECT appliquer_positions($1) AS etat', [site]);
      await q('INSERT INTO journal (parti_id, auteur_id, action, detail) VALUES ($1, $2, $3, $4)', [moi.partiId, soi.utilisateurId, 'position_relevee', { bureau: code, commune }]);
      return { etat };
    });
  }

  /** Sites déjà connus près d'une position : à proposer avant de créer un bureau, pour éviter les doublons. */
  @Get('sites-proches')
  proches(@Query('lat') lat: string, @Query('lon') lon: string) {
    const p = Gps.pick({ lat: true, lon: true }).safeParse({ lat: Number(lat), lon: Number(lon) });
    if (!p.success) throw new BadRequestException('Position invalide.');
    return this.db.query(`SELECT s.id, s.nom, t.nom AS commune, s.commune AS "communeCode", s.precision, round(ST_Distance(s.geom::geography, x.g::geography))::int AS distance,
        (SELECT array_agg(b.code || ' ' || b.lettre ORDER BY b.numero) FROM bureau_vote b WHERE b.site_id = s.id) AS bureaux
      FROM site_vote s JOIN territoire t ON t.code = s.commune, (SELECT ST_SetSRID(ST_MakePoint($1, $2), 4326) AS g) x
      WHERE ST_DWithin(s.geom::geography, x.g::geography, 800) ORDER BY s.geom <-> x.g LIMIT 8`, [p.data.lon, p.data.lat]);
  }

  /** Bureau absent de la liste ELECAM : créé « provisoire », avec la position du téléphone. */
  @Post('bureaux') @Autoriser('admin', 'superviseur')
  async ajouter(@Soi() soi: Acces, @Body(new Valider(Ajout)) d: z.infer<typeof Ajout>) {
    const moi = soi.membre!;
    if (d.precision > PRECISION_MAX) throw new BadRequestException(`Position trop imprécise (${Math.round(d.precision)} m). Ajoutez le bureau depuis le lieu de vote.`);
    if (!couvre(moi.territoire, d.commune)) throw new BadRequestException('Cette commune est hors de votre périmètre.');
    const [dedans] = await this.db.query<{ ok: boolean }>(`SELECT ST_DWithin(geom::geography, ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography, 3000) AS ok FROM territoire WHERE code = $1 AND niveau = 3`, [d.commune, d.lon, d.lat]);
    if (!dedans) throw new BadRequestException('Commune inconnue.');
    if (!dedans.ok) throw new BadRequestException("Vous n'êtes pas dans cette commune. Ajoutez le bureau depuis le lieu de vote.");
    try {
      return await this.db.dans({ parti: moi.partiId }, async (q) => {
        const [{ code }] = await q<{ code: string }>('SELECT ajouter_bureau($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) AS code',
          [d.commune, d.site.toUpperCase(), d.lettre, d.inscrits, d.ressorts.map((x) => x.toUpperCase()), d.lon, d.lat, d.precision, moi.partiId, soi.utilisateurId]);
        await q('INSERT INTO journal (parti_id, auteur_id, action, detail) VALUES ($1, $2, $3, $4)', [moi.partiId, soi.utilisateurId, 'bureau_ajoute', { bureau: code }]);
        return { code };
      });
    } catch (e) {
      if (/bureau_existe/.test((e as Error).message)) throw new ConflictException('Ce lieu a déjà un bureau avec cette lettre.');
      throw e;
    }
  }
}
