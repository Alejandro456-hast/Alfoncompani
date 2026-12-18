import { Module } from '@nestjs/common';
import { CajaController } from './caja.controller';
import { CajaService } from './caja.service';
import { GarantiasController } from './garantias.controller';
import { GarantiasService } from './garantias.service';
import { PagosController } from './pagos.controller';
import { PagosService } from './pagos.service';
import { PenalizacionesController } from './penalizaciones.controller';
import { PenalizacionesService } from './penalizaciones.service';
import { PromocionesController } from './promociones.controller';
import { PromocionesService } from './promociones.service';

@Module({
  controllers: [
    CajaController,
    PagosController,
    GarantiasController,
    PromocionesController,
    PenalizacionesController,
  ],
  providers: [
    CajaService,
    PagosService,
    GarantiasService,
    PromocionesService,
    PenalizacionesService,
  ],
  exports: [
    CajaService,
    PagosService,
    GarantiasService,
    PromocionesService,
    PenalizacionesService,
  ],
})
export class FinanzasModule {}
