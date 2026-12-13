'use client';

import { LIBELLES } from '@vote/commun';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { useMoi } from '../composants';
import { Fiche, nb, TOTAUX } from '../saisie/types';
import { Visionneuse } from './visionneuse';

const MOTIFS = ['Chiffres différents du PV', 'Photo illisible', 'Mauvais bureau', 'PV incomplet ou non signé'];

export default function Verification() {
  const { moi, erreur: erreurMoi } = useMoi();
  const [scrutin, setScrutin] = useState('');
  const [f, setF] = useState<Fiche | null>(null);
  const [reste, setReste] = useState<number | null>(null);
  const [faits, setFaits] = useState(0);
  const [rejet, setRejet] = useState(false);
  const [motif, setMotif] = useState('');
  const [occupe, setOccupe] = useState(true);
  const [erreur, setErreur] = useState('');
  const passes = useRef<string[]>([]);
  const titre = useRef<HTMLHeadingElement>(null);

  const suivant = useCallback(async (s: string) => {
    setOccupe(true); setErreur(''); setRejet(false); setMotif('');
    try {
      const r = await api<{ bureau: string | null; reste: number }>(`/parti/scrutins/${s}/a-verifier`, 'POST', { passes: passes.current });
      const x = r.bureau ? await api<Fiche>(`/parti/scrutins/${s}/bureaux/${r.bureau}`) : null;
      setF(x); setReste(r.reste);
      requestAnimationFrame(() => titre.current?.focus());
    } catch (e) { setErreur((e as Error).message); } finally { setOccupe(false); }
  }, []);
  useEffect(() => {
    const s = new URLSearchParams(location.search).get('scrutin') ?? '';
    setScrutin(s);
    if (moi && s) void suivant(s);
  }, [moi, suivant]);

  const v = f?.versions[0];
  async function decider(decision: 'valide' | 'rejete') {
    if (!f || !v || occupe) return;
    setOccupe(true); setErreur('');
    try {
      await api('/parti/verifications', 'POST', { saisie: v.id, decision, motif: decision === 'rejete' ? motif : undefined, vues: f.verifications.filter((x) => x.saisie === v.id).length });
      setFaits((n) => n + 1);
      await suivant(scrutin);
    } catch (e) { setErreur((e as Error).message); setOccupe(false); }
  }
  function passer() { if (v) { passes.current = [...passes.current, v.id].slice(-500); void suivant(scrutin); } }

  const touche = useRef<(e: KeyboardEvent) => void>(() => {});
  touche.current = (e) => {
    if (!v || occupe || e.ctrlKey || e.metaKey || e.altKey || e.repeat || (e.target as HTMLElement).closest('input, textarea, select')) return;
    const k = e.key.toLowerCase();
    if (k === 'v' && !rejet) void decider('valide'); else if (k === 'r') { e.preventDefault(); setRejet(true); } else if (k === 'p') passer();
  };
  useEffect(() => { const g = (e: KeyboardEvent) => touche.current(e); window.addEventListener('keydown', g); return () => window.removeEventListener('keydown', g); }, []);

  return (
    <main className="page verification">
      <div className="barre"><Link href="/espace" className="retour">Retour à mon espace</Link><span className="doux" aria-live="polite">{faits > 0 && `${faits} vérifié(s). `}{reste !== null && `${nb(reste)} à vérifier.`}</span></div>
      {(erreurMoi || erreur) && <div className="erreur" role="alert">{erreurMoi || erreur} {erreur && <button className="lien" onClick={() => suivant(scrutin)}>Passer au PV suivant</button>}</div>}
      {!f && occupe && !erreurMoi && <p className="note">Recherche du prochain PV…</p>}
      {!f && !occupe && !erreur && <div className="encart"><b>Rien à vérifier pour le moment.</b><br />Vos propres saisies et celles sans photo n&apos;apparaissent pas ici.
        <div className="actions"><button onClick={() => { passes.current = []; void suivant(scrutin); }}>Actualiser</button></div></div>}
      {f && v && <div className={occupe ? 'perime' : ''}>
        <h1 ref={titre} tabIndex={-1}>{f.bureau.nom}, bureau {f.bureau.lettre}</h1>
        <p className="doux">{f.bureau.communeNom} · {f.bureau.code} · {f.scrutin.nom}<br />Saisi par {v.auteur}{v.version > 1 && `, correction ${v.version - 1} : ${v.motif}`}</p>
        <div className="cote large">
          <Visionneuse key={f.bureau.code} photos={f.photos} />
          <div className="decision">
            {v.alertes.length > 0 && <div className="encart alerte"><b>Points d&apos;attention</b><ul>{v.alertes.map((a) => <li key={a}>{LIBELLES[a] ?? a}</li>)}</ul></div>}
            <table className="pv"><tbody>
              {TOTAUX.map(([k, l]) => <tr key={k}><th scope="row">{l}</th><td>{nb(v[k])}</td></tr>)}
              {f.listes.filter((l) => f.voix.some((x) => x.liste === l.id)).map((l) => <tr key={l.id} className="liste-pv"><th scope="row">{l.sigle}</th><td>{nb(f.voix.find((x) => x.liste === l.id)!.voix)}</td></tr>)}
            </tbody></table>
            <p>Le bureau, les chiffres et les signatures correspondent-ils à la photo ?</p>
            {!rejet ? <div className="pied">
              <button className="principal" disabled={occupe} onClick={() => decider('valide')}>Valider</button>
              <button className="secondaire" disabled={occupe} onClick={() => setRejet(true)}>Rejeter</button>
              <button className="secondaire" disabled={occupe} onClick={passer}>Passer</button>
              <p className="doux clavier">Au clavier : V valider, R rejeter, P passer.</p>
            </div> : <form onSubmit={(e) => { e.preventDefault(); void decider('rejete'); }}>
              <div className="champ"><label htmlFor="motif">Motif du rejet</label>
                <div className="choix">{MOTIFS.map((m) => <button type="button" key={m} aria-pressed={motif === m} onClick={() => setMotif(m)}>{m}</button>)}</div>
                <input id="motif" autoFocus value={motif} maxLength={500} onChange={(e) => setMotif(e.target.value)} placeholder="Précisez si besoin" /></div>
              <div className="pied"><button className="principal" disabled={occupe || motif.trim().length < 5}>Confirmer le rejet</button><button type="button" className="secondaire" onClick={() => setRejet(false)}>Annuler</button></div>
              <p className="doux">Le résultat sortira des totaux et le contrôleur devra le refaire.</p>
            </form>}
          </div>
        </div>
      </div>}
    </main>
  );
}
