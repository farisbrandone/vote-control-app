import { Injectable, Logger, OnApplicationShutdown } from '@nestjs/common';
import { Pool, PoolClient, QueryResultRow } from 'pg';

export type Requete = <T extends QueryResultRow = QueryResultRow>(sql: string, params?: unknown[]) => Promise<T[]>;
export type Contexte = { parti?: number; utilisateur?: number; jeton?: Buffer };

const DEV = 'postgres://vote_app:vote_app_dev@127.0.0.1:5460/vote';
if (process.env.NODE_ENV === 'production' && !process.env.DATABASE_URL) throw new Error('DATABASE_URL est obligatoire en production');
export const URL_BASE = process.env.DATABASE_URL ?? DEV;

@Injectable()
export class Db implements OnApplicationShutdown {
  private readonly pool = new Pool({ connectionString: URL_BASE, max: Number(process.env.DB_CONNEXIONS ?? 30) });

  constructor() {
    // Base redémarrée ou réseau coupé : sans cet écouteur, une connexion au repos qui tombe arrêterait toute l'API.
    this.pool.on('error', (e) => new Logger('Base').warn(`Connexion perdue : ${e.message}`));
  }

  query: Requete = async (sql, params = []) => (await this.pool.query(sql, params)).rows as never;

  /** Transaction dont les lignes visibles sont limitées au contexte donné (voir 002_comptes.sql). */
  async dans<R>(ctx: Contexte, fn: (q: Requete) => Promise<R>): Promise<R> {
    const c: PoolClient = await this.pool.connect();
    try {
      await c.query('BEGIN');
      await c.query(`SELECT set_config('app.parti', $1, true), set_config('app.utilisateur', $2, true), set_config('app.jeton', $3, true)`,
        [String(ctx.parti ?? ''), String(ctx.utilisateur ?? ''), ctx.jeton?.toString('hex') ?? '']);
      const r = await fn((async (sql, params = []) => (await c.query(sql, params)).rows) as Requete);
      await c.query('COMMIT');
      return r;
    } catch (e) {
      await c.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      c.release();
    }
  }

  onApplicationShutdown() {
    return this.pool.end();
  }
}
