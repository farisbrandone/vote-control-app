'use client';

import { Activity, ClipboardCheck, FileCheck2, Scale, ScrollText, ShieldCheck, Users } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { ROLES } from '../api';
import { useMoi } from '../composants';
import { Coque, Onglet, TitrePage } from '../coque';
import { Couverture } from './couverture';
import { Direct } from './direct';
import { Equipe } from './equipe';
import { Journal } from './journal';
import { MesBureaux } from './mes-bureaux';
import { Publication } from './publication';
import { Recours } from './recours';
import { Resultats } from './resultats';

const TOUS: (Onglet & { sous: string })[] = [
  { cle: 'direct', nom: 'En direct', court: 'Direct', icone: Activity, sous: 'La soirée électorale, minute par minute.' },
  { cle: 'resultats', nom: 'PV reçus', court: 'PV', icone: FileCheck2, sous: 'Chaque procès-verbal, à vérifier avec sa photo.' },
  { cle: 'bureaux', nom: 'Saisie', icone: ClipboardCheck, sous: 'Photographiez le PV, recopiez les chiffres, envoyez.' },
  { cle: 'recours', nom: 'Recours', icone: Scale, sous: 'Incidents signalés et dossiers prêts à transmettre.' },
  { cle: 'couverture', nom: 'Couverture', icone: ShieldCheck, sous: 'Les bureaux qui ont un contrôleur, et ceux qui n’en ont pas.' },
  { cle: 'equipe', nom: 'Équipe', icone: Users, sous: 'Invitez et gérez vos contrôleurs.' },
  { cle: 'journal', nom: 'Journal', icone: ScrollText, sous: 'Qui a fait quoi, et quand.' },
];
const ATTENTE: Record<string, string> = {
  en_attente: 'Votre demande est en cours de vérification. Vous pourrez inviter votre équipe dès son activation.',
  refuse: 'Votre demande a été refusée.', suspendu: 'Le compte de votre parti est suspendu.',
};

export default function Espace() {
  const { moi, erreur } = useMoi();
  const [choisi, setOnglet] = useState('');
  if (!moi) return <main className="page"><p className="note">{erreur || 'Chargement…'}</p></main>;
  const m = moi.membre;
  if (!m) return <Coque sigle="VC" nom={moi.nom} detail="Sans parti" onglets={[]} actif="" choisir={() => {}}><main><TitrePage titre="Aucun parti" /><p className="encart">Votre compte n&apos;est rattaché à aucune équipe. Pour un parti, demandez-lui une invitation. Pour témoigner comme citoyen, ouvrez la <Link href="/temoin">saisie citoyenne</Link>.</p></main></Coque>;
  const cles = m.role === 'admin' ? TOUS.map((t) => t.cle) : m.role === 'superviseur' ? ['direct', 'resultats', 'bureaux', 'recours', 'couverture', 'equipe'] : ['bureaux'];
  const onglets = m.statut === 'actif' ? TOUS.filter((t) => cles.includes(t.cle)) : [], o = onglets.find((t) => t.cle === choisi) ?? onglets[0];
  return (
    <Coque sigle={m.sigle} nom={moi.nom} detail={`${ROLES[m.role]}${m.perimetre ? `, ${m.perimetre}` : ''}`} onglets={onglets} actif={o?.cle ?? ''} choisir={setOnglet}>
      <main>
        {!o ? <><TitrePage titre={m.parti} /><p className="encart alerte">{ATTENTE[m.statut]}{m.motif && <><br />Motif : {m.motif}</>}</p></> : <>
          {o.cle !== 'direct' && <TitrePage titre={o.nom} sous={o.sous} />}
          {o.cle === 'direct' && <Direct sigle={m.sigle} racine={m.territoire ? { code: m.territoire, nom: m.perimetre!, niveau: m.territoire.split('.').length - 1 } : null} pied={m.role === 'admin' && <Publication />} />}
          {o.cle === 'resultats' && <Resultats />}
          {o.cle === 'equipe' && <Equipe admin={m.role === 'admin'} sigle={m.sigle} />}
          {o.cle === 'couverture' && <Couverture racine={m.territoire ? { code: m.territoire, nom: m.perimetre! } : null} />}
          {o.cle === 'bureaux' && <MesBureaux utilisateur={moi.utilisateurId} gerer={m.role !== 'controleur'} />}
          {o.cle === 'recours' && <Recours />}
          {o.cle === 'journal' && <Journal />}
        </>}
      </main>
    </Coque>
  );
}
