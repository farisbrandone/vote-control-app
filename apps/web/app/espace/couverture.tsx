'use client';

import { useEffect, useState } from 'react';
import { api } from '../api';

type Lieu = { code: string; nom: string };
type Ligne = Lieu & { niveau: number; bureaux: number; couverts: number; controleurs?: string | null };

export function Couverture({ racine }: { racine: Lieu | null }) {
  const depart: Lieu = racine ?? { code: '', nom: 'Cameroun' };
  const [fil, setFil] = useState<Lieu[]>([depart]);
  const [l, setL] = useState<Ligne[] | null>(null);
  const [erreur, setErreur] = useState('');
  const ici = fil[fil.length - 1];
  useEffect(() => {
    const a = new AbortController();
    setL(null); setErreur('');
    api<Ligne[]>('/parti/couverture' + (ici.code ? `?parent=${ici.code}` : ''), 'GET', undefined, a.signal)
      .then(setL).catch((e) => e.name !== 'AbortError' && setErreur(e.message));
    return () => a.abort();
  }, [ici.code]);
  const total = l?.reduce((s, x) => s + x.bureaux, 0) ?? 0;
  const couverts = l?.reduce((s, x) => s + x.couverts, 0) ?? 0;
  return (
    <section>
      <nav className="fil" aria-label="Territoire affiché">
        {fil.map((x, i) => <span key={x.code}>{i > 0 && '›'}{i < fil.length - 1 ? <button onClick={() => setFil(fil.slice(0, i + 1))}>{x.nom}</button> : <b>{x.nom}</b>}</span>)}
      </nav>
      {erreur && <p className="erreur" role="alert">{erreur}</p>}
      {l && <div className="chiffres">
        <div><strong>{couverts.toLocaleString('fr-FR')}</strong><span>bureaux avec contrôleur</span></div>
        <div><strong>{(total - couverts).toLocaleString('fr-FR')}</strong><span>bureaux sans contrôleur</span></div>
        <div><strong>{total ? (couverts / total * 100).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) : 0} %</strong><span>de couverture</span></div>
      </div>}
      <p className="doux">Seuls les contrôleurs affectés à un bureau précis sont comptés.</p>
      <ul className="liste-plate">
        {!l && !erreur && <li className="note">Chargement…</li>}
        {l?.map((x) => {
          const corps = <><span>{x.nom}<small>{x.niveau === 4 ? x.controleurs ?? 'Sans contrôleur' : x.bureaux ? `${x.couverts} sur ${x.bureaux} bureaux` : 'Liste ELECAM non importée'}</small></span>
            {x.niveau < 4 && x.bureaux > 0 && <progress max={x.bureaux} value={x.couverts} aria-label={`Couverture ${x.nom}`} />}</>;
          return <li key={x.code}>{x.niveau < 4 && x.bureaux ? <button className="ligne" onClick={() => setFil([...fil, x])}>{corps}</button> : <div className={`ligne ${x.couverts ? '' : 'vide'}`}>{corps}</div>}</li>;
        })}
      </ul>
    </section>
  );
}
