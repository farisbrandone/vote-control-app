'use client';

import { useEffect, useState } from 'react';
import { api } from '../api';
import { classer, nb, pc, somme, Voix } from '../espace/direct/outils';
import { nomSource } from './outils';

type C = { sources: { source: string; recus: number; exprimes: number; voix: Voix }[]; communs: number; identiques: number; differents: number; liste: { code: string; nom: string; commune: string; sources: string[] }[] };

export function Comparaison({ scrutin, territoire }: { scrutin: string; territoire: { code: string; nom: string } | null }) {
  const [c, setC] = useState<C | null>(null);
  const [erreur, setErreur] = useState('');
  const code = territoire?.code ?? '';
  useEffect(() => {
    const a = new AbortController();
    const lire = () => api<C>(`/public/comparaison/${scrutin}?territoire=${code}`, 'GET', undefined, a.signal).then((x) => { setC(x); setErreur(''); }).catch((e) => e.name !== 'AbortError' && setErreur(e.message));
    void lire();
    const t = setInterval(() => { if (!document.hidden) void lire(); }, 60000);
    return () => { clearInterval(t); a.abort(); };
  }, [scrutin, code]);
  if (erreur) return <p className="erreur" role="alert">{erreur}</p>;
  if (!c) return <p className="note">Chargement…</p>;
  // Les listes les plus citées, toutes sources confondues ; une seule sélection pour que les colonnes se comparent.
  const cumul: Voix = {};
  for (const s of c.sources) { const t = somme(s.voix); for (const [k, n] of Object.entries(s.voix)) cumul[k] = (cumul[k] ?? 0) + (t ? n / t : 0); }
  const listes = classer(cumul).slice(0, 8).map(([k]) => k);
  return (
    <section>
      <h2>{territoire?.nom ?? 'Cameroun'} : les sources sont-elles d&apos;accord ?</h2>
      {c.communs ? <><div className="chiffres">
        <div><strong>{nb(c.communs)}</strong><span>{c.communs > 1 ? 'bureaux renseignés' : 'bureau renseigné'} par plusieurs sources</span></div>
        <div><strong>{nb(c.identiques)}</strong><span>avec les mêmes chiffres</span></div>
        <div><strong>{nb(c.differents)}</strong><span>avec des chiffres différents</span></div></div>
        <p className="doux">C&apos;est la comparaison la plus fiable : elle porte sur les mêmes bureaux.</p></>
        : <p className="note">Aucun bureau n&apos;est encore renseigné par plusieurs sources ici.</p>}
      {c.liste.length > 0 && <><h2>Bureaux aux chiffres différents</h2><ul className="lignes">{c.liste.map((b) => <li key={b.code}><span><a href={`/resultats/bureau?scrutin=${scrutin}&code=${b.code}`}>{b.nom}</a><small>{b.commune} · {b.sources.map(nomSource).join(', ')}</small></span></li>)}</ul>
        {c.differents > c.liste.length && <p className="note">Seuls {c.liste.length} bureaux sont affichés. Descendez vers une commune pour voir les autres.</p>}</>}
      <h2>Totaux de chaque source</h2>
      <p className="doux">Chaque source couvre des bureaux différents : un écart entre ces totaux ne prouve pas un désaccord.</p>
      <div className="defile"><table className="detail"><thead><tr><th scope="col">Liste</th>{c.sources.map((s) => <th scope="col" key={s.source}>{nomSource(s.source)}</th>)}</tr></thead><tbody>
        <tr><th scope="row">Bureaux</th>{c.sources.map((s) => <td key={s.source}>{nb(s.recus)}</td>)}</tr>
        <tr><th scope="row">Suffrages exprimés</th>{c.sources.map((s) => <td key={s.source}>{nb(s.exprimes)}</td>)}</tr>
        {listes.map((k) => <tr key={k}><th scope="row">{k}</th>{c.sources.map((s) => <td key={s.source}>{pc(s.voix[k] ?? 0, somme(s.voix))}</td>)}</tr>)}</tbody></table></div>
    </section>
  );
}
