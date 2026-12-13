import { Controller, ForbiddenException, Get, MessageEvent, NotFoundException, OnModuleInit, Param, Query, Sse } from '@nestjs/common';
import { GRAVES, repartir } from '@vote/commun';
import { filter, map, merge, Observable, of, takeUntil, timer } from 'rxjs';
import { Acces, Autoriser, couvre, Soi } from './acces';
import { Db } from './db';
import { Flux } from './flux';

type Voix = Record<string, number>;
type Commune = {
  code: string; nom: string; circ: number; bureaux: number; recus: number;
  inscrits: number; votants: number; nuls: number; exprimes: number; aVerifier: number; valides: number;
};
type Circ = { id: number; nom: string; sieges: number; communes: number; type: string };
const CHAMPS = ['bureaux', 'recus', 'inscrits', 'votants', 'nuls', 'exprimes', 'aVerifier', 'valides'] as const;
const POINTS = 40;

/** Un PV rejeté ne compte jamais. $4 : codes des alertes graves. */
const FILTRES = { tous: '$4::text[] IS NOT NULL', coherents: 'NOT v.alertes && $4::text[]', valides: `v.decision = 'valide' AND $4::text[] IS NOT NULL` };
type Filtre = keyof typeof FILTRES;
/** Dernière version de chaque bureau. $1 scrutin, $2 parti, $3 territoire. */
const recus = (f: Filtre) => `v AS (
  SELECT v.*, s.commune FROM saisie_courante v JOIN bureau_vote b ON b.code = v.bureau JOIN site_vote s ON s.id = b.site_id
  WHERE v.scrutin = $1 AND v.parti_id = $2 AND ($3::text IS NULL OR s.commune = $3 OR s.commune LIKE $3 || '.%')
    AND v.decision IS DISTINCT FROM 'rejete' AND ${FILTRES[f]})`;

/** Saisie citoyenne : seulement les bureaux concordants. Mêmes colonnes que ci-dessus. */
const CITOYENS = `v AS (
  SELECT c.*, '{}'::text[] AS alertes, 'valide' AS decision, s.commune FROM bureau_citoyen k JOIN contribution c ON c.id = k.id JOIN bureau_vote b ON b.code = c.bureau JOIN site_vote s ON s.id = b.site_id
  WHERE c.scrutin = $1 AND k.scrutin = $1 AND k.statut = 'concordant' AND $2::int IS NULL AND ($3::text IS NULL OR s.commune = $3 OR s.commune LIKE $3 || '.%') AND $4::text[] IS NOT NULL)`;

type Calcul = { p: Promise<unknown>; debut: number; fin: number; perime: boolean };
const pause = (ms: number) => new Promise((ok) => setTimeout(ok, Math.max(0, ms)));

@Controller('parti') @Autoriser('admin', 'superviseur')
export class TotauxController implements OnModuleInit {
  /**
   * Un même calcul sert tous les écrans du parti et devient périmé dès qu'un résultat arrive. Pendant le pic, deux calculs
   * d'une même vue sont espacés de 3 fois leur durée (5 s au plus) : la demande patiente, mais reçoit toujours des chiffres à jour.
   */
  private readonly memoire = new Map<string, Calcul>();
  constructor(private readonly db: Db, private readonly flux: Flux) {}

  onModuleInit() {
    this.flux.perimes.subscribe((parti) => { for (const [k, c] of this.memoire) if (c.debut && (!parti || k.startsWith(`${parti}|`))) c.perime = true; });
  }

  /** Prévient les écrans ouverts qu'il y a du nouveau, sans transmettre de donnée. Coupé au bout de 10 min : le navigateur se reconnecte et son accès est revérifié. */
  @Sse('flux')
  suivre(@Soi() soi: Acces): Observable<MessageEvent> {
    const parti = soi.membre!.partiId;
    return merge(of('pret'), timer(25000, 25000).pipe(map(() => 'vivant')), this.flux.saisies.pipe(filter((p) => p === parti || p === 0), map(() => 'saisie')))
      .pipe(map((data) => ({ data })), takeUntil(timer(600_000)));
  }

