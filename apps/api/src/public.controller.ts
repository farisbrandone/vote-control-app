import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Header, HttpCode, HttpException, Ip, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Query, Res, StreamableFile } from '@nestjs/common';
import { controler, GRAVES } from '@vote/commun';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { Acces, Autoriser, motDePasse, Soi, telephone, texte, Valider } from './acces';
import { ComptesController } from './comptes.controller';
import { Db, Requete } from './db';
import { Memoire } from './memoire';
import { hacher, Limiteur } from './securite';
import { Stockage } from './stockage';
import { TotauxController } from './totaux.controller';

const nombre = z.number({ message: 'Indiquez un nombre.' }).int().min(0).max(9999);
const Inscription = z.object({ nom: texte('Votre nom'), telephone, motDePasse });
const Contribution = z.object({
  id: z.string().uuid(), scrutin: z.string().max(60), bureau: z.string().max(40), inscrits: nombre, votants: nombre, nuls: nombre, exprimes: nombre,
  voix: z.array(z.object({ liste: z.number().int(), voix: nombre })).min(1).max(100), confirme: z.boolean().default(false),
});
const Reglage = z.object({ public: z.boolean(), communesPilotes: z.array(z.string().max(40)).max(50) });
const Moderation = z.object({ contribution: z.string().uuid(), personne: z.boolean(), ecarter: z.boolean(), motif: z.string().trim().min(5, 'Indiquez le motif.').max(500) });
const Publication = z.object({ filtre: z.enum(['valides', 'coherents']).nullable() });
/** Nombre de bureaux différents qu'une même personne peut renseigner : un témoin n'assiste pas à plus de dépouillements. */
const BUREAUX_MAX = 3;
type Ouvert = { id: string; nom: string; essai: boolean; ouvert: boolean; communes_pilotes: string[] };
type Source = { parti: number | null; nom: string; filtre: 'valides' | 'coherents' | null };
type Chiffres = { bureau: string; inscrits: number; votants: number; nuls: number; exprimes: number; voix: Record<string, number> };
const JSON_UTF8 = 'application/json; charset=utf-8';

@Controller()
export class PublicController {
  private readonly inscriptions = new Limiteur(20, 60 * 60_000);
  private readonly memoire = new Memoire();
  constructor(private readonly db: Db, private readonly comptes: ComptesController, private readonly totaux: TotauxController, private readonly stockage: Stockage) {}

  // Réglages

  @Get('plateforme/scrutins') @Autoriser('plateforme')
  reglages() { return this.db.query(`SELECT id, nom, essai, public, communes_pilotes AS "communesPilotes" FROM scrutin ORDER BY essai, id`); }

  @Patch('plateforme/scrutins/:id') @HttpCode(204) @Autoriser('plateforme')
  async regler(@Param('id') id: string, @Body(new Valider(Reglage)) d: z.infer<typeof Reglage>) {
    const [{ n }] = await this.db.query<{ n: number }>('SELECT count(*)::int AS n FROM territoire WHERE niveau = 3 AND code = ANY ($1)', [d.communesPilotes]);
    if (n !== new Set(d.communesPilotes).size) throw new BadRequestException('Commune inconnue.');
    const r = await this.db.query('UPDATE scrutin SET public = $2, communes_pilotes = $3 WHERE id = $1 RETURNING id', [id, d.public, d.communesPilotes]);
    if (!r[0]) throw new NotFoundException('Scrutin inconnu.');
    this.memoire.vider();
  }

  @Get('parti/publications') @Autoriser('admin')
  publications(@Soi() soi: Acces) {
    return this.db.query(`SELECT s.id, s.nom, s.essai, s.public, p.filtre FROM scrutin s LEFT JOIN publication p ON p.scrutin = s.id AND p.parti_id = $1 ORDER BY s.essai, s.id`, [soi.membre!.partiId]);
  }

