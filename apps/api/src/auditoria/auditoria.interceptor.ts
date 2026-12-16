import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { from, Observable } from 'rxjs';
import { mergeMap } from 'rxjs/operators';
import { AUDITAR_KEY, type AuditarOpciones } from './auditoria.decorators';
import { AuditoriaService } from './auditoria.service';

interface RequestConUsuario extends Request {
  user?: {
    id: number;
  };
}

@Injectable()
export class AuditoriaInterceptor implements NestInterceptor {
  private readonly logger = new Logger(AuditoriaInterceptor.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly auditoriaService: AuditoriaService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const opciones = this.reflector.getAllAndOverride<AuditarOpciones>(
      AUDITAR_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!opciones) {
      return next.handle();
    }

    const request = context.switchToHttp().getRequest<RequestConUsuario>();

    return next.handle().pipe(
      mergeMap((respuesta: unknown) =>
        from(this.registrarDesdeRespuesta(request, opciones, respuesta)),
      ),
    );
  }

  private async registrarDesdeRespuesta(
    request: RequestConUsuario,
    opciones: AuditarOpciones,
    respuesta: unknown,
  ): Promise<unknown> {
    try {
      const usuarioId = request.user?.id;
      if (!usuarioId) {
        return respuesta;
      }

      const registroId = this.extraerRegistroId(request, respuesta);
      const ipOrigen = this.extraerIp(request);

      const datosNuevos =
        respuesta && typeof respuesta === 'object'
          ? (respuesta as Record<string, unknown>)
          : request.body && typeof request.body === 'object'
            ? (request.body as Record<string, unknown>)
            : null;

      await this.auditoriaService.registrar({
        usuarioId,
        accion: opciones.accion,
        entidad: opciones.entidad,
        registroId,
        datosNuevos,
        ipOrigen,
      });
    } catch (error) {
      this.logger.error(
        `No se pudo registrar auditoría automática (${opciones.accion} ${opciones.entidad})`,
        error instanceof Error ? error.stack : String(error),
      );
    }

    return respuesta;
  }

  private extraerRegistroId(
    request: RequestConUsuario,
    respuesta: unknown,
  ): string {
    if (request.params && typeof request.params.id === 'string') {
      return request.params.id;
    }
    if (respuesta && typeof respuesta === 'object') {
      const obj = respuesta as Record<string, unknown>;
      if (obj.id !== undefined && obj.id !== null) {
        return String(obj.id);
      }
      if (
        obj.usuario &&
        typeof obj.usuario === 'object' &&
        (obj.usuario as Record<string, unknown>).id !== undefined
      ) {
        return String((obj.usuario as Record<string, unknown>).id);
      }
    }
    return 'N/A';
  }

  private extraerIp(request: RequestConUsuario): string | null {
    const forwarded = request.headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.length > 0) {
      return forwarded.split(',')[0].trim();
    }
    return request.ip ?? request.socket?.remoteAddress ?? null;
  }
}
