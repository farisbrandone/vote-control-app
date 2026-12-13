import { Body, ConflictException, Controller, Get, GoneException, HttpCode, HttpException, Ip, Patch, Post, Res, UnauthorizedException } from '@nestjs/common';
import { z } from 'zod';
import { Acces, Autoriser, COOKIE, motDePasse, Soi, telephone, texte, Valider } from './acces';
import { Db, Requete } from './db';
import { empreinte, hacher, Limiteur, nouveauJeton, verifier } from './securite';

/** Un contrôleur formé mi-janvier doit être encore connecté le soir du vote, même sans réseau. */
const JOURS = 30;
const Connexion = z.object({ telephone, motDePasse: z.string().min(1, 'Mot de passe : champ obligatoire.').max(200) });
const Demande = z.object({
  sigle: texte('Sigle', 20), parti: texte('Nom du parti', 200), recepisse: texte('Récépissé', 120),
  nom: texte('Votre nom'), telephone, motDePasse,
});
const Jeton = z.object({ jeton: z.string().min(10).max(100) });
const Acceptation = Jeton.extend({ nom: texte('Votre nom'), motDePasse });
const Nouveau = Jeton.extend({ motDePasse });
const Changement = z.object({ ancien: z.string().min(1).max(200), motDePasse });

type Reponse = { header(nom: string, valeur: string): unknown };
type Invitation = { id: number; parti_id: number; telephone: string; nom: string; role: string; territoire: string | null; bureau: string | null };

@Controller()
export class ComptesController {
  private readonly echecs = new Limiteur(10, 15 * 60_000);
  private readonly demandes = new Limiteur(10, 60 * 60_000);
  constructor(private readonly db: Db) {}

  @Post('connexion') @HttpCode(200)
  async connexion(@Body(new Valider(Connexion)) d: z.infer<typeof Connexion>, @Ip() ip: string, @Res({ passthrough: true }) res: Reponse) {
    const [u] = await this.authentifier(ip, d.telephone, d.motDePasse);
    return this.ouvrir(this.db.query, u.id, res);
  }

  @Post('deconnexion') @HttpCode(204) @Autoriser()
  async deconnexion(@Soi() soi: Acces, @Res({ passthrough: true }) res: Reponse) {
    await this.db.query('DELETE FROM session WHERE jeton_hash = $1', [empreinte(soi.jeton)]);
    res.header('Set-Cookie', this.cookie('', 0));
  }

  @Get('moi') @Autoriser()
  moi(@Soi() { jeton: _, ...soi }: Acces) { return soi; }

  @Patch('moi/mot-de-passe') @HttpCode(204) @Autoriser()
  async changer(@Soi() soi: Acces, @Body(new Valider(Changement)) d: z.infer<typeof Changement>, @Ip() ip: string) {
    await this.authentifier(ip, soi.telephone, d.ancien);
    const hash = await hacher(d.motDePasse);
    await this.db.dans({}, async (q) => {
      await q('UPDATE utilisateur SET mot_de_passe = $2 WHERE id = $1', [soi.utilisateurId, hash]);
      await q('DELETE FROM session WHERE utilisateur_id = $1 AND jeton_hash <> $2', [soi.utilisateurId, empreinte(soi.jeton)]);
    });
  }

  /** Demande d'ouverture d'un compte parti : inutilisable tant que la plateforme ne l'a pas validée. */
  @Post('partis')
  async demander(@Body(new Valider(Demande)) d: z.infer<typeof Demande>, @Ip() ip: string, @Res({ passthrough: true }) res: Reponse) {
    if (this.demandes.bloque(ip)) throw new HttpException('Trop de demandes. Réessayez dans une heure.', 429);
    this.demandes.compter(ip);
    const hash = await hacher(d.motDePasse);
    return this.db.dans({}, async (q) => {
      const [u] = await q<{ id: number }>(
        'INSERT INTO utilisateur (telephone, nom, mot_de_passe) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING id', [d.telephone, d.nom, hash]);
      if (!u) throw new ConflictException('Demande impossible avec ce numéro. Si vous avez déjà un compte, connectez-vous.');
      const [p] = await q<{ id: number }>(
        'INSERT INTO parti (sigle, nom, recepisse, contact_id) VALUES ($1, $2, $3, $4) RETURNING id', [d.sigle, d.parti, d.recepisse, u.id]);
      await q(`SELECT set_config('app.parti', $1, true)`, [String(p.id)]);
      await q(`INSERT INTO membre (parti_id, utilisateur_id, role) VALUES ($1, $2, 'admin')`, [p.id, u.id]);
      await q(`INSERT INTO journal (parti_id, auteur_id, action) VALUES ($1, $2, 'demande_parti')`, [p.id, u.id]);
      return this.ouvrir(q, u.id, res);
    });
  }

  @Post('invitations/lire') @HttpCode(200)
  async lireInvitation(@Body(new Valider(Jeton)) d: z.infer<typeof Jeton>) {
    const { i, existe } = await this.db.dans({ jeton: empreinte(d.jeton) }, async (q) => {
      const i = await this.invitation(q, d.jeton);
      const [x] = await q(`SELECT p.sigle, p.nom AS parti, coalesce(t.nom, s.nom || ' / ' || b.lettre || ', ' || c.nom) AS perimetre
        FROM parti p LEFT JOIN territoire t ON t.code = $2 LEFT JOIN bureau_vote b ON b.code = $3
        LEFT JOIN site_vote s ON s.id = b.site_id LEFT JOIN territoire c ON c.code = s.commune WHERE p.id = $1`, [i.parti_id, i.territoire, i.bureau]);
      const existe = (await q('SELECT 1 FROM utilisateur WHERE telephone = $1', [i.telephone])).length > 0;
      return { i: { ...x, nom: i.nom, telephone: i.telephone, role: i.role }, existe };
    });
    return { ...i, compteExistant: existe };
  }

