'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { Entete, useMoi } from '../composants';
import { Ouverture } from './ouverture';

type Parti = { id: number; sigle: string; nom: string; recepisse: string; statut: string; motif: string | null; creeLe: string; contact: string; telephone: string };
const STATUTS: Record<string, string> = { en_attente: 'À vérifier', actif: 'Actif', suspendu: 'Suspendu', refuse: 'Refusé' };

export default function Plateforme() {
  const { moi, erreur } = useMoi();
  const [partis, setPartis] = useState<Parti[] | null>(null);
  const [souci, setSouci] = useState('');
  const charger = useCallback(() => api<Parti[]>('/plateforme/partis').then(setPartis).catch((e) => setSouci(e.message)), []);
  useEffect(() => { if (moi) void charger(); }, [moi, charger]);

  async function decider(p: Parti, statut: string) {
    let motif: string | undefined;
    if (statut === 'actif') {
      if (!confirm(`Activer ${p.sigle} ?\n\nVérifiez d'abord le numéro de légalisation et l'identité de ${p.contact}.`)) return;
    } else {
      motif = prompt(`Motif communiqué à ${p.sigle} :`)?.trim();
      if (!motif) return;
    }
    setSouci('');
    try { await api(`/plateforme/partis/${p.id}/decision`, 'POST', { statut, motif }); await charger(); } catch (e) { setSouci((e as Error).message); }
  }

  if (!moi) return <main className="page"><p className="note">{erreur || 'Chargement…'}</p></main>;
  return (
    <main className="page">
      <Entete titre="Partis" detail={`Plateforme · ${moi.nom}`} />
      {souci && <p className="erreur" role="alert">{souci}</p>}
      {partis?.length === 0 && <p className="note">Aucune demande pour le moment.</p>}
      <ul className="cartes">
        {partis?.map((p) => (
          <li key={p.id} className="carte">
            <div className="haut"><b>{p.sigle}</b><span className={`etat ${p.statut}`}>{STATUTS[p.statut]}</span></div>
            <p>{p.nom}</p>
            <p className="doux">Légalisation : {p.recepisse}<br />Contact : {p.contact}, <a href={`tel:${p.telephone}`}>{p.telephone}</a><br />
              Demande du {new Date(p.creeLe).toLocaleDateString('fr-FR')}{p.motif && <><br />Motif : {p.motif}</>}</p>
            <div className="actions">
              {p.statut !== 'actif' && <button className="principal" onClick={() => decider(p, 'actif')}>Activer</button>}
              {p.statut === 'en_attente' && <button onClick={() => decider(p, 'refuse')}>Refuser</button>}
              {p.statut === 'actif' && <button onClick={() => decider(p, 'suspendu')}>Suspendre</button>}
            </div>
          </li>
        ))}
      </ul>
      <Ouverture />
    </main>
  );
}
