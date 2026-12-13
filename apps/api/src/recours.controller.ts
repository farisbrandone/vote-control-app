import { Controller, ForbiddenException, Get, HttpException, Logger, NotFoundException, Param, ParseIntPipe, Query, StreamableFile } from '@nestjs/common';
import { GRAVES } from '@vote/commun';
import { Acces, Autoriser, Membre, Soi } from './acces';
import { Db, Requete } from './db';
import { dossierPdf } from './recours.pdf';
import { Stockage } from './stockage';

export type BureauDossier = {
  code: string; nom: string; commune: string; inscritsElecam: number; saisie: string | null; version: number | null; inscrits: number; votants: number; nuls: number; exprimes: number;
  alertes: string[]; decision: string | null; motifDecision: string | null; voix: Record<string, number>; incidents: number; photos: number; signale: boolean;
};
export type Dossier = {
  scrutin: { id: string; nom: string; type: string; essai: boolean; ouvre: Date }; parti: { sigle: string; nom: string }; auteur: string;
  circ: { id: number; nom: string; sieges: number }; bureaux: BureauDossier[]; communes: string[];
  incidents: { id: string; bureau: string; nom: string; commune: string; categorie: string; description: string; mentionnePv: boolean; survenuLe: Date; recuLe: Date; auteur: string }[];
  versions: { bureau: string; version: number; recuLe: Date; saisiLe: Date; motif: string | null; auteur: string; inscrits: number; votants: number; nuls: number; exprimes: number }[];
  verifications: { bureau: string; version: number; decision: string; motif: string | null; le: Date; auteur: string }[];
  photos: { bureau: string; incident: string | null; cle: string; sha256: string; recuLe: Date }[];
  tous: boolean;
};
const PHOTOS_MAX = 250;

/** Circonscriptions entièrement comprises dans le périmètre de la personne. */
const CIRCS = `SELECT c.id, c.nom, c.sieges FROM circonscription c WHERE c.scrutin = $1
  AND NOT EXISTS (SELECT 1 FROM circonscription_commune x WHERE x.circonscription_id = c.id AND NOT ($2::text IS NULL OR x.commune = $2 OR x.commune LIKE $2 || '.%'))`;
const BUREAUX = `SELECT b.code, s.nom || ' / ' || b.lettre AS nom, t.nom AS commune, cc.circonscription_id AS circ, b.inscrits AS "inscritsElecam",
    v.id AS saisie, v.version, v.inscrits, v.votants, v.nuls, v.exprimes, coalesce(v.alertes, '{}') AS alertes, v.decision, v.motif_decision AS "motifDecision",
    coalesce(i.n, 0)::int AS incidents, coalesce(p.n, 0)::int AS photos,
    coalesce(v.alertes && $4::text[], false) OR coalesce(v.decision = 'rejete', false) OR coalesce(i.n, 0) > 0 AS signale
  FROM circonscription_commune cc JOIN site_vote s ON s.commune = cc.commune JOIN bureau_vote b ON b.site_id = s.id JOIN territoire t ON t.code = s.commune
  LEFT JOIN saisie_courante v ON v.bureau = b.code AND v.scrutin = $1 AND v.parti_id = $2
  LEFT JOIN (SELECT bureau, count(*) AS n FROM incident WHERE scrutin = $1 AND parti_id = $2 GROUP BY 1) i ON i.bureau = b.code
  LEFT JOIN (SELECT x.bureau, count(*) AS n FROM photo_pv f JOIN saisie x ON x.id = f.saisie_id WHERE x.scrutin = $1 AND x.parti_id = $2 GROUP BY 1) p ON p.bureau = b.code
  WHERE cc.scrutin = $1 AND cc.circonscription_id = ANY ($3::int[])`;

@Controller('parti') @Autoriser('admin', 'superviseur')
export class RecoursController {
  private enCours = 0;
  constructor(private readonly db: Db, private readonly stockage: Stockage) {}

  private dans<R>(soi: Acces, fn: (q: Requete, m: Membre) => Promise<R>) {
    return this.db.dans({ parti: soi.membre!.partiId, utilisateur: soi.utilisateurId }, (q) => fn(q, soi.membre!));
  }

