import { PointerEvent, ReactNode, useLayoutEffect, useRef, useState } from 'react';

export type Voix = Record<string, number>;
export type Agregat = { bureaux: number; recus: number; inscrits: number; votants: number; nuls: number; exprimes: number; aVerifier: number; valides: number; voix: Voix };
export type Enfant = Agregat & { code: string; nom: string; niveau: number };
export type Sieges = { id: number; nom: string; total: number; bureaux: number; recus: number; methode: string; sieges: Voix; nonAttribues: number };
export type Totaux = { total: Agregat; enfants: Enfant[]; sieges: Sieges[]; evolution: { recus: number; jusqua: string; voix: Voix }[] };

export const nb = (v: number) => v.toLocaleString('fr-FR');
export const pc = (a: number, b: number, d = 1) => (b ? (a / b * 100).toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d }) + ' %' : '–');
export const somme = (v: Voix) => Object.values(v).reduce((a, b) => a + b, 0);
export const classer = (v: Voix) => Object.entries(v).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
/** Liste seule en tête, ou null s'il n'y a pas de voix ou une égalité. */
export const enTete = (v: Voix) => { const c = classer(v); return c.length && (c.length === 1 || c[0][1] > c[1][1]) ? c[0][0] : null; };

// Couleur fixe par liste, du plus au moins grand nombre de listes déposées en 2027. Sans lien avec les couleurs des partis.
const RANGS = ['RDPC', 'MRC', 'UNDP', 'PCRN', 'SDF', 'ACC', 'UDC', 'PURS'];
/** Sur une carte, trois teintes au plus restent distinguables par tous ; les autres listes sont en gris, avec leur sigle écrit. */
export const couleur = (sigle: string, max = 8) => { const i = RANGS.indexOf(sigle); return i >= 0 && i < max ? `var(--serie-${i + 1})` : 'var(--serie-autre)'; };

export function useLargeur() {
  const ref = useRef<HTMLDivElement>(null);
  const [l, setL] = useState(0);
  // Mesuré avant le premier affichage : l'observateur seul peut répondre trop tard et laisser un cadre vide.
  useLayoutEffect(() => {
    const e = ref.current!;
    const mesurer = () => { const c = getComputedStyle(e), x = Math.floor(e.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight)); if (x > 0) setL(x); };
    mesurer();
    const o = new ResizeObserver(mesurer);
    o.observe(e);
    return () => o.disconnect();
  }, []);
  return [ref, l] as const;
}

export function useBulle() {
  const [b, setB] = useState<{ x: number; y: number; contenu: ReactNode } | null>(null);
  const montrer = (e: PointerEvent, contenu: ReactNode) => {
    const r = (e.currentTarget.closest('.graphe') as HTMLElement).getBoundingClientRect();
    setB({ x: e.clientX - r.left, y: e.clientY - r.top, contenu });
  };
  const noeud = b && <div className="bulle" style={{ top: b.y + 14, left: `clamp(0px, ${b.x - 90}px, calc(100% - 190px))` }}>{b.contenu}</div>;
  return { montrer, cacher: () => setB(null), noeud };
}
