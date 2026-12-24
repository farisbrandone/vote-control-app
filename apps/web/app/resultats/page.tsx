'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { Marque } from '../coque';
import { Direct, Lieu } from '../espace/direct';
import { Comparaison } from './comparaison';
import { Avertissement, nomSource, Partager, ScrutinPublic } from './outils';

const COMPARER = 'comparer';

export default function Resultats() {
  const [l, setL] = useState<ScrutinPublic[] | null>(null);
  const [erreur, setErreur] = useState('');
  const [id, setId] = useState('');
  const [source, setSource] = useState('');
  const [chemin, setChemin] = useState<Lieu[]>([]);
  const [q, setQ] = useState('');
  const [trouves, setTrouves] = useState<{ code: string; nom: string; commune: string }[] | null>(null);
  const [pret, setPret] = useState(false);

  // L'adresse dit tout ce qui est affiché : un lien partagé rouvre la même vue.
  useEffect(() => {
    const p = new URLSearchParams(location.search), t = p.get('territoire');
    Promise.all([api<ScrutinPublic[]>('/public/scrutins'), t ? api<Lieu[]>(`/territoires/${encodeURIComponent(t)}/chemin`).catch(() => []) : []]).then(([x, c]) => {
      setL(x); setChemin(c); setSource(p.get('source') ?? '');
      setId((x.find((s) => s.id === p.get('scrutin')) ?? x.find((s) => s.ouvert) ?? x[0])?.id ?? ''); setPret(true);
    }).catch((e) => setErreur(e.message));
  }, []);
  const s = l?.find((x) => x.id === id);
  const sources = s ? [...s.partis.map((p) => p.sigle), ...(s.communesPilotes.length ? ['citoyens'] : [])] : [];
  const choix = sources.length > 1 ? [...sources, COMPARER] : sources;
  const choisie = choix.includes(source) ? source : choix[0], parti = s?.partis.find((p) => p.sigle === choisie), lieu = chemin.at(-1);
  useEffect(() => {
    if (!pret || !s || !choisie) return;
    const p = new URLSearchParams({ scrutin: s.id, source: choisie, ...(lieu && { territoire: lieu.code }) });
    history.replaceState(history.state, '', `/resultats?${p}`);
  }, [pret, s, choisie, lieu]);
  useEffect(() => {
    if (!s || q.trim().length < 2) { setTrouves(null); return; }
    const a = new AbortController(), t = setTimeout(() => api<NonNullable<typeof trouves>>(`/public/recherche/${s.id}?q=${encodeURIComponent(q)}`, 'GET', undefined, a.signal).then(setTrouves).catch((e) => e.name !== 'AbortError' && setErreur(e.message)), 250);
    return () => { clearTimeout(t); a.abort(); };
  }, [s, q]);
  const deplacer = useCallback((c: Lieu[]) => setChemin(c), []);

  return (
    <main className="page">
      <header className="entete verre"><div className="identite"><Marque /><div><b>Résultats</b><small>D&apos;après les procès-verbaux des bureaux de vote</small></div></div><nav><Link href="/">Carte</Link>{s && s.communesPilotes.length > 0 && <Link href="/temoin">Témoigner</Link>}</nav></header>
      <Avertissement type={s?.type} />
      {erreur && <p className="erreur" role="alert">{erreur}</p>}
      {!l && !erreur && <p className="note">Chargement…</p>}
      {l?.length === 0 && <p className="note">Aucun résultat n&apos;est publié pour le moment.</p>}
      {l && l.length > 1 && <div className="choix" role="group" aria-label="Scrutin">{l.map((x) => <button key={x.id} aria-pressed={x.id === id} onClick={() => setId(x.id)}>{x.nom}</button>)}</div>}
      {s && !sources.length && <p className="note">Aucun parti n&apos;a encore publié ses résultats pour ce scrutin.</p>}
      {s && choisie && <>
        {l?.length === 1 && <h2>{s.nom}</h2>}
        <input className="recherche" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Trouver un bureau : école, commune, code" aria-label="Trouver un bureau de vote" />
        {trouves && <ul className="liste-plate">{trouves.map((b) => <li key={b.code}><a className="ligne" href={`/resultats/bureau?scrutin=${s.id}&code=${b.code}`}><span>{b.nom}<small>{b.commune} · {b.code}</small></span></a></li>)}{!trouves.length && <li className="note">Aucun bureau trouvé.</li>}</ul>}
        <div className="barre"><div className="choix" role="group" aria-label="Source des chiffres">{choix.map((x) => <button key={x} aria-pressed={x === choisie} onClick={() => setSource(x)}>{x === COMPARER ? 'Comparer' : nomSource(x)}</button>)}</div>
          <div className="actions"><Partager titre={`${s.nom}${lieu ? `, ${lieu.nom}` : ''}`} /></div></div>
        {choisie === COMPARER ? <>{lieu && <p><button className="lien" onClick={() => setChemin([])}>Comparer sur tout le pays</button></p>}<Comparaison scrutin={s.id} territoire={lieu ?? null} /></>
          : <Direct key={`${s.id}|${choisie}`} racine={null} sigle="" publique={{ scrutin: s, source: choisie, chemin, auChangement: deplacer, mention: parti
            ? `Chiffres fournis par un parti en compétition, ${parti.nom}, et sous sa seule responsabilité. ${parti.filtre === 'valides' ? 'Seuls les PV vérifiés par une seconde personne du parti sont comptés.' : 'Les PV incohérents ne sont pas comptés.'}`
            : `Un bureau compte quand au moins 4 citoyens ont donné les mêmes chiffres, dont un avec la photo du PV. Saisie ouverte dans : ${s.communesPilotes.map((c) => c.nom).join(', ')}.` }} />}
      </>}
    </main>
  );
}
