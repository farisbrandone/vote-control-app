import { INCIDENTS } from '@vote/commun';
import PDFDocument from 'pdfkit';
import type { Dossier } from './recours.controller';

const ALERTES: Record<string, string> = {
  somme_voix: 'Total des voix différent des suffrages exprimés', votants_total: 'Exprimés et nuls ne font pas le nombre de votants', votants_inscrits: "Plus de votants que d'inscrits",
  plus_de_500: 'Plus de 500 inscrits (maximum de l’art. 96)', inscrits_elecam: 'Inscrits très différents de la liste ELECAM', participation_totale: 'Participation de 100 %', unanimite: 'Toutes les voix à une seule liste',
};
/** Les polices standard du PDF ne couvrent que l'alphabet occidental : le reste est remplacé, jamais affiché de travers. */
const t = (s: string) => s.replace(/[   ]/g, ' ').replace(/[^\n\x20-\x7e\xa0-\xff€–—‘’“”…Œœ]/g, '?');
const nb = (v: number) => v.toLocaleString('fr-FR');
const pc = (a: number, b: number) => (b ? (a / b * 100).toFixed(2).replace('.', ',') + ' %' : '-');
const quand = (d: Date) => d.toLocaleString('fr-FR', { timeZone: 'Africa/Douala', dateStyle: 'short', timeStyle: 'short' });
const GRIS = '#555555', TRAIT = '#bbbbbb', G = 50, L = 495, BAS = 775;

export function dossierPdf(d: Dossier, lire: (cle: string) => Promise<Buffer>, journal: (e: unknown) => void) {
  const doc = new PDFDocument({ size: 'A4', margins: { top: 50, left: G, right: G, bottom: 50 }, info: { Title: t(`Dossier ${d.circ.nom} - ${d.scrutin.nom}`), Author: t(d.parti.nom) }, lang: 'fr' });
  void ecrire(doc, d, lire).then(() => doc.end(), (e) => { journal(e); doc.destroy(e as Error); });
  return doc;
}

