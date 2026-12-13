'use client';

import { useState } from 'react';
import { Envoi, file } from '../hors-ligne';
import { Fiche, nb, TOTAUX } from './types';

/** Envoi gardé sur le téléphone : en attente de réseau, refusé, ou en conflit avec celui d'un collègue. */
export function EnAttente({ e, f, modifier }: { e: Envoi; f: Fiche | null; modifier: (e: Envoi) => void }) {
  const [occupe, setOccupe] = useState(false);
  const [info, setInfo] = useState('');
  const recu = e.etat === 'conflit' ? f?.versions[0] : undefined;
  const sigle = (id: number) => f?.listes.find((l) => l.id === id)?.sigle ?? `Liste ${id}`;
  const lignes = [
    ...TOTAUX.map(([k, l]) => ({ cle: k as string, label: l, moi: e.corps[k], autre: recu?.[k] })),
    ...e.corps.voix.map((v) => ({ cle: String(v.liste), label: sigle(v.liste), moi: v.voix, autre: recu && f!.voix.find((x) => x.liste === v.liste)?.voix })),
  ];
  const identique = recu && lignes.every((l) => l.moi === l.autre);
  async function envoyer() {
    setOccupe(true); setInfo('');
    if (e.etat !== 'attente') await file().relancer(e.id);
    const r = await file().vider().catch(() => 'attente');
    if (r === 'attente') setInfo("Le réseau ne répond pas encore. L'envoi repartira tout seul.");
    setOccupe(false);
  }
  async function retirer(suite?: () => void) {
    if (!suite && !confirm('Supprimer cet envoi du téléphone ?\n\nLes chiffres et les photos seront perdus.')) return;
    if (await file().retirer(e.id)) suite?.(); else setInfo("Cet envoi vient de partir, il n'est plus modifiable ici.");
  }
  return (
    <section>
      {e.etat === 'attente' && <div className="encart" role="status"><b>{e.chiffresEnvoyes ? 'Chiffres reçus, photos en attente' : 'Enregistré sur ce téléphone'}</b><br />
        L&apos;envoi se fera dès le retour du réseau. Gardez l&apos;appli ouverte, ou rouvrez-la une fois connecté.</div>}
      {e.etat === 'erreur' && <p className="erreur" role="alert">{e.message}</p>}
      {e.etat === 'conflit' && <div className="encart alerte" role="alert"><b>Ce bureau a déjà été envoyé{recu && ` par ${recu.auteur}`}</b><br />
        {!recu ? e.message : identique ? 'Les chiffres sont identiques. Vous pouvez supprimer votre envoi.' : 'Les chiffres diffèrent. Relisez le PV : si les vôtres sont exacts, envoyez une correction.'}</div>}
      <table className="pv">
        {recu && <thead><tr><th scope="col"></th><th scope="col">Déjà reçu</th><th scope="col">Vous</th></tr></thead>}
        <tbody>{lignes.map((l) => <tr key={l.cle} className={/^\d/.test(l.cle) ? 'liste-pv' : ''}><th scope="row">{l.label}</th>{recu && <td>{l.autre === undefined ? '–' : nb(l.autre)}</td>}
          <td className={recu && l.moi !== l.autre ? 'doute' : ''}>{nb(l.moi)}</td></tr>)}</tbody></table>
      <p className="doux">{e.photos.length ? `${e.photos.filter((p) => p.envoyee).length} photo(s) reçue(s) sur ${e.photos.length}.` : 'Sans photo.'}</p>
      {info && <p role="status">{info}</p>}
      <div className="pied">
        {e.etat !== 'conflit' && <button className="principal" disabled={occupe} onClick={envoyer}>{occupe ? 'Envoi…' : 'Envoyer maintenant'}</button>}
        {recu && !identique && <button className="principal" onClick={() => retirer(() => modifier(e))}>Corriger avec mes chiffres</button>}
        {!e.chiffresEnvoyes && e.etat !== 'conflit' && <button className="secondaire" onClick={() => retirer(() => modifier(e))}>Modifier</button>}
        {e.etat !== 'attente' && <button className="secondaire" onClick={() => retirer()}>Supprimer mon envoi</button>}
      </div>
    </section>
  );
}
