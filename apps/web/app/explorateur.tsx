'use client';

import 'maplibre-gl/dist/maplibre-gl.css';
import { GeoJSONSource, LngLatBoundsLike, Map as Carte, NavigationControl } from 'maplibre-gl';
import { BarChart3, UserRound } from 'lucide-react';
import Link from 'next/link';
import { IconeTheme, useTheme } from './theme';
import { useEffect, useRef, useState } from 'react';

const API = '/api';
const FONDS = { sombre: 'https://tiles.openfreemap.org/styles/dark', clair: 'https://tiles.openfreemap.org/styles/positron' };
const CAMEROUN: LngLatBoundsLike = [[8.3, 1.6], [16.3, 13.1]];

type Theme = keyof typeof FONDS;
type Territoire = { code: string; nom: string; niveau: number; box: string; sites: number; bureaux: number; inscrits: number; aConfirmer: number };
type Site = { id: number; nom: string; commune: string; precision: string; bureaux: number; inscrits: number; lon: number; lat: number };
type Bureau = { code: string; numero: number; lettre: string; ressorts: string[]; inscrits: number; provisoire?: boolean };
type Trouve = { id: number; nom: string; commune: string; precision: string };
type Geo = GeoJSON.FeatureCollection<GeoJSON.Point, Omit<Site, 'lon' | 'lat'>>;

const n = (v: number) => v.toLocaleString('fr-FR');
const PRECISION: Record<string, string> = {
  terrain: 'Position relevée sur le terrain', lieu: "Position de l'établissement",
  localite: 'Position du village ou quartier', commune: 'Position à confirmer',
};

async function lire<T>(chemin: string, signal?: AbortSignal): Promise<T> {
  const r = await fetch(API + chemin, { signal });
  if (!r.ok) throw new Error(`Erreur ${r.status}`);
  return r.json();
}
function emprise(box: string): LngLatBoundsLike {
  const [a, b, c, d] = box.match(/-?[\d.]+/g)!.slice(-4).map(Number);
  return [[a, b], [c, d]];
}

