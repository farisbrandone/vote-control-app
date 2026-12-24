'use client';

import { useEffect, useState } from 'react';
import { api } from '../api';

type Ligne = { id: string; action: string; detail: { nombre?: number; vers?: string; bureau?: string; circonscription?: string }; le: string; auteur: string };
const ACTIONS: Record<string, string> = {
  demande_parti: 'a demandé le compte du parti', decision_plateforme: 'a changé le statut du parti', invitations_creees: 'a créé des invitations',
  invitation_acceptee: "a rejoint l'équipe", invitation_annulee: 'a annulé une invitation', membre_retire: "a retiré une personne de l'équipe",
  resultat_envoye: 'a envoyé le résultat du bureau', resultat_corrige: 'a corrigé le résultat du bureau',
  incident_signale: 'a signalé un incident au bureau', dossier_prepare: 'a préparé le dossier de recours de',
  publication_ouverte: 'a publié les résultats du parti', publication_fermee: 'a retiré les résultats du parti de la page publique',
  position_relevee: 'a relevé la position du bureau', bureau_ajoute: 'a ajouté le bureau provisoire',
  resultat_valide: 'a validé le PV du bureau', resultat_rejete: 'a rejeté le PV du bureau',
  lien_mot_de_passe: 'a créé un lien de mot de passe',
};

export function Journal() {
  const [l, setL] = useState<Ligne[]>([]);
  const [erreur, setErreur] = useState('');
  useEffect(() => { api<Ligne[]>('/parti/journal').then(setL).catch((e) => setErreur(e.message)); }, []);
  return (
    <section>
      {erreur && <p className="erreur" role="alert">{erreur}</p>}
      <ul className="lignes">
        {l.map((j) => <li key={j.id}><span><b>{j.auteur}</b> {ACTIONS[j.action] ?? j.action}{j.detail.circonscription ? ` ${j.detail.circonscription}` : ''}{j.detail.bureau ? ` ${j.detail.bureau}` : ''}{j.detail.nombre ? ` (${j.detail.nombre})` : ''}{j.detail.vers ? ` : ${j.detail.vers}` : ''}</span>
          <time dateTime={j.le}>{new Date(j.le).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}</time></li>)}
      </ul>
    </section>
  );
}
