import { Injectable } from '@nestjs/common';
import { createReadStream } from 'node:fs';
import { mkdir, open, readFile, unlink } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';

/** Photos sur disque, hors du dossier public. Seule classe à remplacer pour passer à un stockage S3. */
@Injectable()
export class Stockage {
  private readonly racine = resolve(process.env.PHOTOS_DIR ?? 'data/photos');

  async ecrire(cle: string, contenu: Buffer) {
    const f = this.chemin(cle);
    await mkdir(dirname(f), { recursive: true });
    const h = await open(f, 'wx', 0o600);
    // Sur le disque avant de confirmer : le téléphone efface ensuite son exemplaire.
    try { await h.writeFile(contenu); await h.sync(); } finally { await h.close(); }
  }
  lire(cle: string) { return createReadStream(this.chemin(cle)); }
  contenu(cle: string) { return readFile(this.chemin(cle)); }
  effacer(cle: string) { return unlink(this.chemin(cle)).catch(() => {}); }

  private chemin(cle: string) {
    const f = resolve(this.racine, cle);
    if (!f.startsWith(this.racine + sep)) throw new Error('Clé de photo invalide');
    return f;
  }
}
