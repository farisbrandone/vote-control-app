'use client';

import { KeyRound, LogOut, LucideIcon, MapPinned, Menu, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CSSProperties, ReactNode, useState } from 'react';
import { api, ErreurApi } from './api';
import { Envoi, file, oublier } from './hors-ligne';
import { IconeTheme, useTheme } from './theme';

export type Onglet = { cle: string; nom: string; court?: string; icone: LucideIcon };

export function useSortie() {
  const routeur = useRouter();
  return async () => {
    const n = (await file().tous<Envoi>('file').catch(() => [])).length;
    if (n && !confirm(`${n} résultat(s) ne sont pas encore envoyés.\n\nIls resteront sur ce téléphone et partiront à votre prochaine connexion. Se déconnecter ?`)) return;
    try { await api('/deconnexion', 'POST'); } catch (e) { if ((e as ErreurApi).statut !== 401) { alert((e as Error).message); return; } }
    await oublier();
    routeur.replace('/connexion');
  };
}

/** Cadre de l'espace de travail : rail de verre à gauche, ou barre d'onglets flottante sur téléphone. */
export function Coque({ sigle, nom, detail, onglets, actif, choisir, children }: { sigle: string; nom: string; detail: string; onglets: Onglet[]; actif: string; choisir: (c: string) => void; children: ReactNode }) {
  const { theme, basculer } = useTheme();
  const sortir = useSortie();
  const [plus, setPlus] = useState(false);
  const rang = onglets.findIndex((o) => o.cle === actif);
  // Cinq cases au plus sous le pouce ; le reste passe dans la feuille « Plus ».
  const bas = onglets.length > 1 ? onglets.slice(0, 4) : [], suite = onglets.slice(bas.length || 1), cases = bas.length + 1, rangBas = plus || rang >= bas.length ? bas.length : rang;
  const identite = <div className="identite"><span className="blason" aria-hidden>{sigle.slice(0, 2)}</span><div><b>{sigle}</b><small>{nom}<br />{detail}</small></div></div>;
  const outils = <>
    <Link href="/"><MapPinned className="ic" aria-hidden />Carte des bureaux</Link>
    <button onClick={basculer}><IconeTheme theme={theme} />{theme === 'sombre' ? 'Thème clair' : 'Thème sombre'}</button>
    <Link href="/compte"><KeyRound className="ic" aria-hidden />Mot de passe</Link>
    <button onClick={sortir}><LogOut className="ic" aria-hidden />Se déconnecter</button></>;
  const aller = (c: string) => { choisir(c); setPlus(false); window.scrollTo({ top: 0 }); };
  return (
    <div className="coque">
      <nav className="coque-nav" aria-label="Espace parti">
        {identite}
        <div className="rail">{rang >= 0 && onglets.length > 1 && <span className="goutte" style={{ transform: `translateY(${rang * 46}px)` }} />}
          {onglets.map(({ cle, nom: n, icone: I }) => <button key={cle} aria-current={cle === actif ? 'page' : undefined} onClick={() => aller(cle)}><I className="ic" aria-hidden />{n}</button>)}</div>
        <div className="pousse" />
        {outils}
      </nav>
      <div className="contenu">
        <div className="tete-mobile">{identite}{!bas.length && <button className="icone" aria-label="Menu" onClick={() => setPlus(true)}><Menu className="ic" aria-hidden /></button>}</div>
        {children}
      </div>
      {bas.length > 0 && <nav className="onglets-bas" aria-label="Espace parti" style={{ '--n': cases } as CSSProperties}>
        <span className="goutte" style={{ transform: `translateX(${rangBas * 100}%)` }} />
        {bas.map(({ cle, nom: n, court, icone: I }) => <button key={cle} aria-current={cle === actif && !plus ? 'page' : undefined} onClick={() => aller(cle)}><I className="ic" aria-hidden />{court ?? n}</button>)}
        <button aria-expanded={plus} aria-current={rangBas === bas.length ? 'page' : undefined} onClick={() => setPlus(!plus)}>{plus ? <X className="ic" aria-hidden /> : <Menu className="ic" aria-hidden />}Plus</button></nav>}
      {plus && <><div className="voile" onClick={() => setPlus(false)} /><div className="feuille" role="dialog" aria-label="Autres pages" style={bas.length ? { bottom: 'calc(92px + env(safe-area-inset-bottom))' } : undefined}>
        {bas.length > 0 && suite.map(({ cle, nom: n, icone: I }) => <button key={cle} onClick={() => aller(cle)}><I className="ic" aria-hidden />{n}</button>)}{outils}</div></>}
    </div>
  );
}

export const TitrePage = ({ titre, sous, children }: { titre: string; sous?: ReactNode; children?: ReactNode }) => <div className="titre-page"><div><h1>{titre}</h1>{sous && <p>{sous}</p>}</div>{children}</div>;

/** Urne stylisée : un bulletin coché qui entre dans la fente. */
export const Marque = () => <span className="marque" aria-hidden><svg viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 17v8a3 3 0 0 0 3 3h16a3 3 0 0 0 3-3v-8M3.5 17h25M9 17V6.5A2.5 2.5 0 0 1 11.500 4h9A2.500 2.500 0 0 1 23 6.500V17" /><path d="m12.500 10.500 2.500 2.500 4.500-5" /></svg></span>;