  @Put('parti/publications/:scrutin') @HttpCode(204) @Autoriser('admin')
  async publier(@Soi() soi: Acces, @Param('scrutin') scrutin: string, @Body(new Valider(Publication)) d: z.infer<typeof Publication>) {
    const parti = soi.membre!.partiId;
    await this.db.dans({ parti }, async (q) => {
      if (d.filtre) {
        const r = await q(`INSERT INTO publication (parti_id, scrutin, filtre, auteur_id) SELECT $1, id, $3, $4 FROM scrutin WHERE id = $2
          ON CONFLICT (parti_id, scrutin) DO UPDATE SET filtre = excluded.filtre, auteur_id = excluded.auteur_id, le = now() RETURNING scrutin`, [parti, scrutin, d.filtre, soi.utilisateurId]);
        if (!r[0]) throw new NotFoundException('Scrutin inconnu.');
      } else await q('DELETE FROM publication WHERE parti_id = $1 AND scrutin = $2', [parti, scrutin]);
      await q('INSERT INTO journal (parti_id, auteur_id, action, detail) VALUES ($1, $2, $3, $4)', [parti, soi.utilisateurId, d.filtre ? 'publication_ouverte' : 'publication_fermee', { scrutin, filtre: d.filtre }]);
    });
    this.memoire.vider();
  }

  // Consultation, sans compte

  @Get('public/scrutins') @Header('Cache-Control', 'public, max-age=30') @Header('Content-Type', JSON_UTF8)
  scrutins() {
    return this.memoire.lire('scrutins', () => this.db.query(`SELECT s.id, s.nom, s.type, s.essai, s.ouvre, now() >= s.ouvre AND now() < s.ferme AS ouvert,
        coalesce((SELECT jsonb_agg(jsonb_build_object('code', t.code, 'nom', t.nom) ORDER BY t.nom) FROM territoire t WHERE t.code = ANY (s.communes_pilotes)), '[]') AS "communesPilotes",
        coalesce((SELECT jsonb_agg(jsonb_build_object('sigle', p.sigle, 'nom', p.nom, 'filtre', x.filtre) ORDER BY p.sigle) FROM publication x JOIN parti p ON p.id = x.parti_id AND p.statut = 'actif' WHERE x.scrutin = s.id), '[]') AS partis
      FROM scrutin s WHERE s.public ORDER BY s.essai, s.id`));
  }

  /** Sources visibles d'un scrutin ouvert : partis qui publient, puis citoyens s'il y a des communes pilotes. */
  private async sources(scrutin: string): Promise<Source[]> {
    const l = await this.db.query<Source & { pilote: boolean }>(`SELECT p.id AS parti, p.sigle AS nom, x.filtre, s.communes_pilotes <> '{}' AS pilote FROM scrutin s
      LEFT JOIN publication x ON x.scrutin = s.id LEFT JOIN parti p ON p.id = x.parti_id AND p.statut = 'actif' WHERE s.id = $1 AND s.public ORDER BY p.sigle`, [scrutin]);
    if (!l.length) throw new NotFoundException('Ces résultats ne sont pas publiés.');
    return [...l.filter((x) => x.parti !== null), ...(l[0].pilote ? [{ parti: null, nom: 'citoyens', filtre: null }] : [])];
  }
  private async territoire(t?: string) {
    if (!t) return null;
    const [x] = await this.db.query<{ code: string }>('SELECT code FROM territoire WHERE code = $1', [t]);
    if (!x) throw new NotFoundException('Territoire inconnu.');
    return x.code;
  }

  /** `source` : « citoyens » ou le sigle d'un parti qui publie. */
  @Get('public/totaux/:scrutin/:source') @Header('Cache-Control', 'public, max-age=30') @Header('Content-Type', JSON_UTF8)
  async publics(@Param('scrutin') scrutin: string, @Param('source') source: string, @Query('territoire') territoire?: string) {
    // Vérifiés avant la mémoire, pour qu'une adresse inventée n'y prenne pas de place.
    const [x, t] = [(await this.sources(scrutin)).find((y) => y.nom === source), await this.territoire(territoire)];
    if (!x) throw new NotFoundException('Ces résultats ne sont pas publiés.');
    return this.memoire.lire(`totaux|${scrutin}|${x.parti}|${x.filtre}|${t}`, () => this.totaux.publics(scrutin, t, x.parti, x.filtre));
  }

