'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { accueil, api, Moi } from '../api';
import { Champ, Formulaire, PageSimple } from '../composants';

export default function Connexion() {
  const routeur = useRouter();
  return (
    <PageSimple titre="Connexion">
      <Formulaire bouton="Se connecter" action={async (d) => {
        await api('/connexion', 'POST', d);
        routeur.replace(accueil(await api<Moi>('/moi')));
      }}>
        <Champ label="Téléphone" name="telephone" type="tel" autoComplete="username" placeholder="677 12 34 56" />
        <Champ label="Mot de passe" name="motDePasse" type="password" autoComplete="current-password" />
      </Formulaire>
      <p className="intro">Mot de passe oublié ? Demandez un nouveau lien à un responsable de votre parti.</p>
      <p className="intro">Vous représentez un parti ? <Link href="/inscription">Demander un compte parti</Link></p>
    </PageSimple>
  );
}
