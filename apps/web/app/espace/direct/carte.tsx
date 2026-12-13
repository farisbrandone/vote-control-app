'use client';

import { useEffect, useMemo, useState } from 'react';
import { api } from '../../api';
import { classer, couleur, Enfant, enTete, nb, pc, somme, useBulle, useLargeur } from './outils';

type Forme = GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, { code: string; nom: string }>;
const limites = new Map<number, Promise<Forme[]>>();
const charger = (niveau: number) => {
  let p = limites.get(niveau);
  if (!p) { p = api<{ features: Forme[] }>(`/limites?niveau=${niveau}`).then((g) => g.features); p.catch(() => limites.delete(niveau)); limites.set(niveau, p); }
  return p;
};
const CLASSES = [10, 25, 40, 50];
const classe = (v: number) => CLASSES.filter((c) => v >= c).length;

/** Carte en SVG : pas de fond externe, légère sur téléphone. Le tableau voisin donne les mêmes valeurs. */
export function Carte({ enfants, mode, liste, ouvrir }: { enfants: Enfant[]; mode: 'score' | 'tete'; liste: string; ouvrir: (e: Enfant) => void }) {
  const [ref, largeur] = useLargeur();
  const [formes, setFormes] = useState<Forme[] | null>(null);
  const [erreur, setErreur] = useState(false);
  const bulle = useBulle();
  const niveau = enfants[0].niveau;
  useEffect(() => { let actif = true; setErreur(false); charger(niveau).then((f) => actif && setFormes(f), () => actif && setErreur(true)); return () => { actif = false; }; }, [niveau]);
  const codes = enfants.map((e) => e.code).join();

  const dessin = useMemo(() => {
    if (!formes || !largeur) return null;
    const utiles = new Set(codes.split(','));
    const l = formes.filter((f) => utiles.has(f.properties.code)).map((f) => ({ code: f.properties.code, polys: f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates }));
    if (!l.length) return null;
    let x0 = 999, x1 = -999, y0 = 999, y1 = -999;
    for (const f of l) for (const p of f.polys) for (const [x, y] of p[0]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const k = Math.cos((y0 + y1) / 2 * Math.PI / 180), m = 6;
    const e = Math.min((largeur - 2 * m) / ((x1 - x0) * k), 520 / (y1 - y0));
    const X = (x: number) => (x - x0) * k * e + (largeur - (x1 - x0) * k * e) / 2, Y = (y: number) => m + (y1 - y) * e;
    return {
      h: (y1 - y0) * e + 2 * m,
      formes: l.map((f) => {
        const d = f.polys.map((p) => p.map((a) => 'M' + a.map(([x, y]) => `${X(x).toFixed(1)},${Y(y).toFixed(1)}`).join('L') + 'Z').join('')).join('');
        // Étiquette au centre de gravité du plus grand polygone.
        let meilleur = { aire: 0, x: 0, y: 0, l: 0 };
        for (const p of f.polys) {
          const a = p[0].map(([x, y]) => [X(x), Y(y)]); let s = 0, cx = 0, cy = 0;
          for (let i = 0; i < a.length - 1; i++) { const c = a[i][0] * a[i + 1][1] - a[i + 1][0] * a[i][1]; s += c; cx += (a[i][0] + a[i + 1][0]) * c; cy += (a[i][1] + a[i + 1][1]) * c; }
          const aire = Math.abs(s / 2);
          if (aire > meilleur.aire) meilleur = { aire, x: cx / (3 * s), y: cy / (3 * s), l: Math.sqrt(aire) };
        }
        return { code: f.code, d, ...meilleur };
      }),
    };
  }, [formes, largeur, codes]);

  const par = new Map(enfants.map((e) => [e.code, e]));
  function rendu(e: Enfant) {
    const s = somme(e.voix);
    if (!e.recus || !s) return { fond: 'var(--carte-vide)', texte: '', clair: false };
    if (mode === 'score') { const v = (e.voix[liste] ?? 0) / s * 100, c = classe(v); return { fond: `var(--rampe-${c})`, texte: Math.round(v) + ' %', clair: false, c }; }
    const t = enTete(e.voix);
    return { fond: t ? couleur(t, 3) : 'var(--carte-vide)', texte: t ?? 'Égalité', clair: !!t };
  }
  const tetes = new Set(enfants.map((e) => (e.recus ? enTete(e.voix) : null)).filter((x): x is string => !!x));
  const nommees = [...tetes].filter((t) => couleur(t, 3) !== 'var(--serie-autre)').sort();

  return (
    <div className="graphe" ref={ref} onPointerLeave={bulle.cacher}>
      {erreur && <p className="note">Carte indisponible pour le moment. Les chiffres du tableau restent à jour.</p>}
      {!erreur && !dessin && <div className="attente-carte" />}
      {dessin && <svg width={largeur} height={dessin.h} role="img" aria-label={mode === 'score' ? `Carte du score de ${liste}` : 'Carte de la liste en tête'}>
        {dessin.formes.map((f) => {
          const e = par.get(f.code)!, r = rendu(e);
          return <path key={f.code} d={f.d} style={{ fill: r.fond }} className={`zone-carte ${e.bureaux ? 'cliquable' : ''}`} onClick={() => e.bureaux && ouvrir(e)}
            onPointerMove={(ev) => bulle.montrer(ev, <><b>{e.nom}</b>{e.recus ? <>{classer(e.voix).slice(0, 4).map(([k, n]) => <span key={k}><strong>{pc(n, somme(e.voix))}</strong> {k}</span>)}<small>{nb(e.recus)} bureaux reçus sur {nb(e.bureaux)}</small></> : <small>{e.bureaux ? 'Aucun résultat reçu' : 'Liste des bureaux non importée'}</small>}</>)} />;
        })}
        {dessin.formes.map((f) => { const r = rendu(par.get(f.code)!); return r.texte && f.l > r.texte.length * 8 ? <text key={f.code} x={f.x} y={f.y} dy=".35em" className={`etiquette ${mode === 'tete' ? 'sur-serie' : `sur-rampe-${r.c}`}`}>{r.texte}</text> : null; })}
      </svg>}
      {bulle.noeud}
      <ul className="legende-graphe">
        {mode === 'score' ? ['moins de 10 %', '10 à 25', '25 à 40', '40 à 50', '50 % et plus'].map((l, i) => <li key={l}><i style={{ background: `var(--rampe-${i})` }} />{l}</li>)
          : <>{nommees.map((t) => <li key={t}><i style={{ background: couleur(t, 3) }} />{t}</li>)}{tetes.size > nommees.length && <li><i style={{ background: 'var(--serie-autre)' }} />Autre liste (sigle sur la carte ou dans le tableau)</li>}</>}
        <li><i className="vide-legende" />Aucun résultat</li>
      </ul>
    </div>
  );
}