  /** Chiffres retenus par une source, bureau par bureau. */
  private chiffres(s: Source, scrutin: string, ou: { territoire?: string | null; bureau?: string }): Promise<Chiffres[]> {
    const joint = `JOIN bureau_vote b ON b.code = v.bureau JOIN site_vote st ON st.id = b.site_id`;
    const lieu = `($2::text IS NULL OR v.bureau = $2) AND ($3::text IS NULL OR st.commune = $3 OR st.commune LIKE $3 || '.%')`;
    // Voix regroupées en une fois, et non bureau par bureau : à l'échelle du pays, la différence se compte en secondes.
    const avecVoix = (choisis: string, table: string, cle: string) => `WITH v AS MATERIALIZED (${choisis}),
      x AS (SELECT x.${cle} AS id, jsonb_object_agg(l.sigle, x.voix) AS voix FROM ${table} x JOIN v ON v.id = x.${cle} JOIN liste l ON l.id = x.liste_id GROUP BY 1)
      SELECT v.bureau, v.inscrits, v.votants, v.nuls, v.exprimes, x.voix FROM v JOIN x USING (id)`;
    const p = [scrutin, ou.bureau ?? null, ou.territoire ?? null], champs = 'v.id, v.bureau, v.inscrits, v.votants, v.nuls, v.exprimes';
    if (s.parti === null) return this.db.query(avecVoix(`SELECT ${champs} FROM bureau_citoyen k JOIN contribution v ON v.id = k.id ${joint} WHERE k.scrutin = $1 AND k.statut = 'concordant' AND ${lieu}`, 'contribution_voix', 'contribution_id'), p);
    const retenu = s.filtre === 'valides' ? `v.decision = 'valide' AND $5::text[] IS NOT NULL` : `v.decision IS DISTINCT FROM 'rejete' AND NOT v.alertes && $5::text[]`;
    return this.db.dans({ parti: s.parti }, (q: Requete) => q<Chiffres>(avecVoix(`SELECT ${champs} FROM saisie_courante v ${joint} WHERE v.scrutin = $1 AND v.parti_id = $4 AND ${lieu} AND ${retenu}`, 'saisie_voix', 'saisie_id'), [...p, s.parti, GRAVES]));
  }

  /** Là où plusieurs sources ont le même bureau, disent-elles la même chose ? */
  @Get('public/comparaison/:scrutin') @Header('Cache-Control', 'public, max-age=30') @Header('Content-Type', JSON_UTF8)
  async comparer(@Param('scrutin') scrutin: string, @Query('territoire') territoire?: string) {
    const [sources, t] = [await this.sources(scrutin), await this.territoire(territoire)];
    return this.memoire.lire(`comparaison|${scrutin}|${t}|${sources.map((s) => `${s.parti}${s.filtre}`)}`, async () => {
      const parBureau = new Map<string, { source: string; c: Chiffres }[]>(), resume = [];
      for (const s of sources) {
        const l = await this.chiffres(s, scrutin, { territoire: t }), voix: Record<string, number> = {};
        for (const c of l) { (parBureau.get(c.bureau) ?? parBureau.set(c.bureau, []).get(c.bureau)!).push({ source: s.nom, c }); for (const [k, n] of Object.entries(c.voix)) voix[k] = (voix[k] ?? 0) + n; }
        resume.push({ source: s.nom, recus: l.length, exprimes: l.reduce((a, c) => a + c.exprimes, 0), voix });
      }
      const cle = (c: Chiffres) => JSON.stringify([c.votants, c.nuls, c.exprimes, Object.entries(c.voix).sort(([a], [b]) => (a < b ? -1 : 1))]);
      const communs = [...parBureau.entries()].filter(([, l]) => l.length > 1), differents = communs.filter(([, l]) => new Set(l.map((x) => cle(x.c))).size > 1);
      const noms = await this.db.query<{ code: string }>(`SELECT b.code, s.nom || ' / ' || b.lettre AS nom, t.nom AS commune FROM bureau_vote b JOIN site_vote s ON s.id = b.site_id JOIN territoire t ON t.code = s.commune
        WHERE b.code = ANY ($1) ORDER BY t.nom, s.nom, b.numero LIMIT 200`, [differents.map(([b]) => b)]);
      return { sources: resume, communs: communs.length, identiques: communs.length - differents.length, differents: differents.length, liste: noms.map((n) => ({ ...n, sources: parBureau.get(n.code)!.map((x) => x.source) })) };
    });
  }

