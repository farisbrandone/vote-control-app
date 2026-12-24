'use client';

import { useState } from 'react';
import { couleur, nb, pc, somme, Totaux, useLargeur } from './outils';

/** Part des voix au fil des bureaux reçus : montre si l'ordre d'arrivée fait encore bouger le classement. */
export function Courbe({ evolution, listes }: { evolution: Totaux['evolution']; listes: string[] }) {
  const [ref, l] = useLargeur();
  const [i, setI] = useState<number | null>(null);
  const H = 270, g = 40, d = 84, h = 12, b = 28;
  const pts = evolution.map((e) => ({ ...e, s: somme(e.voix) })).filter((e) => e.s);
  const part = (e: (typeof pts)[number], k: string) => (e.voix[k] ?? 0) / e.s * 100;
  const max = Math.min(100, Math.ceil(Math.max(10, ...pts.flatMap((e) => listes.map((k) => part(e, k)))) / 10) * 10);
  const n0 = pts[0]?.recus ?? 0, n1 = pts.at(-1)?.recus ?? 1;
  const X = (n: number) => g + (n1 === n0 ? 0 : (n - n0) / (n1 - n0)) * Math.max(0, l - g - d), Y = (v: number) => h + (1 - v / max) * (H - h - b);
  // Étiquettes de fin écartées d'au moins 16 px.
  const fins = pts.length ? listes.map((k) => ({ k, y: Y(part(pts.at(-1)!, k)) })).sort((a, z) => a.y - z.y) : [];
  for (let j = 1; j < fins.length; j++) fins[j].y = Math.max(fins[j].y, fins[j - 1].y + 16);
  const trop = (fins.at(-1)?.y ?? 0) - (H - b); if (trop > 0) for (const f of fins) f.y -= trop;
  const vu = i === null ? null : pts[i];
  return (
    <div className="graphe" ref={ref}>
      {l > 0 && pts.length > 1 && <svg width={l} height={H} tabIndex={0} role="img" aria-label={`Évolution de la part des voix : ${listes.join(', ')}. Flèches gauche et droite pour parcourir.`}
        onPointerMove={(e) => { const x = e.clientX - e.currentTarget.getBoundingClientRect().left; setI(pts.reduce((m, p, j) => (Math.abs(X(p.recus) - x) < Math.abs(X(pts[m].recus) - x) ? j : m), 0)); }}
        onPointerLeave={() => setI(null)} onBlur={() => setI(null)}
        onKeyDown={(e) => { const s = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0; if (s) { e.preventDefault(); setI(Math.max(0, Math.min(pts.length - 1, (i ?? pts.length) + s))); } }}>
        {[0, max / 2, max].map((v) => <g key={v}><line x1={g} x2={l - d} y1={Y(v)} y2={Y(v)} className="grille" /><text x={g - 8} y={Y(v)} dy=".35em" textAnchor="end" className="axe">{v} %</text></g>)}
        <text x={g} y={H - 8} className="axe">{nb(n0)} bureaux</text><text x={l - d} y={H - 8} textAnchor="end" className="axe">{nb(n1)}</text>
        {vu && <line x1={X(vu.recus)} x2={X(vu.recus)} y1={h} y2={H - b} className="repere" />}
        {/* Voile sous la liste de tête seulement : il attire l'œil sans brouiller les autres. */}
        <defs><linearGradient id="voile-courbe" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={couleur(listes[0])} stopOpacity=".3" /><stop offset="1" stopColor={couleur(listes[0])} stopOpacity="0" /></linearGradient></defs>
        <path fill="url(#voile-courbe)" d={pts.map((p, j) => `${j ? 'L' : 'M'}${X(p.recus).toFixed(1)},${Y(part(p, listes[0])).toFixed(1)}`).join('') + `L${X(n1)},${Y(0)}L${X(n0)},${Y(0)}Z`} />
        {listes.map((k) => <path key={k} d={pts.map((p, j) => `${j ? 'L' : 'M'}${X(p.recus).toFixed(1)},${Y(part(p, k)).toFixed(1)}`).join('')} fill="none" style={{ stroke: couleur(k) }} strokeWidth={2.5} strokeLinejoin="round" />)}
        {fins.map((f) => <g key={f.k}><circle cx={X(n1)} cy={Y(part(pts.at(-1)!, f.k))} r={4} style={{ fill: couleur(f.k), stroke: 'var(--carte)' }} strokeWidth={2} /><text x={l - d + 10} y={f.y} dy=".35em" className="fin">{f.k}</text></g>)}
      </svg>}
      {vu && <div className="bulle" style={{ top: 0, left: `clamp(0px, ${X(vu.recus) + (X(vu.recus) > l / 2 ? -200 : 12)}px, calc(100% - 190px))` }}>
        <b>{nb(vu.recus)} bureaux reçus</b>{[...listes].sort((a, z) => part(vu, z) - part(vu, a)).map((k) => <span key={k}><i style={{ background: couleur(k) }} /><strong>{pc(vu.voix[k] ?? 0, vu.s)}</strong> {k}</span>)}
        <small>{new Date(vu.jusqua).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}</small></div>}
    </div>
  );
}
