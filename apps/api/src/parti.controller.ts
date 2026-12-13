import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpCode, NotFoundException, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { Acces, Autoriser, couvre, Membre, Role, Soi, telephone, texte, Valider } from './acces';
import { Db, Requete } from './db';
import { empreinte, nouveauJeton } from './securite';

const Ligne = z.object({
  nom: texte('Nom'), telephone, role: z.enum(['admin', 'superviseur', 'controleur'], { message: 'Rôle inconnu.' }),
  perimetre: z.string().trim().max(40).optional(),
});
const Lot = z.object({ invitations: z.array(z.unknown()).min(1, 'Aucune ligne à importer.').max(500, '500 personnes au maximum par envoi.') });
type Cible = { territoire: string | null; bureau: string | null; commune: string | null };
type Personne = { id: number; utilisateur_id: number; role: Role; territoire: string | null; bureau: string | null; commune: string | null };

const PERIMETRE = `coalesce(t.nom, s.nom || ' / ' || b.lettre) AS perimetre, coalesce(tp.nom, c.nom) AS dans`;
const JOINTURES = `LEFT JOIN territoire t ON t.code = m.territoire LEFT JOIN territoire tp ON tp.code = t.parent
  LEFT JOIN bureau_vote b ON b.code = m.bureau LEFT JOIN site_vote s ON s.id = b.site_id LEFT JOIN territoire c ON c.code = s.commune`;
/** Filtre SQL : $n est le territoire du superviseur, ou null pour un administrateur. */
const dansPerimetre = (n: number, col = 'coalesce(m.territoire, s.commune)') => `($${n}::text IS NULL OR ${col} = $${n} OR ${col} LIKE $${n} || '.%')`;

@Controller('parti')
export class PartiController {
  constructor(private readonly db: Db) {}

  private dans<R>(soi: Acces, fn: (q: Requete, m: Membre) => Promise<R>) {
    const m = soi.membre!;
    return this.db.dans({ parti: m.partiId, utilisateur: soi.utilisateurId }, (q) => fn(q, m));
  }

  @Get('equipe') @Autoriser('admin', 'superviseur')
  equipe(@Soi() soi: Acces) {
    return this.dans(soi, async (q, moi) => ({
      membres: await q(`SELECT m.id, u.nom, u.telephone, m.role, ${PERIMETRE}, m.utilisateur_id = $2 AS soi
        FROM membre m JOIN utilisateur u ON u.id = m.utilisateur_id ${JOINTURES}
        WHERE m.actif AND ${dansPerimetre(1)} ORDER BY m.role, u.nom`, [moi.territoire, soi.utilisateurId]),
      invitations: await q(`SELECT m.id, m.nom, m.telephone, m.role, ${PERIMETRE}, m.expire_le <= now() AS expiree
        FROM invitation m ${JOINTURES} WHERE ${dansPerimetre(1)} ORDER BY m.cree_le DESC`, [moi.territoire]),
    }));
  }

  /** Territoires et bureaux proposés à l'invitation, limités au périmètre de celui qui invite. */
  @Get('perimetres') @Autoriser('admin', 'superviseur')
  perimetres(@Soi() soi: Acces, @Query('q') q = '') {
    const texteQ = String(q).trim().slice(0, 80);
    if (texteQ.length < 2) return { territoires: [], bureaux: [] };
    const motif = `%${texteQ.replace(/[\\%_]/g, '\\$&')}%`;
    return this.dans(soi, async (sql, moi) => ({
      territoires: await sql(`SELECT t.code, t.nom, t.niveau, p.nom AS dans FROM territoire t LEFT JOIN territoire p ON p.code = t.parent
        WHERE unaccent(t.nom) ILIKE unaccent($2) AND ${dansPerimetre(1, 't.code')} ORDER BY t.niveau, t.nom LIMIT 8`, [moi.territoire, motif]),
      bureaux: await sql(`SELECT b.code, s.nom || ' / ' || b.lettre AS nom, c.nom AS dans
        FROM bureau_vote b JOIN site_vote s ON s.id = b.site_id JOIN territoire c ON c.code = s.commune
        WHERE (unaccent(s.nom) ILIKE unaccent($2) OR b.code = $3) AND ${dansPerimetre(1, 's.commune')} ORDER BY s.nom, c.nom, b.numero LIMIT 30`,
        [moi.territoire, motif, texteQ]),
    }));
  }

