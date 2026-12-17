import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type {
  BloqueoMantenimientoDto,
  ConflictoReservaBloqueoDto,
  RespuestaMutacionBloqueoDto,
} from '@alfoncompani/shared';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { PrismaService } from '../prisma/prisma.service';
import type {
  ActualizarBloqueoDto,
  CrearBloqueoDto,
  FiltrarBloqueosDto,
} from './dto/bloqueo.dto';

interface FilaConflictoSql {
  detalleReservaId: number;
  reservaId: number;
  codigoReserva: string;
  estadoReserva: string;
  estadoBloque: string;
  fechaInicio: Date;
  fechaFin: Date;
  fechaFinConBuffer: Date;
  clienteId: number;
  clienteNombre: string;
  clienteCorreo: string;
  clienteTelefono: string;
}

@Injectable()
export class BloqueosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoriaService: AuditoriaService,
  ) {}

  async listarBloqueos(
    filtros: FiltrarBloqueosDto,
  ): Promise<BloqueoMantenimientoDto[]> {
    const where: Prisma.BloqueoMantenimientoWhereInput = {};
    if (filtros.espacioId) {
      where.espacioId = filtros.espacioId;
    }
    if (filtros.soloActivos) {
      where.activo = true;
    }

    const bloqueos = await this.prisma.bloqueoMantenimiento.findMany({
      where,
      orderBy: [{ activo: 'desc' }, { fechaInicio: 'desc' }, { id: 'desc' }],
      include: {
        espacio: { select: { nombre: true } },
        creadoPor: { select: { nombreCompleto: true } },
      },
    });

    return bloqueos.map((b) => this.mapearBloqueo(b));
  }

  async crearBloqueo(
    dto: CrearBloqueoDto,
    actorId: number,
    ipOrigen?: string | null,
  ): Promise<RespuestaMutacionBloqueoDto> {
    const inicio = new Date(dto.fechaInicio);
    const fin = new Date(dto.fechaFin);
    this.validarRangoFechas(inicio, fin);

    const espacio = await this.prisma.espacio.findUnique({
      where: { id: dto.espacioId },
    });
    if (!espacio) {
      throw new NotFoundException(
        `No se encontró el espacio con ID ${dto.espacioId}.`,
      );
    }

    const activo = dto.activo ?? true;

    if (activo) {
      await this.verificarSinBloqueoActivoSolapado(
        dto.espacioId,
        espacio.nombre,
        inicio,
        fin,
      );
    }

    const creado = await this.prisma.bloqueoMantenimiento.create({
      data: {
        espacioId: dto.espacioId,
        creadoPorId: actorId,
        motivo: dto.motivo,
        fechaInicio: inicio,
        fechaFin: fin,
        activo,
      },
      include: {
        espacio: { select: { nombre: true } },
        creadoPor: { select: { nombreCompleto: true } },
      },
    });

    const conflictosReservas = activo
      ? await this.buscarConflictosConReservas(dto.espacioId, inicio, fin)
      : [];

    const bloqueoDto = this.mapearBloqueo(creado);

    await this.auditoriaService.registrar({
      usuarioId: actorId,
      accion: 'CREAR_BLOQUEO',
      entidad: 'bloqueos_mantenimiento',
      registroId: creado.id,
      datosNuevos: {
        ...bloqueoDto,
        reservasAfectadas: conflictosReservas.length,
      },
      ipOrigen: ipOrigen ?? null,
    });

    const mensaje =
      conflictosReservas.length > 0
        ? `Bloqueo registrado con ALERTA: existen ${conflictosReservas.length} reserva(s) activa(s) solapadas en ese horario.`
        : 'Bloqueo de mantenimiento registrado correctamente.';

    return {
      mensaje,
      bloqueo: bloqueoDto,
      tieneConflictos: conflictosReservas.length > 0,
      conflictosReservas,
    };
  }

  async actualizarBloqueo(
    id: number,
    dto: ActualizarBloqueoDto,
    actorId: number,
    ipOrigen?: string | null,
  ): Promise<RespuestaMutacionBloqueoDto> {
    const actual = await this.prisma.bloqueoMantenimiento.findUnique({
      where: { id },
      include: {
        espacio: { select: { nombre: true } },
        creadoPor: { select: { nombreCompleto: true } },
      },
    });
    if (!actual) {
      throw new NotFoundException(
        `No se encontró el bloqueo de mantenimiento con ID ${id}.`,
      );
    }

    const inicioFinal = dto.fechaInicio
      ? new Date(dto.fechaInicio)
      : actual.fechaInicio;
    const finFinal = dto.fechaFin ? new Date(dto.fechaFin) : actual.fechaFin;
    this.validarRangoFechas(inicioFinal, finFinal);

    const espacioIdFinal = dto.espacioId ?? actual.espacioId;
    if (dto.espacioId !== undefined && dto.espacioId !== actual.espacioId) {
      const espacio = await this.prisma.espacio.findUnique({
        where: { id: dto.espacioId },
      });
      if (!espacio) {
        throw new NotFoundException(
          `No se encontró el espacio con ID ${dto.espacioId}.`,
        );
      }
    }

    const activoFinal = dto.activo ?? actual.activo;
    if (activoFinal) {
      await this.verificarSinBloqueoActivoSolapado(
        espacioIdFinal,
        actual.espacio.nombre,
        inicioFinal,
        finFinal,
        id,
      );
    }

    const actualizado = await this.prisma.bloqueoMantenimiento.update({
      where: { id },
      data: {
        ...(dto.espacioId !== undefined ? { espacioId: dto.espacioId } : {}),
        ...(dto.motivo !== undefined ? { motivo: dto.motivo } : {}),
        ...(dto.fechaInicio !== undefined ? { fechaInicio: inicioFinal } : {}),
        ...(dto.fechaFin !== undefined ? { fechaFin: finFinal } : {}),
        ...(dto.activo !== undefined ? { activo: dto.activo } : {}),
      },
      include: {
        espacio: { select: { nombre: true } },
        creadoPor: { select: { nombreCompleto: true } },
      },
    });

    const conflictosReservas = actualizado.activo
      ? await this.buscarConflictosConReservas(
          espacioIdFinal,
          actualizado.fechaInicio,
          actualizado.fechaFin,
        )
      : [];

    const anteriorDto = this.mapearBloqueo(actual);
    const bloqueoDto = this.mapearBloqueo(actualizado);

    await this.auditoriaService.registrar({
      usuarioId: actorId,
      accion: 'ACTUALIZAR_BLOQUEO',
      entidad: 'bloqueos_mantenimiento',
      registroId: id,
      datosAnteriores: anteriorDto as unknown as Record<string, unknown>,
      datosNuevos: {
        ...bloqueoDto,
        reservasAfectadas: conflictosReservas.length,
      },
      ipOrigen: ipOrigen ?? null,
    });

    const mensaje =
      conflictosReservas.length > 0
        ? `Bloqueo actualizado con ALERTA: existen ${conflictosReservas.length} reserva(s) activa(s) afectadas.`
        : 'Bloqueo de mantenimiento actualizado correctamente.';

    return {
      mensaje,
      bloqueo: bloqueoDto,
      tieneConflictos: conflictosReservas.length > 0,
      conflictosReservas,
    };
  }

  async desactivarBloqueo(
    id: number,
    actorId: number,
    ipOrigen?: string | null,
  ): Promise<RespuestaMutacionBloqueoDto> {
    const actual = await this.prisma.bloqueoMantenimiento.findUnique({
      where: { id },
      include: {
        espacio: { select: { nombre: true } },
        creadoPor: { select: { nombreCompleto: true } },
      },
    });
    if (!actual) {
      throw new NotFoundException(
        `No se encontró el bloqueo de mantenimiento con ID ${id}.`,
      );
    }

    const actualizado = await this.prisma.bloqueoMantenimiento.update({
      where: { id },
      data: { activo: false },
      include: {
        espacio: { select: { nombre: true } },
        creadoPor: { select: { nombreCompleto: true } },
      },
    });

    const anteriorDto = this.mapearBloqueo(actual);
    const bloqueoDto = this.mapearBloqueo(actualizado);

    await this.auditoriaService.registrar({
      usuarioId: actorId,
      accion: 'DESACTIVAR_BLOQUEO',
      entidad: 'bloqueos_mantenimiento',
      registroId: id,
      datosAnteriores: anteriorDto as unknown as Record<string, unknown>,
      datosNuevos: bloqueoDto as unknown as Record<string, unknown>,
      ipOrigen: ipOrigen ?? null,
    });

    return {
      mensaje: 'Bloqueo de mantenimiento desactivado correctamente.',
      bloqueo: bloqueoDto,
      tieneConflictos: false,
      conflictosReservas: [],
    };
  }

  private async verificarSinBloqueoActivoSolapado(
    espacioId: number,
    espacioNombre: string,
    inicio: Date,
    fin: Date,
    excluirId?: number,
  ): Promise<void> {
    const solapado = await this.prisma.bloqueoMantenimiento.findFirst({
      where: {
        espacioId,
        activo: true,
        ...(excluirId !== undefined ? { id: { not: excluirId } } : {}),
        fechaInicio: { lt: fin },
        fechaFin: { gt: inicio },
      },
      orderBy: { fechaInicio: 'asc' },
    });

    if (solapado) {
      throw new ConflictException(
        `Ya existe un bloqueo de mantenimiento activo (#${solapado.id}) para "${espacioNombre}" que se solapa con el horario seleccionado (${solapado.motivo}).`,
      );
    }
  }

  private validarRangoFechas(inicio: Date, fin: Date): void {
    if (Number.isNaN(inicio.getTime()) || Number.isNaN(fin.getTime())) {
      throw new BadRequestException(
        'Las fechas del bloqueo no tienen un formato ISO-8601 válido.',
      );
    }
    if (inicio.getTime() >= fin.getTime()) {
      throw new BadRequestException(
        'La fecha de inicio del bloqueo debe ser estrictamente anterior a la fecha de finalización.',
      );
    }
  }

  /**
   * Consulta directamente la columna generada `rango_efectivo` (tstzrange) en PostgreSQL 17
   * aprovechando el operador de solapamiento `&&` para detectar reservas activas afectadas.
   */
  private async buscarConflictosConReservas(
    espacioId: number,
    inicio: Date,
    fin: Date,
  ): Promise<ConflictoReservaBloqueoDto[]> {
    const filas = await this.prisma.$queryRaw<FilaConflictoSql[]>`
      SELECT
        dr.id AS "detalleReservaId",
        dr.reserva_id AS "reservaId",
        r.codigo_reserva AS "codigoReserva",
        r.estado AS "estadoReserva",
        dr.estado_bloque AS "estadoBloque",
        dr.fecha_inicio AS "fechaInicio",
        dr.fecha_fin AS "fechaFin",
        dr.fecha_fin_con_buffer AS "fechaFinConBuffer",
        u.id AS "clienteId",
        u.nombre_completo AS "clienteNombre",
        u.correo AS "clienteCorreo",
        u.telefono AS "clienteTelefono"
      FROM detalle_reservas dr
      INNER JOIN reservas r ON r.id = dr.reserva_id
      INNER JOIN usuarios u ON u.id = r.cliente_id
      WHERE dr.espacio_id = ${espacioId}
        AND dr.estado_bloque IN ('HOLD', 'CONFIRMADA', 'EN_CURSO')
        AND dr.rango_efectivo && tstzrange(${inicio}::timestamptz, ${fin}::timestamptz, '[)')
      ORDER BY dr.fecha_inicio ASC;
    `;

    return filas.map((f) => ({
      detalleReservaId: f.detalleReservaId,
      reservaId: f.reservaId,
      codigoReserva: f.codigoReserva,
      estadoReserva: f.estadoReserva,
      estadoBloque: f.estadoBloque,
      fechaInicio: new Date(f.fechaInicio).toISOString(),
      fechaFin: new Date(f.fechaFin).toISOString(),
      fechaFinConBuffer: new Date(f.fechaFinConBuffer).toISOString(),
      cliente: {
        id: f.clienteId,
        nombreCompleto: f.clienteNombre,
        correo: f.clienteCorreo,
        telefono: f.clienteTelefono,
      },
    }));
  }

  private mapearBloqueo(b: {
    id: number;
    espacioId: number;
    creadoPorId: number;
    motivo: string;
    fechaInicio: Date;
    fechaFin: Date;
    activo: boolean;
    espacio?: { nombre: string };
    creadoPor?: { nombreCompleto: string };
  }): BloqueoMantenimientoDto {
    return {
      id: b.id,
      espacioId: b.espacioId,
      espacioNombre: b.espacio?.nombre,
      creadoPorId: b.creadoPorId,
      creadoPorNombre: b.creadoPor?.nombreCompleto,
      motivo: b.motivo,
      fechaInicio: b.fechaInicio.toISOString(),
      fechaFin: b.fechaFin.toISOString(),
      activo: b.activo,
    };
  }
}
