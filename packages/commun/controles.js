// Contrôles partagés par l'API et le site. Aucun n'empêche l'envoi : un PV peut réellement contenir
// une erreur, et il faut alors enregistrer ce qui y est écrit. Les alertes graves exigent une confirmation.
exports.LIBELLES = {
  somme_voix: 'Voix ≠ suffrages exprimés',
  votants_total: 'Exprimés + nuls ≠ votants',
  votants_inscrits: 'Plus de votants que d’inscrits',
  plus_de_500: 'Plus de 500 inscrits',
  inscrits_elecam: 'Inscrits très différents de la liste ELECAM',
  participation_totale: 'Participation de 100 %',
  unanimite: 'Toutes les voix à une seule liste',
};
exports.controler = function controler(c, attendus) {
  const n = (v) => v.toLocaleString('fr-FR');
  const somme = c.voix.reduce((a, b) => a + b, 0);
  const alertes = [];
  const ajouter = (code, grave, message) => alertes.push({ code, grave, message });
  if (somme !== c.exprimes) ajouter('somme_voix', true, `Le total des voix est ${n(somme)}, mais vous avez indiqué ${n(c.exprimes)} suffrages exprimés.`);
  if (c.exprimes + c.nuls !== c.votants) ajouter('votants_total', true, `Exprimés et nuls font ${n(c.exprimes + c.nuls)}, mais vous avez indiqué ${n(c.votants)} votants.`);
  if (c.votants > c.inscrits) ajouter('votants_inscrits', true, `Il y a plus de votants (${n(c.votants)}) que d’inscrits (${n(c.inscrits)}).`);
  if (c.inscrits > 500) ajouter('plus_de_500', true, 'Un bureau de vote compte 500 inscrits au maximum (article 96 du code électoral).');
  if (attendus > 0 && Math.abs(c.inscrits - attendus) > Math.max(20, attendus * 0.25)) ajouter('inscrits_elecam', true, `La liste ELECAM indique ${n(attendus)} inscrits. Vérifiez que c’est le bon bureau.`);
  if (c.inscrits >= 50 && c.votants === c.inscrits) ajouter('participation_totale', false, 'Tous les inscrits ont voté.');
  if (somme >= 50 && c.voix.length > 1 && c.voix.some((v) => v === somme)) ajouter('unanimite', false, 'Toutes les voix vont à une seule liste.');
  return alertes;
};
/** Alertes qui rendent le résultat douteux ; les autres signalent seulement un résultat inhabituel. */
exports.GRAVES = ['somme_voix', 'votants_total', 'votants_inscrits', 'plus_de_500', 'inscrits_elecam'];