  @Get('recours/:scrutin')
  synthese(@Soi() soi: Acces, @Param('scrutin') scrutin: string) {
    return this.dans(soi, async (q, moi) => {
      const [s] = await q('SELECT id, nom, type, essai, ouvre FROM scrutin WHERE id = $1', [scrutin]);
      if (!s) throw new NotFoundException('Scrutin inconnu.');
      const circs = await q<{ id: number; nom: string }>(CIRCS, [scrutin, moi.territoire]);
      const n = await q<{ circ: number }>(`SELECT circ, count(*)::int AS bureaux, count(saisie)::int AS recus, count(*) FILTER (WHERE alertes && $4::text[])::int AS incoherents,
          count(*) FILTER (WHERE decision = 'valide')::int AS valides, count(*) FILTER (WHERE saisie IS NOT NULL AND photos = 0)::int AS "sansPhoto",
          sum(incidents)::int AS incidents, count(*) FILTER (WHERE signale)::int AS signales, coalesce(sum(exprimes) FILTER (WHERE signale), 0)::int AS "voixSignalees"
        FROM (${BUREAUX}) x GROUP BY circ`, [scrutin, moi.partiId, circs.map((c) => c.id), GRAVES]);
      const voix = await q<{ circ: number; ecart: number }>(`SELECT circ, (max(n) FILTER (WHERE r = 1) - coalesce(max(n) FILTER (WHERE r = 2), 0))::int AS ecart FROM (
          SELECT l.circonscription_id AS circ, sum(x.voix) AS n, row_number() OVER (PARTITION BY l.circonscription_id ORDER BY sum(x.voix) DESC) AS r
          FROM saisie_courante v JOIN saisie_voix x ON x.saisie_id = v.id JOIN liste l ON l.id = x.liste_id
          WHERE v.scrutin = $1 AND v.parti_id = $2 AND v.decision IS DISTINCT FROM 'rejete' AND l.circonscription_id = ANY ($3::int[]) GROUP BY 1, l.id) y GROUP BY circ`, [scrutin, moi.partiId, circs.map((c) => c.id)]);
      return { scrutin: s, circonscriptions: circs.map((c) => ({ ...c, ...n.find((x) => x.circ === c.id), ecart: voix.find((x) => x.circ === c.id)?.ecart ?? null })).filter((c) => 'bureaux' in c) };
    });
  }

