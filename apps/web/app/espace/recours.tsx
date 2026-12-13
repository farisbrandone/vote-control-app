'use client';

import { INCIDENTS } from '@vote/commun';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { useFlux } from '../flux';
import { ChoixScrutin, Scrutin } from './mes-bureaux';

type Circ = { id: number; nom: string; sieges: number; bureaux: number; recus: number; valides: number; incoherents: number; sansPhoto: number; incidents: number; signales: number; voixSignalees: number; ecart: number | null };
type Synthese = { scrutin: { id: string; type: string; essai: boolean; ouvre: string }; circonscriptions: Circ[] };
type Fait = { id: string; bureau: string; nom: string; commune: string; categorie: string; description: string; mentionnePv: boolean; survenuLe: string; auteur: string; photos: string[] };
const nb = (v: number) => v.toLocaleString('fr-FR');
const date = (d: string | Date) => new Date(d).toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Africa/Douala' });

function Delai({ s }: { s: Synthese['scrutin'] }) {
  const limite = new Date(Date.parse(s.ouvre) + 72 * 3600_000), reste = limite.getTime() - Date.now();
  if (s.type === 'municipales') return <div className="encart alerte"><b>Municipales : 5 jours après la proclamation</b> par la commission communale de supervision, devant la juridiction administrative (art. 194). Le requérant doit être un électeur ou un candidat.</div>;
  return <div className="encart alerte"><b>Législatives : 72 heures après la clôture du scrutin</b>, devant le Conseil constitutionnel, même si les résultats ne sont pas encore proclamés (art. 133 et 168).
    {!s.essai && <><br />Date limite pour une clôture à 18 h : {date(limite)}{reste > 0 && reste < 72 * 3600_000 ? `, soit encore ${Math.floor(reste / 3600_000)} h ${Math.floor(reste / 60_000) % 60} min` : reste <= 0 ? '. Ce délai est dépassé' : ''}.</>}</div>;
}

export function Recours() {
  const [s, setS] = useState<Scrutin | null>(null);
  const [d, setD] = useState<Synthese | null>(null);
  const [faits, setFaits] = useState<Fait[]>([]);
  const [q, setQ] = useState('');
  const [tous, setTous] = useState(false);
  const [photos, setPhotos] = useState(true);
  const [noms, setNoms] = useState(false);
  const [occupe, setOccupe] = useState(0);
  const [erreur, setErreur] = useState('');
  const id = useRef('');
  id.current = s?.id ?? '';
  const charger = useCallback(async () => {
    const x = id.current;
    if (!x) return;
    try { const [a, b] = await Promise.all([api<Synthese>(`/parti/recours/${x}`), api<Fait[]>(`/parti/scrutins/${x}/incidents`)]); if (id.current === x) { setD(a); setFaits(b); setErreur(''); } }
    catch (e) { if (id.current === x) setErreur((e as Error).message); }
  }, []);
  useEffect(() => { setD(null); void charger(); }, [s, charger]);
  useFlux(charger);

  async function telecharger(c: Circ) {
    setOccupe(c.id); setErreur('');
    try {
      const r = await fetch(`/api/parti/recours/${s!.id}/${c.id}/dossier.pdf?tous=${+tous}&photos=${+photos}&noms=${+noms}`);
      if (!r.ok) throw new Error((await r.json().catch(() => null))?.message ?? 'Le dossier n’a pas pu être préparé.');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(await r.blob());
      a.download = /filename="(.+?)"/.exec(r.headers.get('content-disposition') ?? '')?.[1] ?? 'dossier.pdf';
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    } catch (e) { setErreur(e instanceof TypeError ? 'Connexion interrompue. Réessayez.' : (e as Error).message); } finally { setOccupe(0); }
  }
  const norm = (x: string) => x.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const l = d?.circonscriptions.filter((c) => norm(c.nom).includes(norm(q))).sort((a, b) => b.signales - a.signales || b.recus - a.recus || a.nom.localeCompare(b.nom, 'fr')) ?? [];

  return (
    <section>
      <ChoixScrutin choisi={s} choisir={setS} />
      {d && <Delai s={d.scrutin} />}
      {erreur && <p className="erreur" role="alert">{erreur}</p>}
      {d && <>
        <h2>Dossier par circonscription</h2>
        <p className="doux">Un PDF avec la synthèse, les incidents, les incohérences et les photos des PV. Il prépare la requête, il ne la remplace pas : faites-le relire par un avocat.</p>
        <fieldset className="options-dossier"><legend className="doux">Contenu</legend>
          <label className="case"><input type="checkbox" checked={tous} onChange={(e) => setTous(e.target.checked)} /> Annexer tous les bureaux, pas seulement ceux signalés</label>
          <label className="case"><input type="checkbox" checked={photos} onChange={(e) => setPhotos(e.target.checked)} /> Joindre les photos</label>
          <label className="case"><input type="checkbox" checked={noms} onChange={(e) => setNoms(e.target.checked)} /> Afficher les noms des contrôleurs</label></fieldset>
        {d.circonscriptions.length > 8 && <input className="recherche" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nom de la circonscription" aria-label="Filtrer les circonscriptions" />}
        {!d.circonscriptions.length && <p className="note">Aucune circonscription n&apos;est entièrement comprise dans votre territoire.</p>}
        <ul className="lignes">{l.slice(0, 50).map((c) => <li key={c.id}><span><b>{c.nom}</b><small>{nb(c.recus)} bureaux reçus sur {nb(c.bureaux)}{c.recus > 0 && `, ${nb(c.valides)} validés`}</small>
          {c.signales > 0 && <small className="doute">{nb(c.signales)} bureaux signalés : {nb(c.incidents)} incidents, {nb(c.incoherents)} PV incohérents</small>}
          {c.signales > 0 && c.ecart !== null && <small>{nb(c.voixSignalees)} suffrages concernés, pour un écart de {nb(c.ecart)} voix en tête</small>}</span>
          {(c.recus > 0 || c.incidents > 0) && <div className="actions"><button disabled={!!occupe} onClick={() => telecharger(c)}>{occupe === c.id ? 'Préparation…' : 'Télécharger le PDF'}</button></div>}</li>)}</ul>
        {l.length > 50 && <p className="note">Seules 50 circonscriptions sont affichées. Utilisez la recherche.</p>}
        <h2>Incidents signalés ({faits.length})</h2>
        {!faits.length && <p className="note">Aucun incident. Les contrôleurs les signalent depuis la fiche de leur bureau.</p>}
        <ul className="lignes">{faits.map((f) => <li key={f.id}><span><b>{INCIDENTS[f.categorie]}</b><small>{f.nom}, {f.commune} · {f.bureau}<br />{date(f.survenuLe)}, par {f.auteur} · {f.mentionnePv ? 'mentionné au PV' : 'non mentionné au PV'}</small>
          <span className="faits">{f.description}</span>{f.photos.map((p, i) => <a key={p} href={`/api/parti/photos-incident/${p}`} target="_blank" rel="noreferrer">Photo {i + 1} </a>)}</span></li>)}</ul>
      </>}
    </section>
  );
}
