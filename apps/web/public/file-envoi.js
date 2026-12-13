// File d'envoi hors ligne, partagée par les pages et le service worker (script classique, sans import).
// Rien n'est retiré du téléphone avant la confirmation du serveur ; chaque envoi a un identifiant fixe, donc pas de doublon.
(() => {
  const MAGASINS = ['cache', 'file', 'brouillon'];
  let base;
  const ouvrir = () => (base ??= new Promise((ok, ko) => {
    const r = indexedDB.open('vote-control', 1);
    r.onupgradeneeded = () => MAGASINS.forEach((m) => r.result.createObjectStore(m));
    r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); base = undefined; }; ok(r.result); };
    r.onerror = () => { base = undefined; ko(r.error); };
  }));
  async function tx(magasin, mode, f) {
    const db = await ouvrir();
    return new Promise((ok, ko) => {
      const t = db.transaction(magasin, mode), r = f(t.objectStore(magasin));
      t.oncomplete = () => ok(r?.result);
      t.onerror = t.onabort = () => ko(t.error ?? new Error('Espace de stockage insuffisant'));
    });
  }
  const lire = (m, cle) => tx(m, 'readonly', (s) => s.get(cle));
  const tous = (m) => tx(m, 'readonly', (s) => s.getAll());
  const ecrire = (m, cle, v) => tx(m, 'readwrite', (s) => s.put(v, cle));
  const effacer = (m, cle) => tx(m, 'readwrite', (s) => s.delete(cle));
  const purger = (m) => tx(m, 'readwrite', (s) => s.clear());

  const canal = 'BroadcastChannel' in self ? new BroadcastChannel('file-envoi') : null;
  const abonnes = new Set();
  canal?.addEventListener('message', () => abonnes.forEach((f) => f()));
  const annoncer = () => { canal?.postMessage(1); abonnes.forEach((f) => f()); };

  // Un seul envoi à la fois, tous onglets et service worker confondus.
  let chaine = Promise.resolve();
  const exclusif = (f) => (self.navigator.locks ? navigator.locks.request('file-envoi', f) : (chaine = chaine.then(f, f)));

  async function appel(chemin, methode, corps, delai) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), delai);
    try {
      const r = await fetch('/api' + chemin, {
        method: methode, signal: c.signal, headers: corps ? { 'Content-Type': corps instanceof Blob ? 'image/jpeg' : 'application/json' } : undefined,
        body: corps instanceof Blob ? corps : corps && JSON.stringify(corps),
      });
      const json = (r.headers.get('content-type') ?? '').includes('json') ? await r.json() : null;
      return { statut: r.status, d: json };
    } catch { return { statut: 0, d: null }; } finally { clearTimeout(t); }
  }
  const passager = (s) => s === 0 || s === 401 || s === 408 || s === 429 || s >= 500;

  /** Renvoie 'fini', 'attente' (réessayer plus tard) ou 'session' (se reconnecter). */
  const vider = () => exclusif(async () => {
    const file = (await tous('file')).filter((e) => e.etat === 'attente').sort((a, b) => a.creeLe.localeCompare(b.creeLe));
    if (!file.length) return 'fini';
    // La personne connectée doit être celle qui a saisi : sinon l'envoi partirait sous un autre nom ou un autre parti.
    const moi = await appel('/moi', 'GET', undefined, 20000);
    if (moi.statut === 401) return 'session';
    if (moi.statut !== 200) return 'attente';
    let reste = false;
    for (const e of file) {
      const chemin = e.type === 'incident' ? '/parti/incidents' : '/parti/saisies';
      if (e.proprietaire !== moi.d.utilisateurId) continue;
      const refuser = async (r) => {
        if (passager(r.statut)) { reste = true; return; }
        e.etat = r.statut === 409 && !e.chiffresEnvoyes && e.type !== 'incident' ? 'conflit' : 'erreur';
        e.message = r.d?.message ?? `Envoi refusé (${r.statut}).`;
        await ecrire('file', e.id, e);
      };
      if (!e.chiffresEnvoyes) {
        const r = await appel(chemin, 'POST', { ...e.corps, id: e.id }, 60000);
        if (r.statut !== 201) { await refuser(r); annoncer(); if (r.statut === 401) return 'session'; if (r.statut === 0) return 'attente'; continue; }
        e.chiffresEnvoyes = true;
        await ecrire('file', e.id, e);
        await effacer('cache', `fiche:${e.corps.scrutin}:${e.corps.bureau}`);
        annoncer();
      }
      let complet = true;
      for (const p of e.photos) {
        if (p.envoyee) continue;
        const r = await appel(`${chemin}/${e.id}/photos/${p.id}`, 'PUT', p.image, 240000);
        if (r.statut !== 200) { complet = false; await refuser(r); if (r.statut === 401) return 'session'; break; }
        p.envoyee = true;
        await ecrire('file', e.id, e);
      }
      if (complet) await effacer('file', e.id);
      annoncer();
    }
    return reste ? 'attente' : 'fini';
  });

  async function ajouter(e) {
    await ecrire('file', e.id, e);
    annoncer();
    // Android : le système relance l'envoi au retour du réseau, même page fermée.
    try { await (await navigator.serviceWorker?.getRegistration())?.sync?.register('vider'); } catch { /* non pris en charge */ }
  }
  /** Retire un envoi dont les chiffres ne sont pas partis. Renvoie faux s'ils viennent de partir. */
  const retirer = (id) => exclusif(async () => {
    const e = await lire('file', id);
    if (!e) return false;
    if (e.chiffresEnvoyes && e.etat === 'attente') return false;
    await effacer('file', id); annoncer();
    return true;
  });
  const relancer = (id) => exclusif(async () => {
    const e = await lire('file', id);
    if (e) { e.etat = 'attente'; delete e.message; await ecrire('file', id, e); annoncer(); }
  });

  self.FileEnvoi = { lire, tous, ecrire, effacer, purger, vider, ajouter, retirer, relancer, abonner: (f) => { abonnes.add(f); return () => abonnes.delete(f); } };
})();
