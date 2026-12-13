'use client';

import { useRouter } from 'next/navigation';
import { accueil, api } from '../api';
import { Champ, Formulaire, PageSimple, useMoi } from '../composants';

export default function Compte() {
  const routeur = useRouter();
  const { moi, erreur } = useMoi();
  if (!moi) return <PageSimple titre="Mot de passe" intro={erreur || 'Chargement…'} />;
  return (
    <PageSimple titre="Changer de mot de passe" intro="Vos autres appareils seront déconnectés.">
      <Formulaire bouton="Enregistrer" action={async (d) => { await api('/moi/mot-de-passe', 'PATCH', d); routeur.push(accueil(moi)); }}>
        <Champ label="Mot de passe actuel" name="ancien" type="password" autoComplete="current-password" />
        <Champ label="Nouveau mot de passe" name="motDePasse" type="password" minLength={8} autoComplete="new-password" aide="8 caractères au minimum." />
      </Formulaire>
    </PageSimple>
  );
}
