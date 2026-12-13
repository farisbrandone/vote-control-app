import {
  BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query,
  StreamableFile, UnprocessableEntityException,
} from '@nestjs/common';
import { controler } from '@vote/commun';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { Acces, Autoriser, Membre, Soi, Valider } from './acces';
import { Db, Requete } from './db';
import { Flux } from './flux';
import { peutAgir } from './perimetre';
import { Stockage } from './stockage';

const nombre = (champ: string) => z.number({ message: `${champ} : indiquez un nombre.` }).int(`${champ} : nombre entier attendu.`).min(0, `${champ} : nombre négatif.`).max(9999, `${champ} : nombre trop grand.`);
const Envoi = z.object({
  id: z.string().uuid(), scrutin: z.string().max(60), bureau: z.string().max(40),
  base: z.number().int().min(0),
  inscrits: nombre('Inscrits'), votants: nombre('Votants'), nuls: nombre('Bulletins nuls'), exprimes: nombre('Suffrages exprimés'),
  voix: z.array(z.object({ liste: z.number().int(), voix: nombre('Voix') })).min(1).max(100),
  motif: z.string().trim().max(500).optional(),
  confirme: z.boolean().default(false),
  saisiLe: z.string().datetime({ offset: true }),
  position: z.object({ lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180), precision: z.number().min(0).max(1e6) }).optional(),
});
type Scrutin = { id: string; type: string; nom: string; essai: boolean; ouvre: string; ferme: string; ouvert: boolean };
type Bureau = { code: string; nom: string; lettre: string; commune: string; communeNom: string; inscrits: number; circonscription: number | null; circonscriptionNom: string | null };
type Version = { id: string; version: number };
const PHOTOS_MAX = 8;

@Controller('parti') @Autoriser('admin', 'superviseur', 'controleur')
export class SaisieController {
  constructor(private readonly db: Db, private readonly stockage: Stockage, private readonly flux: Flux) {}

  private dans<R>(soi: Acces, fn: (q: Requete, m: Membre) => Promise<R>) {
    return this.db.dans({ parti: soi.membre!.partiId, utilisateur: soi.utilisateurId }, (q) => fn(q, soi.membre!));
  }

  @Get('scrutins')
  scrutins() {
    return this.db.query<Scrutin>('SELECT *, now() >= ouvre AND now() < ferme AS ouvert FROM scrutin WHERE ferme > now() ORDER BY essai, ouvre, id');
  }

  /** Paquet à garder sur le téléphone pour saisir sans réseau. Au-delà de 500 bureaux, seuls ceux consultés sont gardés. */
  @Get('hors-ligne')
  horsLigne(@Soi() soi: Acces) {
    return this.dans(soi, async (q, moi) => {
      const bureaux = await q(`SELECT b.code, s.nom, b.lettre, b.inscrits, b.ressorts, s.commune, t.nom AS "communeNom",
          coalesce((SELECT jsonb_object_agg(cc.scrutin, cc.circonscription_id) FROM circonscription_commune cc JOIN scrutin x ON x.id = cc.scrutin AND x.ferme > now()
            WHERE cc.commune = s.commune), '{}') AS circonscriptions,
          coalesce((SELECT jsonb_object_agg(v.scrutin, v.n) FROM (SELECT scrutin, max(version) AS n FROM saisie WHERE bureau = b.code AND parti_id = $3 GROUP BY scrutin) v), '{}') AS versions
        FROM bureau_vote b JOIN site_vote s ON s.id = b.site_id JOIN territoire t ON t.code = s.commune
        WHERE ($1::text IS NULL OR b.code = $1) AND ($2::text IS NULL OR s.commune = $2 OR s.commune LIKE $2 || '.%') ORDER BY t.nom, b.numero LIMIT 501`,
        [moi.bureau, moi.territoire, moi.partiId]);
      if (bureaux.length > 500) return { complet: false, bureaux: [], circonscriptions: [], scrutins: [] };
      const ids = [...new Set(bureaux.flatMap((b) => Object.values(b.circonscriptions as Record<string, number>)))];
      return {
        complet: true, bureaux, scrutins: await this.scrutins(),
        circonscriptions: await q(`SELECT c.id, c.nom, jsonb_agg(jsonb_build_object('id', l.id, 'sigle', l.sigle, 'active', true) ORDER BY l.sigle) AS listes
          FROM circonscription c JOIN liste l ON l.circonscription_id = c.id AND l.active WHERE c.id = ANY ($1::int[]) GROUP BY c.id`, [ids]),
      };
    });
  }