  /** Fiche d'un bureau : ce que dit chaque source, et où en est la saisie citoyenne. */
  @Get('public/bureaux/:scrutin/:code') @Header('Cache-Control', 'public, max-age=30') @Header('Content-Type', JSON_UTF8)
  async bureau(@Param('scrutin') scrutin: string, @Param('code') code: string) {
    const sources = await this.sources(scrutin);
    const [b] = await this.db.query<{ commune: string }>(`SELECT b.code, s.nom, b.lettre, b.inscrits, b.ressorts, s.commune, t.nom AS "communeNom", s.commune = ANY (x.communes_pilotes) AS pilote
      FROM bureau_vote b JOIN site_vote s ON s.id = b.site_id JOIN territoire t ON t.code = s.commune JOIN scrutin x ON x.id = $2 WHERE b.code = $1`, [code, scrutin]);
    if (!b) throw new NotFoundException('Bureau inconnu.');
    return this.memoire.lire(`bureau|${scrutin}|${code}|${sources.map((s) => `${s.parti}${s.filtre}`)}`, async () => {
      const [etat] = await this.db.query('SELECT statut, concordantes, contributions, photo FROM bureau_citoyen WHERE scrutin = $1 AND bureau = $2', [scrutin, code]);
      const [{ n }] = await this.db.query<{ n: number }>('SELECT count(*)::int AS n FROM contribution c JOIN contribution_ecartee e ON e.id = c.id WHERE c.scrutin = $1 AND c.bureau = $2', [scrutin, code]);
      const l = [];
      for (const s of sources) { const [c] = await this.chiffres(s, scrutin, { bureau: code }); if (c) l.push({ source: s.nom, inscrits: c.inscrits, votants: c.votants, nuls: c.nuls, exprimes: c.exprimes, voix: c.voix }); }
      return { bureau: b, sources: l, citoyens: etat ?? null, ecartees: n };
    });
  }

  @Get('public/recherche/:scrutin') @Header('Cache-Control', 'public, max-age=30')
  async rechercher(@Param('scrutin') scrutin: string, @Query('q') q = '') {
    const texteQ = String(q).trim().slice(0, 80);
    if (texteQ.length < 2) return [];
    const motif = `%${texteQ.replace(/[\\%_]/g, '\\$&')}%`;
    return this.db.query(`SELECT b.code, s.nom || ' / ' || b.lettre AS nom, t.nom AS commune FROM bureau_vote b JOIN site_vote s ON s.id = b.site_id JOIN territoire t ON t.code = s.commune
      WHERE EXISTS (SELECT 1 FROM scrutin WHERE id = $1 AND public) AND (b.code = $3 OR unaccent(s.nom) ILIKE unaccent($2) OR unaccent(t.nom) ILIKE unaccent($2))
      ORDER BY b.code = $3 DESC, unaccent(s.nom) ILIKE unaccent($2) DESC, s.nom, b.numero LIMIT 30`, [scrutin, motif, texteQ]);
  }

  // Modération de la saisie citoyenne

  @Get('plateforme/moderation/:scrutin') @Autoriser('plateforme')
  aModerer(@Param('scrutin') scrutin: string) {
    return this.db.query(`SELECT c.bureau AS code, s.nom || ' / ' || b.lettre AS nom, t.nom AS commune, count(*)::int AS saisies, count(DISTINCT c.auteur_id)::int AS personnes,
        count(e.id)::int AS ecartees, coalesce(k.statut, 'ecarte') AS statut, max(c.recu_le) AS derniere
      FROM contribution c JOIN bureau_vote b ON b.code = c.bureau JOIN site_vote s ON s.id = b.site_id JOIN territoire t ON t.code = s.commune
      LEFT JOIN contribution_ecartee e ON e.id = c.id LEFT JOIN bureau_citoyen k ON k.scrutin = c.scrutin AND k.bureau = c.bureau
      WHERE c.scrutin = $1 GROUP BY c.bureau, s.nom, b.lettre, t.nom, k.statut ORDER BY coalesce(k.statut = 'divergent', false) DESC, max(c.recu_le) DESC LIMIT 300`, [scrutin]);
  }

