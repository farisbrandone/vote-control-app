import type { NextConfig } from 'next';
import { join } from 'node:path';

const config: NextConfig = {
  // Image Docker : serveur autonome, sans node_modules complet.
  ...(process.env.STANDALONE && { output: 'standalone' as const, outputFileTracingRoot: join(__dirname, '../..') }),
  poweredByHeader: false,
  // La démonstration a sa propre compilation, à côté de celle de l'appli.
  distDir: process.env.DIST_DIR ?? '.next',
  transpilePackages: ['@vote/commun'],
  // L'API est servie sous la même origine : cookies de session sans CORS.
  rewrites: async () => [{ source: '/api/:chemin*', destination: `${process.env.API_URL ?? 'http://127.0.0.1:4100'}/:chemin*` }],
};
export default config;
