import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { BloqueosController } from './bloqueos.controller';
import { BloqueosService } from './bloqueos.service';
import { CotizadorService } from './cotizador.service';
import { EspaciosController } from './espacios.controller';
import { EspaciosService } from './espacios.service';
import { RecursosController } from './recursos.controller';
import { RecursosService } from './recursos.service';
import { TarifasController } from './tarifas.controller';
import { TarifasService } from './tarifas.service';

@Module({
  imports: [AuthModule],
  controllers: [
    EspaciosController,
    TarifasController,
    RecursosController,
    BloqueosController,
  ],
  providers: [
    EspaciosService,
    TarifasService,
    CotizadorService,
    RecursosService,
    BloqueosService,
  ],
  exports: [
    CotizadorService,
    EspaciosService,
    RecursosService,
    BloqueosService,
  ],
})
export class InfraestructuraModule {}