  /** Tout ce qu'il faut pour saisir ou relire un bureau : listes en lice, version en cours, photos, historique. */
  @Get('scrutins/:scrutin/bureaux/:bureau')
  fiche(@Soi() soi: Acces, @Param('scrutin') scrutin: string, @Param('bureau') bureau: string) {
    return this.dans(soi, async (q, moi) => {
      const { s, b } = await this.contexte(q, moi, scrutin, bureau);
      const versions = await q(`SELECT v.id, v.version, v.inscrits, v.votants, v.nuls, v.exprimes, v.alertes, v.motif, v.saisi_le AS "saisiLe", v.recu_le AS "recuLe", u.nom AS auteur, v.auteur_id = $4 AS soi
        FROM saisie v JOIN utilisateur u ON u.id = v.auteur_id WHERE v.scrutin = $1 AND v.bureau = $2 AND v.parti_id = $3 ORDER BY v.version DESC`, [s.id, b.code, moi.partiId, soi.utilisateurId]);
      const verifications = await q(`SELECT k.saisie_id AS saisie, k.decision, k.motif, k.le, u.nom AS auteur FROM verification k JOIN saisie v ON v.id = k.saisie_id
        JOIN utilisateur u ON u.id = k.auteur_id WHERE v.scrutin = $1 AND v.bureau = $2 AND v.parti_id = $3 ORDER BY k.id`, [s.id, b.code, moi.partiId]);
      const voix = versions[0] ? await q('SELECT liste_id AS liste, voix FROM saisie_voix WHERE saisie_id = $1', [versions[0].id]) : [];
      const listes = await q(`SELECT id, sigle, active FROM liste WHERE circonscription_id = $1 AND (active OR id = ANY ($2::int[])) ORDER BY sigle`, [b.circonscription, voix.map((v) => v.liste)]);
      const photos = await q(`SELECT p.id, v.version, p.recu_le AS "recuLe" FROM photo_pv p JOIN saisie v ON v.id = p.saisie_id
        WHERE v.scrutin = $1 AND v.bureau = $2 AND v.parti_id = $3 ORDER BY p.recu_le`, [s.id, b.code, moi.partiId]);
      return { scrutin: s, bureau: b, listes, versions, verifications, voix, photos };
    });
  }

  @Post('saisies')
  async envoyer(@Soi() soi: Acces, @Body(new Valider(Envoi)) d: z.infer<typeof Envoi>) {
    try {
      const r = await this.dans(soi, async (q, moi) => {
        const { s, b } = await this.contexte(q, moi, d.scrutin, d.bureau);
        // Renvoi après une coupure réseau : même identifiant, donc même réponse et aucun doublon.
        const [deja] = await q<Version>('SELECT id, version FROM saisie WHERE id = $1 AND scrutin = $2 AND bureau = $3 AND auteur_id = $4', [d.id, s.id, b.code, soi.utilisateurId]);
        if (deja) return deja;
        if (!s.ouvert) throw new ForbiddenException("La saisie n'est pas ouverte pour ce scrutin.");
        const listes = await q<{ id: number }>('SELECT id FROM liste WHERE circonscription_id = $1 AND active', [b.circonscription]);
        const recues = new Set(d.voix.map((v) => v.liste));
        if (recues.size !== d.voix.length || recues.size !== listes.length || listes.some((l) => !recues.has(l.id)))
          throw new ConflictException('Les listes en lice ont changé. Rechargez la page et vérifiez les voix.');
        const [{ version }] = await q<{ version: number }>('SELECT coalesce(max(version), 0)::int AS version FROM saisie WHERE scrutin = $1 AND bureau = $2 AND parti_id = $3', [s.id, b.code, moi.partiId]);
        if (version !== d.base) throw new ConflictException('Une autre personne a envoyé ce bureau entre-temps. Rechargez la page pour comparer.');
        if (version > 0 && (d.motif?.length ?? 0) < 5) throw new BadRequestException('Indiquez le motif de la correction.');
        const alertes = controler({ ...d, voix: d.voix.map((v) => v.voix) }, b.inscrits);
        if (alertes.some((a) => a.grave) && !d.confirme) throw new UnprocessableEntityException({ message: 'Vérifiez les chiffres signalés.', alertes });
        await q(`INSERT INTO saisie (id, parti_id, scrutin, bureau, version, auteur_id, inscrits, votants, nuls, exprimes, alertes, motif, saisi_le, position, precision_m)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, ST_SetSRID(ST_MakePoint($14::float8, $15::float8), 4326), $16)`,
          [d.id, moi.partiId, s.id, b.code, version + 1, soi.utilisateurId, d.inscrits, d.votants, d.nuls, d.exprimes, alertes.map((a) => a.code),
            version ? d.motif : null, d.saisiLe, d.position?.lon ?? null, d.position?.lat ?? null, d.position?.precision ?? null]);
        await q(`INSERT INTO saisie_voix (saisie_id, parti_id, liste_id, voix) SELECT $1, $2, * FROM unnest($3::int[], $4::int[])`,
          [d.id, moi.partiId, d.voix.map((v) => v.liste), d.voix.map((v) => v.voix)]);
        await q('INSERT INTO journal (parti_id, auteur_id, action, detail) VALUES ($1, $2, $3, $4)',
          [moi.partiId, soi.utilisateurId, version ? 'resultat_corrige' : 'resultat_envoye', { scrutin: s.id, bureau: b.code, version: version + 1 }]);
        return { id: d.id, version: version + 1 };
      });
      this.flux.annoncer(soi.membre!.partiId);
      return r;
    } catch (e) {
      // Deux envois au même instant : la contrainte d'unicité n'en laisse passer qu'un.
      if ((e as { code?: string }).code === '23505') throw new ConflictException('Une autre personne a envoyé ce bureau entre-temps. Rechargez la page pour comparer.');
      throw e;
    }
  }