export default function Explorateur() {
  const cadre = useRef<HTMLDivElement>(null);
  const carte = useRef<Carte | null>(null);
  const donnees = useRef<{ sites: Geo; departements: object; communes: object } | null>(null);
  // Conservés hors de la carte pour survivre à un changement de thème.
  const actif = useRef<GeoJSON.FeatureCollection>({ type: 'FeatureCollection', features: [] });
  const selection = useRef('');
  const choisir = useRef<(id: number) => void>(() => {});

  const { theme, basculer: changerTheme } = useTheme();
  const [fil, setFil] = useState<Territoire[]>([]);
  const [enfants, setEnfants] = useState<Territoire[]>([]);
  const [sites, setSites] = useState<Site[]>([]);
  const [site, setSite] = useState<Site | null>(null);
  const [bureaux, setBureaux] = useState<Bureau[] | null>(null);
  const [q, setQ] = useState('');
  const [trouves, setTrouves] = useState<Trouve[] | null>(null);
  const [erreur, setErreur] = useState('');

  const courant = fil.at(-1);
  const echec = (e: unknown) => {
    if ((e as Error).name !== 'AbortError') setErreur('Données indisponibles. Vérifiez la connexion puis rechargez la page.');
  };

  function dessiner(m: Carte, t: Theme) {
    const d = donnees.current;
    if (!d || m.getSource('sites')) return;
    const c = t === 'sombre'
      ? { accent: '#7cc4ff', sur: '#0c1a28', doute: '#f2a65a', trait: '#8fa3bb', fond: '#171c24' }
      : { accent: '#0b66ad', sur: '#ffffff', doute: '#b25a00', trait: '#62748a', fond: '#ffffff' };
    m.addSource('communes', { type: 'geojson', data: d.communes as GeoJSON.GeoJSON });
    m.addSource('departements', { type: 'geojson', data: d.departements as GeoJSON.GeoJSON });
    m.addSource('sites', {
      type: 'geojson', data: d.sites, cluster: true, clusterRadius: 46, clusterMaxZoom: 13,
      clusterProperties: {
        total: ['+', ['get', 'bureaux']],
        flous: ['+', ['case', ['==', ['get', 'precision'], 'commune'], ['get', 'bureaux'], 0]],
      },
    });
    m.addLayer({ id: 'communes', type: 'line', source: 'communes', minzoom: 7.5, paint: { 'line-color': c.trait, 'line-opacity': .45, 'line-width': .8 } });
    m.addLayer({ id: 'departements', type: 'line', source: 'departements', paint: { 'line-color': c.trait, 'line-opacity': .8, 'line-width': 1.4 } });
    m.addLayer({ id: 'choix', type: 'fill', source: 'communes', filter: ['==', 'code', ''], paint: { 'fill-color': c.accent, 'fill-opacity': .12 } });
    m.addLayer({
      id: 'groupes', type: 'circle', source: 'sites', filter: ['has', 'point_count'],
      // Groupe cerclé de la couleur du doute dès que la moitié de ses bureaux est à positionner.
      paint: {
        'circle-color': c.accent, 'circle-opacity': .9, 'circle-stroke-color': c.doute,
        'circle-stroke-width': ['case', ['>=', ['*', 2, ['get', 'flous']], ['get', 'total']], 4, 0],
        'circle-radius': ['step', ['get', 'total'], 15, 50, 20, 300, 27, 1000, 34],
      },
    });
    m.addLayer({
      id: 'nombres', type: 'symbol', source: 'sites', filter: ['has', 'point_count'],
      layout: { 'text-field': ['to-string', ['get', 'total']], 'text-font': ['Noto Sans Regular'], 'text-size': 13, 'text-allow-overlap': true },
      paint: { 'text-color': c.sur },
    });
    const approx = ['==', ['get', 'precision'], 'commune'] as never;
    m.addLayer({
      id: 'sites', type: 'circle', source: 'sites', filter: ['!', ['has', 'point_count']],
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['get', 'bureaux'], 1, 6, 20, 13],
        'circle-color': ['case', approx, c.fond, c.accent],
        'circle-stroke-color': ['case', approx, c.doute, c.fond], 'circle-stroke-width': 2,
      },
    });
    m.addSource('actif', { type: 'geojson', data: actif.current });
    m.addLayer({ id: 'actif', type: 'circle', source: 'actif', paint: { 'circle-radius': 20, 'circle-opacity': 0, 'circle-stroke-color': c.accent, 'circle-stroke-width': 3 } });
    m.setFilter('choix', ['==', 'code', selection.current]);
  }

  // Carte : créée une seule fois.
  useEffect(() => {
    const m = new Carte({ container: cadre.current!, style: FONDS[document.documentElement.dataset.theme === 'clair' ? 'clair' : 'sombre'], bounds: CAMEROUN, attributionControl: { compact: true } });
    carte.current = m;
    m.addControl(new NavigationControl({ showCompass: false }), 'top-right');
    Promise.all([lire<Geo>('/sites'), lire<object>('/limites?niveau=2'), lire<object>('/limites?niveau=3')])
      .then(([s, departements, communes]) => {
        donnees.current = { sites: s, departements, communes };
        const pret = () => dessiner(m, document.documentElement.dataset.theme === 'clair' ? 'clair' : 'sombre');
        if (m.isStyleLoaded()) pret();
        m.on('styledata', () => { if (m.isStyleLoaded()) pret(); });
        m.on('idle', pret);
      }).catch(echec);
    m.on('click', 'sites', (e) => choisir.current(Number(e.features![0].properties.id)));
    m.on('click', 'groupes', async (e) => {
      const f = e.features![0];
      const zoom = await (m.getSource('sites') as GeoJSONSource).getClusterExpansionZoom(f.properties.cluster_id);
      m.easeTo({ center: (f.geometry as GeoJSON.Point).coordinates as [number, number], zoom });
    });
    for (const l of ['sites', 'groupes']) {
      m.on('mouseenter', l, () => { m.getCanvas().style.cursor = 'pointer'; });
      m.on('mouseleave', l, () => { m.getCanvas().style.cursor = ''; });
    }
    return () => m.remove();
  }, []);

  // Liste du niveau courant.
  useEffect(() => {
    const a = new AbortController();
    setEnfants([]); setSites([]);
    if (courant?.niveau === 3) {
      lire<Geo>('/sites', a.signal).then((g) => setSites(g.features
        .filter((f) => f.properties.commune === courant.code)
        .map((f) => ({ ...f.properties, lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] }))
        .sort((x, y) => x.nom.localeCompare(y.nom, 'fr')))).catch(echec);
    } else {
      lire<Territoire[]>('/territoires' + (courant ? `?parent=${courant.code}` : ''), a.signal)
        .then((l) => setEnfants(l.sort((x, y) => y.bureaux - x.bureaux || x.nom.localeCompare(y.nom, 'fr')))).catch(echec);
    }
    return () => a.abort();
  }, [courant?.code]);

  useEffect(() => {
    if (q.trim().length < 2) { setTrouves(null); return; }
    const a = new AbortController();
    const t = setTimeout(() => lire<Trouve[]>(`/recherche?q=${encodeURIComponent(q)}`, a.signal).then(setTrouves).catch(echec), 250);
    return () => { clearTimeout(t); a.abort(); };
  }, [q]);

  function marquer(features: GeoJSON.Feature[]) {
    actif.current = { type: 'FeatureCollection', features };
    (carte.current?.getSource('actif') as GeoJSONSource | undefined)?.setData(actif.current);
  }

  function aller(chemin: Territoire[]) {
    setFil(chemin); setSite(null); setBureaux(null); marquer([]);
    const t = chemin.at(-1);
    carte.current?.fitBounds(t ? emprise(t.box) : CAMEROUN, { padding: 40 });
    selection.current = t?.code ?? '';
    if (carte.current?.getLayer('choix')) carte.current.setFilter('choix', ['==', 'code', selection.current]);
  }

  choisir.current = (id) => {
    const f = donnees.current?.sites.features.find((x) => x.properties.id === id);
    if (!f) return;
    const [lon, lat] = f.geometry.coordinates;
    setSite({ ...f.properties, lon, lat }); setBureaux(null); setQ(''); marquer([f]);
    carte.current?.easeTo({ center: [lon, lat], zoom: Math.max(carte.current.getZoom(), 14) });
    lire<Bureau[]>(`/sites/${id}/bureaux`).then(setBureaux).catch(echec);
  };

  function basculer() {
    const t = changerTheme();
    carte.current?.setStyle(FONDS[t], { diff: false });
  }

  const somme = (k: 'bureaux' | 'inscrits' | 'aConfirmer') => enfants.reduce((s, e) => s + e[k], 0);
  const totaux = site ? { bureaux: site.bureaux, inscrits: site.inscrits, sites: 1 }
    : courant ?? { bureaux: somme('bureaux'), inscrits: somme('inscrits'), sites: enfants.reduce((s, e) => s + e.sites, 0) };

  return (
    <main className="app">
      <section className="panneau" aria-label="Bureaux de vote">
        <div className="tete">
          <div className="titre">
            <h1>Bureaux<br />de vote</h1>
            <div className="liens-tete">
              <Link href="/resultats"><BarChart3 className="ic" aria-hidden />Résultats</Link>
              <Link href="/espace" aria-label="Espace parti" className="icone"><UserRound className="ic" aria-hidden /></Link>
              <button className="icone" onClick={basculer} aria-label={theme === 'sombre' ? 'Thème clair' : 'Thème sombre'}><IconeTheme theme={theme} /></button>
            </div>
          </div>
          <input className="recherche" type="search" value={q} onChange={(e) => setQ(e.target.value)}
            placeholder="École, village, quartier, commune" aria-label="Rechercher un bureau de vote" />
          <nav className="fil" aria-label="Niveau affiché">
            {fil.length || site ? <button onClick={() => aller([])}>Cameroun</button> : <b>Cameroun</b>}
            {fil.map((t, i) => (
              <span key={t.code}>›{i < fil.length - 1 || site
                ? <button onClick={() => aller(fil.slice(0, i + 1))}>{t.nom}</button> : <b>{t.nom}</b>}</span>
            ))}
          </nav>
          <div className="chiffres">
            <div><strong>{n(totaux.bureaux)}</strong><span>bureaux</span></div>
            <div><strong>{n(totaux.sites)}</strong><span>{totaux.sites > 1 ? 'sites' : 'site'}</span></div>
            <div><strong>{n(totaux.inscrits)}</strong><span>inscrits</span></div>
          </div>
        </div>
        {erreur && <p className="note doute" role="alert">{erreur}</p>}
        <ul className="liste">
          {trouves ? (trouves.length ? trouves.map((t) => (
            <li key={t.id}><button className="ligne" onClick={() => choisir.current(t.id)}>
              <span>{t.nom}<small>{t.commune}</small></span></button></li>
          )) : <li className="note">Aucun bureau trouvé pour « {q} ».</li>)
          : site ? (<>
            <li className="note"><b>{site.nom}</b><br />
              <span className={site.precision === 'commune' ? 'doute' : ''}>{PRECISION[site.precision]}</span></li>
            {bureaux?.map((b) => (
              <li className="bureau" key={b.code}><div><b>Bureau {b.lettre}{b.provisoire && ' · provisoire'}</b><span>{n(b.inscrits)} inscrits</span></div>
                <p>{b.ressorts.join(', ')}</p><p>Code {b.code}</p></li>
            )) ?? <li className="note">Chargement…</li>}
          </>) : courant?.niveau === 3 ? sites.map((s) => (
            <li key={s.id}><button className="ligne" onClick={() => choisir.current(s.id)}>
              <span>{s.nom}<small className={s.precision === 'commune' ? 'doute' : ''}>{PRECISION[s.precision]}</small></span>
              <span className="droite">{s.bureaux} {s.bureaux > 1 ? 'bureaux' : 'bureau'}<small>{n(s.inscrits)} inscrits</small></span></button></li>
          )) : enfants.map((t) => (
            <li key={t.code}><button className={`ligne ${t.bureaux ? '' : 'vide'}`} onClick={() => aller([...fil, t])}>
              <span>{t.nom}<small>{t.bureaux ? `${n(t.aConfirmer)} bureaux à positionner` : 'Liste ELECAM non importée'}</small></span>
              <span className="droite">{n(t.bureaux)} bureaux<small>{n(t.inscrits)} inscrits</small></span></button></li>
          ))}
        </ul>
      </section>
      <section className="zone" aria-label="Carte">
        <div ref={cadre} className="fond-carte" />
        <div className="legende"><span><i />Position trouvée</span><span><i className="creux" />Position à confirmer</span><span><i className="mixte" />Groupe : moitié ou plus à confirmer</span></div>
      </section>
    </main>
  );
}
