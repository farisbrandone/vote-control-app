'use client';

import { useRouter } from 'next/navigation';
import { api } from '../api';
import { Champ, Formulaire, PageSimple, useJeton } from '../composants';

export default function NouveauMotDePasse() {
  const routeur = useRouter();
  const jeton = useJeton();
  return (
    <PageSimple titre="Nouveau mot de passe" intro="Vos autres appareils seront déconnectés.">
      <Formulaire bouton="Enregistrer" action={async (d) => { await api('/mot-de-passe', 'POST', { ...d, jeton }); routeur.replace('/connexion'); }}>
        <Champ label="Nouveau mot de passe" name="motDePasse" type="password" minLength={8} autoComplete="new-password" aide="8 caractères au minimum." />
      </Formulaire>
    </PageSimple>
  );
}
