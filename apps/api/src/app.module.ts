import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuditoriaInterceptor } from './auditoria/auditoria.interceptor';
import { AuditoriaModule } from './auditoria/auditoria.module';
import { AuthModule } from './auth/auth.module';
import { PrismaExceptionFilter } from './common/filters/prisma-exception.filter';
import { ContratosModule } from './contratos/contratos.module';
import { FinanzasModule } from './finanzas/finanzas.module';
import { InfraestructuraModule } from './infraestructura/infraestructura.module';
import { PrismaModule } from './prisma/prisma.module';
import { ReservasModule } from './reservas/reservas.module';
import { SaludController } from './salud.controller';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    ScheduleModule.forRoot(),
    ThrottlerModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        errorMessage:
          'Demasiadas solicitudes desde esta dirección. Intente nuevamente en unos instantes.',
        throttlers: [
          {
            name: 'default',
            ttl: Number(configService.get('THROTTLE_TTL_MS') ?? 60000),
            limit: Number(configService.get('THROTTLE_LIMIT') ?? 60),
          },
        ],
      }),
    }),
    PrismaModule,
    AuditoriaModule,
    AuthModule,
    InfraestructuraModule,
    ReservasModule,
    ContratosModule,
    FinanzasModule,
  ],
  controllers: [SaludController],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_FILTER,
      useClass: PrismaExceptionFilter,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: AuditoriaInterceptor,
    },
  ],
})
export class AppModule {}