  /** Tout ou rien : une seule ligne fausse et rien n'est créé, chaque erreur étant signalée. */
  @Post('invitations') @Autoriser('admin', 'superviseur')
  inviter(@Soi() soi: Acces, @Body(new Valider(Lot)) { invitations }: z.infer<typeof Lot>) {
    return this.dans(soi, async (q, moi) => {
      const erreurs: { ligne: number; message: string }[] = [];
      const crees: { nom: string; telephone: string; jeton: string }[] = [];
      const vus = new Set<string>();
      for (const [n, brut] of invitations.entries()) {
        try {
          const r = Ligne.safeParse(brut);
          if (!r.success) throw new BadRequestException(r.error.issues[0].message);
          const l = r.data;
          if (vus.has(l.telephone)) throw new BadRequestException(`${l.telephone} apparaît deux fois.`);
          vus.add(l.telephone);
          const cible = await this.cible(q, l.role, l.perimetre);
          this.exigerAutorite(moi, l.role, cible);
          const [deja] = await q('SELECT 1 FROM membre m JOIN utilisateur u ON u.id = m.utilisateur_id WHERE m.actif AND m.parti_id = $1 AND u.telephone = $2', [moi.partiId, l.telephone]);
          if (deja) throw new BadRequestException(`${l.telephone} fait déjà partie de votre équipe.`);
          const [ancienne] = await q<Personne>(`SELECT m.id, m.role, m.territoire, m.bureau, s.commune FROM invitation m ${JOINTURES} WHERE m.telephone = $1 AND m.parti_id = $2`, [l.telephone, moi.partiId]);
          if (ancienne) this.exigerAutorite(moi, ancienne.role, ancienne);
          const jeton = nouveauJeton();
          // Réinviter un numéro remplace son ancien lien.
          await q(`INSERT INTO invitation (parti_id, jeton_hash, telephone, nom, role, territoire, bureau, cree_par) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
            ON CONFLICT (parti_id, telephone) DO UPDATE SET jeton_hash = excluded.jeton_hash, nom = excluded.nom, role = excluded.role,
              territoire = excluded.territoire, bureau = excluded.bureau, cree_par = excluded.cree_par, cree_le = now(), expire_le = now() + interval '14 days'`,
            [moi.partiId, empreinte(jeton), l.telephone, l.nom, l.role, cible.territoire, cible.bureau, soi.utilisateurId]);
          crees.push({ nom: l.nom, telephone: l.telephone, jeton });
        } catch (e) {
          if (!(e instanceof BadRequestException || e instanceof ForbiddenException)) throw e;
          erreurs.push({ ligne: n + 1, message: e.message });
        }
      }
      if (erreurs.length) throw new BadRequestException({ message: invitations.length === 1 ? erreurs[0].message : `${erreurs.length} ligne(s) à corriger. Aucune invitation créée.`, erreurs });
      await this.noter(q, soi, 'invitations_creees', { nombre: crees.length });
      return crees;
    });
  }

  @Delete('invitations/:id') @HttpCode(204) @Autoriser('admin', 'superviseur')
  annuler(@Soi() soi: Acces, @Param('id', ParseIntPipe) id: number) {
    return this.dans(soi, async (q, moi) => {
      const [i] = await q<Personne>(`SELECT m.id, m.role, m.territoire, m.bureau, s.commune FROM invitation m ${JOINTURES} WHERE m.id = $1`, [id]);
      if (!i) throw new NotFoundException('Invitation introuvable.');
      this.exigerAutorite(moi, i.role, i);
      await q('DELETE FROM invitation WHERE id = $1', [id]);
      await this.noter(q, soi, 'invitation_annulee', { id });
    });
  }