  /** Sans nom ni téléphone : le modérateur juge des chiffres et des indices, pas des personnes. */
  @Get('plateforme/moderation/:scrutin/:bureau') @Autoriser('plateforme')
  examiner(@Param('scrutin') scrutin: string, @Param('bureau') bureau: string) {
    return this.db.query(`SELECT c.id, c.auteur_id AS temoin, c.inscrits, c.votants, c.nuls, c.exprimes, encode(substring(c.empreinte, 1, 4), 'hex') AS version, c.recu_le AS "recuLe",
        round(extract(epoch FROM c.recu_le - u.cree_le) / 60)::int AS "minutesApresInscription", EXISTS (SELECT 1 FROM photo_contribution p WHERE p.contribution_id = c.id) AS photo,
        (SELECT jsonb_object_agg(l.sigle, x.voix) FROM contribution_voix x JOIN liste l ON l.id = x.liste_id WHERE x.contribution_id = c.id) AS voix, e.id IS NOT NULL AS ecartee,
        coalesce((SELECT ecarte FROM moderation m WHERE m.utilisateur_id = c.auteur_id ORDER BY id DESC LIMIT 1), false) AS "personneEcartee",
        c.id <> (SELECT d.id FROM contribution d WHERE d.scrutin = c.scrutin AND d.bureau = c.bureau AND d.auteur_id = c.auteur_id ORDER BY d.recu_le DESC LIMIT 1) AS remplacee
      FROM contribution c JOIN utilisateur u ON u.id = c.auteur_id LEFT JOIN contribution_ecartee e ON e.id = c.id WHERE c.scrutin = $1 AND c.bureau = $2 ORDER BY c.empreinte, c.recu_le`, [scrutin, bureau]);
  }

  @Get('plateforme/photos-citoyennes/:id') @Autoriser('plateforme')
  async photoCitoyenne(@Param('id', ParseUUIDPipe) id: string) {
    const [p] = await this.db.query<{ cle: string }>('SELECT cle FROM photo_contribution WHERE contribution_id = $1', [id]);
    if (!p) throw new NotFoundException('Photo introuvable.');
    return new StreamableFile(this.stockage.lire(p.cle), { type: 'image/jpeg', disposition: 'inline' });
  }

  @Post('plateforme/moderation') @HttpCode(204) @Autoriser('plateforme')
  async moderer(@Soi() soi: Acces, @Body(new Valider(Moderation)) d: z.infer<typeof Moderation>) {
    const r = await this.db.query(`INSERT INTO moderation (contribution_id, utilisateur_id, ecarte, motif, auteur_id)
      SELECT CASE WHEN $2 THEN NULL ELSE id END, CASE WHEN $2 THEN auteur_id END, $3, $4, $5 FROM contribution WHERE id = $1 RETURNING id`, [d.contribution, d.personne, d.ecarter, d.motif, soi.utilisateurId]);
    if (!r[0]) throw new NotFoundException('Saisie introuvable.');
    this.memoire.vider();
  }

  // Saisie citoyenne

  @Post('citoyens')
  async inscrire(@Body(new Valider(Inscription)) d: z.infer<typeof Inscription>, @Ip() ip: string, @Res({ passthrough: true }) res: { header(n: string, v: string): unknown }) {
    if (this.inscriptions.bloque(ip)) throw new HttpException('Trop de comptes créés depuis cette connexion. Réessayez dans une heure.', 429);
    this.inscriptions.compter(ip);
    const [u] = await this.db.query<{ id: number }>('INSERT INTO utilisateur (telephone, nom, mot_de_passe) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING id', [d.telephone, d.nom, await hacher(d.motDePasse)]);
    if (!u) throw new ConflictException('Inscription impossible avec ce numéro. Si vous avez déjà un compte, connectez-vous.');
    return this.comptes.ouvrir(this.db.query, u.id, res);
  }

