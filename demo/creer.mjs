// Crée la base de démonstration « vote_demo » : une soirée électorale fictive dans la région du Centre.
// Ne touche jamais à la base réelle. Usage : npm run demo:creer
import { spawnSync } from 'node:child_process';
import { randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { alertes, BASE, dessinerPv, hasard, PHOTOS, RACINE, SERVEUR, tirer } from './modele.mjs';

const r = hasard('demo'), un = (l) => l[Math.floor(r() * l.length)], MDP = 'demo2027';
const racine = new pg.Client({ connectionString: `${SERVEUR}/postgres` });
await racine.connect();
await racine.query(`DROP DATABASE IF EXISTS ${BASE} WITH (FORCE)`); await racine.query(`CREATE DATABASE ${BASE}`); await racine.end();
rmSync(PHOTOS, { recursive: true, force: true });
const url = `${SERVEUR}/${BASE}`, imp = spawnSync('node', ['db/scripts/import.mjs'], { cwd: RACINE, env: { ...process.env, OWNER_DATABASE_URL: url }, encoding: 'utf8' });
if (imp.status) throw new Error(imp.stderr);
console.log('Référentiel importé.');
const db = new pg.Client({ connectionString: url }); await db.connect();
const q = async (sql, p) => (await db.query(sql, p)).rows;
const inserer = async (table, lignes, colonnes) => { for (let i = 0; i < lignes.length; i += 2000) await q(`INSERT INTO ${table} (${colonnes}) SELECT ${colonnes} FROM jsonb_populate_recordset(NULL::${table}, $1::jsonb)`, [JSON.stringify(lignes.slice(i, i + 2000))]); };
await q('BEGIN');

// Deux scrutins seulement, ouverts maintenant.
await q(`DELETE FROM liste WHERE circonscription_id IN (SELECT c.id FROM circonscription c JOIN scrutin s ON s.id = c.scrutin WHERE NOT s.essai)`);
for (const t of ['circonscription_commune', 'circonscription']) await q(`DELETE FROM ${t} WHERE scrutin IN (SELECT id FROM scrutin WHERE NOT essai)`);
await q('DELETE FROM scrutin WHERE NOT essai');
await q(`UPDATE scrutin SET nom = CASE type WHEN 'municipales' THEN 'Municipales (démo)' ELSE 'Législatives (démo)' END, ouvre = now() - interval '3 hours', ferme = now() + interval '1 year', public = true, communes_pilotes = CASE type WHEN 'municipales' THEN '{CMR.002.007.006}'::text[] ELSE '{}' END`);

// Personnes fictives, même mot de passe pour toutes.
const sel = randomBytes(16), hash = `${sel.toString('hex')}:${scryptSync(MDP, sel, 64).toString('hex')}`;
const PRENOMS = ['Awa', 'Paul', 'Mireille', 'Ibrahim', 'Solange', 'Éric', 'Fatima', 'Serge', 'Nadège', 'Alain', 'Clarisse', 'Moussa', 'Judith', 'Bruno', 'Estelle', 'Hamadou', 'Rosine', 'Cédric'], NOMS = ['Ateba', 'Nkolo', 'Mbarga', 'Essomba', 'Fotso', 'Bello', 'Ngono', 'Tchoua', 'Abega', 'Manga', 'Kamga', 'Owona', 'Eyenga', 'Talla', 'Biloa', 'Njoya'];
let numero = 0;
const personne = async (tel, nom, plateforme = false) => (await q('INSERT INTO utilisateur (telephone, nom, mot_de_passe, plateforme) VALUES ($1, $2, $3, $4) RETURNING id', [tel, nom, hash, plateforme]))[0].id;
const plateforme = await personne('+237699000000', 'Administration (démo)', true);
const parti = async (sigle, nom, tel, chef) => { const c = await personne(tel, chef); return { chef: c, id: (await q(`INSERT INTO parti (sigle, nom, recepisse, statut, contact_id, decide_le, decide_par) VALUES ($1, $2, 'DEMO-001', 'actif', $3, now(), $4) RETURNING id`, [sigle, nom, c, plateforme]))[0].id }; };
const A = await parti('ALPHA', 'Parti Alpha (fictif)', '+237699000001', 'Claire Mballa'), B = await parti('BETA', 'Parti Bêta (fictif)', '+237699000011', 'Jean Ewane');
const enAttente = await personne('+237699000021', 'Marc Ondoa');
const C = (await q(`INSERT INTO parti (sigle, nom, recepisse, contact_id) VALUES ('GAMMA', 'Parti Gamma (fictif)', 'DEMO-003', $1) RETURNING id`, [enAttente]))[0].id;
const membre = (p, u, role, territoire = null, bureau = null) => q('INSERT INTO membre (parti_id, utilisateur_id, role, territoire, bureau) VALUES ($1, $2, $3, $4, $5)', [p, u, role, territoire, bureau]);
await membre(A.id, A.chef, 'admin'); await membre(B.id, B.chef, 'admin'); await membre(C, enAttente, 'admin');
const supMfoundi = await personne('+237699000002', 'Daniel Nkoa'), supLekie = await personne('+237699000003', 'Sylvie Onana');
await membre(A.id, supMfoundi, 'superviseur', 'CMR.002.007'); await membre(A.id, supLekie, 'superviseur', 'CMR.002.002');

const bureaux = await q(`SELECT b.code, b.numero, b.lettre, b.inscrits, s.nom, s.commune, t.nom AS "communeNom" FROM bureau_vote b JOIN site_vote s ON s.id = b.site_id JOIN territoire t ON t.code = s.commune ORDER BY b.code`);
const listes = {}, circ = {};
for (const s of ['essai-municipales', 'essai-legislatives']) {
  circ[s] = Object.fromEntries((await q('SELECT commune, circonscription_id AS c FROM circonscription_commune WHERE scrutin = $1', [s])).map((x) => [x.commune, x.c])); listes[s] = {};
  for (const l of await q('SELECT l.id, l.sigle, l.circonscription_id AS c FROM liste l JOIN circonscription c ON c.id = l.circonscription_id WHERE c.scrutin = $1 ORDER BY l.sigle', [s])) (listes[s][l.c] ??= []).push(l);
}
const listesDe = (s, b) => listes[s][circ[s][b.commune]];

// Contrôleurs : environ 7 bureaux sur 10 pour Alpha, 4 sur 10 pour Bêta. Le bureau d'Awa est gardé pour l'essai.
const AWA = '002.007.006-0119', auteurs = { [A.id]: {}, [B.id]: {} }, gens = [];
for (const [p, part] of [[A.id, 0.7], [B.id, 0.4]]) for (const b of bureaux) if (b.code !== AWA && r() < part) gens.push({ p, b: b.code, tel: `+23769${String(1000000 + ++numero)}`, nom: `${un(PRENOMS)} ${un(NOMS)}` });
for (let i = 0; i < gens.length; i += 2000) {
  const l = gens.slice(i, i + 2000), ids = Object.fromEntries((await q(`INSERT INTO utilisateur (telephone, nom, mot_de_passe) SELECT x.tel, x.nom, $2 FROM jsonb_to_recordset($1::jsonb) AS x(tel text, nom text) RETURNING id, telephone`, [JSON.stringify(l), hash])).map((x) => [x.telephone, x.id]));
  for (const g of l) auteurs[g.p][g.b] = ids[g.tel];
  await q(`INSERT INTO membre (parti_id, utilisateur_id, role, bureau) SELECT x.p, x.u, 'controleur', x.b FROM jsonb_to_recordset($1::jsonb) AS x(p int, u int, b text)`, [JSON.stringify(l.map((g) => ({ p: g.p, u: ids[g.tel], b: g.b })))]);
}
const awa = await personne('+237699000004', 'Awa Ngono'); await membre(A.id, awa, 'controleur', null, AWA); auteurs[A.id][AWA] = awa;
await q(`INSERT INTO invitation (parti_id, jeton_hash, telephone, nom, role, bureau, cree_par) VALUES ($1, $2, '+237699000099', 'Invité En Attente', 'controleur', '002.007.006-0120', $3)`, [A.id, randomBytes(32), A.chef]);
console.log(`${gens.length + 1} contrôleurs.`);

// Résultats reçus. La plupart sont déjà vérifiés ; 110 attendent, avec une photo qui correspond… ou pas.
const saisies = [], voix = [], photos = [], verifs = [], aDessiner = [];
const generique = 'demo/specimen.jpg';
for (const [p, parti_] of [[A, 'A'], [B, 'B']]) for (const [s, part] of [['essai-municipales', 0.62], ['essai-legislatives', 0.55]]) {
  let reste = parti_ === 'A' ? 55 : 10;
  for (const b of bureaux) {
    const auteur = auteurs[p.id][b.code], force = b.code === AWA && parti_ === 'A' && s === 'essai-municipales';
    if (!force && (!auteur || b.code === AWA || r() > part / (parti_ === 'A' ? 0.7 : 0.6))) continue;
    const l = listesDe(s, b), vrai = tirer(s, b, l), c = structuredClone(vrai), ville = b.commune.startsWith('CMR.002.007');
    const tirage = r(), attend = !force && reste > 0 && r() < (ville ? 0.07 : 0.015);
    // Erreurs de recopie : un chiffre oublié ou deux voix échangées.
    const faux = force || (attend ? tirage < 0.25 : tirage < 0.02);
    if (faux) { const i = c.voix.indexOf(Math.max(...c.voix)); if (tirage < 0.12 || l.length < 2) c.voix[i] = Math.floor(c.voix[i] / 10); else { const j = (i + 1) % l.length; [c.voix[i], c.voix[j]] = [c.voix[j], c.voix[i]]; } }
    const a = alertes(c, b.inscrits), id = randomUUID(), le = new Date(Date.now() - (ville ? 0.35 + r() * 1.1 : r() * 2) * 4500e3 - 60e3);
    saisies.push({ id, parti_id: p.id, scrutin: s, bureau: b.code, version: 1, auteur_id: auteur, ...{ inscrits: c.inscrits, votants: c.votants, nuls: c.nuls, exprimes: c.exprimes }, alertes: a, saisi_le: le, recu_le: le });
    l.forEach((x, i) => voix.push({ saisie_id: id, parti_id: p.id, liste_id: x.id, voix: c.voix[i] }));
    const avecPhoto = attend || force || r() < 0.95, photo = { id: randomUUID(), saisie_id: id, parti_id: p.id, auteur_id: auteur, cle: generique, octets: 1, sha256: '\\x00', recu_le: le };
    if (attend || force) { reste--; photo.cle = `demo/${photo.id}.jpg`; aDessiner.push({ photo, b, s, l, vrai }); }
    if (avecPhoto) photos.push(photo);
    // Bêta vérifie moins bien : certaines erreurs passent, ce que la comparaison publique doit révéler.
    const rejet = faux && (parti_ === 'A' || r() < 0.4);
    if (!attend && avecPhoto) verifs.push({ saisie_id: id, parti_id: p.id, auteur_id: p.chef, decision: rejet ? 'rejete' : 'valide', motif: rejet ? 'Chiffres différents du PV' : null, le: new Date(le.getTime() + 600e3) });
  }
}
await inserer('saisie', saisies, 'id, parti_id, scrutin, bureau, version, auteur_id, inscrits, votants, nuls, exprimes, alertes, saisi_le, recu_le');
await inserer('saisie_voix', voix, 'saisie_id, parti_id, liste_id, voix');
await inserer('verification', verifs, 'saisie_id, parti_id, auteur_id, decision, motif, le');
console.log(`${saisies.length} PV simulés. Dessin de ${aDessiner.length} photos…`);

// Témoins dans la commune pilote : bureaux confirmés, en cours et contradictoires.
const temoins = []; for (let i = 0; i < 60; i++) temoins.push(await personne(`+2376991${String(i).padStart(5, '0')}`, `${un(PRENOMS)} ${un(NOMS)}`));
await q(`UPDATE utilisateur SET cree_le = now() - interval '1 day' * (1 + random() * 5) WHERE telephone LIKE '+2376991%'`);
const contributions = [], cvoix = [], cphotos = []; let qui = 0;
for (const [i, b] of bureaux.filter((x) => x.commune === 'CMR.002.007.006' && x.code !== AWA).filter((_, k) => k % 9 === 0).slice(0, 36).entries()) {
  const s = 'essai-municipales', l = listesDe(s, b), vrai = tirer(s, b, l), n = i % 3 === 0 ? 2 : i % 3 === 1 ? 5 : 4;
  for (let k = 0; k < n; k++) {
    const c = structuredClone(vrai), id = randomUUID(); if (i % 6 === 2 && k >= 2) { c.voix[0] += 7; c.voix[1] = Math.max(0, c.voix[1] - 7); }
    contributions.push({ id, scrutin: s, bureau: b.code, auteur_id: temoins[qui++ % temoins.length], inscrits: c.inscrits, votants: c.votants, nuls: c.nuls, exprimes: c.exprimes, empreinte: '\\x' + Buffer.from(JSON.stringify(c)).toString('hex').slice(-120), recu_le: new Date(Date.now() - r() * 5400e3) });
    l.forEach((x, j) => cvoix.push({ contribution_id: id, liste_id: x.id, voix: c.voix[j] }));
    if (k === 0 && i % 3) { const photo = { contribution_id: id, cle: `demo/${id}.jpg` }; cphotos.push(photo); aDessiner.push({ photo, b, s, l, vrai }); }
  }
}
await inserer('contribution', contributions, 'id, scrutin, bureau, auteur_id, inscrits, votants, nuls, exprimes, empreinte, recu_le'); await inserer('contribution_voix', cvoix, 'contribution_id, liste_id, voix');

const NOM = { 'essai-municipales': 'Municipales (démo)', 'essai-legislatives': 'Législatives (démo)' };
let avance = 0; const file = [...aDessiner];
await Promise.all(Array.from({ length: 4 }, async () => { for (let x; (x = file.pop());) { const i = await dessinerPv(x.photo.cle, x.b, NOM[x.s], x.l, x.vrai); x.photo.octets = i.octets; x.photo.sha256 = '\\x' + i.sha; if (++avance % 40 === 0) console.log(`  ${avance}/${aDessiner.length}`); } }));
spawnSync('convert', ['-size', '1000x700', 'xc:#f6f3ea', '-gravity', 'center', '-fill', '#b3261e', '-pointsize', '42', '-annotate', '+0-60', 'SPECIMEN', '-fill', '#222', '-pointsize', '30', '-annotate', '+0+20', 'Photo non dessinée pour ce bureau\n(démonstration)', join(PHOTOS, generique)]);
await inserer('photo_pv', photos, 'id, saisie_id, parti_id, auteur_id, cle, octets, sha256, recu_le'); await inserer('photo_contribution', cphotos, 'contribution_id, cle, octets, sha256');

// PV à photographier pour essayer la saisie avec le compte d'Awa.
{ const b = bureaux.find((x) => x.code === AWA), s = 'essai-legislatives'; await dessinerPv('a-saisir/pv-legislatives-awa.jpg', b, NOM[s], listesDe(s, b), tirer(s, b, listesDe(s, b))); }

// Incidents
const FAITS = [['representant', 'Notre représentant a été prié de sortir au début du dépouillement. Il est revenu après 20 minutes.'], ['pv_refuse', "Le président de la commission n'a pas remis de copie du PV à notre représentant, malgré sa demande."], ['ouverture', "Le bureau a ouvert à 9 h 40 au lieu de 8 h. Une trentaine d'électeurs sont repartis."], ['materiel', 'Les bulletins d’une liste ont manqué entre 11 h et 12 h 15.'], ['affichage', "Les chiffres n'ont pas été lus à haute voix à la fin du dépouillement."], ['urne', "L'urne a été déplacée dans une autre salle avant l'ouverture, sans les représentants."]];
const choisis = bureaux.filter((b) => auteurs[A.id][b.code] && b.code !== AWA), incidents = [];
for (let i = 0; i < 14; i++) { const b = i < 7 ? un(choisis.filter((x) => x.commune.startsWith('CMR.002.002'))) : un(choisis), [categorie, description] = FAITS[i % FAITS.length]; incidents.push({ id: randomUUID(), parti_id: A.id, scrutin: i % 2 ? 'essai-municipales' : 'essai-legislatives', bureau: b.code, auteur_id: auteurs[A.id][b.code], categorie, description, mentionne_pv: i % 3 === 0, survenu_le: new Date(Date.now() - (2 + r() * 6) * 3600e3) }); }
await q(`INSERT INTO incident (id, parti_id, scrutin, bureau, auteur_id, categorie, description, mentionne_pv, survenu_le) SELECT id, parti_id, scrutin, bureau, auteur_id, categorie, description, mentionne_pv, survenu_le FROM jsonb_populate_recordset(NULL::incident, $1::jsonb)`, [JSON.stringify(incidents)]);
for (const p of [A, B]) for (const s of Object.keys(NOM)) await q(`INSERT INTO publication (parti_id, scrutin, filtre, auteur_id) VALUES ($1, $2, 'valides', $3)`, [p.id, s, p.chef]);
for (const [action, detail] of [['demande_parti', {}], ['decision_plateforme', { vers: 'actif' }], ['invitations_creees', { nombre: gens.filter((g) => g.p === A.id).length }]]) await q('INSERT INTO journal (parti_id, auteur_id, action, detail) VALUES ($1, $2, $3, $4)', [A.id, action === 'decision_plateforme' ? plateforme : A.chef, action, detail]);
await q('COMMIT'); await q('ANALYZE'); await db.end();
console.log(`\nDémonstration prête. Mot de passe de tous les comptes : ${MDP}`);
