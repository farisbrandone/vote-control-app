import { BeforeApplicationShutdown, Injectable, OnModuleInit } from '@nestjs/common';
import { Client } from 'pg';
import { Subject } from 'rxjs';
import { URL_BASE } from './db';

/**
 * Relaie les notifications PostgreSQL « saisie » : le message ne contient que le numéro du parti, jamais de résultat.
 * Passer par la base permet de faire tourner plusieurs instances de l'API.
 */
@Injectable()
export class Flux implements OnModuleInit, BeforeApplicationShutdown {
  readonly saisies = new Subject<number>();
  /** Totaux en mémoire à refaire : immédiat pour cette instance, via la base pour les autres. 0 = tous les partis. */
  readonly perimes = new Subject<number>();
  private client?: Client;
  private arret = false;

  onModuleInit() { void this.ecouter(); }

  private readonly prevus = new Set<number>();
  /**
   * À appeler APRÈS l'enregistrement, jamais dans sa transaction : NOTIFY y poserait un verrou commun à toute la base
   * et les envois passeraient un par un. Les annonces d'un même parti sont regroupées par demi-seconde.
   */
  annoncer(parti: number) {
    this.perimes.next(parti);
    if (this.prevus.has(parti)) return;
    this.prevus.add(parti);
    setTimeout(() => {
      this.prevus.delete(parti);
      // Sans attendre le disque : perdre une annonce ne perd aucun résultat, les écrans se rafraîchissent aussi chaque minute.
      this.client?.query(`BEGIN; SET LOCAL synchronous_commit = off; SELECT pg_notify('saisie', '${Number(parti)}'); COMMIT`).catch(() => {});
    }, 500);
  }

  private diffuser(parti: number) { this.perimes.next(parti); this.saisies.next(parti); }

  private async ecouter() {
    if (this.arret) return;
    const c = new Client({ connectionString: URL_BASE });
    this.client = c;
    let fini = false;
    const relancer = () => { if (fini) return; fini = true; c.end().catch(() => {}); setTimeout(() => void this.ecouter(), 2000).unref(); };
    c.on('error', relancer); c.on('end', relancer);
    c.on('notification', (m) => this.diffuser(Number(m.payload)));
    try { await c.connect(); await c.query('LISTEN saisie'); this.diffuser(0); } catch { relancer(); }
  }
  async beforeApplicationShutdown() { this.arret = true; this.saisies.complete(); await this.client?.end().catch(() => {}); }
}
