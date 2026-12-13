'use client';

import { useState } from 'react';
import type { Scrutin } from '../espace/mes-bureaux';

export type ScrutinPublic = Scrutin & { type: string; communesPilotes: { code: string; nom: string }[]; partis: { sigle: string; nom: string; filtre: string }[] };
export const nomSource = (s: string) => (s === 'citoyens' ? 'Citoyens' : s);

export function Avertissement({ type }: { type?: string }) {
  return <p className="encart alerte"><b>Ces chiffres ne sont pas officiels.</b> {type === 'municipales' ? 'La commission communale de supervision proclame les résultats des municipales.' : 'Le Conseil constitutionnel proclame les résultats.'}</p>;
}

export function Partager({ titre }: { titre: string }) {
  const [copie, setCopie] = useState(false);
  async function partager() {
    const d = { title: titre, text: `${titre} (chiffres non officiels)`, url: location.href };
    try { if (navigator.share) await navigator.share(d); else { await navigator.clipboard.writeText(d.url); setCopie(true); setTimeout(() => setCopie(false), 3000); } }
    catch (e) { if ((e as Error).name !== 'AbortError') prompt('Copiez ce lien :', d.url); }
  }
  return <button onClick={partager}>{copie ? 'Lien copié' : 'Partager'}</button>;
}
