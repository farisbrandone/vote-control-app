import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Garde } from './acces';
import { ComptesController } from './comptes.controller';
import { Db } from './db';
import { Flux } from './flux';
import { IncidentsController } from './incidents.controller';
import { PartiController } from './parti.controller';
import { PlateformeController } from './plateforme.controller';
import { PublicController } from './public.controller';
import { RecoursController } from './recours.controller';
import { ReferentielController } from './referentiel.controller';
import { SaisieController } from './saisie.controller';
import { Stockage } from './stockage';
import { TerrainController } from './terrain.controller';
import { TotauxController } from './totaux.controller';
import { VerificationController } from './verification.controller';

@Module({
  controllers: [ReferentielController, ComptesController, PlateformeController, PartiController, SaisieController, TotauxController, VerificationController, IncidentsController, RecoursController, PublicController, TerrainController],
  providers: [Db, Stockage, Flux, ComptesController, TotauxController, { provide: APP_GUARD, useClass: Garde }],
})
export class AppModule {}
