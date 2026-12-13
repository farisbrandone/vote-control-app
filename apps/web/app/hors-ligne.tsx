'use client';

import { useCallback, useEffect, useState } from 'react';
import { api, ErreurApi } from './api';

export type PhotoFile = { id: string; image: Blob; petite: boolean; envoyee: boolean };
export type Corps = {
  scrutin: string; bureau: string; base: number; inscrits: number; votants: number; nuls: number; exprimes: number;
  voix: { liste: number; voix: number }[]; motif?: string; confirme: boolean; saisiLe: string; position?: { lat: number; lon: number; precision: number };
};
export type CorpsIncident = { scrutin: string; bureau: string; categorie: string; description: string; mentionnePv: boolean; survenuLe: string };
export type Signalement = Omit<Envoi, 'type' | 'corps'> & { type: 'incident'; corps: CorpsIncident };
export type Envoi = { type?: undefined; id: string; proprietaire: number; corps: Corps; photos: PhotoFile[]; titre: string; etat: 'attente' | 'conflit' | 'erreur'; message?: string; chiffresEnvoyes: boolean; creeLe: string };
type Magasin = 'cache' | 'file' | 'brouillon';
declare global {
  interface Window {
    FileEnvoi: {
      lire<T>(m: Magasin, cle: string): Promise<T | undefined>; tous<T>(m: Magasin): Promise<T[]>;
      ecrire(m: Magasin, cle: string, v: unknown): Promise<void>; effacer(m: Magasin, cle: string): Promise<void>; purger(m: Magasin): Promise<void>;
      vider(): Promise<'fini' | 'attente' | 'session'>; ajouter(e: Envoi | Signalement): Promise<void>; retirer(id: string): Promise<boolean>; relancer(id: string): Promise<void>;
      abonner(f: () => void): () => void;
    };
  }
}
export const file = () => window.FileEnvoi;

/** Réseau d'abord ; sans réseau, dernière réponse gardée sur le téléphone. Les refus du serveur ne sont jamais masqués. */
export async function apiGardee<T>(cle: string, chemin: string, signal?: AbortSignal): Promise<T> {
  try {
    const d = await api<T>(chemin, 'GET', undefined, signal);
    await file().ecrire('cache', cle, d).catch(() => {});
    return d;
  } catch (e) {
    if (!(e instanceof ErreurApi) || (e.statut !== 0 && e.statut < 500)) throw e;
    const d = await file().lire<T>('cache', cle).catch(() => undefined);
    if (d === undefined) throw e;
    return d;
  }
}

/** À la déconnexion ou si l'accès est retiré. Les envois en attente sont gardés : ils sont liés à leur auteur. */
export async function oublier() {
  await Promise.all([file().purger('cache'), file().purger('brouillon')]).catch(() => {});
}

export function useFile(proprietaire?: number) {
  const [l, setL] = useState<(Envoi | Signalement)[] | null>(null);
  const lire = useCallback(() => { void file().tous<Envoi | Signalement>('file').then((x) => setL(x.filter((e) => e.proprietaire === proprietaire))).catch(() => setL([])); }, [proprietaire]);
  useEffect(() => { lire(); return file().abonner(lire); }, [lire]);
  return l;
}

/** Enregistre le service worker et relance les envois : ouverture, retour du réseau, retour sur l'appli, toutes les 30 s. */
export function HorsLigne() {
  const [session, setSession] = useState(false);
  useEffect(() => {
    if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production') navigator.serviceWorker.register('/sw.js').catch(() => {});
    const essayer = () => { if (!document.hidden) file().vider().then((r) => setSession(r === 'session')).catch(() => {}); };
    essayer();
    const t = setInterval(essayer, 30000);
    window.addEventListener('online', essayer); document.addEventListener('visibilitychange', essayer);
    return () => { clearInterval(t); window.removeEventListener('online', essayer); document.removeEventListener('visibilitychange', essayer); };
  }, []);
  return session ? <p className="bandeau" role="alert">Des résultats attendent d&apos;être envoyés. <a href="/connexion">Reconnectez-vous</a>.</p> : null;
}