  /** Retire l'accès immédiatement : toutes les sessions de la personne sont fermées. */
  @Delete('membres/:id') @HttpCode(204) @Autoriser('admin', 'superviseur')
  retirer(@Soi() soi: Acces, @Param('id', ParseIntPipe) id: number) {
    return this.dans(soi, async (q, moi) => {
      const m = await this.membre(q, moi, soi, id);
      await q('UPDATE membre SET actif = false WHERE id = $1', [id]);
      await q('DELETE FROM session WHERE utilisateur_id = $1', [m.utilisateur_id]);
      await q('DELETE FROM reinitialisation WHERE utilisateur_id = $1', [m.utilisateur_id]);
      await this.noter(q, soi, 'membre_retire', { membre: id, utilisateur: m.utilisateur_id });
    });
  }

  @Post('membres/:id/mot-de-passe') @Autoriser('admin', 'superviseur')
  lienMotDePasse(@Soi() soi: Acces, @Param('id', ParseIntPipe) id: number) {
    return this.dans(soi, async (q, moi) => {
      const m = await this.membre(q, moi, soi, id);
      const jeton = nouveauJeton();
      await q(`INSERT INTO reinitialisation (jeton_hash, utilisateur_id) VALUES ($1, $2) ON CONFLICT (utilisateur_id)
        DO UPDATE SET jeton_hash = excluded.jeton_hash, expire_le = now() + interval '24 hours'`, [empreinte(jeton), m.utilisateur_id]);
      await this.noter(q, soi, 'lien_mot_de_passe', { membre: id });
      return { jeton };
    });
  }

  /** Bureaux ayant un contrôleur nommément affecté, par territoire enfant. */
  @Get('couverture') @Autoriser('admin', 'superviseur')
  couverture(@Soi() soi: Acces, @Query('parent') parent?: string) {
    return this.dans(soi, async (q, moi) => {
      const p = parent || moi.territoire;
      if (p && !couvre(moi.territoire, p)) throw new ForbiddenException('Ce territoire est hors de votre périmètre.');
      const [lieu] = p ? await q<{ niveau: number }>('SELECT niveau FROM territoire WHERE code = $1', [p]) : [];
      if (p && !lieu) throw new NotFoundException('Territoire inconnu.');
      if (lieu?.niveau === 3) return q(`
        SELECT b.code, s.nom || ' / ' || b.lettre AS nom, 4 AS niveau, 1 AS bureaux, (count(m.id) > 0)::int AS couverts, string_agg(u.nom, ', ') AS controleurs
        FROM bureau_vote b JOIN site_vote s ON s.id = b.site_id LEFT JOIN membre m ON m.bureau = b.code AND m.actif AND m.parti_id = $2
        LEFT JOIN utilisateur u ON u.id = m.utilisateur_id WHERE s.commune = $1 GROUP BY b.code, s.nom ORDER BY couverts, s.nom, b.numero`, [p, moi.partiId]);
      return q(`
        SELECT t.code, t.nom, t.niveau, count(DISTINCT b.code)::int AS bureaux, count(DISTINCT m.bureau)::int AS couverts
        FROM territoire t LEFT JOIN site_vote s ON s.commune = t.code OR s.commune LIKE t.code || '.%' LEFT JOIN bureau_vote b ON b.site_id = s.id
        LEFT JOIN membre m ON m.bureau = b.code AND m.actif AND m.parti_id = $2
        WHERE t.parent IS NOT DISTINCT FROM $1 GROUP BY t.code ORDER BY bureaux DESC, t.nom`, [p ?? null, moi.partiId]);
    });
  }

