'use client';

import { Moon, Sun } from 'lucide-react';
import { useEffect, useState } from 'react';

/** Exécuté avant l'affichage : thème choisi, et surfaces pleines sur les téléphones de 3 Go de mémoire ou moins. */
export const AMORCE = `try{var r=document.documentElement,t=localStorage.getItem('theme');if(t==='clair')r.dataset.theme=t;if((navigator.deviceMemory||8)<=3)r.dataset.sobre=''}catch(e){}`;

export function useTheme() {
  const [theme, setTheme] = useState<'sombre' | 'clair'>('sombre');
  useEffect(() => setTheme(document.documentElement.dataset.theme === 'clair' ? 'clair' : 'sombre'), []);
  function basculer() {
    const t = theme === 'sombre' ? 'clair' : 'sombre';
    if (t === 'clair') document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme;
    try { localStorage.setItem('theme', t); } catch { /* stockage indisponible */ }
    setTheme(t);
    return t as 'sombre' | 'clair';
  }
  return { theme, basculer };
}
export const IconeTheme = ({ theme }: { theme: string }) => (theme === 'sombre' ? <Sun className="ic" aria-hidden /> : <Moon className="ic" aria-hidden />);
