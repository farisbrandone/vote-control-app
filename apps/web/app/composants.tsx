'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FormEvent, InputHTMLAttributes, ReactNode, useEffect, useId, useState } from 'react';
import { api, ErreurApi, Moi } from './api';
import { apiGardee, Envoi, file, oublier } from './hors-ligne';

export function Champ({ label, aide, ...p }: { label: string; aide?: string } & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <div className="champ">
      <label htmlFor={id}>{label}</label>
      <input id={id} required aria-describedby={aide ? id + 'a' : undefined} {...p} />
      {aide && <small id={id + 'a'}>{aide}</small>}
    </div>
  );
}

export function Formulaire({ bouton, action, children }: { bouton: string; action: (d: Record<string, string>) => Promise<void>; children: ReactNode }) {
  const [erreur, setErreur] = useState('');
  const [occupe, setOccupe] = useState(false);
  async function envoyer(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErreur(''); setOccupe(true);
    try { await action(Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>); }
    catch (x) { setErreur((x as Error).message); }
    finally { setOccupe(false); }
  }
  return (
    <form className="formulaire" onSubmit={envoyer}>
      {children}
      {erreur && <p className="erreur" role="alert">{erreur}</p>}
      <button className="principal" disabled={occupe}>{occupe ? 'Envoi…' : bouton}</button>
    </form>
  );
}

export function PageSimple({ titre, intro, children }: { titre: string; intro?: ReactNode; children?: ReactNode }) {
  return (
    <main className="simple">
      <Link href="/" className="retour">Carte des bureaux</Link>
      <h1>{titre}</h1>
      {intro && <p className="intro">{intro}</p>}
      {children}
    </main>
  );
}

/** Jeton placé après # : il n'apparaît ni dans les journaux du serveur ni dans l'en-tête Referer. */
export function useJeton() {
  const [jeton, setJeton] = useState<string | null>(null);
  useEffect(() => setJeton(location.hash.slice(1)), []);
  return jeton;
}

export function useMoi() {
  const routeur = useRouter();
  const [moi, setMoi] = useState<Moi | null>(null);
  const [erreur, setErreur] = useState('');
  useEffect(() => {
    apiGardee<Moi>('moi', '/moi').then(setMoi).catch(async (e: ErreurApi) => {
      if (e.statut !== 401) { setErreur(e.message); return; }
      await oublier();
      routeur.replace('/connexion');
    });
  }, [routeur]);
  return { moi, erreur };
}

export function Entete({ titre, detail }: { titre: string; detail: string }) {
  const routeur = useRouter();
  async function sortir() {
    const n = (await file().tous<Envoi>('file').catch(() => [])).length;
    if (n && !confirm(`${n} résultat(s) ne sont pas encore envoyés.\n\nIls resteront sur ce téléphone et partiront à votre prochaine connexion. Se déconnecter ?`)) return;
    try { await api('/deconnexion', 'POST'); } catch (e) { if ((e as ErreurApi).statut !== 401) { alert((e as Error).message); return; } }
    await oublier();
    routeur.replace('/connexion');
  }
  return (
    <header className="entete">
      <div><h1>{titre}</h1><span>{detail}</span></div>
      <nav><Link href="/">Carte</Link><Link href="/compte">Mot de passe</Link><button onClick={sortir}>Se déconnecter</button></nav>
    </header>
  );
}