  @Get('totaux/:scrutin')
  totaux(@Soi() soi: Acces, @Param('scrutin') scrutin: string, @Query('territoire') territoire?: string, @Query('filtre') choix?: string) {
    const moi = soi.membre!, t = territoire || moi.territoire;
    const filtre: Filtre = choix === 'coherents' || choix === 'valides' ? choix : 'tous';
    if (t && !couvre(moi.territoire, t)) throw new ForbiddenException('Ce territoire est hors de votre périmètre.');
    const cle = `${moi.partiId}|${scrutin}|${t ?? ''}|${filtre}`;
    const avant = this.memoire.get(cle);
    if (avant && !avant.perime) return avant.p;
    if (this.memoire.size > 2000) this.memoire.clear();
    const c: Calcul = { p: Promise.resolve(), debut: 0, fin: 0, perime: false };
    this.memoire.set(cle, c);
    c.p = (async () => {
      if (avant) {
        await avant.p.catch(() => {});
        await pause(Math.min(5000, 3 * (avant.fin - avant.debut)) - (Date.now() - avant.fin));
      }
      c.debut = Date.now();
      try { return await this.calculer(moi.partiId, scrutin, t, filtre); }
      catch (e) { this.memoire.delete(cle); throw e; }
      finally { c.fin = Date.now(); }
    })();
    return c.p;
  }

  /** Pour la page publique. `parti` null : saisie citoyenne. Les sièges et les alertes restent internes aux partis. */
  async publics(scrutin: string, territoire: string | null, parti: number | null, filtre: Filtre | null) {
    const r = await this.calculer(parti, scrutin, territoire, filtre ?? 'valides');
    const epurer = ({ aVerifier: _a, valides: _v, ...x }: Record<string, unknown>) => x;
    return { total: epurer(r.total), enfants: r.enfants.map(epurer), evolution: r.evolution };
  }

