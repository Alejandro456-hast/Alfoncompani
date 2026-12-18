import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpStatus,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Response } from 'express';

@Catch(
  Prisma.PrismaClientKnownRequestError,
  Prisma.PrismaClientUnknownRequestError,
)
export class PrismaExceptionFilter implements ExceptionFilter {
  catch(
    exception:
      | Prisma.PrismaClientKnownRequestError
      | Prisma.PrismaClientUnknownRequestError,
    host: ArgumentsHost,
  ): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();

    // Detección de violación de exclusión GiST (PostgreSQL 23P01 — RNF-01)
    if (this.esViolacionExclusion23P01(exception)) {
      response.status(HttpStatus.CONFLICT).json({
        statusCode: HttpStatus.CONFLICT,
        error: 'Conflict',
        codigoPg: '23P01',
        message:
          'El horario seleccionado se solapa con una reserva activa en ese espacio (incluyendo el margen de limpieza).',
      });
      return;
    }

    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      const codigoMeta = this.obtenerCodigoPg(exception);

      if (exception.code === 'P2002' || codigoMeta === '23505') {
        const esTurnoDuplicado = exception.message.includes(
          'uq_turno_abierto_por_operador',
        );
        const campos = Array.isArray(exception.meta?.target)
          ? (exception.meta.target as string[]).join(', ')
          : undefined;
        const mensaje = esTurnoDuplicado
          ? 'El operador ya cuenta con un turno de caja ABIERTO. Debe cerrarlo antes de abrir uno nuevo (RN-07).'
          : campos
            ? `Ya existe un registro con el mismo valor en: ${campos}.`
            : 'El registro incumple una restricción de unicidad en la base de datos.';

        response.status(HttpStatus.CONFLICT).json({
          statusCode: HttpStatus.CONFLICT,
          error: 'Conflict',
          codigoPg: '23505',
          message: mensaje,
        });
        return;
      }

      if (codigoMeta === '23514') {
        response.status(HttpStatus.BAD_REQUEST).json({
          statusCode: HttpStatus.BAD_REQUEST,
          error: 'Bad Request',
          codigoPg: '23514',
          message:
            'Los datos enviados incumplen una restricción de integridad en la base de datos.',
        });
        return;
      }

      if (exception.code === 'P2003') {
        response.status(HttpStatus.BAD_REQUEST).json({
          statusCode: HttpStatus.BAD_REQUEST,
          error: 'Bad Request',
          message:
            'La operación referencia un registro relacionado que no existe o no puede modificarse.',
        });
        return;
      }

      if (exception.code === 'P2025') {
        response.status(HttpStatus.NOT_FOUND).json({
          statusCode: HttpStatus.NOT_FOUND,
          error: 'Not Found',
          message: 'El registro solicitado no fue encontrado.',
        });
        return;
      }
    }

    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      error: 'Internal Server Error',
      message: 'Error inesperado al procesar la operación en la base de datos.',
    });
  }

  private obtenerCodigoPg(
    exception: Prisma.PrismaClientKnownRequestError,
  ): string | undefined {
    const meta = exception.meta as Record<string, unknown> | undefined;
    if (!meta) return undefined;
    if (typeof meta.code === 'string') return meta.code;
    return undefined;
  }

  private esViolacionExclusion23P01(
    exception:
      | Prisma.PrismaClientKnownRequestError
      | Prisma.PrismaClientUnknownRequestError,
  ): boolean {
    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (this.obtenerCodigoPg(exception) === '23P01') return true;
    }
    const msg = exception.message ?? '';
    return (
      msg.includes('23P01') ||
      msg.includes('no_solapamiento_espacio_activo') ||
      msg.includes('exclusion constraint')
    );
  }
}
