'use client';

import { ChangeEvent, useCallback, useEffect, useRef, useState } from 'react';
import { api, celluleCsv, ErreurApi, ErreurLigne, Role, ROLES, telechargerCsv } from '../api';
import { Champ, Formulaire } from '../composants';

type Personne = { id: number; nom: string; telephone: string; role: Role; perimetre: string | null; dans: string | null; soi?: boolean; expiree?: boolean };
type Lieu = { code: string; nom: string; dans: string | null; niveau?: number };
type Lien = { nom: string; telephone: string; url: string; texte: string };
const NIVEAUX = ['', 'Région', 'Département', 'Commune'];
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function ChoixPerimetre({ role, valeur, choisir }: { role: Role; valeur: Lieu | null; choisir: (l: Lieu | null) => void }) {
  const [q, setQ] = useState('');
  const [r, setR] = useState<{ territoires: Lieu[]; bureaux: Lieu[] } | null>(null);
  useEffect(() => {
    if (q.trim().length < 2) { setR(null); return; }
    const a = new AbortController();
    const t = setTimeout(() => api<{ territoires: Lieu[]; bureaux: Lieu[] }>(`/parti/perimetres?q=${encodeURIComponent(q)}`, 'GET', undefined, a.signal).then(setR).catch(() => {}), 250);
    return () => { clearTimeout(t); a.abort(); };
  }, [q]);
  if (valeur) return <div className="champ"><label>Périmètre</label><div className="choisi"><span>{valeur.nom}<small>{valeur.dans}</small></span><button type="button" onClick={() => choisir(null)}>Changer</button></div></div>;
  const options = r && [...(role === 'controleur' ? r.bureaux : []), ...r.territoires];
  return (
    <div className="champ">
      <label htmlFor="perimetre">{role === 'controleur' ? 'Bureau de vote ou circonscription' : 'Circonscription'}</label>
      <input id="perimetre" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" placeholder={role === 'controleur' ? "École, commune, code du bureau" : 'Commune, département, région'} />
      {options && <ul className="options">
        {options.map((o) => <li key={o.code}><button type="button" onClick={() => { choisir(o); setQ(''); }}>{o.nom}<small>{o.niveau ? `${NIVEAUX[o.niveau]}${o.dans ? `, ${o.dans}` : ''}` : `Bureau, ${o.dans}`}</small></button></li>)}
        {!options.length && <li className="note">Aucun résultat dans votre périmètre.</li>}
      </ul>}
    </div>
  );
}

function Partage({ liens, fermer }: { liens: Lien[]; fermer: () => void }) {
  const [copie, setCopie] = useState('');
  const telecharger = () => telechargerCsv('invitations.csv', [['nom', 'telephone', 'lien'], ...liens.map((l) => [l.nom, l.telephone, l.url])].map((r) => r.map(celluleCsv)));
  return (
    <div className="carte partage" role="status">
      <div className="haut"><b>{liens.length > 1 ? `${liens.length} liens créés` : `Lien créé pour ${liens[0].nom}`}</b><button onClick={fermer}>Fermer</button></div>
      <p className="doux">Envoyez {liens.length > 1 ? 'chaque lien à la bonne personne' : 'ce lien à cette personne uniquement'}. Il ne sera plus affiché après fermeture.</p>
      {liens.length > 10 ? <button className="principal" onClick={telecharger}>Télécharger les liens (CSV)</button> : <ul>
        {liens.map((l) => <li key={l.url}>{liens.length > 1 && <span>{l.nom}</span>}<div className="actions">
          <a className="bouton" target="_blank" rel="noreferrer" href={`https://wa.me/${l.telephone.slice(1)}?text=${encodeURIComponent(l.texte)}`}>WhatsApp</a>
          <a className="bouton" href={`sms:${l.telephone}?body=${encodeURIComponent(l.texte)}`}>SMS</a>
          <button onClick={() => navigator.clipboard.writeText(l.url).then(() => setCopie(l.url), () => prompt('Copiez ce lien :', l.url))}>{copie === l.url ? 'Copié' : 'Copier le lien'}</button>
        </div></li>)}
      </ul>}
    </div>
  );
}

