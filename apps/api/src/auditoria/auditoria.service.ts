import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type {
  ListaPaginadaDto,
  RegistroAuditoriaDto,
} from '@alfoncompani/shared';
import { PrismaService } from '../prisma/prisma.service';
import type { ConsultarAuditoriaDto } from './dto/consultar-auditoria.dto';

export interface RegistrarAuditoriaInput {
  usuarioId: number;
  accion: string;
  entidad: string;
  registroId: string | number;
  datosAnteriores?: Record<string, unknown> | null;
  datosNuevos?: Record<string, unknown> | null;
  ipOrigen?: string | null;
}

const CAMPOS_SENSIBLES = new Set([
  'password',
  'passwordHash',
  'password_hash',
  'contrasena',
  'contraseña',
  'accessToken',
  'access_token',
  'refreshToken',
  'token',
]);

@Injectable()
export class AuditoriaService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Registra un evento inmutable en bitacora_auditoria.
   * Sanitiza campos sensibles y serializa BigInt -> string al retornar.
   */
  async registrar(
    input: RegistrarAuditoriaInput,
  ): Promise<RegistroAuditoriaDto> {
    const datosAnterioresSanitizados = input.datosAnteriores
      ? (this.sanitizarObjeto(input.datosAnteriores) as Prisma.InputJsonValue)
      : undefined;
    const datosNuevosSanitizados = input.datosNuevos
      ? (this.sanitizarObjeto(input.datosNuevos) as Prisma.InputJsonValue)
      : undefined;

    const creado = await this.prisma.bitacoraAuditoria.create({
      data: {
        usuarioId: input.usuarioId,
        accion: input.accion.slice(0, 50),
        entidad: input.entidad.slice(0, 60),
        registroId: String(input.registroId).slice(0, 60),
        datosAnteriores: datosAnterioresSanitizados,
        datosNuevos: datosNuevosSanitizados,
        ipOrigen: input.ipOrigen ? input.ipOrigen.slice(0, 45) : null,
      },
      include: {
        usuario: {
          select: {
            id: true,
            nombreCompleto: true,
            correo: true,
          },
        },
      },
    });

    return this.serializarRegistro(creado);
  }

  /**
   * Lista registros de la bitácora con filtros y paginación.
   * La bitácora es estrictamente inmutable (solo lectura y alta).
   */
  async listar(
    filtros: ConsultarAuditoriaDto,
  ): Promise<ListaPaginadaDto<RegistroAuditoriaDto>> {
    const pagina = filtros.pagina ?? 1;
    const limite = filtros.limite ?? 20;
    const skip = (pagina - 1) * limite;

    const where: Prisma.BitacoraAuditoriaWhereInput = {};
    if (filtros.entidad) {
      where.entidad = filtros.entidad;
    }
    if (filtros.accion) {
      where.accion = filtros.accion;
    }
    if (filtros.usuarioId) {
      where.usuarioId = filtros.usuarioId;
    }
    if (filtros.desde || filtros.hasta) {
      where.creadoEn = {};
      if (filtros.desde) {
        where.creadoEn.gte = new Date(filtros.desde);
      }
      if (filtros.hasta) {
        where.creadoEn.lte = new Date(filtros.hasta);
      }
    }

    const [registros, total] = await Promise.all([
      this.prisma.bitacoraAuditoria.findMany({
        where,
        orderBy: { id: 'desc' },
        skip,
        take: limite,
        include: {
          usuario: {
            select: {
              id: true,
              nombreCompleto: true,
              correo: true,
            },
          },
        },
      }),
      this.prisma.bitacoraAuditoria.count({ where }),
    ]);

    return {
      datos: registros.map((r) => this.serializarRegistro(r)),
      total,
      pagina,
      limite,
    };
  }

  async obtenerPorId(idTexto: string): Promise<RegistroAuditoriaDto> {
    if (!/^\d+$/.test(idTexto)) {
      throw new BadRequestException(
        'El identificador del registro de auditoría debe ser un entero positivo.',
      );
    }

    const idBigInt = BigInt(idTexto);
    const registro = await this.prisma.bitacoraAuditoria.findUnique({
      where: { id: idBigInt },
      include: {
        usuario: {
          select: {
            id: true,
            nombreCompleto: true,
            correo: true,
          },
        },
      },
    });

    if (!registro) {
      throw new NotFoundException(
        `No se encontró el registro de auditoría con ID ${idTexto}.`,
      );
    }

    return this.serializarRegistro(registro);
  }

  private serializarRegistro(registro: {
    id: bigint;
    usuarioId: number;
    accion: string;
    entidad: string;
    registroId: string;
    datosAnteriores: Prisma.JsonValue | null;
    datosNuevos: Prisma.JsonValue | null;
    ipOrigen: string | null;
    creadoEn: Date;
    usuario?: {
      id: number;
      nombreCompleto: string;
      correo: string;
    };
  }): RegistroAuditoriaDto {
    return {
      id: registro.id.toString(),
      usuarioId: registro.usuarioId,
      usuario: registro.usuario,
      accion: registro.accion,
      entidad: registro.entidad,
      registroId: registro.registroId,
      datosAnteriores:
        (registro.datosAnteriores as Record<string, unknown> | null) ?? null,
      datosNuevos:
        (registro.datosNuevos as Record<string, unknown> | null) ?? null,
      ipOrigen: registro.ipOrigen,
      creadoEn: registro.creadoEn.toISOString(),
    };
  }

  sanitizarObjeto(valor: unknown): unknown {
    if (valor === null || valor === undefined) {
      return null;
    }
    if (typeof valor === 'bigint') {
      return valor.toString();
    }
    if (valor instanceof Date) {
      return valor.toISOString();
    }
    if (Array.isArray(valor)) {
      return valor.map((item) => this.sanitizarObjeto(item));
    }
    if (typeof valor === 'object') {
      const resultado: Record<string, unknown> = {};
      for (const [clave, val] of Object.entries(
        valor as Record<string, unknown>,
      )) {
        if (CAMPOS_SENSIBLES.has(clave)) {
          continue;
        }
        resultado[clave] = this.sanitizarObjeto(val);
      }
      return resultado;
    }
    return valor;
  }
}