  /** Nouveau numéro : crée le compte. Numéro connu : le mot de passe actuel est exigé. */
  @Post('invitations/accepter') @HttpCode(200)
  async accepter(@Body(new Valider(Acceptation)) d: z.infer<typeof Acceptation>, @Ip() ip: string, @Res({ passthrough: true }) res: Reponse) {
    const ctx = { jeton: empreinte(d.jeton) };
    const apercu = await this.db.dans(ctx, (q) => this.invitation(q, d.jeton));
    const [connu] = await this.db.query<{ id: number; plateforme: boolean }>('SELECT id, plateforme FROM utilisateur WHERE telephone = $1', [apercu.telephone]);
    if (connu) await this.authentifier(ip, apercu.telephone, d.motDePasse);
    // Sinon un parti pourrait réinitialiser le mot de passe d'un administrateur de la plateforme.
    if (connu?.plateforme) throw new ConflictException('Un administrateur de la plateforme ne peut pas rejoindre un parti.');
    const hash = connu ? '' : await hacher(d.motDePasse);
    return this.db.dans({ ...ctx, parti: apercu.parti_id }, async (q) => {
      // La suppression verrouille l'invitation : un lien ne sert qu'une fois.
      const [i] = await q<Invitation>('DELETE FROM invitation WHERE jeton_hash = $1 AND expire_le > now() RETURNING *', [ctx.jeton]);
      if (!i) throw new GoneException('Ce lien a déjà été utilisé ou a expiré.');
      const [u] = connu ? [connu] : await q<{ id: number }>(
        'INSERT INTO utilisateur (telephone, nom, mot_de_passe) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING id', [i.telephone, d.nom, hash]);
      if (!u) throw new ConflictException('Un compte vient d’être créé avec ce numéro. Rouvrez le lien.');
      const [m] = await q(`INSERT INTO membre (parti_id, utilisateur_id, role, territoire, bureau) VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (utilisateur_id) WHERE actif DO NOTHING RETURNING id`, [i.parti_id, u.id, i.role, i.territoire, i.bureau]);
      if (!m) throw new ConflictException('Votre compte est déjà rattaché à une équipe. Demandez d’abord à en être retiré.');
      await q(`INSERT INTO journal (parti_id, auteur_id, action, detail) VALUES ($1, $2, 'invitation_acceptee', $3)`,
        [i.parti_id, u.id, { role: i.role, territoire: i.territoire, bureau: i.bureau }]);
      return this.ouvrir(q, u.id, res);
    });
  }

  @Post('mot-de-passe') @HttpCode(204)
  async reinitialiser(@Body(new Valider(Nouveau)) d: z.infer<typeof Nouveau>) {
    const hash = await hacher(d.motDePasse);
    await this.db.dans({}, async (q) => {
      const [r] = await q<{ utilisateur_id: number }>(
        'DELETE FROM reinitialisation WHERE jeton_hash = $1 AND expire_le > now() RETURNING utilisateur_id', [empreinte(d.jeton)]);
      if (!r) throw new GoneException('Ce lien a déjà été utilisé ou a expiré.');
      await q('UPDATE utilisateur SET mot_de_passe = $2 WHERE id = $1', [r.utilisateur_id, hash]);
      await q('DELETE FROM session WHERE utilisateur_id = $1', [r.utilisateur_id]);
    });
  }

  private async invitation(q: Requete, jeton: string) {
    const [i] = await q<Invitation>(`SELECT i.* FROM invitation i JOIN parti p ON p.id = i.parti_id
      WHERE i.jeton_hash = $1 AND i.expire_le > now() AND p.statut = 'actif'`, [empreinte(jeton)]);
    if (!i) throw new GoneException('Ce lien a déjà été utilisé ou a expiré.');
    return i;
  }

  private async authentifier(ip: string, tel: string, mdp: string) {
    const cle = `${ip}|${tel}`;
    if (this.echecs.bloque(cle)) throw new HttpException('Trop de tentatives. Réessayez dans 15 minutes.', 429);
    this.echecs.compter(cle);
    const r = await this.db.query<{ id: number; mot_de_passe: string }>('SELECT id, mot_de_passe FROM utilisateur WHERE telephone = $1', [tel]);
    if (!(await verifier(mdp, r[0]?.mot_de_passe)) || !r[0]) throw new UnauthorizedException('Numéro ou mot de passe incorrect.');
    this.echecs.oublier(cle);
    return r;
  }

  /** Cookie pour le web ; le jeton renvoyé sert à l'application mobile (en-tête Bearer). */
  async ouvrir(q: Requete, utilisateurId: number, res: Reponse) {
    const jeton = nouveauJeton();
    await q('DELETE FROM session WHERE utilisateur_id = $1 AND expire_le <= now()', [utilisateurId]);
    await q(`INSERT INTO session VALUES ($1, $2, now() + make_interval(days => $3))`, [empreinte(jeton), utilisateurId, JOURS]);
    res.header('Set-Cookie', this.cookie(jeton, JOURS * 86400));
    return { jeton };
  }
  private cookie(v: string, age: number) {
    return `${COOKIE}=${v}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${process.env.NODE_ENV === 'production' && process.env.COOKIE_SECURE !== '0' ? '; Secure' : ''}`;
  }
}
