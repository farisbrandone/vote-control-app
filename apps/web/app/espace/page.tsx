'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ROLES } from '../api';
import { Entete, useMoi } from '../composants';
import { Couverture } from './couverture';
import { Direct } from './direct';
import { Equipe } from './equipe';
import { Journal } from './journal';
import { MesBureaux } from './mes-bureaux';
import { Publication } from './publication';
import { Recours } from './recours';
import { Resultats } from './resultats';

const ONGLETS = { direct: 'En direct', resultats: 'PV reçus', bureaux: 'Saisie', equipe: 'Équipe', couverture: 'Couverture', recours: 'Recours', journal: 'Journal' };
type Onglet = keyof typeof ONGLETS;

export default function Espace() {
  const { moi, erreur } = useMoi();
  const [choisi, setOnglet] = useState<Onglet | null>(null);
  if (!moi) return <main className="page"><p className="note">{erreur || 'Chargement…'}</p></main>;
  const m = moi.membre;
  if (!m) return <main className="page"><Entete titre="Aucun parti" detail={moi.nom} /><p className="note">Votre compte n&apos;est rattaché à aucune équipe. Pour un parti, demandez-lui une invitation. Pour témoigner comme citoyen, ouvrez la <Link href="/temoin">saisie citoyenne</Link>.</p></main>;

  const onglets: Onglet[] = m.role === 'admin' ? ['direct', 'resultats', 'bureaux', 'equipe', 'couverture', 'recours', 'journal'] : m.role === 'superviseur' ? ['direct', 'resultats', 'bureaux', 'equipe', 'couverture', 'recours'] : ['bureaux'];
  const onglet = choisi ?? onglets[0];
  const ATTENTE: Record<string, string> = {
    en_attente: 'Votre demande est en cours de vérification. Vous pourrez inviter votre équipe dès son activation.',
    refuse: 'Votre demande a été refusée.', suspendu: 'Le compte de votre parti est suspendu.',
  };
  return (
    <main className="page">
      <Entete titre={m.sigle} detail={`${moi.nom} · ${ROLES[m.role]}${m.perimetre ? ` · ${m.perimetre}` : ''}`} />
      {m.statut !== 'actif' ? <p className="encart">{ATTENTE[m.statut]}{m.motif && <><br />Motif : {m.motif}</>}</p> : <>
        {onglets.length > 1 && <nav className="onglets" aria-label="Espace parti">
          {onglets.map((o) => <button key={o} aria-current={o === onglet ? 'page' : undefined} onClick={() => setOnglet(o)}>{ONGLETS[o]}</button>)}
        </nav>}
        {onglet === 'direct' && <>{m.role === 'admin' && <Publication />}<Direct sigle={m.sigle} racine={m.territoire ? { code: m.territoire, nom: m.perimetre!, niveau: m.territoire.split('.').length - 1 } : null} /></>}
        {onglet === 'resultats' && <Resultats />}
        {onglet === 'equipe' && <Equipe admin={m.role === 'admin'} sigle={m.sigle} />}
        {onglet === 'couverture' && <Couverture racine={m.territoire ? { code: m.territoire, nom: m.perimetre! } : null} />}
        {onglet === 'bureaux' && <MesBureaux utilisateur={moi.utilisateurId} />}
        {onglet === 'recours' && <Recours />}
        {onglet === 'journal' && <Journal />}
      </>}
    </main>
  );
}
