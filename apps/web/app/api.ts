export type Role = 'admin' | 'superviseur' | 'controleur';
export type Moi = {
  utilisateurId: number; nom: string; telephone: string; plateforme: boolean;
  membre: null | { id: number; sigle: string; parti: string; statut: string; motif: string | null; role: Role; perimetre: string | null; territoire: string | null };
};
export type ErreurLigne = { ligne: number; message: string };
export const ROLES: Record<Role, string> = { admin: 'Administrateur', superviseur: 'Superviseur', controleur: 'Contrôleur' };

export class ErreurApi extends Error {
  constructor(message: string, readonly statut: number, readonly lignes: ErreurLigne[] = []) { super(message); }
}

export async function api<T>(chemin: string, methode = 'GET', corps?: unknown, signal?: AbortSignal): Promise<T> {
  let r: Response;
  try {
    r = await fetch('/api' + chemin, {
      method: methode, signal, headers: corps ? { 'Content-Type': corps instanceof Blob ? corps.type : 'application/json' } : undefined,
      body: corps instanceof Blob ? corps : corps ? JSON.stringify(corps) : undefined,
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ErreurApi('Connexion impossible. Vérifiez le réseau puis réessayez.', 0);
  }
  const d = (r.headers.get('content-type') ?? '').includes('json') ? await r.json() : null;
  if (!r.ok) throw new ErreurApi(d && r.status < 500 ? d.message : 'Le serveur ne répond pas correctement. Réessayez.', r.status, d?.erreurs);
  return d as T;
}
export const accueil = (m: Moi) => (m.plateforme ? '/plateforme' : '/espace');

/** Une cellule commençant par = + - @ serait exécutée comme formule par un tableur. */
export const celluleCsv = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? "'" + v : v).replace(/"/g, '""')}"`;
export function telechargerCsv(nom: string, lignes: (string | number)[][]) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + lignes.map((l) => l.join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  a.download = nom; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