  @Put('saisies/:saisie/photos/:id')
  async photo(@Soi() soi: Acces, @Param('saisie', ParseUUIDPipe) saisie: string, @Param('id', ParseUUIDPipe) id: string, @Body() image: unknown) {
    if (!Buffer.isBuffer(image) || image.length < 100 || image.readUInt16BE(0) !== 0xffd8) throw new BadRequestException('Photo illisible : image JPEG attendue.');
    const sha = createHash('sha256').update(image).digest();
    let ecrite = '';
    try {
      const r = await this.dans(soi, async (q, moi) => {
        const [v] = await q<{ scrutin: string; bureau: string }>('SELECT scrutin, bureau FROM saisie WHERE id = $1', [saisie]);
        if (!v) throw new NotFoundException('Saisie introuvable.');
        const { s } = await this.contexte(q, moi, v.scrutin, v.bureau);
        const [deja] = await q<{ sha256: Buffer }>('SELECT sha256 FROM photo_pv WHERE id = $1 AND saisie_id = $2', [id, saisie]);
        if (deja) {
          if (deja.sha256.equals(sha)) return { id };
          throw new ConflictException('Cette photo a déjà été envoyée avec un autre contenu.');
        }
        if (!s.ouvert) throw new ForbiddenException("La saisie n'est pas ouverte pour ce scrutin.");
        const [{ n }] = await q<{ n: number }>('SELECT count(*)::int AS n FROM photo_pv WHERE saisie_id = $1', [saisie]);
        if (n >= PHOTOS_MAX) throw new BadRequestException(`${PHOTOS_MAX} photos au maximum.`);
        const cle = `${moi.partiId}/${s.id}/${id}.jpg`;
        await this.stockage.ecrire(cle, image); ecrite = cle;
        await q('INSERT INTO photo_pv (id, saisie_id, parti_id, auteur_id, cle, octets, sha256) VALUES ($1, $2, $3, $4, $5, $6, $7)',
          [id, saisie, moi.partiId, soi.utilisateurId, cle, image.length, sha]);
        return { id };
      });
      this.flux.annoncer(soi.membre!.partiId);
      return r;
    } catch (e) {
      if (ecrite) await this.stockage.effacer(ecrite);
      if (['23505', 'EEXIST'].includes((e as { code?: string }).code ?? '')) throw new ConflictException('Cette photo est déjà en cours d’envoi. Réessayez.');
      throw e;
    }
  }

  @Get('photos/:id')
  async lirePhoto(@Soi() soi: Acces, @Param('id', ParseUUIDPipe) id: string) {
    const cle = await this.dans(soi, async (q, moi) => {
      const [p] = await q<{ cle: string; scrutin: string; bureau: string }>('SELECT p.cle, v.scrutin, v.bureau FROM photo_pv p JOIN saisie v ON v.id = p.saisie_id WHERE p.id = $1', [id]);
      if (!p) throw new NotFoundException('Photo introuvable.');
      await this.contexte(q, moi, p.scrutin, p.bureau);
      return p.cle;
    });
    return new StreamableFile(this.stockage.lire(cle), { type: 'image/jpeg', disposition: 'inline' });
  }

