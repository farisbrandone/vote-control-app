// Répartition des sièges selon le code électoral : article 152 (députés) et article 172 (conseillers municipaux).
// Le code dit « plus fort reste » sans préciser le quotient : on retient le quotient simple (voix des listes admises / sièges restants).
/** voix : [{ sigle, voix }] ; type : 'legislatives' | 'municipales' */
exports.repartir = function repartir(voix, sieges, type) {
  const total = voix.reduce((s, v) => s + v.voix, 0);
  const l = voix.filter((v) => v.voix > 0).sort((a, b) => b.voix - a.voix);
  const rendre = (methode, parts, reste = 0) => ({ methode, sieges: Object.fromEntries(Object.entries(parts).filter(([, n]) => n > 0)), nonAttribues: reste });
  if (!total) return rendre('aucun_vote', {}, sieges);
  const [tete, second] = l;
  // Égalité en tête : départage à l'âge des candidats, que l'appli ne connaît pas.
  if (second && second.voix === tete.voix) return rendre('egalite_en_tete', {}, sieges);
  if (type === 'legislatives' && sieges === 1) return rendre('majorite_simple', { [tete.sigle]: 1 });
  if (tete.voix * 2 > total) return rendre('majorite_absolue', { [tete.sigle]: sieges });
  const prime = Math.ceil(sieges / 2), parts = { [tete.sigle]: prime };
  let reste = sieges - prime;
  // Aux législatives, le reste va aux AUTRES listes ; aux municipales, la liste de tête y participe aussi.
  const admises = l.filter((v) => v.voix * 20 >= total && (type === 'municipales' || v !== tete));
  const base = admises.reduce((s, v) => s + v.voix, 0);
  if (!base || !reste) return rendre('proportionnelle', parts, reste);
  const r = admises.map((v) => ({ sigle: v.sigle, n: Math.floor((v.voix * reste) / base), reste: (v.voix * reste) % base }));
  for (const x of r) parts[x.sigle] = (parts[x.sigle] ?? 0) + x.n;
  reste -= r.reduce((s, x) => s + x.n, 0);
  r.sort((a, b) => b.reste - a.reste);
  // Égalité de restes au dernier siège : départage à l'âge, donc siège laissé non attribué.
  while (reste > 0) {
    const ex = r.filter((x) => x.reste === r[0].reste);
    if (ex.length > reste) break;
    for (const x of ex) { parts[x.sigle]++; r.shift(); reste--; }
  }
  return rendre('proportionnelle', parts, reste);
};
