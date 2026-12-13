'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '../../api';
import { classer, nb, pc, Voix } from '../../espace/direct/outils';
import { TOTAUX } from '../../saisie/types';
import { Avertissement, nomSource, Partager, ScrutinPublic } from '../outils';

type Chiffres = { source: string; inscrits: number; votants: number; nuls: number; exprimes: number; voix: Voix };
type F = { bureau: { code: string; nom: string; lettre: string; commune: string; communeNom: string; inscrits: number; ressorts: string[]; pilote: boolean }; sources: Chiffres[]; citoyens: { statut: string; concordantes: number; contributions: number; photo: boolean } | null; ecartees: number };

export default function Bureau() {
  const [f, setF] = useState<F | null>(null);
  const [s, setS] = useState<ScrutinPublic | null>(null);
  const [erreur, setErreur] = useState('');
  useEffect(() => {
    const p = new URLSearchParams(location.search), id = p.get('scrutin') ?? '';
    Promise.all([api<ScrutinPublic[]>('/public/scrutins'), api<F>(`/public/bureaux/${encodeURIComponent(id)}/${encodeURIComponent(p.get('code') ?? '')}`)])
      .then(([l, x]) => { setS(l.find((y) => y.id === id) ?? null); setF(x); }).catch((e) => setErreur(e.message));
  }, []);
  if (!f || !s) return <main className="page"><p><Link href="/resultats" className="retour">Tous les résultats</Link></p>{erreur ? <p className="erreur" role="alert">{erreur}</p> : <p className="note">Chargement…</p>}</main>;
  const { bureau: b, sources, citoyens: c } = f, n = sources.length;
  const voix: Voix = {};
  for (const x of sources) for (const [k, v] of Object.entries(x.voix)) voix[k] = Math.max(voix[k] ?? 0, v);
  const listes = [...classer(voix).map(([k]) => k), ...Object.keys(voix).filter((k) => !voix[k]).sort()];
  const lignes: { cle: string; nom: string; v: number[]; liste: boolean }[] = [
    ...TOTAUX.map(([k, l]) => ({ cle: k, nom: l, v: sources.map((x) => x[k]), liste: false })), ...listes.map((k) => ({ cle: 'l' + k, nom: k, v: sources.map((x) => x.voix[k] ?? 0), liste: true }))];
  const ecarts = lignes.filter((l) => new Set(l.v).size > 1).length;
  return (
    <main className="page">
      <p><Link href={`/resultats?scrutin=${s.id}&territoire=${b.commune}`} className="retour">Résultats de {b.communeNom}</Link></p>
      <div className="barre"><h1>{b.nom}, bureau {b.lettre}</h1><div className="actions"><Partager titre={`${s.nom}, ${b.nom}, bureau ${b.lettre}`} /></div></div>
      <p className="doux">{b.communeNom} · code {b.code} · {s.nom}<br />{nb(b.inscrits)} inscrits selon la liste ELECAM · {b.ressorts.join(', ')}</p>
      {s.essai && <p className="encart essai"><b>Essai.</b> Ces chiffres sont fictifs.</p>}
      <Avertissement type={s.type} />
      {!n && <p className="note">Aucune source n&apos;a encore publié de chiffres pour ce bureau.</p>}
      {n > 1 && <p className={`encart ${ecarts ? 'alerte' : 'bon'}`}><b>{ecarts ? `Les sources diffèrent sur ${ecarts} ${ecarts > 1 ? 'lignes' : 'ligne'}.` : `Les ${n} sources donnent les mêmes chiffres.`}</b></p>}
      {n > 0 && <div className="defile"><table className="pv comparer"><thead><tr><th scope="col"></th>{sources.map((x) => <th scope="col" key={x.source}>{nomSource(x.source)}</th>)}</tr></thead>
        <tbody>{lignes.map((l) => { const d = new Set(l.v).size > 1; return <tr key={l.cle} className={l.liste ? 'liste-pv' : ''}><th scope="row">{l.nom}{d && <small className="doute">Chiffres différents</small>}</th>{l.v.map((v, i) => <td key={i} className={d ? 'doute' : ''}>{nb(v)}{l.liste && <small>{pc(v, sources[i].exprimes)}</small>}</td>)}</tr>; })}</tbody></table></div>}
      {b.pilote && <><h2>Saisie citoyenne</h2>
        <p>{!c ? 'Personne n’a encore témoigné pour ce bureau.' : c.statut === 'concordant' ? `Confirmé : ${c.concordantes} personnes sur ${c.contributions} ont donné les mêmes chiffres.`
          : c.statut === 'divergent' ? `${c.contributions} personnes ont témoigné, mais leurs chiffres ne concordent pas. Ce bureau n’est pas compté.` : `${c.concordantes} témoignage(s) concordant(s) sur 4 nécessaires${c.photo ? '' : ', et aucune photo du PV pour l’instant'}.`}
          {f.ecartees > 0 && ` ${f.ecartees} saisie(s) écartée(s) par la modération.`}</p>
        <div className="actions"><Link className="bouton" href="/temoin">J&apos;ai vu le PV de ce bureau</Link></div></>}
    </main>
  );
}
