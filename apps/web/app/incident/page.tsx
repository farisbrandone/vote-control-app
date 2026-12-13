'use client';

import { INCIDENTS } from '@vote/commun';
import Link from 'next/link';
import { ChangeEvent, FormEvent, useEffect, useRef, useState } from 'react';
import { useMoi } from '../composants';
import { file, PhotoFile } from '../hors-ligne';
import { reduire } from '../saisie/photo';

/** Heure locale au format attendu par un champ datetime-local. */
const local = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

export default function Incident() {
  const { moi, erreur: erreurMoi } = useMoi();
  const [cible, setCible] = useState<{ scrutin: string; bureau: string } | null>(null);
  const [quand, setQuand] = useState('');
  const [photos, setPhotos] = useState<(PhotoFile & { url: string })[]>([]);
  const [erreur, setErreur] = useState('');
  const [occupe, setOccupe] = useState(false);
  const [fait, setFait] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const p = new URLSearchParams(location.search);
    setCible({ scrutin: p.get('scrutin') ?? '', bureau: p.get('bureau') ?? '' }); setQuand(local(new Date()));
  }, []);

  async function prendre(e: ChangeEvent<HTMLInputElement>) {
    const l = [...(e.target.files ?? [])]; e.target.value = ''; setErreur('');
    if (photos.length + l.length > 6) { setErreur('6 photos au maximum.'); return; }
    setOccupe(true);
    try { for (const x of l) { const r = await reduire(x); setPhotos((p) => [...p, { ...r, id: crypto.randomUUID(), url: URL.createObjectURL(r.image), envoyee: false }]); } }
    catch (x) { setErreur((x as Error).message); } finally { setOccupe(false); }
  }
  async function envoyer(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget), categorie = String(d.get('categorie'));
    setOccupe(true); setErreur('');
    try {
      await file().ajouter({
        type: 'incident', id: crypto.randomUUID(), proprietaire: moi!.utilisateurId, titre: `Incident : ${INCIDENTS[categorie]}, bureau ${cible!.bureau}`, etat: 'attente', chiffresEnvoyes: false, creeLe: new Date().toISOString(),
        photos: photos.map(({ url: _, ...p }) => p),
        corps: { ...cible!, categorie, description: String(d.get('description')).trim(), mentionnePv: d.get('pv') === 'oui', survenuLe: new Date(String(d.get('quand'))).toISOString() },
      });
      photos.forEach((p) => URL.revokeObjectURL(p.url)); setPhotos([]); setFait(true);
      void file().vider().catch(() => {});
    } catch { setErreur("Le téléphone n'a plus assez de place. Libérez de l'espace, puis réessayez."); } finally { setOccupe(false); }
  }

  return (
    <main className="simple">
      <Link href="/espace" className="retour">Retour à mon espace</Link>
      <h1>Signaler un incident</h1>
      <p className="intro">Bureau {cible?.bureau}</p>
      {erreurMoi && <p className="erreur" role="alert">{erreurMoi}</p>}
      {fait ? <div className="encart bon" role="status"><b>Signalement enregistré.</b><br />Il part dès que le réseau le permet. Vous pouvez suivre l&apos;envoi dans votre espace.
        <div className="actions"><button onClick={() => { setFait(false); setQuand(local(new Date())); }}>Signaler un autre fait</button></div></div>
        : moi && cible && <form className="formulaire" ref={form} onSubmit={envoyer}>
          <div className="champ"><label htmlFor="categorie">Que s&apos;est-il passé ?</label><select id="categorie" name="categorie" required defaultValue=""><option value="" disabled>Choisissez</option>{Object.entries(INCIDENTS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
          <div className="champ"><label htmlFor="quand">Quand ?</label><input id="quand" name="quand" type="datetime-local" required value={quand} onChange={(e) => setQuand(e.target.value)} /></div>
          <div className="champ"><label htmlFor="description">Décrivez les faits</label><textarea id="description" name="description" required minLength={10} maxLength={3000} rows={6} aria-describedby="aide" />
            <small id="aide">Ce que vous avez vu vous-même : qui, quoi, combien de personnes ou de bulletins. N&apos;écrivez pas de suppositions.</small></div>
          <fieldset className="radios"><legend>Le fait est-il mentionné au procès-verbal&nbsp;?</legend><label className="case"><input type="radio" name="pv" value="oui" required /> Oui</label><label className="case"><input type="radio" name="pv" value="non" /> Non</label>
            <small className="doux">Vous pouvez demander au président du bureau de l&apos;y inscrire (art. 59 et 61).</small></fieldset>
          <div className="vignettes">{photos.map((p, i) => <figure key={p.id}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.url} alt={`Photo ${i + 1}`} /><figcaption><button type="button" onClick={() => { URL.revokeObjectURL(p.url); setPhotos(photos.filter((x) => x.id !== p.id)); }}>Supprimer</button></figcaption></figure>)}</div>
          <div className="actions"><label className="bouton">Ajouter une photo<input type="file" accept="image/*" multiple onChange={prendre} className="cache" /></label></div>
          <p className="doux">Ne vous mettez pas en danger pour une photo.</p>
          {erreur && <p className="erreur" role="alert">{erreur}</p>}
          <button className="principal" disabled={occupe}>{occupe ? 'Enregistrement…' : 'Envoyer le signalement'}</button>
        </form>}
    </main>
  );
}