  /** Bureaux pour lesquels la personne pourra saisir des résultats. */
  @Get('mes-bureaux') @Autoriser('admin', 'superviseur', 'controleur')
  mesBureaux(@Soi() soi: Acces, @Query('q') q = '') {
    const motif = `%${String(q).trim().slice(0, 80).replace(/[\\%_]/g, '\\$&')}%`;
    return this.dans(soi, (sql, moi) => sql(`SELECT b.code, s.nom, b.lettre, b.inscrits, b.ressorts, c.nom AS commune,
        ARRAY(SELECT DISTINCT v.scrutin FROM saisie v WHERE v.bureau = b.code AND v.parti_id = $4) AS saisis,
        ARRAY(SELECT v.scrutin FROM saisie_courante v WHERE v.bureau = b.code AND v.parti_id = $4 AND v.decision = 'rejete') AS rejetes
      FROM bureau_vote b JOIN site_vote s ON s.id = b.site_id JOIN territoire c ON c.code = s.commune
      WHERE ($1::text IS NULL OR b.code = $1) AND ${dansPerimetre(2, 's.commune')} AND unaccent(s.nom) ILIKE unaccent($3)
      ORDER BY c.nom, b.numero LIMIT 100`, [moi.bureau, moi.territoire, motif, moi.partiId]));
  }

  @Get('journal') @Autoriser('admin')
  journal(@Soi() soi: Acces) {
    return this.dans(soi, (q, moi) => q(`SELECT j.id, j.action, j.detail, j.le, u.nom AS auteur FROM journal j JOIN utilisateur u ON u.id = j.auteur_id
      WHERE j.parti_id = $1 ORDER BY j.id DESC LIMIT 200`, [moi.partiId]));
  }

  private async cible(q: Requete, role: Role, code?: string): Promise<Cible> {
    if (role === 'admin') return { territoire: null, bureau: null, commune: null };
    if (!code) throw new BadRequestException('Choisissez une circonscription ou un bureau de vote.');
    const [t] = await q<{ code: string; niveau: number }>('SELECT code, niveau FROM territoire WHERE code = $1', [code]);
    if (t) return { territoire: t.code, bureau: null, commune: null };
    const [b] = await q<{ code: string; commune: string }>('SELECT b.code, s.commune FROM bureau_vote b JOIN site_vote s ON s.id = b.site_id WHERE b.code = $1', [code]);
    if (!b) throw new BadRequestException(`Circonscription ou bureau inconnu : ${code}.`);
    if (role === 'superviseur') throw new BadRequestException('Un superviseur doit avoir une commune, un département ou une région.');
    return { territoire: null, bureau: b.code, commune: b.commune };
  }

  /** Un administrateur gère tout le parti ; un superviseur, seulement les contrôleurs de son territoire. */
  private exigerAutorite(moi: Membre, role: Role, c: Cible) {
    if (moi.role === 'admin') return;
    if (moi.role !== 'superviseur' || role !== 'controleur') throw new ForbiddenException('Un superviseur ne peut gérer que des contrôleurs.');
    if (!couvre(moi.territoire, c.territoire ?? c.commune ?? '')) throw new ForbiddenException('Cette personne est hors de votre périmètre.');
  }

  private async membre(q: Requete, moi: Membre, soi: Acces, id: number) {
    const [m] = await q<Personne>(`SELECT m.id, m.utilisateur_id, m.role, m.territoire, m.bureau, s.commune FROM membre m ${JOINTURES}
      WHERE m.id = $1 AND m.parti_id = $2 AND m.actif`, [id, moi.partiId]);
    if (!m) throw new NotFoundException('Membre introuvable.');
    if (m.utilisateur_id === soi.utilisateurId) throw new BadRequestException('Vous ne pouvez pas faire cette action sur votre propre compte.');
    this.exigerAutorite(moi, m.role, m);
    return m;
  }

  private noter(q: Requete, soi: Acces, action: string, detail: object) {
    return q('INSERT INTO journal (parti_id, auteur_id, action, detail) VALUES ($1, $2, $3, $4)', [soi.membre!.partiId, soi.utilisateurId, action, detail]);
  }
}
