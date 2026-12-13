/**
 * Réponses publiques gardées 30 s, déjà converties en texte : un seul calcul et une seule conversion
 * servent tous les visiteurs, quel que soit leur nombre.
 */
export class Memoire {
  private readonly m = new Map<string, { le: number; p: Promise<string> }>();
  constructor(private readonly duree = 30_000, private readonly max = 5000) {}

  lire(cle: string, calculer: () => Promise<unknown>): Promise<string> {
    const x = this.m.get(cle);
    if (x && Date.now() - x.le < this.duree) return x.p;
    if (this.m.size >= this.max) this.m.clear();
    const n = { le: Date.now(), p: calculer().then((d) => JSON.stringify(d)) };
    this.m.set(cle, n);
    n.p.catch(() => { if (this.m.get(cle) === n) this.m.delete(cle); });
    return n.p;
  }
  vider() { this.m.clear(); }
}
