'use client';

import { useRouter } from 'next/navigation';
import { api } from '../api';
import { Champ, Formulaire, PageSimple } from '../composants';

export default function Inscription() {
  const routeur = useRouter();
  return (
    <PageSimple titre="Demander un compte parti" intro="Nous vérifions chaque parti avant d'activer son compte. Vous pourrez ensuite inviter vos contrôleurs.">
      <Formulaire bouton="Envoyer la demande" action={async (d) => { await api('/partis', 'POST', d); routeur.replace('/espace'); }}>
        <Champ label="Sigle du parti" name="sigle" maxLength={20} autoComplete="off" />
        <Champ label="Nom complet du parti" name="parti" maxLength={200} autoComplete="organization" />
        <Champ label="Numéro de légalisation" name="recepisse" maxLength={120} autoComplete="off" aide="Référence de la décision ou du récépissé qui autorise le parti." />
        <Champ label="Votre nom" name="nom" autoComplete="name" />
        <Champ label="Votre téléphone" name="telephone" type="tel" autoComplete="tel" placeholder="677 12 34 56" aide="Il servira d'identifiant. Nous vous appellerons à ce numéro." />
        <Champ label="Mot de passe" name="motDePasse" type="password" minLength={8} autoComplete="new-password" aide="8 caractères au minimum." />
      </Formulaire>
    </PageSimple>
  );
}
