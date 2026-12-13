'use client';

import { LIBELLES } from '@vote/commun';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { useFlux } from '../flux';
import { ChoixScrutin, Scrutin } from './mes-bureaux';

type Ligne = { code: string; nom: string; commune: string; version: number; alertes: string[]; photos: number; decision: string | null; motifDecision: string | null; recuLe: string; auteur: string };
type R = { totaux: { bureaux: number; recus: number; alertes: number; sansPhoto: number; aVerifier: number; valides: number; rejetes: number }; lignes: Ligne[] };

export function Resultats() {
  const [s, setS] = useState<Scrutin | null>(null);
  const [filtre, setFiltre] = useState('');
  const [r, setR] = useState<R | null>(null);
  const [erreur, setErreur] = useState('');
  const cle = s ? `/parti/resultats/${s.id}?filtre=${filtre}` : '';
  const demande = useRef('');
  demande.current = cle;
  const charger = useCallback(async () => {
    const c = demande.current;
    if (!c) return;
    try { const x = await api<R>(c); if (demande.current === c) { setR(x); setErreur(''); } } catch (e) { if (demande.current === c) setErreur((e as Error).message); }
  }, []);
  useEffect(() => { void charger(); }, [cle, charger]);
  useFlux(charger);
  const tuile = (k: string, v: number, l: string) => <button className="tuile" aria-pressed={filtre === k} onClick={() => setFiltre(k)}><strong>{v.toLocaleString('fr-FR')}</strong><span>{l}</span></button>;
  return (
    <section>
      <ChoixScrutin choisi={s} choisir={setS} />
      {erreur && <p className="erreur" role="alert">{erreur}</p>}
      {r && <>
        <div className="barre"><p className="doux">{r.totaux.valides.toLocaleString('fr-FR')} PV validés par une seconde personne.</p><Link className="principal" href={`/verification?scrutin=${s!.id}`}>Vérifier les PV</Link></div>
        <div className="chiffres tuiles">{tuile('', r.totaux.recus, `reçus sur ${r.totaux.bureaux.toLocaleString('fr-FR')} bureaux`)}{tuile('a-verifier', r.totaux.aVerifier, 'à vérifier')}{tuile('rejetes', r.totaux.rejetes, 'rejetés, à refaire')}{tuile('alertes', r.totaux.alertes, 'incohérents')}{tuile('sans-photo', r.totaux.sansPhoto, 'sans photo')}</div></>}
      {r?.lignes.length === 0 && <p className="note">{filtre ? 'Aucun bureau dans ce cas.' : 'Aucun résultat reçu pour le moment.'}</p>}
      <ul className="lignes">{r?.lignes.map((l) => (
        <li key={l.code}><span><Link href={`/saisie?scrutin=${s!.id}&bureau=${l.code}`}>{l.nom}</Link><small>{l.commune} · {l.auteur}{l.version > 1 && ` · corrigé ${l.version - 1} fois`}</small>
          {l.alertes.map((a) => <small key={a} className="doute">{LIBELLES[a] ?? a}</small>)}{l.decision === 'rejete' && <small className="danger-texte">Rejeté : {l.motifDecision}</small>}{l.decision === 'valide' && <small className="bon-texte">Validé</small>}{!l.photos && <small className="doute">Sans photo</small>}</span>
          <time dateTime={l.recuLe}>{new Date(l.recuLe).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}</time></li>))}</ul>
      {r?.lignes.length === 200 && <p className="note">Seuls les 200 derniers envois sont affichés.</p>}
    </section>
  );
}