  private calculer(parti: number | null, scrutin: string, territoire: string | null, filtre: Filtre) {
    const p = [scrutin, parti, territoire, GRAVES], RECUS = parti === null ? CITOYENS : recus(filtre);
    const VOIX = parti === null ? 'contribution_voix' : 'saisie_voix', CLE = parti === null ? 'contribution_id' : 'saisie_id';
    return this.db.dans({ parti: parti ?? undefined }, async (q) => {
      const [s] = await q<{ type: string }>('SELECT type FROM scrutin WHERE id = $1', [scrutin]);
      const [lieu] = territoire ? await q<{ niveau: number }>('SELECT niveau FROM territoire WHERE code = $1', [territoire]) : [{ niveau: 0 }];
      if (!s || !lieu) throw new NotFoundException('Scrutin ou territoire inconnu.');
      const communes = await q<Commune>(`WITH ${RECUS},
          n AS (SELECT s.commune, count(*) AS bureaux FROM bureau_vote b JOIN site_vote s ON s.id = b.site_id GROUP BY 1),
          r AS (SELECT commune, count(*) AS recus, sum(inscrits) AS inscrits, sum(votants) AS votants, sum(nuls) AS nuls, sum(exprimes) AS exprimes,
                  count(*) FILTER (WHERE alertes && $4::text[]) AS a, count(*) FILTER (WHERE decision = 'valide') AS ok FROM v GROUP BY 1)
        SELECT t.code, t.nom, cc.circonscription_id AS circ, coalesce(n.bureaux, 0)::int AS bureaux, coalesce(recus, 0)::int AS recus, coalesce(r.inscrits, 0)::int AS inscrits,
          coalesce(votants, 0)::int AS votants, coalesce(nuls, 0)::int AS nuls, coalesce(exprimes, 0)::int AS exprimes, coalesce(a, 0)::int AS "aVerifier", coalesce(ok, 0)::int AS valides
        FROM territoire t LEFT JOIN circonscription_commune cc ON cc.commune = t.code AND cc.scrutin = $1 LEFT JOIN n ON n.commune = t.code LEFT JOIN r ON r.commune = t.code
        WHERE t.niveau = 3 AND ($3::text IS NULL OR t.code = $3 OR t.code LIKE $3 || '.%')`, p);
      const voix = await q<{ commune: string; sigle: string; voix: number }>(`WITH ${RECUS} SELECT v.commune, l.sigle, sum(x.voix)::int AS voix
        FROM v JOIN ${VOIX} x ON x.${CLE} = v.id JOIN liste l ON l.id = x.liste_id GROUP BY 1, 2`, p);
      const parCommune = new Map<string, Voix>();
      for (const v of voix) (parCommune.get(v.commune) ?? parCommune.set(v.commune, {}).get(v.commune)!)[v.sigle] = v.voix;

      const agreger = (l: Commune[]) => {
        const r = Object.fromEntries(CHAMPS.map((c) => [c, l.reduce((s, x) => s + x[c], 0)])) as Record<(typeof CHAMPS)[number], number>;
        const total: Voix = {};
        for (const c of l) for (const [k, n] of Object.entries(parCommune.get(c.code) ?? {})) total[k] = (total[k] ?? 0) + n;
        return { ...r, voix: total };
      };

      const enfants = lieu.niveau < 3
        ? (await q<{ code: string; nom: string; niveau: number }>('SELECT code, nom, niveau FROM territoire WHERE parent IS NOT DISTINCT FROM $1 ORDER BY nom', [territoire]))
          .map((t) => ({ ...t, ...agreger(communes.filter((c) => couvre(t.code, c.code))) }))
        : await q(`WITH ${RECUS} SELECT b.code, s.nom || ' / ' || b.lettre AS nom, 4 AS niveau, 1 AS bureaux, (v.id IS NOT NULL)::int AS recus, coalesce(v.inscrits, 0) AS inscrits,
            coalesce(v.votants, 0) AS votants, coalesce(v.nuls, 0) AS nuls, coalesce(v.exprimes, 0) AS exprimes, coalesce(v.alertes && $4::text[], false)::int AS "aVerifier", coalesce(v.decision = 'valide', false)::int AS valides,
            coalesce((SELECT jsonb_object_agg(l.sigle, x.voix) FROM ${VOIX} x JOIN liste l ON l.id = x.liste_id WHERE x.${CLE} = v.id), '{}') AS voix
          FROM bureau_vote b JOIN site_vote s ON s.id = b.site_id LEFT JOIN v ON v.bureau = b.code WHERE s.commune = $3 ORDER BY (v.id IS NULL), s.nom, b.numero`, p);

      // Sièges : seulement pour les circonscriptions entièrement comprises dans le territoire affiché.
      const circs = await q<Circ>(`SELECT c.id, c.nom, c.sieges, $2::text AS type, (SELECT count(*) FROM circonscription_commune x WHERE x.circonscription_id = c.id)::int AS communes
        FROM circonscription c WHERE c.scrutin = $1 ORDER BY c.nom`, [scrutin, s.type]);
      const sieges = circs.flatMap((c) => {
        const l = communes.filter((x) => x.circ === c.id);
        if (l.length !== c.communes) return [];
        const a = agreger(l);
        return [{ id: c.id, nom: c.nom, total: c.sieges, bureaux: a.bureaux, recus: a.recus, ...repartir(Object.entries(a.voix).map(([sigle, n]) => ({ sigle, voix: n })), c.sieges, s.type) }];
      });

      return { total: agreger(communes), enfants, sieges, evolution: await this.evolution(q, p, RECUS, VOIX, CLE) };
    });
  }

  /** Cumul des voix au fil des bureaux reçus, en 40 étapes au plus. */
  private async evolution(q: Db['query'], p: unknown[], RECUS: string, VOIX: string, CLE: string) {
    const l = await q<{ pas: number; recus: number; jusqua: string; voix: Voix }>(`WITH ${RECUS},
        o AS (SELECT id, recu_le, ntile(${POINTS}) OVER (ORDER BY recu_le, id) AS pas FROM v),
        e AS (SELECT pas, count(*)::int AS recus, max(recu_le) AS jusqua FROM o GROUP BY pas),
        x AS (SELECT o.pas, l.sigle, sum(sv.voix)::int AS voix FROM o JOIN ${VOIX} sv ON sv.${CLE} = o.id JOIN liste l ON l.id = sv.liste_id GROUP BY 1, 2)
      SELECT e.pas, e.recus, e.jusqua, jsonb_object_agg(x.sigle, x.voix) AS voix FROM e JOIN x USING (pas) GROUP BY 1, 2, 3 ORDER BY 1`, p);
    let recus = 0; const cumul: Voix = {};
    return l.map((e) => {
      recus += e.recus;
      for (const [k, n] of Object.entries(e.voix)) cumul[k] = (cumul[k] ?? 0) + n;
      return { recus, jusqua: e.jusqua, voix: { ...cumul } };
    });
  }
}
