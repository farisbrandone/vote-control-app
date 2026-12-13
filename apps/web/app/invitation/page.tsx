'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api, Role, ROLES } from '../api';
import { Champ, Formulaire, PageSimple, useJeton } from '../composants';

type Apercu = { sigle: string; parti: string; nom: string; telephone: string; role: Role; perimetre: string | null; compteExistant: boolean };

export default function Invitation() {
  const routeur = useRouter();
  const jeton = useJeton();
  const [i, setI] = useState<Apercu | null>(null);
  const [erreur, setErreur] = useState('');
  useEffect(() => {
    if (jeton !== null) api<Apercu>('/invitations/lire', 'POST', { jeton }).then(setI).catch((e) => setErreur(e.message));
  }, [jeton]);

  if (erreur) return <PageSimple titre="Invitation indisponible" intro={`${erreur} Demandez un nouveau lien à votre responsable.`} />;
  if (!i) return <PageSimple titre="Invitation" intro="Chargement…" />;
  return (
    <PageSimple titre={`Rejoindre l'équipe ${i.sigle}`} intro={i.parti}>
      <dl className="resume">
        <div><dt>Rôle</dt><dd>{ROLES[i.role]}</dd></div>
        <div><dt>Périmètre</dt><dd>{i.perimetre ?? 'Tout le pays'}</dd></div>
        <div><dt>Téléphone</dt><dd>{i.telephone}</dd></div>
      </dl>
      <Formulaire bouton="Rejoindre l'équipe" action={async (d) => {
        await api('/invitations/accepter', 'POST', { nom: i.nom, ...d, jeton });
        routeur.replace('/espace');
      }}>
        {i.compteExistant
          ? <Champ label="Votre mot de passe actuel" name="motDePasse" type="password" minLength={8} autoComplete="current-password" aide="Ce numéro a déjà un compte." />
          : <>
            <Champ label="Votre nom" name="nom" defaultValue={i.nom} autoComplete="name" />
            <Champ label="Choisissez un mot de passe" name="motDePasse" type="password" minLength={8} autoComplete="new-password" aide="8 caractères au minimum." />
          </>}
      </Formulaire>
    </PageSimple>
  );
}