  /** Bureaux reçus (dernière version de chacun) dans le périmètre de la personne. */
  @Get('resultats/:scrutin') @Autoriser('admin', 'superviseur')
  resultats(@Soi() soi: Acces, @Param('scrutin') scrutin: string, @Query('filtre') filtre?: string) {
    return this.dans(soi, async (q, moi) => {
      const base = `WITH b AS (
          SELECT b.code, s.nom || ' / ' || b.lettre AS nom, c.nom AS commune FROM bureau_vote b JOIN site_vote s ON s.id = b.site_id
          JOIN territoire c ON c.code = s.commune JOIN circonscription_commune cc ON cc.commune = s.commune AND cc.scrutin = $1
          WHERE $3::text IS NULL OR s.commune = $3 OR s.commune LIKE $3 || '.%'),
        v AS (SELECT * FROM saisie_courante WHERE scrutin = $1 AND parti_id = $2),
        p AS (SELECT x.bureau, count(*)::int AS photos FROM photo_pv f JOIN saisie x ON x.id = f.saisie_id WHERE x.scrutin = $1 AND x.parti_id = $2 GROUP BY 1),
        r AS (SELECT b.*, v.version, v.votants, v.inscrits, v.alertes, v.recu_le, v.auteur_id, v.decision, v.motif_decision, coalesce(p.photos, 0) AS photos
              FROM b JOIN v ON v.bureau = b.code LEFT JOIN p ON p.bureau = b.code)`;
      const p = [scrutin, moi.partiId, moi.territoire];
      const ou = filtre === 'alertes' ? 'WHERE cardinality(r.alertes) > 0' : filtre === 'sans-photo' ? 'WHERE r.photos = 0'
        : filtre === 'a-verifier' ? 'WHERE r.decision IS NULL' : filtre === 'rejetes' ? `WHERE r.decision = 'rejete'` : '';
      // Une seule requête : `r` n'est calculé qu'une fois pour les compteurs et la liste.
      const [x] = await q<{ totaux: object; lignes: object[] }>(`${base} SELECT
          (SELECT to_jsonb(t) FROM (SELECT (SELECT count(*) FROM b)::int AS bureaux, count(*)::int AS recus,
            count(*) FILTER (WHERE cardinality(alertes) > 0)::int AS alertes, count(*) FILTER (WHERE decision IS NULL)::int AS "aVerifier",
            count(*) FILTER (WHERE decision = 'rejete')::int AS rejetes, count(*) FILTER (WHERE decision = 'valide')::int AS valides,
            count(*) FILTER (WHERE photos = 0)::int AS "sansPhoto" FROM r) t) AS totaux,
          (SELECT coalesce(jsonb_agg(l ORDER BY l."recuLe" DESC), '[]') FROM (SELECT r.code, r.nom, r.commune, r.version, r.votants, r.inscrits, r.alertes, r.photos, r.decision,
            r.motif_decision AS "motifDecision", r.recu_le AS "recuLe", u.nom AS auteur FROM r JOIN utilisateur u ON u.id = r.auteur_id ${ou} ORDER BY r.recu_le DESC LIMIT 200) l) AS lignes`, p);
      return x;
    });
  }

  private async contexte(q: Requete, moi: Membre, scrutin: string, bureau: string) {
    const [s] = await q<Scrutin>('SELECT *, now() >= ouvre AND now() < ferme AS ouvert FROM scrutin WHERE id = $1', [scrutin]);
    const [b] = await q<Bureau>(`SELECT b.code, s.nom, b.lettre, s.commune, t.nom AS "communeNom", b.inscrits, c.id AS circonscription, c.nom AS "circonscriptionNom"
      FROM bureau_vote b JOIN site_vote s ON s.id = b.site_id JOIN territoire t ON t.code = s.commune
      LEFT JOIN circonscription_commune cc ON cc.commune = s.commune AND cc.scrutin = $2 LEFT JOIN circonscription c ON c.id = cc.circonscription_id
      WHERE b.code = $1`, [bureau, scrutin]);
    if (!s || !b) throw new NotFoundException('Scrutin ou bureau introuvable.');
    if (!peutAgir(moi, b)) throw new ForbiddenException('Ce bureau est hors de votre périmètre.');
    if (!b.circonscription) throw new NotFoundException('Les listes en lice ne sont pas encore connues pour ce bureau.');
    return { s, b };
  }
}