export function Equipe({ admin, sigle }: { admin: boolean; sigle: string }) {
  const [e, setE] = useState<{ membres: Personne[]; invitations: Personne[] } | null>(null);
  const [erreur, setErreur] = useState('');
  const [lignes, setLignes] = useState<ErreurLigne[]>([]);
  const [filtre, setFiltre] = useState('');
  const [ouvert, setOuvert] = useState(false);
  const [role, setRole] = useState<Role>('controleur');
  const [lieu, setLieu] = useState<Lieu | null>(null);
  const [liens, setLiens] = useState<Lien[]>([]);
  const fichier = useRef<HTMLInputElement>(null);

  const charger = useCallback(() => api<NonNullable<typeof e>>('/parti/equipe').then(setE).catch((x) => setErreur(x.message)), []);
  useEffect(() => { void charger(); }, [charger]);

  async function inviter(invitations: unknown[]) {
    const r = await api<{ nom: string; telephone: string; jeton: string }[]>('/parti/invitations', 'POST', { invitations });
    setLiens(r.map((x) => {
      const url = `${location.origin}/invitation#${x.jeton}`;
      return { ...x, url, texte: `Bonjour ${x.nom}, ${sigle} vous invite à rejoindre son équipe de contrôle. Lien personnel, valable 14 jours : ${url}` };
    }));
    setOuvert(false); setLieu(null); await charger();
  }

  /** CSV « nom ; téléphone ; rôle ; code », séparé par ; ou , ou tabulation. */
  async function importer(ev: ChangeEvent<HTMLInputElement>) {
    const f = ev.target.files?.[0];
    ev.target.value = '';
    if (!f) return;
    setErreur(''); setLignes([]);
    try {
      const l = (await f.text()).replace(/^﻿/, '').split(/\r?\n/).filter((x) => x.trim());
      const sep = [';', '\t', ','].find((s) => l[0]?.includes(s)) ?? ';';
      const t = l.map((x) => x.split(sep).map((c) => c.trim().replace(/^"(.*)"$/, '$1')));
      if (t[0] && /^nom$/i.test(t[0][0])) t.shift();
      const codes: Record<string, Role> = { administrateur: 'admin', admin: 'admin', superviseur: 'superviseur', controleur: 'controleur' };
      await inviter(t.map(([nom, telephone, r, perimetre]) => ({ nom, telephone, role: codes[norm(r ?? '')] ?? r, perimetre })));
    } catch (x) { setErreur((x as Error).message); setLignes((x as ErreurApi).lignes ?? []); }
  }

  async function agir(question: string, f: () => Promise<unknown>) {
    if (!confirm(question)) return;
    setErreur(''); setLignes([]);
    try { await f(); await charger(); } catch (x) { setErreur((x as Error).message); }
  }
  const lienMotDePasse = (p: Personne) => agir(`Créer un lien de nouveau mot de passe pour ${p.nom} ?`, async () => {
    const { jeton } = await api<{ jeton: string }>(`/parti/membres/${p.id}/mot-de-passe`, 'POST');
    const url = `${location.origin}/mot-de-passe#${jeton}`;
    setLiens([{ nom: p.nom, telephone: p.telephone, url, texte: `Bonjour ${p.nom}, voici votre lien pour choisir un nouveau mot de passe, valable 24 heures : ${url}` }]);
  });

  const f = norm(filtre);
  const garder = (p: Personne) => !f || norm(`${p.nom} ${p.telephone} ${p.perimetre ?? ''} ${p.dans ?? ''}`).includes(f);
  const membres = e?.membres.filter(garder) ?? [], invitations = e?.invitations.filter(garder) ?? [];
  const fiche = (p: Personne) => <span>{p.nom}{p.soi && ' (vous)'}<small>{ROLES[p.role]} · {p.perimetre ? `${p.perimetre}${p.dans ? `, ${p.dans}` : ''}` : 'Tout le pays'}<br />{p.telephone}</small></span>;

  return (
    <section>
      <div className="actions">
        <button className="principal" onClick={() => setOuvert(!ouvert)} aria-expanded={ouvert}>Inviter une personne</button>
        <button onClick={() => fichier.current?.click()}>Importer une liste (CSV)</button>
        <input ref={fichier} type="file" accept=".csv,text/csv" hidden onChange={importer} />
      </div>
      <details className="doux"><summary>Format du fichier CSV</summary>
        <p>Une personne par ligne : nom ; téléphone ; rôle ; code du bureau ou de la circonscription. 500 lignes au maximum. Depuis Excel, choisissez « Enregistrer sous », puis CSV UTF-8. Le code du bureau est affiché sur la carte.</p>
        <code>Awa Ndongo;677123456;controleur;002.007.006-0119</code></details>
      {erreur && <div className="erreur" role="alert">{erreur}{lignes.length > 0 && <ul>{lignes.slice(0, 20).map((l) => <li key={l.ligne}>Personne {l.ligne} : {l.message}</li>)}</ul>}</div>}
      {liens.length > 0 && <Partage liens={liens} fermer={() => setLiens([])} />}
      {ouvert && <div className="carte">
        <Formulaire bouton="Créer l'invitation" action={(d) => inviter([{ ...d, role, perimetre: lieu?.code }])}>
          <Champ label="Nom" name="nom" autoComplete="off" />
          <Champ label="Téléphone" name="telephone" type="tel" autoComplete="off" placeholder="677 12 34 56" />
          {admin && <div className="champ"><label htmlFor="role">Rôle</label>
            <select id="role" value={role} onChange={(x) => { setRole(x.target.value as Role); setLieu(null); }}>
              <option value="controleur">Contrôleur : saisit les résultats</option>
              <option value="superviseur">Superviseur : gère les contrôleurs d&apos;un territoire</option>
              <option value="admin">Administrateur : gère tout le parti</option>
            </select></div>}
          {role !== 'admin' && <ChoixPerimetre role={role} valeur={lieu} choisir={setLieu} />}
        </Formulaire>
      </div>}
      {(e?.membres.length ?? 0) + (e?.invitations.length ?? 0) > 5 && <input className="recherche" type="search" value={filtre} onChange={(x) => setFiltre(x.target.value)} placeholder="Nom, téléphone, bureau" aria-label="Filtrer l'équipe" />}
      {invitations.length > 0 && <><h2>Invitations en attente ({invitations.length})</h2><ul className="lignes">
        {invitations.map((p) => <li key={p.id}>{fiche(p)}<div className="actions">{p.expiree && <small className="doute">Expirée</small>}
          <button onClick={() => agir(`Annuler l'invitation de ${p.nom} ?`, () => api(`/parti/invitations/${p.id}`, 'DELETE'))}>Annuler</button></div></li>)}
      </ul></>}
      <h2>Membres ({membres.length})</h2>
      <ul className="lignes">
        {membres.map((p) => <li key={p.id}>{fiche(p)}{!p.soi && (admin || p.role === 'controleur') && <div className="actions">
          <button onClick={() => lienMotDePasse(p)}>Mot de passe</button>
          <button className="danger" onClick={() => agir(`Retirer ${p.nom} de l'équipe ?\n\nSon accès sera coupé immédiatement.`, () => api(`/parti/membres/${p.id}`, 'DELETE'))}>Retirer</button></div>}</li>)}
      </ul>
    </section>
  );
}
