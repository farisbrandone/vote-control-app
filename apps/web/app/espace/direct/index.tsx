'use client';

import { Download } from 'lucide-react';
import { CSSProperties, ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { api, celluleCsv, telechargerCsv } from '../../api';
import { useFlux } from '../../flux';
import { ChoixScrutin, Scrutin } from '../mes-bureaux';
import { Carte } from './carte';
import { Courbe } from './courbe';
import { Compteur, dixieme, entier, Hemicycle, Jauge } from './visuels';
import { classer, couleur, Enfant, enTete, nb, pc, Sieges, somme, Totaux } from './outils';

export type Lieu = { code: string; nom: string; niveau: number };
const METHODES: Record<string, string> = {
  majorite_absolue: 'Majorité absolue : tous les sièges', majorite_simple: 'Siège unique : liste en tête', proportionnelle: 'Prime au premier, puis proportionnelle',
  egalite_en_tete: "Égalité en tête : départage à l'âge des candidats", aucun_vote: 'Aucun résultat',
};

/** `publique` : page ouverte à tous, avec un scrutin et une source imposés ; ni sièges, ni alertes, ni liens vers les PV. */
export function Direct({ racine, sigle, publique, pied }: { racine: Lieu | null; sigle: string; pied?: ReactNode; publique?: { scrutin: Scrutin; source: string; mention: string; chemin: Lieu[]; auChangement: (c: Lieu[]) => void } }) {
  const depart: Lieu = racine ?? { code: '', nom: 'Cameroun', niveau: 0 };
  const [s, setS] = useState<Scrutin | null>(publique?.scrutin ?? null);
  const [fil, setFil] = useState<Lieu[]>([depart, ...(publique?.chemin ?? [])]);
  const changement = useRef(publique?.auChangement);
  changement.current = publique?.auChangement;
  useEffect(() => { changement.current?.(fil.slice(1)); }, [fil]);
  const [filtre, setFiltre] = useState('tous');
  const [mode, setMode] = useState<'score' | 'tete'>('tete');
  const [liste, setListe] = useState('');
  const [t, setT] = useState<(Totaux & { cle: string }) | null>(null);
  const [maj, setMaj] = useState<Date | null>(null);
  const [erreur, setErreur] = useState('');
  const ici = fil[fil.length - 1];
  const cle = !s ? '' : publique ? `/public/totaux/${s.id}/${encodeURIComponent(publique.source)}?territoire=${ici.code}` : `/parti/totaux/${s.id}?territoire=${ici.code}&filtre=${filtre}`;
  const demande = useRef('');
  demande.current = cle;

  const charger = useCallback(async () => {
    const c = demande.current;
    if (!c) return;
    try { const d = await api<Totaux>(c); if (demande.current === c) { setT({ ...d, cle: c }); setMaj(new Date()); setErreur(''); } }
    catch (e) { if (demande.current === c) setErreur((e as Error).message); }
  }, []);
  useEffect(() => { void charger(); }, [cle, charger]);
  useFlux(charger, !!publique);

  const ouvrir = (e: Enfant) => { setFil([...fil, e]); };
  const rang = t ? classer(t.total.voix) : [];
  const total = t ? somme(t.total.voix) : 0;
  const presentes = t ? Object.keys(t.total.voix).sort() : [];
  const choisie = presentes.includes(liste) ? liste : presentes.find((x) => x.toUpperCase() === sigle.toUpperCase()) ?? rang[0]?.[0] ?? '';
  const carte = t?.enfants.length && t.enfants[0].niveau < 4;

  function exporter() {
    const l = [['code', 'nom', 'bureaux', 'recus', 'inscrits', 'votants', 'exprimes', 'nuls', ...presentes], ...t!.enfants.map((e) => [e.code, e.nom, e.bureaux, e.recus, e.inscrits, e.votants, e.exprimes, e.nuls, ...presentes.map((p) => e.voix[p] ?? 0)])];
    telechargerCsv(`${s!.id}-${ici.nom}.csv`, l.map((r) => r.map((v) => (typeof v === 'number' ? v : celluleCsv(v)))));
  }

  const avance = t ? t.total.recus / Math.max(1, t.total.bureaux) * 100 : 0;
  return (
    <section className="direct">
      <div className="titre-page"><div><h1>{ici.nom}</h1><p className="vivant" role="status"><i aria-hidden />{maj ? `En direct, à jour à ${maj.toLocaleTimeString('fr-FR')}` : 'Connexion au direct…'}</p></div>
        {!publique && <ChoixScrutin choisi={s} choisir={setS} />}</div>
      <div className="barre">
        {fil.length > 1 ? <nav className="fil" aria-label="Territoire affiché">{fil.map((x, i) => <span key={x.code}>{i > 0 && '›'}{i < fil.length - 1 ? <button onClick={() => setFil(fil.slice(0, i + 1))}>{x.nom}</button> : <b>{x.nom}</b>}</span>)}</nav> : <span />}
        {!publique && <select aria-label="PV pris en compte" value={filtre} onChange={(e) => setFiltre(e.target.value)}><option value="tous">Tous les PV reçus</option><option value="coherents">Sans les PV incohérents</option><option value="valides">PV validés seulement</option></select>}
      </div>
      {s?.essai && <p className="encart essai"><b>Essai.</b> Ces chiffres sont fictifs.</p>}
      {erreur && <p className="erreur" role="alert">{erreur}</p>}
      {!t && !erreur && <p className="note">Chargement…</p>}
      {t && <div className={t.cle === cle ? '' : 'perime'} aria-busy={t.cle !== cle}>
        <div className="mosaique">
          <div className="tuile-verre c5"><div className="jauge"><Jauge part={avance} />
            <dl><div><dt>Bureaux reçus</dt><dd><Compteur v={t.total.recus} format={entier} /> <small className="doux">sur {nb(t.total.bureaux)}</small></dd></div>
              <div><dt>Participation</dt><dd>{t.total.inscrits ? <><Compteur v={t.total.votants / t.total.inscrits * 100} format={dixieme} /> %</> : '–'}</dd></div>
              <div><dt>Suffrages exprimés</dt><dd><Compteur v={t.total.exprimes} format={entier} /></dd></div>
              {!publique && <div><dt>PV validés</dt><dd>{pc(t.total.valides, t.total.recus)}{t.total.aVerifier > 0 && <small className="doute"> {nb(t.total.aVerifier)} incohérents</small>}</dd></div>}</dl></div></div>
          <div className="tuile-verre c7"><h2>Voix par liste</h2>
            {!t.total.recus ? <p className="note">Aucun résultat reçu ici pour le moment.</p> : <>
              <div className="chef-de-file"><b>{rang[0][0]}</b><strong><Compteur v={rang[0][1] / total * 100} format={dixieme} /> %</strong>{rang[1] && <span>{nb(rang[0][1] - rang[1][1])} voix devant {rang[1][0]}</span>}</div>
              <Barres l={rang.slice(0, 6)} max={rang[0][1]} total={total} choisie={choisie} />
              {rang.length > 6 && <details><summary>{rang.length - 6} {rang.length > 7 ? 'autres listes' : 'autre liste'}, {pc(rang.slice(6).reduce((x, [, n]) => x + n, 0), total)} des voix</summary><Barres l={rang.slice(6)} max={rang[0][1]} total={total} choisie={choisie} /></details>}
              {presentes.length > rang.length && <p className="doux">Sans aucune voix : {presentes.filter((p) => !t.total.voix[p]).join(', ')}.</p>}</>}
          </div>
          {t.total.recus > 0 && <>
            {carte && <div className={`tuile-verre ${t.sieges?.length ? 'c7' : 'c12'}`}>
              <div className="barre"><h2>Carte</h2><div className="choix" role="group" aria-label="Type de carte">
                <button aria-pressed={mode === 'tete'} onClick={() => setMode('tete')}>Liste en tête</button><button aria-pressed={mode === 'score'} onClick={() => setMode('score')}>Score d&apos;une liste</button></div>
                {mode === 'score' && <select aria-label="Liste" value={choisie} onChange={(e) => setListe(e.target.value)}>{presentes.map((p) => <option key={p}>{p}</option>)}</select>}</div>
              <Carte enfants={t.enfants} mode={mode} liste={choisie} ouvrir={ouvrir} /></div>}
            {!publique && t.sieges.length > 0 && <div className={`tuile-verre ${carte ? 'c5' : 'c12'}`}><SiegesVue l={t.sieges} /></div>}
            {t.evolution.length > 1 && <div className={`tuile-verre ${publique ? 'c12' : 'c7'}`}><h2>Évolution au fil des bureaux reçus</h2><Courbe evolution={t.evolution} listes={rang.slice(0, 4).map(([k]) => k)} /></div>}
            {!publique && <div className={`tuile-verre ${t.evolution.length > 1 ? 'c5' : 'c12'}`}><h2>Derniers PV arrivés</h2><Arrivees scrutin={s!.id} signal={maj} /></div>}
            <div className="tuile-verre c12"><div className="barre"><h2>Détail par {['région', 'département', 'commune', 'bureau'][t.enfants[0]?.niveau - 1]}</h2><div className="actions"><button onClick={exporter}><Download className="ic" aria-hidden />CSV</button></div></div>
              <div className="defile"><table className="detail"><thead><tr><th scope="col">{['Région', 'Département', 'Commune', 'Bureau'][t.enfants[0]?.niveau - 1]}</th><th scope="col">Reçus</th><th scope="col">En tête</th><th scope="col">{choisie}</th><th scope="col">Participation</th></tr></thead>
                <tbody>{[...t.enfants].sort((a, z) => z.recus - a.recus).slice(0, 400).map((e) => { const x = somme(e.voix), q = enTete(e.voix); return <tr key={e.code} className={e.recus ? '' : 'vide'}>
                  <th scope="row">{e.niveau === 4 ? (publique ? <a href={`/resultats/bureau?scrutin=${s!.id}&code=${e.code}`}>{e.nom}</a> : e.recus ? <a href={`/saisie?scrutin=${s!.id}&bureau=${e.code}`}>{e.nom}</a> : e.nom) : e.bureaux ? <button className="lien" onClick={() => ouvrir(e)}>{e.nom}</button> : e.nom}{e.aVerifier > 0 && <small className="doute">{e.niveau === 4 ? 'PV incohérent' : `${nb(e.aVerifier)} PV incohérents`}</small>}</th>
                  <td>{e.niveau === 4 ? (e.recus ? 'Oui' : 'Non') : `${nb(e.recus)} / ${nb(e.bureaux)}`}</td><td>{!x ? '–' : q ? `${q} ${pc(e.voix[q], x)}` : 'Égalité'}</td><td>{x ? pc(e.voix[choisie] ?? 0, x) : '–'}</td><td>{pc(e.votants, e.inscrits)}</td></tr>; })}</tbody></table></div></div>
          </>}
        </div>
        <p className="doux">{publique ? publique.mention : "Résultats non officiels, saisis par votre parti d'après les PV. Les PV rejetés ne comptent pas."}{t.total.recus < t.total.bureaux && t.total.recus > 0 && " L'ordre d'arrivée des bureaux influence ces chiffres : ce n'est pas une projection."}{ici.niveau < 3 && t.sieges?.length !== 1 && " Une liste absente d'une circonscription n'y a pas de voix : les scores cumulés ne se comparent pas directement."}</p>
      </div>}
      {pied}
    </section>
  );
}

/** Les derniers PV, rafraîchis avec les totaux. */
function Arrivees({ scrutin, signal }: { scrutin: string; signal: Date | null }) {
  type Pv = { code: string; nom: string; commune: string; recuLe: string; alertes: string[] };
  const [l, setL] = useState<Pv[] | null>(null);
  useEffect(() => { let actif = true; api<{ lignes: Pv[] }>(`/parti/resultats/${scrutin}`).then((r) => actif && setL(r.lignes.slice(0, 6))).catch(() => {}); return () => { actif = false; }; }, [scrutin, signal]);
  if (!l) return <p className="note">Chargement…</p>;
  if (!l.length) return <p className="note">Aucun PV pour l&apos;instant.</p>;
  return <ul className="arrivees">{l.map((x) => <li key={x.code}><a href={`/saisie?scrutin=${scrutin}&bureau=${x.code}`}>{x.nom}</a><time dateTime={x.recuLe}>{new Date(x.recuLe).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</time><small>{x.commune}{x.alertes.length > 0 && <span className="doute"> · à vérifier</span>}</small></li>)}</ul>;
}

function Barres({ l, max, total, choisie }: { l: [string, number][]; max: number; total: number; choisie: string }) {
  return <ul className="barres">{l.map(([k, n]) => <li key={k} className={k === choisie ? 'choisie' : ''}><span>{k}</span><span className="piste"><i style={{ width: `${n / max * 100}%`, '--teinte': couleur(k) } as CSSProperties} /></span><span><b>{pc(n, total)}</b> {nb(n)}</span></li>)}</ul>;
}

function SiegesVue({ l }: { l: Sieges[] }) {
  const avec = l.filter((c) => c.recus);
  const cumul: Record<string, number> = {};
  for (const c of avec) for (const [k, n] of Object.entries(c.sieges)) cumul[k] = (cumul[k] ?? 0) + n;
  const total = avec.reduce((s, c) => s + c.total, 0), poses = somme(cumul), rang = classer(cumul), autres = rang.slice(8).reduce((x, [, n]) => x + n, 0);
  const partiel = avec.some((c) => c.recus < c.bureaux);
  return (
    <>
      <h2>Simulation des sièges</h2>
      <Hemicycle sieges={cumul} total={total} />
      <p className="sieges">{rang.slice(0, 8).map(([k, n]) => <span key={k}><i style={{ background: couleur(k) }} /><b>{nb(n)}</b> {k}</span>)}{autres > 0 && <span className="doux"><b>{nb(autres)}</b> pour {rang.length - 8} autres listes</span>}{total > poses && <span className="doux"><b>{nb(total - poses)}</b> non attribués</span>}</p>
      <p className="doux">{partiel ? 'Si le dépouillement s’arrêtait aux bureaux reçus. ' : ''}Seule l&apos;autorité compétente proclame les résultats.{avec.length < l.length && ` ${nb(l.length - avec.length)} ${l.length - avec.length > 1 ? 'circonscriptions' : 'circonscription'} sans résultat, non comptées.`}</p>
      <details><summary>{l.length > 1 ? `Détail des ${avec.length} circonscriptions` : 'Règle appliquée'}</summary><ul className="lignes">{(l.length > 1 ? avec : l).map((c) => <li key={c.id}>
        <span><b>{c.nom}</b>, {c.total} {c.total > 1 ? 'sièges' : 'siège'}<small>{METHODES[c.methode]}. {nb(c.recus)} bureaux reçus sur {nb(c.bureaux)}.</small></span>
        <span className="droite">{classer(c.sieges).map(([k, n]) => `${k} ${n}`).join(', ') || '–'}{c.recus > 0 && c.nonAttribues > 0 && <small>{c.nonAttribues} non attribués</small>}</span></li>)}</ul></details>
    </>
  );
}
