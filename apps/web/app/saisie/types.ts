import type { Scrutin } from '../espace/mes-bureaux';

export type Version = { id: string; version: number; inscrits: number; votants: number; nuls: number; exprimes: number; alertes: string[]; motif: string | null; recuLe: string; auteur: string; soi?: boolean };
export type DecisionPv = { saisie: string; decision: 'valide' | 'rejete'; motif: string | null; le: string; auteur: string };
export type Fiche = {
  scrutin: Scrutin;
  bureau: { code: string; nom: string; lettre: string; communeNom: string; inscrits: number; circonscriptionNom: string };
  listes: { id: number; sigle: string; active: boolean }[];
  versions: Version[]; verifications: DecisionPv[]; voix: { liste: number; voix: number }[]; photos: { id: string; version: number; recuLe: string }[];
};
export type Paquet = {
  complet: boolean; scrutins: Scrutin[]; circonscriptions: { id: number; nom: string; listes: Fiche['listes'] }[];
  bureaux: { code: string; nom: string; lettre: string; inscrits: number; ressorts: string[]; communeNom: string; circonscriptions: Record<string, number>; versions: Record<string, number> }[];
};
/** Même ordre et mêmes intitulés que le tableau « Récapitulatif » du PV d'ELECAM. */
export const TOTAUX = [['inscrits', 'Inscrits', 'Registered'], ['votants', 'Votants', 'Voters'], ['exprimes', 'Suffrages valablement exprimés', 'Valid votes cast'], ['nuls', 'Bulletins nuls', 'Invalid ballots']] as const;
export const nb = (v: number) => v.toLocaleString('fr-FR');

/** Sans réseau, l'ouverture est jugée à l'heure du téléphone ; le serveur tranche à la réception. */
export const ouvert = (s: Scrutin) => Date.now() >= Date.parse(s.ouvre) && Date.now() < Date.parse(s.ferme);

export function ficheDepuisPaquet(p: Paquet | undefined, scrutin: string, bureau: string): Fiche {
  const s = p?.scrutins.find((x) => x.id === scrutin), b = p?.bureaux.find((x) => x.code === bureau);
  const c = b && p!.circonscriptions.find((x) => x.id === b.circonscriptions[scrutin]);
  if (!s || !b || !c) throw new Error("Ce bureau n'est pas enregistré sur ce téléphone. Reconnectez-vous au réseau.");
  if (b.versions[scrutin]) throw new Error('Ce bureau a déjà été envoyé. Le détail sera visible au retour du réseau.');
  return { scrutin: { ...s, ouvert: ouvert(s) }, bureau: { ...b, circonscriptionNom: c.nom }, listes: c.listes, versions: [], verifications: [], voix: [], photos: [] };
}