  /** Les saisies des autres ne sont jamais montrées avant l'envoi de la sienne : sinon on recopierait au lieu de témoigner. */
  @Get('citoyens/scrutins/:scrutin/bureaux/:bureau') @Autoriser()
  async fiche(@Soi() soi: Acces, @Param('scrutin') scrutin: string, @Param('bureau') bureau: string) {
    const { s, b } = await this.contexte(soi, scrutin, bureau);
    const listes = await this.db.query('SELECT id, sigle FROM liste WHERE circonscription_id = $1 AND active ORDER BY sigle', [b.circ]);
    const [mienne] = await this.db.query(`SELECT c.id, c.recu_le AS "recuLe", EXISTS (SELECT 1 FROM photo_contribution p WHERE p.contribution_id = c.id) AS photo
      FROM contribution c WHERE c.scrutin = $1 AND c.bureau = $2 AND c.auteur_id = $3 ORDER BY c.recu_le DESC LIMIT 1`, [scrutin, bureau, soi.utilisateurId]);
    const [etat] = mienne ? await this.db.query('SELECT concordantes, contributions, photo, statut FROM bureau_citoyen WHERE scrutin = $1 AND bureau = $2', [scrutin, bureau]) : [];
    return { scrutin: { id: s.id, nom: s.nom, essai: s.essai, ouvert: s.ouvert }, bureau: b, listes, mienne: mienne ?? null, etat: etat ?? null };
  }

  @Get('citoyens/scrutins/:scrutin/bureaux') @Autoriser()
  bureaux(@Param('scrutin') scrutin: string, @Query('q') q = '') {
    const motif = `%${String(q).trim().slice(0, 80).replace(/[\\%_]/g, '\\$&')}%`;
    return this.db.query(`SELECT b.code, s.nom, b.lettre, t.nom AS commune, b.ressorts FROM scrutin x JOIN site_vote s ON s.commune = ANY (x.communes_pilotes) JOIN bureau_vote b ON b.site_id = s.id JOIN territoire t ON t.code = s.commune
      WHERE x.id = $1 AND x.public AND (unaccent(s.nom) ILIKE unaccent($2) OR unaccent(array_to_string(b.ressorts, ' ')) ILIKE unaccent($2)) ORDER BY unaccent(s.nom) ILIKE unaccent($2) DESC, s.nom, b.numero LIMIT 60`, [scrutin, motif]);
  }

  @Post('citoyens/contributions') @Autoriser()
  async contribuer(@Soi() soi: Acces, @Body(new Valider(Contribution)) d: z.infer<typeof Contribution>) {
    const { s, b } = await this.contexte(soi, d.scrutin, d.bureau);
    if (!s.ouvert) throw new ForbiddenException("La saisie n'est pas ouverte pour ce scrutin.");
    const alertes = controler({ ...d, voix: d.voix.map((v) => v.voix) }, b.inscrits);
    if (alertes.some((a) => a.grave) && !d.confirme) throw new HttpException({ message: 'Vérifiez les chiffres signalés.', alertes }, 422);
    return this.db.dans({}, async (q) => {
      // Une personne à la fois : sans ce verrou, deux envois simultanés passeraient la limite de bureaux.
      await q(`SELECT pg_advisory_xact_lock(hashtext('contribution'), $1)`, [soi.utilisateurId]);
      const [deja] = await q('SELECT id FROM contribution WHERE id = $1 AND auteur_id = $2', [d.id, soi.utilisateurId]);
      if (deja) return deja;
      const listes = await q<{ id: number }>('SELECT id FROM liste WHERE circonscription_id = $1 AND active', [b.circ]), recues = new Map(d.voix.map((v) => [v.liste, v.voix]));
      if (recues.size !== d.voix.length || recues.size !== listes.length || listes.some((l) => !recues.has(l.id))) throw new ConflictException('Les listes en lice ont changé. Rechargez la page.');
      const autres = await q('SELECT DISTINCT bureau FROM contribution WHERE auteur_id = $1 AND scrutin = $2 AND bureau <> $3', [soi.utilisateurId, d.scrutin, d.bureau]);
      if (autres.length >= BUREAUX_MAX) throw new ForbiddenException(`Vous avez déjà renseigné ${BUREAUX_MAX} bureaux, le maximum par personne.`);
      const empreinte = createHash('sha256').update(JSON.stringify([d.inscrits, d.votants, d.nuls, d.exprimes, [...recues].sort((x, y) => x[0] - y[0])])).digest();
      await q('INSERT INTO contribution (id, scrutin, bureau, auteur_id, inscrits, votants, nuls, exprimes, empreinte) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)',
        [d.id, d.scrutin, d.bureau, soi.utilisateurId, d.inscrits, d.votants, d.nuls, d.exprimes, empreinte]);
      await q('INSERT INTO contribution_voix SELECT $1, * FROM unnest($2::int[], $3::int[])', [d.id, [...recues.keys()], [...recues.values()]]);
      return { id: d.id };
    });
  }

