'use client';

import { Alerte, controler, LIBELLES } from '@vote/commun';
import Link from 'next/link';
import { ChangeEvent, useEffect, useRef, useState } from 'react';
import { ErreurApi } from '../api';
import { useMoi } from '../composants';
import { apiGardee, Corps, Envoi, file, PhotoFile, useFile } from '../hors-ligne';
import { EnAttente } from './en-attente';
import { reduire } from './photo';
import { Fiche, ficheDepuisPaquet, nb, ouvert, Paquet, TOTAUX } from './types';

type Photo = PhotoFile & { url: string };
type Brouillon = { v: Record<string, string>; photos: PhotoFile[] };
type Etape = 'photo' | 'chiffres' | 'verifier';
const ETAPES: Record<string, string> = { photo: 'Photo du PV', chiffres: 'Chiffres', verifier: 'Vérification' };

const cleBrouillon = (scrutin: string, bureau: string) => `${scrutin}:${bureau}`;
// Photos et chiffres séparés : réécrire les photos à chaque touche serait trop lent et ferait perdre les derniers chiffres.
const clePhotos = (scrutin: string, bureau: string) => `${scrutin}:${bureau}:photos`;
async function lireBrouillon(scrutin: string, bureau: string): Promise<Brouillon | null> {
  const [v, photos] = await Promise.all([file().lire<Brouillon['v']>('brouillon', cleBrouillon(scrutin, bureau)), file().lire<PhotoFile[]>('brouillon', clePhotos(scrutin, bureau))]);
  return v || photos ? { v: v ?? {}, photos: photos ?? [] } : null;
}

async function lireFiche(scrutin: string, bureau: string): Promise<Fiche> {
  try {
    const f = await apiGardee<Fiche>(`fiche:${scrutin}:${bureau}`, `/parti/scrutins/${encodeURIComponent(scrutin)}/bureaux/${encodeURIComponent(bureau)}`);
    return { ...f, scrutin: { ...f.scrutin, ouvert: ouvert(f.scrutin) } };
  } catch (e) {
    if (!(e instanceof ErreurApi) || (e.statut !== 0 && e.statut < 500)) throw e;
    return ficheDepuisPaquet(await file().lire<Paquet>('cache', 'paquet').catch(() => undefined), scrutin, bureau);
  }
}

