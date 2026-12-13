'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';

type P = { id: string; nom: string; essai: boolean; public: boolean; filtre: string | null };

/** Choix du parti : publier ou non ses totaux sur la page ouverte à tous. */
export function Publication() {
  const [l, setL] = useState<P[]>([]);
  const [erreur, setErreur] = useState('');
  const charger = useCallback(() => api<P[]>('/parti/publications').then(setL).catch((e) => setErreur(e.message)), []);
  useEffect(() => { void charger(); }, [charger]);
  async function changer(p: P, filtre: string) {
    if (filtre && !p.essai && !confirm(`Publier les résultats de votre parti pour ${p.nom} ?\n\nTout le monde pourra les voir. Seules les autorités compétentes proclament les résultats : demandez d'abord l'avis de votre avocat.`)) return;
    setErreur('');
    try { await api(`/parti/publications/${p.id}`, 'PUT', { filtre: filtre || null }); } catch (e) { setErreur((e as Error).message); }
    await charger();
  }
  const actifs = l.filter((p) => p.filtre).length;
  return (
    <details className="carte"><summary>Publication : {actifs ? `${actifs} scrutin(s) publié(s)` : 'aucun résultat publié'}</summary>
      <p className="doux">Seuls les totaux sont publiés. Les photos, les noms, les incidents et la simulation des sièges restent internes.</p>
      {erreur && <p className="erreur" role="alert">{erreur}</p>}
      <ul className="lignes">{l.map((p) => <li key={p.id}><span>{p.nom}{!p.public && <small>Page publique fermée par la plateforme : rien n&apos;est visible pour l&apos;instant.</small>}</span>
        <select aria-label={`Publication ${p.nom}`} value={p.filtre ?? ''} onChange={(e) => changer(p, e.target.value)}><option value="">Ne pas publier</option><option value="valides">Publier les PV validés</option><option value="coherents">Publier les PV sans incohérence</option></select></li>)}</ul>
    </details>
  );
}