async function ecrire(doc: PDFKit.PDFDocument, d: Dossier, lire: (cle: string) => Promise<Buffer>) {
  const leg = d.scrutin.type !== 'municipales', signales = d.bureaux.filter((b) => b.signale), recus = d.bureaux.filter((b) => b.saisie);
  const annexes = d.bureaux.filter((b) => b.signale || (d.tous && b.saisie));
  let page = 0;
  const pied = () => {
    page++;
    const { x, y } = doc, h = doc.page.height, m = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.font('Helvetica').fontSize(8).fillColor(GRIS).text(t(`${d.scrutin.essai ? 'ESSAI, CHIFFRES FICTIFS - ' : ''}${d.parti.sigle} - ${d.circ.nom} - ${d.scrutin.nom} - Document du parti, résultats non officiels`), G, h - 32, { width: 430, lineBreak: false })
      .text(`Page ${page}`, doc.page.width - 110, h - 32, { width: 60, align: 'right', lineBreak: false });
    doc.page.margins.bottom = m; doc.fillColor('black').fontSize(10); doc.x = x; doc.y = y;
  };
  doc.on('pageAdded', pied); pied();
  const place = (h: number) => { if (doc.y + h > BAS) doc.addPage(); };
  const titre = (s: string) => { place(60); doc.moveDown(0.8).font('Helvetica-Bold').fontSize(14).text(t(s), G, undefined, { width: L }).moveDown(0.4).font('Helvetica').fontSize(10); };
  const sous = (s: string) => { place(44); doc.moveDown(0.5).font('Helvetica-Bold').fontSize(11).text(t(s), G, undefined, { width: L }).moveDown(0.2).font('Helvetica').fontSize(10); };
  const para = (s: string, o: { gris?: boolean } = {}) => { doc.fillColor(o.gris ? GRIS : 'black').text(t(s), G, undefined, { width: L, lineGap: 1.5 }).fillColor('black').moveDown(0.35); };
  const tableau = (cols: { l: string; w: number; d?: boolean }[], lignes: string[][]) => {
    const rang = (r: string[], gras: boolean) => {
      doc.font(gras ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.5);
      const h = Math.max(...r.map((c, i) => doc.heightOfString(t(c) || ' ', { width: cols[i].w - 6 }))) + 6;
      if (doc.y + h > BAS) { doc.addPage(); if (!gras) { rang(cols.map((c) => c.l), true); doc.font('Helvetica').fontSize(8.5); } }
      const y = doc.y; let x = G;
      r.forEach((c, i) => { doc.text(t(c), x + 3, y + 3, { width: cols[i].w - 6, align: cols[i].d ? 'right' : 'left' }); x += cols[i].w; });
      doc.moveTo(G, y + h).lineTo(x, y + h).lineWidth(gras ? 1 : 0.4).strokeColor(gras ? 'black' : TRAIT).stroke();
      doc.x = G; doc.y = y + h;
    };
    rang(cols.map((c) => c.l), true); lignes.forEach((l) => rang(l, false)); doc.moveDown(0.6).fontSize(10);
  };

  // Page de garde
  doc.font('Helvetica').fontSize(11).fillColor(GRIS).text(t(d.parti.nom), G, 90).fillColor('black').moveDown(2);
  if (d.scrutin.essai) doc.font('Helvetica-Bold').fontSize(13).text('ESSAI : CHIFFRES FICTIFS, SANS VALEUR').moveDown(1);
  doc.font('Helvetica-Bold').fontSize(24).text('Dossier de procès-verbaux', { width: L }).moveDown(0.3).fontSize(16).text(t(`${d.scrutin.nom}, ${d.circ.nom}`), { width: L }).moveDown(1.2).font('Helvetica').fontSize(10);
  para(`Circonscription : ${d.circ.nom}, ${d.circ.sieges} ${d.circ.sieges > 1 ? 'sièges' : 'siège'}. Communes : ${d.communes.join(', ')}.`);
  para(`Préparé le ${quand(new Date())} (heure du Cameroun) par ${d.auteur}, pour ${d.parti.sigle}.`);
  para("Ce document rassemble les copies de procès-verbaux et les faits recueillis par les représentants du parti. Il aide à préparer une requête ; il n'en tient pas lieu et ne constitue pas un résultat officiel.");
  sous('Cadre légal (code électoral, loi 2012/001 du 19 avril 2012)');
  const limite = new Date(d.scrutin.ouvre.getTime() + 72 * 3600_000);
  (leg ? [
    `Délai : la contestation doit parvenir au Conseil constitutionnel au plus tard 72 heures après la clôture du scrutin${d.scrutin.essai ? '' : `, soit le ${quand(limite)} pour une clôture à 18 h`} (art. 133).`,
    'Qui : tout candidat, tout parti ayant pris part à l’élection, ou un agent du Gouvernement pour cette élection (art. 132, 168).',
    'Contenu : la requête doit préciser les faits et les moyens, sous peine d’irrecevabilité (art. 133).',
    'Incidence : des griefs sans effet possible sur le résultat peuvent être rejetés sans instruction (art. 134).',
  ] : [
    'Délai : 5 jours au plus après la proclamation des résultats par la commission communale de supervision (art. 194).',
    'Qui : tout électeur, tout candidat, ou un agent du Gouvernement pour l’élection (art. 194). Le parti n’est pas cité : prévoir un électeur ou un candidat comme requérant.',
    'Où : la juridiction administrative compétente, par simple requête (art. 194).',
  ]).forEach((x) => para('-  ' + x));
  para('Texte consulté : version de 2012. À faire vérifier par un avocat, y compris les modifications ultérieures.', { gris: true });

  // Synthèse
  doc.addPage();
  titre('1. Synthèse');
  const valables = recus.filter((b) => b.decision !== 'rejete'), compte = (f: (b: (typeof recus)[number]) => boolean) => recus.filter(f).length;
  tableau([{ l: 'Situation des bureaux', w: 395 }, { l: 'Nombre', w: 100, d: true }], [
    ['Bureaux de vote de la circonscription', nb(d.bureaux.length)], ['Résultats recueillis par le parti', nb(recus.length)], ['dont validés par une seconde personne', nb(compte((b) => b.decision === 'valide'))],
    ['dont rejetés à la vérification (exclus des totaux)', nb(compte((b) => b.decision === 'rejete'))], ['dont sans photo du PV', nb(compte((b) => !b.photos))],
    ['Incidents signalés', nb(d.incidents.length)], ['Bureaux signalés (incohérence, rejet ou incident)', nb(signales.length)],
  ]);
  const cumuler = (l: typeof recus) => { const v: Record<string, number> = {}; for (const b of l) for (const [k, n] of Object.entries(b.voix)) v[k] = (v[k] ?? 0) + n; return v; };
  const avec = cumuler(valables), sans = cumuler(valables.filter((b) => !b.signale)), tot = (v: Record<string, number>) => Object.values(v).reduce((a, b) => a + b, 0);
  const rang = Object.entries(avec).sort((a, b) => b[1] - a[1]);
  sous('Voix recueillies, avec et sans les bureaux signalés');
  tableau([{ l: 'Liste', w: 155 }, { l: 'Tous les bureaux', w: 100, d: true }, { l: '%', w: 70, d: true }, { l: 'Sans les signalés', w: 100, d: true }, { l: '%', w: 70, d: true }],
    rang.map(([k, n]) => [k, nb(n), pc(n, tot(avec)), nb(sans[k] ?? 0), pc(sans[k] ?? 0, tot(sans))]));
  sous('Incidence possible');
  if (rang.length > 1 && tot(avec)) {
    const ecart = rang[0][1] - rang[1][1], enJeu = valables.filter((b) => b.signale).reduce((s, b) => s + b.exprimes, 0), r2 = Object.entries(sans).sort((a, b) => b[1] - a[1]);
    para(`Écart entre ${rang[0][0]} et ${rang[1][0]} : ${nb(ecart)} voix. Suffrages exprimés dans les bureaux signalés : ${nb(enJeu)}.`);
    para(enJeu > ecart ? "Les suffrages des bureaux signalés dépassent l'écart entre les deux premières listes." : "Les suffrages des bureaux signalés ne dépassent pas l'écart entre les deux premières listes : l'incidence sur la première place reste à démontrer.");
    if (tot(sans) && r2[0][0] !== rang[0][0]) para(`Sans ces bureaux, la liste en tête serait ${r2[0][0]}.`);
    if (recus.length < d.bureaux.length) para(`Calcul fait sur ${nb(recus.length)} bureaux recueillis sur ${nb(d.bureaux.length)} : il peut changer avec les bureaux manquants. Les effets sur le seuil de 5 % et sur la répartition des sièges sont à examiner séparément.`, { gris: true });
  } else para('Pas assez de résultats pour comparer les listes.');

  // Faits
  titre('2. Incidents signalés');
  if (!d.incidents.length) para('Aucun incident signalé par les représentants du parti.');
  for (const [i, x] of d.incidents.entries()) {
    sous(`Fait ${i + 1} : ${INCIDENTS[x.categorie] ?? x.categorie}`);
    para(`${x.nom}, ${x.commune} (code ${x.bureau}). Survenu le ${quand(x.survenuLe)}, signalé par ${x.auteur} et reçu le ${quand(x.recuLe)}. ${x.mentionnePv ? 'Mentionné au procès-verbal.' : 'Non mentionné au procès-verbal, selon le signalement.'}`, { gris: true });
    para(x.description);
  }
  titre('3. Incohérences relevées sur les procès-verbaux');
  const anomalies = recus.filter((b) => b.alertes.length || b.decision === 'rejete');
  if (!anomalies.length) para('Aucune incohérence relevée.');
  else tableau([{ l: 'Bureau', w: 190 }, { l: 'Commune', w: 85 }, { l: 'Constat', w: 220 }], anomalies.map((b) => [`${b.nom}\n${b.code}`, b.commune, [...b.alertes.map((a) => ALERTES[a] ?? a), ...(b.decision === 'rejete' ? [`Rejeté à la vérification : ${b.motifDecision}`] : [])].join('\n')]));
  para("Une incohérence peut venir du PV lui-même ou d'une erreur de saisie : comparez toujours avec la photo en annexe.", { gris: true });

  titre('4. Résultats par bureau');
  const colonnes = rang.slice(0, 5).map(([k]) => k);
  if (recus.length) tableau([{ l: 'Bureau', w: 165 }, { l: 'Inscr.', w: 40, d: true }, { l: 'Vot.', w: 40, d: true }, { l: 'Expr.', w: 40, d: true }, ...colonnes.map((k) => ({ l: k, w: Math.floor(160 / colonnes.length), d: true })), { l: 'Contrôle', w: 50 }],
    recus.map((b) => [`${b.nom}\n${b.code}`, nb(b.inscrits), nb(b.votants), nb(b.exprimes), ...colonnes.map((k) => nb(b.voix[k] ?? 0)), b.decision === 'valide' ? 'Validé' : b.decision === 'rejete' ? 'Rejeté' : '-']));
  if (rang.length > 5) para('Seules les cinq premières listes figurent ici. Le détail complet est en annexe pour les bureaux concernés.', { gris: true });
  const manquants = d.bureaux.filter((b) => !b.saisie);
  if (manquants.length) para(`Bureaux sans résultat recueilli (${nb(manquants.length)}) : ${manquants.slice(0, 60).map((b) => b.code).join(', ')}${manquants.length > 60 ? '...' : ''}`, { gris: true });

  // Annexes
  for (const b of annexes) {
    doc.addPage();
    titre(`Annexe ${b.code}`);
    para(`${b.nom}, ${b.commune}. Inscrits selon la liste ELECAM : ${nb(b.inscritsElecam)}.`);
    if (b.saisie) tableau([{ l: 'Chiffres relevés sur le PV', w: 395 }, { l: '', w: 100, d: true }], [['Inscrits', nb(b.inscrits)], ['Votants', nb(b.votants)], ['Suffrages valablement exprimés', nb(b.exprimes)], ['Bulletins nuls', nb(b.nuls)], ...Object.entries(b.voix).sort((x, y) => x[0].localeCompare(y[0])).map(([k, n]) => [`Voix ${k}`, nb(n)])]);
    else para('Aucun résultat recueilli pour ce bureau.');
    for (const a of b.alertes) para('-  ' + (ALERTES[a] ?? a));
    const faits = d.incidents.map((x, i) => ({ ...x, n: i + 1 })).filter((x) => x.bureau === b.code);
    if (faits.length) para(`Incidents : ${faits.map((x) => `fait ${x.n}`).join(', ')} (partie 2).`);
    const histo = [...d.versions.filter((v) => v.bureau === b.code).map((v) => ({ le: v.recuLe, s: `${v.version === 1 ? 'Saisie' : `Correction ${v.version - 1} (${v.motif})`} par ${v.auteur} : ${nb(v.votants)} votants, ${nb(v.exprimes)} exprimés, ${nb(v.nuls)} nuls` })),
      ...d.verifications.filter((v) => v.bureau === b.code).map((v) => ({ le: v.le, s: `Version ${v.version} ${v.decision === 'valide' ? 'validée' : `rejetée (${v.motif})`} par ${v.auteur}` }))].sort((x, y) => x.le.getTime() - y.le.getTime());
    if (histo.length) { sous('Historique dans l’application'); tableau([{ l: 'Date', w: 95 }, { l: 'Action', w: 400 }], histo.map((h) => [quand(h.le), h.s])); }
    const photos = d.photos.filter((p) => p.bureau === b.code);
    for (const [i, p] of photos.entries()) {
      const numero = p.incident ? `Photo du fait ${d.incidents.findIndex((x) => x.id === p.incident) + 1}` : `PV, photo ${photos.slice(0, i + 1).filter((x) => !x.incident).length}`;
      let image: PDFKit.Mixins.ImageSrc & { width: number; height: number };
      try { image = (doc as unknown as { openImage(b: Buffer): typeof image }).openImage(await lire(p.cle)); }
      catch { para(`${numero} : fichier illisible ou absent (empreinte ${p.sha256}).`); continue; }
      const couchee = image.width > image.height;
      doc.addPage({ size: 'A4', layout: couchee ? 'landscape' : 'portrait', margins: { top: 40, left: G, right: G, bottom: 50 } });
      doc.font('Helvetica-Bold').fontSize(10).text(t(`${b.code} - ${b.nom} - ${numero}`), G, 40, { width: doc.page.width - 2 * G });
      doc.font('Helvetica').fontSize(7).fillColor(GRIS).text(`Reçue le ${t(quand(p.recuLe))}. Empreinte SHA-256 : ${p.sha256}`, { width: doc.page.width - 2 * G }).fillColor('black').moveDown(0.5);
      doc.image(image, G, doc.y, { fit: [doc.page.width - 2 * G, doc.page.height - doc.y - 55], align: 'center' });
    }
    // Laisse l'API répondre aux autres demandes pendant un gros dossier.
    await new Promise((ok) => setImmediate(ok));
  }
}
