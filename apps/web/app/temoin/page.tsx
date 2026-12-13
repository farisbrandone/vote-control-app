'use client';

import { Alerte, controler } from '@vote/commun';
import Link from 'next/link';
import { ChangeEvent, FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { api, ErreurApi, Moi } from '../api';
import { Champ, Formulaire, PageSimple } from '../composants';
import type { Scrutin } from '../espace/mes-bureaux';
import { reduire } from '../saisie/photo';
import { TOTAUX } from '../saisie/types';

type S = Scrutin & { communesPilotes: { nom: string }[] };
type B = { code: string; nom: string; lettre: string; commune: string; ressorts: string[] };
type Fiche = { scrutin: { id: string; nom: string; essai: boolean; ouvert: boolean }; bureau: { code: string; nom: string; lettre: string; communeNom: string; inscrits: number }; listes: { id: number; sigle: string }[];
  mienne: { id: string; photo: boolean } | null; etat: { concordantes: number; contributions: number; photo: boolean; statut: string } | null };

export default function Temoin() {
  const [moi, setMoi] = useState<Moi | null | undefined>(undefined);
  const [scrutins, setScrutins] = useState<S[] | null>(null);
  const [s, setS] = useState('');
  const [nouveau, setNouveau] = useState(true);
  const [q, setQ] = useState('');
  const [bureaux, setBureaux] = useState<B[]>([]);
  const [f, setF] = useState<Fiche | null>(null);
  const [erreur, setErreur] = useState('');
  const identifier = useCallback(() => api<Moi>('/moi').then(setMoi, (e: ErreurApi) => { setMoi(null); if (e.statut !== 401) setErreur(e.message); }), []);
  useEffect(() => {
    void identifier();
    api<S[]>('/public/scrutins').then((l) => { const x = l.filter((y) => y.communesPilotes.length); setScrutins(x); setS((x.find((y) => y.ouvert) ?? x[0])?.id ?? ''); }).catch((e) => setErreur(e.message));
  }, [identifier]);
  useEffect(() => {
    if (!moi || !s || q.trim().length < 2) { setBureaux([]); return; }
    const a = new AbortController(), t = setTimeout(() => api<B[]>(`/citoyens/scrutins/${s}/bureaux?q=${encodeURIComponent(q)}`, 'GET', undefined, a.signal).then(setBureaux).catch((e) => e.name !== 'AbortError' && setErreur(e.message)), 250);
    return () => { clearTimeout(t); a.abort(); };
  }, [moi, s, q]);
  const ouvrir = useCallback((code: string) => { setErreur(''); return api<Fiche>(`/citoyens/scrutins/${s}/bureaux/${code}`).then((x) => { setF(x); window.scrollTo(0, 0); }).catch((e) => setErreur(e.message)); }, [s]);

  const sc = scrutins?.find((x) => x.id === s);
  if (moi === undefined || !scrutins) return <PageSimple titre="Saisie citoyenne" intro={erreur || 'Chargement…'} />;
  if (!scrutins.length) return <PageSimple titre="Saisie citoyenne" intro="La saisie citoyenne n'est ouverte dans aucune commune pour le moment." />;
  if (moi?.membre) return <PageSimple titre="Saisie citoyenne" intro={<>Vous faites partie de l&apos;équipe {moi.membre.sigle} : utilisez votre <Link href="/espace">espace parti</Link>.</>} />;
  if (!moi) return (
    <PageSimple titre="Témoigner du dépouillement" intro={`Vous avez assisté au dépouillement ? Recopiez les chiffres du PV. Communes ouvertes : ${sc?.communesPilotes.map((c) => c.nom).join(', ')}.`}>
      <div className="choix"><button aria-pressed={nouveau} onClick={() => setNouveau(true)}>Créer un compte</button><button aria-pressed={!nouveau} onClick={() => setNouveau(false)}>J&apos;ai un compte</button></div>
      <Formulaire key={String(nouveau)} bouton={nouveau ? 'Créer mon compte' : 'Se connecter'} action={async (d) => { await api(nouveau ? '/citoyens' : '/connexion', 'POST', d); await identifier(); }}>
        {nouveau && <Champ label="Votre nom" name="nom" autoComplete="name" aide="Il ne sera jamais publié." />}
        <Champ label="Téléphone" name="telephone" type="tel" autoComplete="username" placeholder="677 12 34 56" />
        <Champ label="Mot de passe" name="motDePasse" type="password" minLength={8} autoComplete={nouveau ? 'new-password' : 'current-password'} aide={nouveau ? '8 caractères au minimum.' : undefined} />
      </Formulaire>
    </PageSimple>
  );
  return (
    <main className="simple saisie">
      <Link href="/resultats" className="retour">Résultats</Link>
      {erreur && <p className="erreur" role="alert">{erreur}</p>}
      {!f ? <><h1>Quel bureau de vote ?</h1>
        {scrutins.length > 1 && <div className="choix" role="group" aria-label="Scrutin">{scrutins.map((x) => <button key={x.id} aria-pressed={x.id === s} onClick={() => setS(x.id)}>{x.nom}</button>)}</div>}
        <input className="recherche" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="École, village ou quartier" aria-label="Rechercher votre bureau" />
        <p className="doux">Communes ouvertes : {sc?.communesPilotes.map((c) => c.nom).join(', ')}. Trois bureaux au maximum par personne.</p>
        <ul className="liste-plate">{bureaux.map((b) => <li key={b.code}><button className="ligne" onClick={() => ouvrir(b.code)}><span>{b.nom}, bureau {b.lettre}<small>{b.commune} · {b.ressorts.join(', ')}</small></span></button></li>)}</ul></>
        : <><p><button className="lien" onClick={() => setF(null)}>Changer de bureau</button></p><h1>{f.bureau.nom}, bureau {f.bureau.lettre}</h1><p className="doux">{f.bureau.communeNom} · {f.bureau.code} · {f.scrutin.nom}</p>
          {f.scrutin.essai && <p className="encart essai"><b>Essai.</b> Ces chiffres ne comptent pas.</p>}
          {f.mienne ? <Merci f={f} relire={() => ouvrir(f.bureau.code)} /> : f.scrutin.ouvert ? <Saisie f={f} fait={() => ouvrir(f.bureau.code)} /> : <p className="encart">La saisie n&apos;est pas ouverte.</p>}</>}
    </main>
  );
}

async function envoyerPhoto(id: string, fichier: File) { const r = await reduire(fichier); await api(`/citoyens/contributions/${id}/photo`, 'PUT', r.image); }

function Merci({ f, relire }: { f: Fiche; relire: () => void }) {
  const [erreur, setErreur] = useState('');
  const [occupe, setOccupe] = useState(false);
  async function photo(e: ChangeEvent<HTMLInputElement>) {
    const x = e.target.files?.[0]; e.target.value = ''; if (!x) return;
    setOccupe(true); setErreur('');
    try { await envoyerPhoto(f.mienne!.id, x); relire(); } catch (y) { setErreur((y as Error).message); } finally { setOccupe(false); }
  }
  const e = f.etat;
  return <section><div className="encart bon" role="status"><b>Merci, votre saisie est enregistrée.</b></div>
    {e && <p>{e.statut === 'concordant' ? `Bureau confirmé : ${e.concordantes} personnes ont donné les mêmes chiffres.` : e.statut === 'divergent' ? 'Les saisies de ce bureau ne concordent pas encore : il n’est pas compté.' : `${e.concordantes} saisie(s) concordante(s) sur 4 nécessaires${e.photo ? '' : ', et il manque une photo du PV'}.`}</p>}
    {!f.mienne!.photo && <><p>Avez-vous une photo du PV ? Elle sert à vérifier et ne sera pas publiée.</p><div className="actions"><label className="bouton principal">{occupe ? 'Envoi…' : 'Ajouter la photo'}<input type="file" accept="image/*" className="cache" disabled={occupe} onChange={photo} /></label></div></>}
    {erreur && <p className="erreur" role="alert">{erreur}</p>}</section>;
}

function Saisie({ f, fait }: { f: Fiche; fait: () => void }) {
  const [v, setV] = useState<Record<string, string>>({});
  const [alertes, setAlertes] = useState<Alerte[]>([]);
  const [confirme, setConfirme] = useState(false);
  const [photo, setPhoto] = useState<File | null>(null);
  const [erreur, setErreur] = useState('');
  const [occupe, setOccupe] = useState(false);
  // Même identifiant tant que les chiffres ne changent pas : réessayer ne compte pas deux fois.
  const id = useRef('');
  const changer = (k: string, x: string) => { setV({ ...v, [k]: x.replace(/\D/g, '').slice(0, 4) }); setAlertes([]); setConfirme(false); id.current = ''; };
  const n = (k: string | number) => Number(v[k]);
  async function envoyer(e: FormEvent) {
    e.preventDefault(); setErreur('');
    const c = { inscrits: n('inscrits'), votants: n('votants'), nuls: n('nuls'), exprimes: n('exprimes') }, voix = f.listes.map((l) => ({ liste: l.id, voix: n(l.id) }));
    const a = controler({ ...c, voix: voix.map((x) => x.voix) }, f.bureau.inscrits).filter((x) => x.grave);
    if (a.length && !confirme) { setAlertes(a); return; }
    setOccupe(true); id.current ||= crypto.randomUUID();
    try {
      await api('/citoyens/contributions', 'POST', { id: id.current, scrutin: f.scrutin.id, bureau: f.bureau.code, ...c, voix, confirme });
      // Une photo refusée n'annule pas la saisie : elle pourra être ajoutée à l'écran suivant.
      if (photo) await envoyerPhoto(id.current, photo).catch((x) => alert(`Saisie enregistrée, mais pas la photo. ${(x as Error).message}`));
      fait();
    } catch (x) { setErreur((x as Error).message); } finally { setOccupe(false); }
  }
  const champ = (k: string, label: string, en?: string) => <div className="nombre" key={k}><label htmlFor={'c' + k}>{label}{en && <small lang="en">{en}</small>}</label><input id={'c' + k} required inputMode="numeric" autoComplete="off" value={v[k] ?? ''} onChange={(e) => changer(k, e.target.value)} /></div>;
  return (
    <form onSubmit={envoyer}>
      <p>Recopiez le PV que vous avez vu, sans l&apos;arrondir ni le corriger. Vous ne verrez les autres saisies qu&apos;après la vôtre.</p>
      <div className="actions"><label className="bouton">{photo ? 'Photo choisie' : 'Joindre la photo du PV'}<input type="file" accept="image/*" className="cache" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} /></label></div>
      <fieldset><legend>Récapitulatif</legend>{TOTAUX.map(([k, l, en]) => champ(k, l, en))}</fieldset>
      <fieldset><legend>Suffrages obtenus, en chiffres</legend>{f.listes.map((l) => champ(String(l.id), l.sigle))}</fieldset>
      {alertes.length > 0 && <div className="encart alerte" role="alert"><b>Ces chiffres ne concordent pas</b><ul>{alertes.map((a) => <li key={a.code}>{a.message}</li>)}</ul><label className="case"><input type="checkbox" checked={confirme} onChange={(e) => setConfirme(e.target.checked)} /> J&apos;ai relu : c&apos;est bien ce qui est écrit sur le PV.</label></div>}
      {erreur && <p className="erreur" role="alert">{erreur}</p>}
      <div className="pied"><button className="principal" disabled={occupe || (alertes.length > 0 && !confirme)}>{occupe ? 'Envoi…' : 'Envoyer'}</button></div>
    </form>
  );
}
