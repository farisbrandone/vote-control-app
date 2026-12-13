'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api';
import { useMoi } from '../../composants';
import { classer, nb, Voix } from '../../espace/direct/outils';

type B = { code: string; nom: string; commune: string; saisies: number; personnes: number; ecartees: number; statut: string };
type C = { id: string; temoin: number; version: string; inscrits: number; votants: number; nuls: number; exprimes: number; voix: Voix; recuLe: string; minutesApresInscription: number; photo: boolean; ecartee: boolean; personneEcartee: boolean; remplacee: boolean };
const STATUTS: Record<string, string> = { divergent: 'Divergent', concordant: 'Concordant', en_cours: 'En cours', ecarte: 'Tout écarté' };

export default function Moderation() {
  const { moi, erreur: erreurMoi } = useMoi();
  const [s, setS] = useState('');
  const [l, setL] = useState<B[] | null>(null);
  const [b, setB] = useState<B | null>(null);
  const [c, setC] = useState<C[]>([]);
  const [erreur, setErreur] = useState('');
  useEffect(() => setS(new URLSearchParams(location.search).get('scrutin') ?? ''), []);
  const charger = useCallback(async () => {
    if (!s) return;
    try { const [x, y] = await Promise.all([api<B[]>(`/plateforme/moderation/${s}`), b ? api<C[]>(`/plateforme/moderation/${s}/${b.code}`) : []]); setL(x); setC(y); } catch (e) { setErreur((e as Error).message); }
  }, [s, b]);
  useEffect(() => { if (moi) void charger(); }, [moi, charger]);
  async function decider(x: C, personne: boolean, ecarter: boolean) {
    const motif = prompt(`${ecarter ? 'Écarter' : 'Rétablir'} ${personne ? `toutes les saisies du témoin ${x.temoin}` : 'cette saisie'}. Motif, conservé dans l'historique :`)?.trim();
    if (!motif) return;
    setErreur('');
    try { await api('/plateforme/moderation', 'POST', { contribution: x.id, personne, ecarter, motif }); } catch (e) { setErreur((e as Error).message); }
    await charger();
  }
  // Une couleur de fond n'aiderait pas tout le monde : chaque version de chiffres porte une lettre.
  const versions = [...new Set(c.map((x) => x.version))];
  return (
    <main className="page">
      <p><Link href="/plateforme" className="retour">Plateforme</Link></p>
      <h1>Modération citoyenne</h1>
      <p className="doux">N&apos;écartez que les saisies manifestement fausses, jamais parce qu&apos;un résultat déplaît. Le nombre de saisies écartées est affiché au public.</p>
      {(erreur || erreurMoi) && <p className="erreur" role="alert">{erreur || erreurMoi}</p>}
      {!b ? <>{l?.length === 0 && <p className="note">Aucune saisie citoyenne pour ce scrutin.</p>}
        <ul className="lignes">{l?.map((x) => <li key={x.code}><span><button className="lien" onClick={() => setB(x)}>{x.nom}</button><small>{x.commune} · {x.personnes} {x.personnes > 1 ? 'personnes' : 'personne'}{x.ecartees > 0 && ` · ${x.ecartees} écartées`}</small></span><span className={`etat ${x.statut === 'divergent' ? 'en_attente' : x.statut === 'concordant' ? 'actif' : ''}`}>{STATUTS[x.statut]}</span></li>)}</ul></>
        : <><button className="lien" onClick={() => { setB(null); setC([]); }}>Tous les bureaux</button><h2>{b.nom}, {b.commune}</h2>
          <ul className="cartes">{c.map((x) => <li key={x.id} className={`carte ${x.ecartee || x.remplacee ? 'vide' : ''}`}><div className="haut"><b>Version {String.fromCharCode(65 + versions.indexOf(x.version))} · témoin {x.temoin}</b><span className={`etat ${x.ecartee ? 'refuse' : ''}`}>{x.ecartee ? 'Écartée' : x.remplacee ? 'Remplacée' : ''}</span></div>
            <p>{nb(x.votants)} votants, {nb(x.exprimes)} exprimés, {nb(x.nuls)} nuls. {classer(x.voix).map(([k, n]) => `${k} ${nb(n)}`).join(', ')}</p>
            <p className="doux">Reçue le {new Date(x.recuLe).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}, {x.minutesApresInscription < 60 ? <span className="doute">{x.minutesApresInscription} min après l&apos;inscription</span> : `${Math.round(x.minutesApresInscription / 60)} h après l'inscription`}. {x.photo ? <a href={`/api/plateforme/photos-citoyennes/${x.id}`} target="_blank" rel="noreferrer">Voir la photo</a> : 'Sans photo'}</p>
            {!x.remplacee && <div className="actions">{!x.personneEcartee && <button onClick={() => decider(x, false, !x.ecartee)}>{x.ecartee ? 'Rétablir la saisie' : 'Écarter la saisie'}</button>}
              <button className={x.personneEcartee ? '' : 'danger'} onClick={() => decider(x, true, !x.personneEcartee)}>{x.personneEcartee ? 'Rétablir ce témoin' : 'Écarter ce témoin partout'}</button></div>}</li>)}</ul></>}
    </main>
  );
}
