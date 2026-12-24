'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api, ErreurApi } from '../api';
import { apiGardee, file, useFile } from '../hors-ligne';
import { ouvert, Paquet } from '../saisie/types';
import { AjouterBureau, Positionner } from './terrain';

type Bureau = { code: string; nom: string; lettre: string; inscrits: number; ressorts: string[]; commune: string; saisis: string[]; rejetes?: string[] };
export type Scrutin = { id: string; nom: string; essai: boolean; ouvert: boolean; ouvre: string; ferme: string };
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Présélectionne le premier scrutin ouvert : le vrai le soir du vote, l'essai avant. */
export function ChoixScrutin({ choisi, choisir }: { choisi: Scrutin | null; choisir: (s: Scrutin) => void }) {
  const [l, setL] = useState<Scrutin[]>([]);
  const [erreur, setErreur] = useState('');
  useEffect(() => {
    apiGardee<Scrutin[]>('scrutins', '/parti/scrutins').then((x) => {
      const y = x.map((s) => ({ ...s, ouvert: ouvert(s) })); setL(y);
      const s = y.find((z) => z.ouvert) ?? y[0]; if (s) choisir(s);
    }).catch((e) => setErreur(e.message));
  }, [choisir]);
  return <>
    {erreur && <p className="erreur" role="alert">{erreur}</p>}
    <div className="choix" role="group" aria-label="Scrutin">{l.map((s) => <button key={s.id} aria-pressed={s.id === choisi?.id} onClick={() => choisir(s)}>{s.nom}</button>)}</div>
  </>;
}