  /** `tous` : annexes pour tous les bureaux reçus ; sinon, seulement ceux qui portent une anomalie ou un incident. */
  @Get('recours/:scrutin/:circ/dossier.pdf')
  async dossier(@Soi() soi: Acces, @Param('scrutin') scrutin: string, @Param('circ', ParseIntPipe) circ: number, @Query('tous') tous?: string, @Query('photos') photos?: string, @Query('noms') noms?: string) {
    // Un dossier peut peser 100 Mo : pas plus de deux à la fois, pour ne pas ralentir la saisie.
    if (this.enCours >= 2) throw new HttpException('Deux dossiers sont déjà en préparation. Réessayez dans une minute.', 429);
    this.enCours++;
    let libere = false;
    const liberer = () => { if (!libere) { libere = true; this.enCours--; } };
    try {
      const d = await this.dans(soi, (q, moi) => this.rassembler(q, moi, soi, scrutin, circ, tous === '1', photos !== '0'));
      if (noms !== '1') {
        // Le dossier sort du parti : sans demande expresse, les personnes y sont désignées par un numéro.
        const n = new Map<string, string>(), masquer = (x: string) => n.get(x) ?? n.set(x, `Représentant ${n.size + 1}`).get(x)!;
        for (const l of [d.incidents, d.versions, d.verifications]) for (const x of l) x.auteur = masquer(x.auteur);
      }
      const pdf = dossierPdf(d, (cle) => this.stockage.contenu(cle), (e) => new Logger('Recours').error(e));
      pdf.once('close', liberer); pdf.once('end', liberer); pdf.once('error', liberer);
      const nom = `dossier-${scrutin}-${d.circ.nom}`.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w-]+/g, '-').toLowerCase();
      return new StreamableFile(pdf, { type: 'application/pdf', disposition: `attachment; filename="${nom}.pdf"` });
    } catch (e) { liberer(); throw e; }
  }

  private async rassembler(q: Requete, moi: Membre, soi: Acces, scrutin: string, id: number, tous: boolean, avecPhotos: boolean): Promise<Dossier> {
    const [circ] = await q<Dossier['circ']>(`${CIRCS} AND c.id = $3`, [scrutin, moi.territoire, id]);
    if (!circ) throw new ForbiddenException('Cette circonscription est hors de votre périmètre.');
    const [s] = await q<Dossier['scrutin']>('SELECT id, nom, type, essai, ouvre FROM scrutin WHERE id = $1', [scrutin]);
    const bureaux = await q<BureauDossier>(`SELECT x.*, coalesce((SELECT jsonb_object_agg(l.sigle, sv.voix) FROM saisie_voix sv JOIN liste l ON l.id = sv.liste_id WHERE sv.saisie_id = x.saisie), '{}') AS voix
      FROM (${BUREAUX}) x ORDER BY commune, code`, [scrutin, moi.partiId, [id], GRAVES]);
    const annexes = bureaux.filter((b) => b.signale || (tous && b.saisie)).map((b) => b.code), p = [scrutin, moi.partiId, annexes];
    const photos = avecPhotos ? await q<Dossier['photos'][number]>(`
      SELECT v.bureau, NULL::uuid AS incident, f.cle, encode(f.sha256, 'hex') AS sha256, f.recu_le AS "recuLe" FROM photo_pv f JOIN saisie v ON v.id = f.saisie_id WHERE v.scrutin = $1 AND v.parti_id = $2 AND v.bureau = ANY ($3)
      UNION ALL SELECT i.bureau, i.id, f.cle, encode(f.sha256, 'hex'), f.recu_le FROM photo_incident f JOIN incident i ON i.id = f.incident_id WHERE i.scrutin = $1 AND i.parti_id = $2 AND i.bureau = ANY ($3)
      ORDER BY 5`, p) : [];
    if (photos.length > PHOTOS_MAX) throw new HttpException(`Ce dossier contiendrait ${photos.length} photos, pour un maximum de ${PHOTOS_MAX}. Limitez-le aux bureaux signalés ou retirez les photos.`, 422);
    await q('INSERT INTO journal (parti_id, auteur_id, action, detail) VALUES ($1, $2, $3, $4)', [moi.partiId, soi.utilisateurId, 'dossier_prepare', { scrutin, circonscription: circ.nom }]);
    return {
      scrutin: s, circ, bureaux, tous, photos, auteur: soi.nom, parti: { sigle: moi.sigle, nom: moi.parti }, communes: [...new Set(bureaux.map((b) => b.commune))],
      incidents: await q(`SELECT i.id, i.bureau, s.nom || ' / ' || b.lettre AS nom, t.nom AS commune, i.categorie, i.description, i.mentionne_pv AS "mentionnePv", i.survenu_le AS "survenuLe", i.recu_le AS "recuLe", u.nom AS auteur
        FROM incident i JOIN bureau_vote b ON b.code = i.bureau JOIN site_vote s ON s.id = b.site_id JOIN territoire t ON t.code = s.commune JOIN utilisateur u ON u.id = i.auteur_id
        WHERE i.scrutin = $1 AND i.parti_id = $2 AND i.bureau = ANY ($3) ORDER BY i.survenu_le`, p),
      versions: await q(`SELECT v.bureau, v.version, v.recu_le AS "recuLe", v.saisi_le AS "saisiLe", v.motif, u.nom AS auteur, v.inscrits, v.votants, v.nuls, v.exprimes
        FROM saisie v JOIN utilisateur u ON u.id = v.auteur_id WHERE v.scrutin = $1 AND v.parti_id = $2 AND v.bureau = ANY ($3) ORDER BY v.version`, p),
      verifications: await q(`SELECT v.bureau, v.version, k.decision, k.motif, k.le, u.nom AS auteur FROM verification k JOIN saisie v ON v.id = k.saisie_id JOIN utilisateur u ON u.id = k.auteur_id
        WHERE v.scrutin = $1 AND v.parti_id = $2 AND v.bureau = ANY ($3) ORDER BY k.id`, p),
    };
  }
}
