import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { InfraestructuraModule } from '../infraestructura/infraestructura.module';
import { ReservasCronService } from './reservas-cron.service';
import { ReservasController } from './reservas.controller';
import { ReservasService } from './reservas.service';

@Module({
  imports: [AuthModule, InfraestructuraModule],
  controllers: [ReservasController],
  providers: [ReservasService, ReservasCronService],
  exports: [ReservasService, ReservasCronService],
})
export class ReservasModule {}