export default function Saisie() {
  const { moi, erreur: erreurMoi } = useMoi();
  const [cible, setCible] = useState<{ scrutin: string; bureau: string } | null>(null);
  const [f, setF] = useState<Fiche | null>(null);
  const [brouillon, setBrouillon] = useState<Brouillon | null | undefined>(undefined);
  const [erreur, setErreur] = useState('');
  const [mode, setMode] = useState<{ corriger: boolean; reprise?: Envoi }>({ corriger: false });
  const envois = useFile(moi?.utilisateurId);
  const enAttente = envois?.find((e): e is Envoi => e.type !== 'incident' && e.corps.scrutin === cible?.scrutin && e.corps.bureau === cible.bureau);

  useEffect(() => {
    const p = new URLSearchParams(location.search);
    const c = { scrutin: p.get('scrutin') ?? '', bureau: p.get('bureau') ?? '' };
    setCible(c);
    lireBrouillon(c.scrutin, c.bureau).then(setBrouillon, () => setBrouillon(null));
  }, []);
  // Relue aussi quand l'envoi en attente change d'état : reçu, refusé ou en conflit.
  const etat = enAttente ? `${enAttente.id}:${enAttente.etat}:${enAttente.chiffresEnvoyes}` : '';
  useEffect(() => {
    if (!moi || !cible) return;
    let actif = true;
    lireFiche(cible.scrutin, cible.bureau).then((x) => { if (actif) { setF(x); setErreur(''); } }, (e) => { if (actif) { setF(null); setErreur(e.message); } });
    return () => { actif = false; };
  }, [moi, cible, etat]);

  const pret = moi && cible && envois && brouillon !== undefined;
  return (
    <main className="page saisie">
      <p><Link href="/espace" className="retour">Retour à mon espace</Link></p>
      {(erreurMoi || (erreur && !enAttente)) && <p className="erreur" role="alert">{erreurMoi || erreur}</p>}
      {!erreurMoi && !erreur && (!pret || !f) && !enAttente && <p className="note">Chargement…</p>}
      {pret && (f || enAttente) && <>
        <h1>{f ? `${f.bureau.nom}, bureau ${f.bureau.lettre}` : enAttente!.titre}</h1>
        {f && <p className="doux">{f.bureau.communeNom} · {f.bureau.code}<br />{f.scrutin.nom}{f.bureau.circonscriptionNom !== f.bureau.communeNom && `, circonscription ${f.bureau.circonscriptionNom}`}</p>}
        {f?.scrutin.essai && <p className="encart essai"><b>Essai.</b> Ces chiffres ne comptent pas. Entraînez-vous librement.</p>}
        {enAttente ? <EnAttente e={enAttente} f={f} modifier={(e) => setMode({ corriger: true, reprise: e })} />
          : f && (f.versions.length > 0 && !mode.corriger ? <Envoye f={f} corriger={() => setMode({ corriger: true })} />
            : f.scrutin.ouvert ? <Formulaire key={mode.reprise?.id ?? f.versions.length} f={f} proprietaire={moi.utilisateurId} reprise={mode.reprise} brouillon={f.versions.length ? null : brouillon}
              termine={() => { setMode({ corriger: false }); setBrouillon(null); }} annuler={f.versions.length ? () => setMode({ corriger: false }) : undefined} />
              : <p className="encart">La saisie ouvrira le {new Date(f.scrutin.ouvre).toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' })}.</p>)}
      </>}
    </main>
  );
}

const taux = (votants: number, inscrits: number) => (inscrits ? (votants / inscrits * 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '–');

function Envoye({ f, corriger }: { f: Fiche; corriger: () => void }) {
  const v = f.versions[0];
  // Une fiche gardée avant la mise à jour de l'appli peut ne pas avoir ce champ.
  const decisions = f.verifications ?? [], d = decisions.findLast((x) => x.saisie === v.id);
  return (
    <section>
      {d?.decision === 'rejete' && <div className="encart alerte" role="alert"><b>Résultat rejeté par {d.auteur}</b><br />{d.motif}. Il ne compte pas dans les totaux : reprenez le PV, puis corrigez.</div>}
      {d?.decision === 'valide' && <p className="encart bon">Vérifié par {d.auteur}.</p>}
      <div className="cote">
        <div>
          <table className="pv"><tbody>
            {TOTAUX.map(([k, l]) => <tr key={k}><th scope="row">{l}</th><td>{nb(v[k])}</td></tr>)}
            {f.listes.filter((l) => f.voix.some((x) => x.liste === l.id)).map((l) => <tr key={l.id} className="liste-pv"><th scope="row">{l.sigle}{!l.active && ' (liste écartée)'}</th><td>{nb(f.voix.find((x) => x.liste === l.id)!.voix)}</td></tr>)}
          </tbody></table>
          {v.alertes.length > 0 && <div className="encart alerte"><b>À vérifier</b><ul>{v.alertes.map((a) => <li key={a}>{LIBELLES[a] ?? a}</li>)}</ul></div>}
        </div>
        <div className="photos-pv">
          {f.photos.map((p) => (
            // eslint-disable-next-line @next/next/no-img-element
            <a key={p.id} href={`/api/parti/photos/${p.id}`} target="_blank" rel="noreferrer"><img src={`/api/parti/photos/${p.id}`} alt={`Photo du PV, envoi ${p.version}`} loading="lazy" /></a>
          ))}
          {!f.photos.length && <p className="encart alerte">Aucune photo du PV reçue.</p>}
        </div>
      </div>
      {f.scrutin.ouvert && <div className="actions"><button onClick={corriger}>{f.photos.length ? 'Corriger' : 'Corriger ou ajouter la photo'}</button></div>}
      <h2>Historique</h2>
      <ul className="lignes">{f.versions.map((x) => <li key={x.id}><span><b>{x.version === 1 ? 'Premier envoi' : `Correction ${x.version - 1}`}</b> par {x.auteur}{x.motif && <small>Motif : {x.motif}</small>}
        {decisions.filter((k) => k.saisie === x.id).map((k) => <small key={k.le}>{k.decision === 'valide' ? 'Validé' : 'Rejeté'} par {k.auteur}{k.motif && ` : ${k.motif}`}</small>)}</span>
        <time dateTime={x.recuLe}>{new Date(x.recuLe).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}</time></li>)}</ul>
    </section>
  );
}

function Formulaire({ f, proprietaire, reprise, brouillon, termine, annuler }: { f: Fiche; proprietaire: number; reprise?: Envoi; brouillon: Brouillon | null; termine: () => void; annuler?: () => void }) {
  const derniere = f.versions[0];
  const listes = f.listes.filter((l) => l.active);
  const [etape, setEtape] = useState<Etape>('photo');
  const [photos, setPhotos] = useState<Photo[]>(() => (reprise?.photos ?? brouillon?.photos ?? []).map((p) => ({ ...p, envoyee: false, url: URL.createObjectURL(p.image) })));
  const [v, setV] = useState<Record<string, string>>(() => {
    const s = reprise?.corps ?? derniere;
    if (!s) return brouillon?.v ?? {};
    return { ...Object.fromEntries(TOTAUX.map(([k]) => [k, String(s[k])])), ...Object.fromEntries((reprise?.corps.voix ?? f.voix).map((x) => [x.liste, String(x.voix)])) };
  });
  const [motif, setMotif] = useState('');
  const [confirme, setConfirme] = useState(false);
  const [position, setPosition] = useState<Corps['position'] | null>(reprise?.corps.position ?? null);
  const [etatPosition, setEtatPosition] = useState('');
  const [erreur, setErreur] = useState('');
  const [occupe, setOccupe] = useState('');
  const fini = useRef(false);
  const titre = useRef<HTMLHeadingElement>(null);

  // Brouillon complet, photos comprises : une page fermée par erreur ne fait rien perdre.
  useEffect(() => {
    if (!derniere && !fini.current && Object.keys(v).length) void file().ecrire('brouillon', cleBrouillon(f.scrutin.id, f.bureau.code), v).catch(() => {});
  }, [v, derniere, f.scrutin.id, f.bureau.code]);
  const premieres = useRef(photos);
  useEffect(() => {
    if (!derniere && !fini.current && photos !== premieres.current) void file().ecrire('brouillon', clePhotos(f.scrutin.id, f.bureau.code), photos.map(({ url: _, ...p }) => p)).catch(() => {});
  }, [photos, derniere, f.scrutin.id, f.bureau.code]);
  function aller(e: Etape) { setErreur(''); setEtape(e); requestAnimationFrame(() => { titre.current?.focus(); window.scrollTo(0, 0); }); }

  async function prendre(e: ChangeEvent<HTMLInputElement>) {
    const fichiers = [...(e.target.files ?? [])];
    e.target.value = ''; setErreur('');
    if (photos.length + fichiers.length > 8) { setErreur('8 photos au maximum.'); return; }
    setOccupe('Préparation de la photo…');
    try {
      for (const x of fichiers) {
        const r = await reduire(x);
        setPhotos((p) => [...p, { ...r, id: crypto.randomUUID(), url: URL.createObjectURL(r.image), envoyee: false }]);
      }
    } catch (x) { setErreur((x as Error).message); } finally { setOccupe(''); }
  }

  const entier = (k: string | number) => (/^\d{1,4}$/.test(v[k] ?? '') ? Number(v[k]) : null);
  const cles = [...TOTAUX.map(([k]) => k as string), ...listes.map((l) => String(l.id))];
  const manquants = cles.filter((k) => entier(k) === null);
  const voix = listes.map((l) => ({ liste: l.id, voix: entier(l.id) ?? 0 }));
  const somme = voix.reduce((s, x) => s + x.voix, 0);
  const chiffres = { inscrits: entier('inscrits') ?? 0, votants: entier('votants') ?? 0, nuls: entier('nuls') ?? 0, exprimes: entier('exprimes') ?? 0 };
  const alertes: Alerte[] = manquants.length ? [] : controler({ ...chiffres, voix: voix.map((x) => x.voix) }, f.bureau.inscrits);
  const graves = alertes.some((a) => a.grave);

  function changer(k: string | number, x: string) { setV({ ...v, [k]: x.replace(/\D/g, '').slice(0, 4) }); setConfirme(false); }
  function verifier() {
    if (manquants.length) {
      setErreur(`Remplissez tous les champs. Il en manque ${manquants.length}. Écrivez 0 si une liste n'a aucune voix.`);
      document.getElementById('c' + manquants[0])?.focus();
    } else aller('verifier');
  }
  function localiser() {
    setEtatPosition('Recherche…');
    if (!navigator.geolocation) { setEtatPosition('Position indisponible sur cet appareil.'); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => { setPosition({ lat: p.coords.latitude, lon: p.coords.longitude, precision: p.coords.accuracy }); setEtatPosition(''); },
      () => setEtatPosition("Position refusée ou introuvable. Vous pouvez envoyer sans elle."), { enableHighAccuracy: true, timeout: 20000 });
  }

  /** Toujours par la file : gardé sur le téléphone d'abord, envoyé ensuite. */
  async function envoyer() {
    setErreur(''); setOccupe('Envoi…');
    const corps: Corps = { scrutin: f.scrutin.id, bureau: f.bureau.code, base: f.versions.length, ...chiffres, voix, motif: motif.trim() || undefined, confirme, position: position ?? undefined, saisiLe: new Date().toISOString() };
    try {
      await file().ajouter({ id: crypto.randomUUID(), proprietaire, corps, photos: photos.map(({ url: _, ...p }) => p), titre: `${f.scrutin.nom} : ${f.bureau.nom}, bureau ${f.bureau.lettre}`, etat: 'attente', chiffresEnvoyes: false, creeLe: corps.saisiLe });
    } catch {
      setErreur("Le téléphone n'a plus assez de place. Libérez de l'espace, puis réessayez."); setOccupe('');
      return;
    }
    fini.current = true;
    await Promise.all([cleBrouillon, clePhotos].map((c) => file().effacer('brouillon', c(f.scrutin.id, f.bureau.code)))).catch(() => {});
    photos.forEach((p) => URL.revokeObjectURL(p.url));
    termine();
    void navigator.storage?.persist?.();
    void file().vider().catch(() => {});
  }

  const champ = (k: string | number, label: string, anglais?: string) => (
    <div className="nombre" key={k}><label htmlFor={'c' + k}>{label}{anglais && <small lang="en">{anglais}</small>}</label>
      <input id={'c' + k} inputMode="numeric" autoComplete="off" value={v[k] ?? ''} onChange={(e) => changer(k, e.target.value)}
        aria-invalid={!!erreur && entier(k) === null} onKeyDown={(e) => {
          if (e.key !== 'Enter') return;
          const i = cles.indexOf(String(k)); e.preventDefault();
          if (cles[i + 1]) document.getElementById('c' + cles[i + 1])?.focus(); else verifier();
        }} /></div>
  );

  return (
    <section>
      <ol className="etapes">{Object.entries(ETAPES).map(([k, l]) => <li key={k} aria-current={k === etape ? 'step' : undefined}>{l}</li>)}</ol>
      <h2 tabIndex={-1} ref={titre}>{ETAPES[etape]}</h2>

      {etape === 'photo' && <>
        <p>Photographiez <b>toutes les pages</b> du PV, à plat et bien éclairées. Il faut au minimum :</p>
        <ul className="consignes"><li>la page 1, avec le nom du bureau et les membres de la commission ;</li><li>la page « Récapitulatif », avec les suffrages obtenus ;</li><li>la page des signatures.</li></ul>
        <div className="vignettes">{photos.map((p, i) => (
          <figure key={p.id}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.url} alt={`Page ${i + 1} du PV`} />
            <figcaption>{p.petite && <span className="doute">Image petite, vérifiez qu&apos;elle est lisible. </span>}Page {i + 1}, {Math.round(p.image.size / 1000)} Ko <button onClick={() => { URL.revokeObjectURL(p.url); setPhotos(photos.filter((x) => x.id !== p.id)); }}>Supprimer</button></figcaption>
          </figure>))}</div>
        <div className="actions">
          <label className={`bouton ${photos.length ? "" : "principal"}`}>{photos.length ? 'Ajouter une page' : 'Prendre la photo'}<input type="file" accept="image/*" capture="environment" onChange={prendre} className="cache" /></label>
          <label className="bouton">Choisir dans la galerie<input type="file" accept="image/*" multiple onChange={prendre} className="cache" /></label>
        </div>
        {occupe && <p role="status">{occupe}</p>}
        {erreur && <p className="erreur" role="alert">{erreur}</p>}
        <div className="pied"><button className={photos.length ? 'principal' : 'secondaire'} disabled={!!occupe} onClick={() => aller('chiffres')}>{photos.length || f.photos.length ? 'Continuer' : 'Continuer sans photo'}</button>
          {annuler && <button className="secondaire" onClick={annuler}>Annuler la correction</button>}</div>
      </>}

      {etape === 'chiffres' && <>
        <p>Recopiez les chiffres exactement comme sur le PV, même s&apos;ils semblent faux.</p>
        {photos.length > 0 && <details open><summary>Voir la photo</summary><div className="reference">{photos.map((p, i) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={p.id} src={p.url} alt={`Page ${i + 1} du PV`} />))}</div></details>}
        <fieldset><legend>Récapitulatif</legend>{TOTAUX.map(([k, l, en]) => champ(k, l, en))}
          {entier('votants') !== null && entier('inscrits') ? <p className="somme doux">Participation calculée : <b>{taux(chiffres.votants, chiffres.inscrits)} %</b>. Comparez avec le PV.</p> : null}</fieldset>
        <fieldset><legend>Suffrages obtenus, en chiffres</legend>{listes.map((l) => champ(l.id, l.sigle))}
          <p className={`somme ${entier('exprimes') !== null && somme !== chiffres.exprimes ? 'doute' : ''}`} aria-live="polite">Total des voix : <b>{nb(somme)}</b>{entier('exprimes') !== null && ` sur ${nb(chiffres.exprimes)} exprimés`}</p></fieldset>
        {erreur && <p className="erreur" role="alert">{erreur}</p>}
        <div className="pied"><button className="principal" onClick={verifier}>Vérifier</button><button className="secondaire" onClick={() => aller('photo')}>Retour à la photo</button></div>
      </>}

      {etape === 'verifier' && <>
        <table className="pv"><tbody>
          {TOTAUX.map(([k, l]) => <tr key={k}><th scope="row">{l}</th><td>{nb(chiffres[k])}</td></tr>)}
          {listes.map((l) => <tr key={l.id} className="liste-pv"><th scope="row">{l.sigle}</th><td>{nb(entier(l.id) ?? 0)}</td></tr>)}
        </tbody></table>
        <p className="doux">{photos.length ? `${photos.length} photo(s) à joindre.` : f.photos.length ? 'La photo déjà envoyée est conservée.' : 'Aucune photo du PV ne sera jointe.'}</p>
        {alertes.length > 0 && <div className="encart alerte" role="alert"><b>{graves ? 'Ces chiffres ne concordent pas' : 'Résultat inhabituel'}</b><ul>{alertes.map((a) => <li key={a.code}>{a.message}</li>)}</ul>
          {graves && <label className="case"><input type="checkbox" checked={confirme} onChange={(e) => setConfirme(e.target.checked)} /> J&apos;ai relu : c&apos;est bien ce qui est écrit sur le PV.</label>}</div>}
        {derniere && <div className="champ"><label htmlFor="motif">Motif de la correction</label><input id="motif" value={motif} maxLength={500} onChange={(e) => setMotif(e.target.value)} placeholder="Ex. : chiffre mal recopié" /></div>}
        <p className="doux">{position ? `Position jointe, précise à ${Math.round(position.precision)} m. ` : 'Facultatif : joindre votre position aide à placer le bureau sur la carte. Seul votre parti la verra. '}
          {position ? <button className="lien" onClick={() => setPosition(null)}>Retirer</button> : <button className="lien" onClick={localiser}>Joindre ma position</button>} {etatPosition}</p>
        {erreur && <p className="erreur" role="alert">{erreur}</p>}
        {occupe && <p role="status">{occupe}</p>}
        <div className="pied"><button className="principal" disabled={!!occupe || (graves && !confirme) || (!!derniere && motif.trim().length < 5)} onClick={envoyer}>{erreur ? 'Réessayer' : 'Envoyer'}</button>
          <button className="secondaire" disabled={!!occupe} onClick={() => aller('chiffres')}>Modifier les chiffres</button></div>
      </>}
    </section>
  );
}
