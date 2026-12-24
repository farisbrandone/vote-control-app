'use client';

import { Crosshair, MapPinPlus } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api';
import { Champ, Formulaire } from '../composants';

type Pos = { lat: number; lon: number; precision: number };
/** Position du téléphone, avec la meilleure précision obtenue en 20 secondes. */
export function relever(): Promise<Pos> {
  return new Promise((ok, ko) => {
    if (!navigator.geolocation) return ko(new Error('Ce téléphone ne donne pas sa position.'));
    let meilleure: Pos | null = null;
    const fin = (e?: Error) => { navigator.geolocation.clearWatch(id); clearTimeout(t); if (meilleure) ok(meilleure); else ko(e ?? new Error('Position introuvable. Sortez à découvert et réessayez.')); };
    const id = navigator.geolocation.watchPosition((p) => {
      if (!meilleure || p.coords.accuracy < meilleure.precision) meilleure = { lat: p.coords.latitude, lon: p.coords.longitude, precision: p.coords.accuracy };
      if (meilleure.precision <= 15) fin();
    }, () => fin(new Error("Position refusée. Autorisez l'accès à la localisation pour ce site.")), { enableHighAccuracy: true, maximumAge: 0 });
    const t = setTimeout(() => fin(), 20000);
  });
}

export function Positionner({ code }: { code: string }) {
  const [etat, setEtat] = useState('');
  async function faire() {
    setEtat('Recherche de votre position…');
    try {
      const p = await relever();
      const r = await api<{ etat: string }>(`/parti/bureaux/${code}/position`, 'POST', p);
      setEtat(r.etat === 'appliquee' ? `Bureau placé sur la carte, à ${Math.round(p.precision)} m près. Merci.` : 'Position enregistrée. Elle sera appliquée quand un second relevé la confirmera.');
    } catch (e) { setEtat((e as Error).message); }
  }
  return <div className="positionner"><button onClick={faire}><Crosshair className="ic" aria-hidden />Positionner ce bureau</button>{etat && <small role="status">{etat}</small>}</div>;
}

type Proche = { id: number; nom: string; commune: string; communeCode: string; distance: number; bureaux: string[] | null };

/** Bureau absent de la liste ELECAM : on part de la position, puis on vérifie qu'il n'existe pas déjà tout près. */
export function AjouterBureau() {
  const [ouvert, setOuvert] = useState(false);
  const [pos, setPos] = useState<Pos | null>(null);
  const [proches, setProches] = useState<Proche[]>([]);
  const [commune, setCommune] = useState('');
  const [etat, setEtat] = useState('');
  const [cree, setCree] = useState('');
  async function localiser() {
    setEtat('Recherche de votre position…'); setCree('');
    try {
      const p = await relever(); setPos(p);
      const l = await api<Proche[]>(`/parti/sites-proches?lat=${p.lat}&lon=${p.lon}`); setProches(l); setCommune(l[0]?.communeCode ?? '');
      setEtat('');
    } catch (e) { setEtat((e as Error).message); }
  }
  if (!ouvert) return <button className="secondaire" onClick={() => { setOuvert(true); void localiser(); }}><MapPinPlus className="ic" aria-hidden />Ajouter un bureau absent de la liste</button>;
  const communes = [...new Map(proches.map((p) => [p.communeCode, p.commune])).entries()];
  return (
    <div className="carte">
      <div className="haut"><b>Ajouter un bureau absent de la liste</b><button className="lien" onClick={() => setOuvert(false)}>Fermer</button></div>
      <p className="doux">Depuis le lieu de vote. Le bureau sera marqué « provisoire » jusqu&apos;à la liste officielle.</p>
      {etat && <p role="status">{etat}</p>}
      {cree && <p className="encart bon" role="status">Bureau {cree} ajouté. Il apparaît dans la saisie et sur la carte.</p>}
      {pos && <>
        <p className="doux">Position relevée à {Math.round(pos.precision)} m près. <button className="lien" onClick={localiser}>Relever à nouveau</button></p>
        {proches.length > 0 && <><p><b>Déjà connus à proximité.</b> Le bureau y figure-t-il déjà ?</p><ul className="lignes">{proches.map((p) => <li key={p.id}><span>{p.nom}<small>{p.commune} · {p.distance} m · {p.bureaux?.length ?? 0} bureau(x)</small></span></li>)}</ul></>}
        {!communes.length ? <p className="erreur">Aucun lieu de vote connu à moins de 800 m : impossible de déterminer la commune ici.</p> :
          <Formulaire bouton="Ajouter ce bureau" action={async (d) => {
            const r = await api<{ code: string }>('/parti/bureaux', 'POST', { ...pos, commune, site: d.site, lettre: d.lettre.trim().toUpperCase(), inscrits: Number(d.inscrits), ressorts: d.ressorts.split(',').map((x) => x.trim()).filter(Boolean) });
            setCree(r.code); setProches([]); setPos(null);
          }}>
            {communes.length > 1 && <div className="champ"><label htmlFor="commune">Commune</label><select id="commune" value={commune} onChange={(e) => setCommune(e.target.value)}>{communes.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select></div>}
            <Champ label="Nom du lieu de vote" name="site" placeholder="École publique de…" />
            <Champ label="Lettre du bureau" name="lettre" maxLength={2} placeholder="A" />
            <Champ label="Inscrits (affichés au bureau)" name="inscrits" inputMode="numeric" pattern="\d{1,3}" />
            <Champ label="Quartiers ou villages rattachés" name="ressorts" required={false} aide="Séparés par des virgules." />
          </Formulaire>}
      </>}
    </div>
  );
}
