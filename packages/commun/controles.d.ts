export type Chiffres = { inscrits: number; votants: number; nuls: number; exprimes: number; voix: number[] };
export type Alerte = { code: string; grave: boolean; message: string };
/** `attendus` : inscrits selon la liste ELECAM. */
export function controler(c: Chiffres, attendus: number): Alerte[];
export const LIBELLES: Record<string, string>;
export const GRAVES: string[];
