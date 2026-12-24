'use client';

import { useEffect, useRef, useState } from 'react';
import { classer, couleur, nb, useLargeur, Voix } from './outils';

/** Chiffre qui glisse vers sa nouvelle valeur : on voit que quelque chose vient d'arriver. */
export function Compteur({ v, format = nb }: { v: number; format?: (n: number) => string }) {
  const [x, setX] = useState(v);
  const depart = useRef(v);
  useEffect(() => {
    const de = depart.current, t0 = performance.now();
    depart.current = v;
    if (de === v || matchMedia('(prefers-reduced-motion: reduce)').matches) { setX(v); return; }
    let id = 0;
    const pas = (t: number) => { const p = Math.min(1, (t - t0) / 800), e = 1 - (1 - p) ** 3; setX(de + (v - de) * e); if (p < 1) id = requestAnimationFrame(pas); };
    id = requestAnimationFrame(pas);
    return () => cancelAnimationFrame(id);
  }, [v]);
  return <>{format(x)}</>;
}
export const entier = (n: number) => nb(Math.round(n));
export const dixieme = (n: number) => n.toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export function Jauge({ part, taille = 190 }: { part: number; taille?: number }) {
  const e = 15, r = (taille - e) / 2, c = 2 * Math.PI * r, m = taille / 2;
  return (
    <svg width={taille} height={taille} role="img" aria-label={`${dixieme(part)} % des bureaux reçus`}>
      <defs><linearGradient id="eclat" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stopColor="var(--serie-1)" /><stop offset="1" stopColor="var(--accent)" /></linearGradient></defs>
      <circle className="piste-arc" cx={m} cy={m} r={r} fill="none" strokeWidth={e} />
      {part > 0 && <circle className="arc" cx={m} cy={m} r={r} fill="none" strokeWidth={e} strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(100, part) / 100)} transform={`rotate(-90 ${m} ${m})`} />}
      <text x={m} y={m + 8}><Compteur v={part} format={dixieme} /></text><text x={m} y={m + 32} className="unite">% des bureaux</text>
    </svg>
  );
}

/** Hémicycle : un point par siège jusqu'à 200, des arcs proportionnels au-delà. Les sièges non attribués restent creux. */
export function Hemicycle({ sieges, total }: { sieges: Voix; total: number }) {
  const [ref, l] = useLargeur();
  const L = Math.min(l, 560), R = L / 2 - 4, r0 = R * 0.44, H = R + 10;
  const rang = classer(sieges), poses = rang.reduce((s, [, n]) => s + n, 0);
  const points = () => {
    // Nombre de rangées tel que les sièges se touchent presque, puis répartition selon la longueur de chaque rangée.
    const rangees = Math.max(1, Math.min(9, Math.round(Math.sqrt(total / 3.4)))), rayons = Array.from({ length: rangees }, (_, i) => (rangees === 1 ? (R + r0) / 2 : r0 + (R - r0) * (i + .5) / rangees)), somme = rayons.reduce((a, b) => a + b, 0);
    let reste = total;
    const p = rayons.flatMap((r, i) => { const n = i === rangees - 1 ? reste : Math.min(reste, Math.round(total * r / somme)); reste -= n; return Array.from({ length: n }, (_, k) => ({ r, a: n === 1 ? Math.PI / 2 : Math.PI - (Math.PI * (k + .5)) / n, n })); }).sort((a, b) => b.a - a.a || a.r - b.r);
    const d = Math.min((R - r0) / rangees, ...p.map((x) => (Math.PI * x.r) / Math.max(x.n, 2))) * .41, qui = rang.flatMap(([k, n]) => Array<string>(n).fill(k));
    return p.map((x, i) => <circle key={i} cx={L / 2 + x.r * Math.cos(x.a)} cy={H - 6 - x.r * Math.sin(x.a)} r={Math.max(2.5, d)} style={qui[i] ? { fill: couleur(qui[i]) } : { fill: 'none', stroke: 'var(--doux)', strokeWidth: 1.5 }}>{qui[i] && <title>{qui[i]}</title>}</circle>);
  };
  const arcs = () => {
    let a = Math.PI; const rm = (R + r0) / 2, e = R - r0, vide = .012;
    return [...rang, ...(total > poses ? [['', total - poses] as [string, number]] : [])].map(([k, n]) => {
      const de = a, vers = a - Math.PI * n / total; a = vers;
      const pt = (x: number) => `${L / 2 + rm * Math.cos(x)},${H - 6 - rm * Math.sin(x)}`, g = Math.min(vide, (de - vers) / 3);
      return <path key={k || 'vide'} d={`M${pt(de - g)}A${rm},${rm} 0 0 1 ${pt(vers + g)}`} fill="none" strokeWidth={e} style={{ stroke: k ? couleur(k) : 'var(--relief-fort)' }}><title>{k || 'Non attribués'} {nb(n)}</title></path>;
    });
  };
  return (
    <div className="hemicycle" ref={ref}>
      {L > 0 && total > 0 && <svg width={L} height={H} role="img" aria-label={`Sièges : ${rang.map(([k, n]) => `${k} ${n}`).join(', ')}`}>{total <= 200 ? points() : arcs()}
        <text x={L / 2} y={H - 30} fontSize={Math.max(26, R * .19)}><Compteur v={total} format={entier} /></text><text x={L / 2} y={H - 10} fontSize="14" className="unite">{total > 1 ? 'sièges' : 'siège'}</text></svg>}
    </div>
  );
}
