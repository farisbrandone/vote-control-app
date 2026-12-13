'use client';

import { useState } from 'react';

/** Photos du PV : zoom, rotation, défilement au doigt ou à la souris. */
export function Visionneuse({ photos }: { photos: { id: string; version: number }[] }) {
  const [i, setI] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [angle, setAngle] = useState(0);
  const [erreur, setErreur] = useState(false);
  const p = photos[Math.min(i, photos.length - 1)];
  const aller = (n: number) => { setI(n); setErreur(false); };
  if (!p) return <p className="encart alerte">Aucune photo du PV.</p>;
  return (
    <div className="visionneuse">
      <div className="actions">
        {photos.length > 1 && photos.map((x, n) => <button key={x.id} aria-pressed={n === i} onClick={() => aller(n)}>Page {n + 1}</button>)}
        <button onClick={() => setZoom(Math.max(1, zoom - 0.5))} disabled={zoom === 1} aria-label="Réduire">−</button>
        <button onClick={() => setZoom(Math.min(4, zoom + 0.5))} disabled={zoom === 4} aria-label="Agrandir">+</button>
        <button onClick={() => setAngle((angle + 90) % 360)}>Pivoter</button>
      </div>
      <div className="cadre-photo" tabIndex={0} aria-label="Photo du PV, défilable">
        {erreur ? <p className="erreur">Photo introuvable. <button className="lien" onClick={() => setErreur(false)}>Réessayer</button></p>
          // eslint-disable-next-line @next/next/no-img-element
          : <img src={`/api/parti/photos/${p.id}`} alt={`Page ${i + 1} du PV`} style={{ width: `${zoom * 100}%`, rotate: `${angle}deg` }} className={angle % 180 ? 'couchee' : ''} onError={() => setErreur(true)} />}
      </div>
    </div>
  );
}
