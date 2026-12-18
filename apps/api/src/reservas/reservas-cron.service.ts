import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { EstadoReserva } from '@alfoncompani/shared';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { PrismaService } from '../prisma/prisma.service';

export interface ResultadoExpiracionHold {
  expiradas: number;
  codigos: string[];
}

@Injectable()
export class ReservasCronService {
  private readonly logger = new Logger(ReservasCronService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoriaService: AuditoriaService,
  ) {}

  /**
   * RN-04: Ejecutado cada 1 minuto para liberar reservas en estado HOLD cuyo
   * expira_hold_en <= NOW(), pasando cabecera y detalle_reservas.estado_bloque a EXPIRADA.
   */
  @Cron(CronExpression.EVERY_MINUTE)
  async ejecutarTareaProgramada(): Promise<void> {
    try {
      const res = await this.expirarReservasHoldVencidas();
      if (res.expiradas > 0) {
        this.logger.log(
          `Cron RN-04: ${res.expiradas} reserva(s) HOLD expiradas automáticamente (${res.codigos.join(', ')})`,
        );
      }
    } catch (error) {
      this.logger.error(
        'Error al ejecutar la expiración automática de reservas HOLD',
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  async expirarReservasHoldVencidas(
    ahora: Date = new Date(),
  ): Promise<ResultadoExpiracionHold> {
    const vencidas = await this.prisma.reserva.findMany({
      where: {
        estado: EstadoReserva.HOLD,
        expiraHoldEn: { lte: ahora },
      },
      select: {
        id: true,
        codigoReserva: true,
        creadoPorId: true,
        expiraHoldEn: true,
      },
    });

    if (vencidas.length === 0) {
      return { expiradas: 0, codigos: [] };
    }

    const codigosExpirados: string[] = [];

    for (const r of vencidas) {
      const expirada = await this.prisma.$transaction(async (tx) => {
        // Verificar dentro de la transacción que siga en HOLD para evitar condición de carrera
        const actualizada = await tx.reserva.updateMany({
          where: {
            id: r.id,
            estado: EstadoReserva.HOLD,
          },
          data: {
            estado: EstadoReserva.EXPIRADA,
          },
        });

        if (actualizada.count === 0) {
          return false;
        }

        await tx.detalleReserva.updateMany({
          where: { reservaId: r.id },
          data: { estadoBloque: EstadoReserva.EXPIRADA },
        });

        return true;
      });

      if (expirada) {
        codigosExpirados.push(r.codigoReserva);

        await this.auditoriaService.registrar({
          usuarioId: r.creadoPorId,
          accion: 'EXPIRAR_HOLD_AUTOMATICO',
          entidad: 'reservas',
          registroId: r.id,
          datosAnteriores: {
            estado: EstadoReserva.HOLD,
            expiraHoldEn: r.expiraHoldEn?.toISOString() ?? null,
          },
          datosNuevos: {
            estado: EstadoReserva.EXPIRADA,
            codigoReserva: r.codigoReserva,
          },
          ipOrigen: 'CRON_SISTEMA',
        });
      }
    }

    return {
      expiradas: codigosExpirados.length,
      codigos: codigosExpirados,
    };
  }
}