export function MesBureaux({ utilisateur, gerer }: { utilisateur: number; gerer?: boolean }) {
  const [s, setS] = useState<Scrutin | null>(null);
  const [q, setQ] = useState('');
  const [l, setL] = useState<Bureau[] | null>(null);
  const [erreur, setErreur] = useState('');
  const [pret, setPret] = useState<{ n: number; le: string } | null | 'limite' | 'echec'>(null);
  const [reseau, setReseau] = useState(true);
  const envois = useFile(utilisateur);
  const nEnvois = envois?.length;

  // Prépare le téléphone : listes en lice et bureaux, pour saisir sans réseau.
  useEffect(() => {
    if (nEnvois === undefined) return;
    (async () => {
      try {
        const p = await api<Paquet>('/parti/hors-ligne');
        await file().ecrire('cache', 'paquet', { ...p, le: new Date().toISOString() });
        setReseau(true);
      } catch (e) { setReseau(!(e instanceof ErreurApi && e.statut === 0)); }
      // Prêt seulement si la page de saisie s'ouvrira elle aussi sans réseau.
      const p = await file().lire<Paquet & { le: string }>('cache', 'paquet').catch(() => undefined);
      const page = 'serviceWorker' in navigator && await Promise.race([navigator.serviceWorker.ready.then(() => true), new Promise<boolean>((ok) => setTimeout(() => ok(false), 60000))]);
      setPret(!p || !page ? 'echec' : p.complet ? { n: p.bureaux.length, le: p.le } : 'limite');
    })().catch(() => setPret('echec'));
  }, [nEnvois]);

  useEffect(() => {
    const a = new AbortController();
    const t = setTimeout(() => api<Bureau[]>(`/parti/mes-bureaux?q=${encodeURIComponent(q)}`, 'GET', undefined, a.signal)
      .then((x) => { setL(x); setErreur(''); }).catch(async (e) => {
        if (e.name === 'AbortError') return;
        const p = e.statut === 0 || e.statut >= 500 ? await file().lire<Paquet>('cache', 'paquet').catch(() => undefined) : undefined;
        if (!p?.complet) { setErreur(e.message); return; }
        setL(p.bureaux.filter((b) => norm(b.nom).includes(norm(q))).slice(0, 100).map((b) => ({ ...b, commune: b.communeNom, saisis: Object.keys(b.versions) })));
      }), q ? 250 : 0);
    return () => { clearTimeout(t); a.abort(); };
  }, [q, nEnvois]);

  return (
    <section>
      {!reseau && <p className="encart" role="status"><b>Pas de réseau.</b> Vous pouvez saisir normalement, l&apos;envoi se fera plus tard.</p>}
      {envois && envois.length > 0 && <div className="carte"><b>Envois en attente ({envois.length})</b><ul className="lignes">{envois.map((e) => <li key={e.id}>
        <span>{e.type === 'incident' ? e.titre : <Link href={`/saisie?scrutin=${e.corps.scrutin}&bureau=${e.corps.bureau}`}>{e.titre}</Link>}<small className={e.etat === 'attente' ? '' : 'doute'}>{e.etat === 'attente' ? 'Partira au retour du réseau' : e.etat === 'conflit' ? 'Déjà envoyé par un collègue, à comparer' : `Refusé : ${e.message}`}</small></span>
        {e.type === 'incident' && e.etat === 'erreur' && <div className="actions"><button onClick={() => file().relancer(e.id).then(() => file().vider())}>Réessayer</button><button className="danger" onClick={() => { if (confirm('Supprimer ce signalement du téléphone ?')) void file().retirer(e.id); }}>Supprimer</button></div>}</li>)}</ul></div>}
      <p className="doux" role="status">{pret === null ? 'Préparation du mode hors ligne…' : pret === 'echec' ? <span className="doute">Ce téléphone n&apos;est pas prêt pour le hors ligne. Rouvrez cette page avec du réseau.</span>
        : pret === 'limite' ? 'Plus de 500 bureaux : seuls ceux que vous ouvrez avec du réseau sont utilisables hors ligne.'
          : `Prêt hors ligne : ${pret.n} ${pret.n > 1 ? 'bureaux enregistrés' : 'bureau enregistré'} le ${new Date(pret.le).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}.`}</p>
      <ChoixScrutin choisi={s} choisir={setS} />
      {gerer && <AjouterBureau />}
      {s && !s.ouvert && <p className="encart">La saisie ouvrira le {new Date(s.ouvre).toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' })}. Entraînez-vous avec un essai.</p>}
      {(q || (l?.length ?? 0) > 5) && <input className="recherche" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nom du site de vote" aria-label="Filtrer les bureaux" />}
      {erreur && <p className="erreur" role="alert">{erreur}</p>}
      {l?.length === 0 && <p className="note">Aucun bureau trouvé.</p>}
      <ul className="cartes">
        {l?.map((b) => {
          const attend = s && envois?.some((e) => e.type !== 'incident' && e.corps.bureau === b.code && e.corps.scrutin === s.id);
          const fait = s && b.saisis.includes(s.id), refaire = !!s && !!b.rejetes?.includes(s.id);
          return <li key={b.code} className="carte"><div className="haut"><b>{b.nom}, bureau {b.lettre}</b><span>{b.inscrits} inscrits</span></div>
            <p className="doux">{b.commune} · {b.code}<br />{b.ressorts.join(', ')}</p>
            <Positionner code={b.code} />
            {s && <p className="lien-incident"><Link href={`/incident?scrutin=${s.id}&bureau=${b.code}`}>Signaler un incident</Link></p>}
            {s && (s.ouvert || fait) && <div className="actions"><Link className={(fait && !refaire) || attend ? 'bouton' : 'principal'} href={`/saisie?scrutin=${s.id}&bureau=${b.code}`}>{attend ? "Voir l'envoi" : refaire ? 'Reprendre ce PV' : fait ? 'Voir ou corriger' : 'Saisir les résultats'}</Link>
              {attend ? <span className="etat en_attente">En attente</span> : refaire ? <span className="etat refuse">Rejeté, à refaire</span> : fait && <span className="etat actif">Envoyé</span>}</div>}</li>;
        })}
      </ul>
      {l?.length === 100 && <p className="note">Seuls les 100 premiers bureaux sont affichés. Précisez votre recherche.</p>}
    </section>
  );
}
