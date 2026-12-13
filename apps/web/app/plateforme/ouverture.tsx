'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';

type S = { id: string; nom: string; essai: boolean; public: boolean; communesPilotes: string[] };
type T = { code: string; nom: string };

/** Interrupteur général de la page publique et communes ouvertes à la saisie citoyenne. */
export function Ouverture() {
  const [l, setL] = useState<S[]>([]);
  const [communes, setCommunes] = useState<(T & { dep: string })[]>([]);
  const [erreur, setErreur] = useState('');
  const charger = useCallback(() => api<S[]>('/plateforme/scrutins').then(setL).catch((e) => setErreur(e.message)), []);
  useEffect(() => {
    void charger();
    // Seulement les communes dont les bureaux sont connus.
    (async () => {
      const regions = (await api<(T & { bureaux: number })[]>('/territoires')).filter((r) => r.bureaux);
      const deps = (await Promise.all(regions.map((r) => api<T[]>(`/territoires?parent=${r.code}`)))).flat();
      setCommunes((await Promise.all(deps.map(async (d) => (await api<T[]>(`/territoires?parent=${d.code}`)).map((c) => ({ ...c, dep: d.nom }))))).flat());
    })().catch((e) => setErreur(e.message));
  }, [charger]);
  async function regler(s: S, plus: Partial<S>) {
    if (plus.public && !s.essai && !confirm(`Ouvrir ${s.nom} au public ?\n\nEn octobre 2025, les autorités ont dénoncé la publication de résultats non autorisée. Faites valider cette ouverture par un avocat.`)) return;
    setErreur('');
    const n = { ...s, ...plus };
    try { await api(`/plateforme/scrutins/${s.id}`, 'PATCH', { public: n.public, communesPilotes: n.communesPilotes }); } catch (e) { setErreur((e as Error).message); }
    await charger();
  }
  const nom = (c: string) => communes.find((x) => x.code === c)?.nom ?? c;
  return (
    <section>
      <h2>Page publique</h2>
      <p className="doux">Un scrutin ouvert montre les totaux des partis qui ont choisi de publier, et ceux des communes pilotes pour la saisie citoyenne.</p>
      {erreur && <p className="erreur" role="alert">{erreur}</p>}
      <ul className="cartes">{l.map((s) => <li key={s.id} className="carte"><div className="haut"><b>{s.nom}</b><span className={`etat ${s.public ? 'actif' : ''}`}>{s.public ? 'Ouvert au public' : 'Fermé'}</span></div>
        <p className="doux">Communes pilotes : {s.communesPilotes.length ? s.communesPilotes.map((c) => <button key={c} className="lien" onClick={() => regler(s, { communesPilotes: s.communesPilotes.filter((x) => x !== c) })} aria-label={`Retirer ${nom(c)}`}>{nom(c)} ×{' '}</button>) : 'aucune'}</p>
        <div className="actions"><button onClick={() => regler(s, { public: !s.public })}>{s.public ? 'Fermer' : 'Ouvrir au public'}</button>
          {s.communesPilotes.length > 0 && <Link className="bouton" href={`/plateforme/moderation?scrutin=${s.id}`}>Modérer les saisies citoyennes</Link>}
          <select aria-label={`Ajouter une commune pilote à ${s.nom}`} value="" onChange={(e) => e.target.value && regler(s, { communesPilotes: [...s.communesPilotes, e.target.value] })}>
            <option value="">Ajouter une commune pilote</option>{communes.filter((c) => !s.communesPilotes.includes(c.code)).map((c) => <option key={c.code} value={c.code}>{c.nom} ({c.dep})</option>)}</select></div></li>)}</ul>
    </section>
  );
}
