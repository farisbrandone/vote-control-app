import { BadRequestException, Controller, Get, Header, Param, ParseIntPipe, Query } from '@nestjs/common';
import { Db } from './db';

const CACHE = 'public, max-age=300';

/** Référentiel public : découpage administratif, sites et bureaux de vote. */
@Controller()
export class ReferentielController {
  constructor(private readonly db: Db) {}

  /** Sonde de surveillance : l'API répond et joint sa base. */
  @Get('sante')
  @Header('Cache-Control', 'no-store')
  async sante() {
    await this.db.query('SELECT 1');
    return { ok: true };
  }

  /** Enfants d'un territoire (régions si `parent` est absent), avec totaux. */
  @Get('territoires')
  @Header('Cache-Control', CACHE)
  territoires(@Query('parent') parent?: string) {
    return this.db.query(
      `SELECT t.code, t.nom, t.niveau, t.parent, ST_Extent(t.geom)::box2d::text AS box,
              coalesce(max(n.sites), 0)::int AS sites, coalesce(max(n.bureaux), 0)::int AS bureaux,
              coalesce(max(n.inscrits), 0)::int AS inscrits, coalesce(max(n.a_confirmer), 0)::int AS "aConfirmer"
       FROM territoire t
       LEFT JOIN LATERAL (
         SELECT count(DISTINCT s.id) AS sites, count(*) AS bureaux, sum(b.inscrits) AS inscrits,
                count(*) FILTER (WHERE s.precision = 'commune') AS a_confirmer
         FROM site_vote s JOIN bureau_vote b ON b.site_id = s.id
         WHERE s.commune = t.code OR s.commune LIKE t.code || '.%'
       ) n ON true
       WHERE t.parent IS NOT DISTINCT FROM $1
       GROUP BY t.code ORDER BY t.nom`,
      [parent || null],
    );
  }

  /** Un territoire et ses parents, du plus grand au plus petit : pour ouvrir un lien partagé. */
  @Get('territoires/:code/chemin')
  @Header('Cache-Control', CACHE)
  chemin(@Param('code') code: string) {
    return this.db.query(`SELECT code, nom, niveau FROM territoire WHERE $1 = code OR $1 LIKE code || '.%' ORDER BY niveau`, [code]);
  }

  @Get('limites')
  @Header('Cache-Control', CACHE)
  async limites(@Query('niveau', ParseIntPipe) niveau: number) {
    if (niveau < 1 || niveau > 3) throw new BadRequestException('niveau : 1, 2 ou 3');
    const [{ geojson }] = await this.db.query<{ geojson: object }>(
      `SELECT json_build_object('type', 'FeatureCollection', 'features', json_agg(json_build_object(
                'type', 'Feature', 'properties', json_build_object('code', code, 'nom', nom),
                'geometry', ST_AsGeoJSON(ST_SimplifyPreserveTopology(geom, 0.002), 4)::json))) AS geojson
       FROM territoire WHERE niveau = $1`,
      [niveau],
    );
    return geojson;
  }

  @Get('sites')
  @Header('Cache-Control', CACHE)
  async sites() {
    const [{ geojson }] = await this.db.query<{ geojson: object }>(
      `SELECT json_build_object('type', 'FeatureCollection', 'features', coalesce(json_agg(json_build_object(
                'type', 'Feature', 'geometry', ST_AsGeoJSON(geom, 5)::json,
                'properties', json_build_object('id', id, 'nom', nom, 'commune', commune, 'precision', precision,
                                                'bureaux', bureaux, 'inscrits', inscrits, 'provisoire', provisoire))), '[]')) AS geojson
       FROM (SELECT s.*, count(*) AS bureaux, sum(b.inscrits) AS inscrits, bool_or(b.provisoire) AS provisoire
             FROM site_vote s JOIN bureau_vote b ON b.site_id = s.id GROUP BY s.id) x`,
    );
    return geojson;
  }

  @Get('sites/:id/bureaux')
  @Header('Cache-Control', CACHE)
  bureaux(@Param('id', ParseIntPipe) id: number) {
    return this.db.query(
      'SELECT code, numero, lettre, ressorts, inscrits, provisoire FROM bureau_vote WHERE site_id = $1 ORDER BY numero', [id]);
  }

  /** Recherche par nom de site, de village/quartier rattaché ou de commune. */
  @Get('recherche')
  recherche(@Query('q') q = '') {
    const texte = String(q).trim().slice(0, 80);
    if (texte.length < 2) return [];
    const motif = `%${texte.replace(/[\\%_]/g, '\\$&')}%`;
    return this.db.query(
      `SELECT s.id, s.nom, t.nom AS commune, s.precision, ST_X(s.geom) AS lon, ST_Y(s.geom) AS lat
       FROM site_vote s JOIN territoire t ON t.code = s.commune
       WHERE unaccent(s.nom) ILIKE unaccent($1) OR unaccent(t.nom) ILIKE unaccent($1)
          OR EXISTS (SELECT 1 FROM bureau_vote b WHERE b.site_id = s.id
                     AND unaccent(array_to_string(b.ressorts, ' ')) ILIKE unaccent($1))
       ORDER BY unaccent(s.nom) ILIKE unaccent($1) DESC, s.nom LIMIT 20`,
      [motif],
    );
  }
}