  @Put('citoyens/contributions/:id/photo') @Autoriser()
  async photo(@Soi() soi: Acces, @Param('id', ParseUUIDPipe) id: string, @Body() image: unknown) {
    if (!Buffer.isBuffer(image) || image.length < 100 || image.readUInt16BE(0) !== 0xffd8) throw new BadRequestException('Photo illisible : image JPEG attendue.');
    const [c] = await this.db.query<{ scrutin: string; photo: boolean }>('SELECT c.scrutin, EXISTS (SELECT 1 FROM photo_contribution p WHERE p.contribution_id = c.id) AS photo FROM contribution c WHERE c.id = $1 AND c.auteur_id = $2', [id, soi.utilisateurId]);
    if (!c) throw new NotFoundException('Saisie introuvable.');
    if (c.photo) return { id };
    const cle = `citoyens/${c.scrutin}/${id}.jpg`;
    try { await this.stockage.ecrire(cle, image); } catch (e) { if ((e as { code?: string }).code === 'EEXIST') throw new ConflictException('Photo déjà en cours d’envoi. Réessayez.'); throw e; }
    const r = await this.db.query('INSERT INTO photo_contribution VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING contribution_id', [id, cle, image.length, createHash('sha256').update(image).digest()])
      .catch(async (e) => { await this.stockage.effacer(cle); throw e; });
    if (!r[0]) { await this.stockage.effacer(cle); throw new ConflictException('Cette photo a déjà été utilisée. Photographiez vous-même le PV affiché.'); }
    return { id };
  }

  private async contexte(soi: Acces, scrutin: string, bureau: string) {
    if (soi.membre) throw new ForbiddenException("Vous faites partie d'une équipe de parti : utilisez votre espace parti.");
    const [s] = await this.db.query<Ouvert>('SELECT id, nom, essai, communes_pilotes, now() >= ouvre AND now() < ferme AS ouvert FROM scrutin WHERE id = $1 AND public', [scrutin]);
    const [b] = await this.db.query<{ code: string; nom: string; lettre: string; commune: string; communeNom: string; inscrits: number; circ: number }>(`SELECT b.code, s.nom, b.lettre, s.commune, t.nom AS "communeNom", b.inscrits, cc.circonscription_id AS circ
      FROM bureau_vote b JOIN site_vote s ON s.id = b.site_id JOIN territoire t ON t.code = s.commune JOIN circonscription_commune cc ON cc.commune = s.commune AND cc.scrutin = $2 WHERE b.code = $1`, [bureau, scrutin]);
    if (!s || !b) throw new NotFoundException('Scrutin ou bureau introuvable.');
    if (!s.communes_pilotes.includes(b.commune)) throw new ForbiddenException("La saisie citoyenne n'est pas ouverte dans cette commune.");
    return { s, b };
  }
}
