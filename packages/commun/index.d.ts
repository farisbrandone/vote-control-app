export * from './controles';
export type Methode = 'aucun_vote' | 'egalite_en_tete' | 'majorite_simple' | 'majorite_absolue' | 'proportionnelle';
export function repartir(voix: { sigle: string; voix: number }[], sieges: number, type: string): { methode: Methode; sieges: Record<string, number>; nonAttribues: number };
export const INCIDENTS: Record<string, string>;
