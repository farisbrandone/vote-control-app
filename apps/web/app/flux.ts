import { useEffect, useRef } from 'react';

/** Appelle `f` quand un résultat arrive (au plus toutes les 3 s), et chaque minute en secours si le flux est coupé. */
/** `public` : sans compte, donc sans flux ; seul le rafraîchissement par minute s'applique. */
export function useFlux(f: () => void, estPublic = false) {
  const r = useRef(f);
  r.current = f;
  useEffect(() => {
    let attente: ReturnType<typeof setTimeout> | undefined, dernier = 0, manque = false;
    const lancer = () => {
      if (document.hidden) { manque = true; return; }
      attente ??= setTimeout(() => { attente = undefined; dernier = Date.now(); r.current(); }, Math.max(0, dernier + 3000 - Date.now()));
    };
    const es = estPublic ? null : new EventSource('/api/parti/flux');
    if (es) es.onmessage = (e) => { if (e.data === 'saisie') lancer(); };
    const secours = setInterval(lancer, 60000);
    const retour = () => { if (!document.hidden && manque) { manque = false; lancer(); } };
    document.addEventListener('visibilitychange', retour);
    return () => { es?.close(); clearInterval(secours); clearTimeout(attente); document.removeEventListener('visibilitychange', retour); };
  }, [estPublic]);
}
