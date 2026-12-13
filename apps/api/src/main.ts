import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from './app.module';

async function main() {
  // forceCloseConnections : sinon l'arrêt attendrait la fin des flux en direct (10 min).
  // Le site web relaie /api vers ce serveur : même origine, donc pas de CORS à ouvrir.
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter({ trustProxy: process.env.TRUST_PROXY ?? 'loopback', forceCloseConnections: true }));
  // Photos de PV, compressées par le téléphone avant l'envoi.
  app.useBodyParser('image/jpeg', { bodyLimit: 4 * 1024 * 1024 });
  app.enableShutdownHooks();
  await app.listen(Number(process.env.PORT ?? 4100), process.env.HOST ?? '127.0.0.1');
}
void main();
