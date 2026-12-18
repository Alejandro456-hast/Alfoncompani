import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  EstadoReserva,
  EstadoUsuario,
  MAX_STRIKES_SIN_RESTRICCION,
  MotivoPenalizacion,
  type PenalizacionDto,
} from '@alfoncompani/shared';
import { AuditoriaService } from '../auditoria/auditoria.service';
import type { UsuarioAutenticado } from '../auth/interfaces/usuario-autenticado.interface';
import { redondearBs } from '../infraestructura/utils/tiempo-lapaz.util';
import { PrismaService } from '../prisma/prisma.service';
import type {
  CrearPenalizacionDto,
  ResolverPenalizacionDto,
} from './dto/promociones-penalizaciones.dto';

const INCLUDE_PENALIZACION = {
  usuario: {
    select: {
      id: true,
      ciNit: true,
      nombreCompleto: true,
      correo: true,
      strikesAcumulados: true,
      estado: true,
    },
  },
  reserva: {
    select: {
      id: true,
      codigoReserva: true,
      estado: true,
    },
  },
  registradoPor: {
    select: {
      id: true,
      nombreCompleto: true,
    },
  },
} satisfies Prisma.PenalizacionInclude;

type PenalizacionHidratada = Prisma.PenalizacionGetPayload<{
  include: typeof INCLUDE_PENALIZACION;
}>;

@Injectable()
export class PenalizacionesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoriaService: AuditoriaService,
  ) {}

  async registrarPenalizacion(
    dto: CrearPenalizacionDto,
    actor: UsuarioAutenticado,
    ipOrigen?: string | null,
  ): Promise<PenalizacionDto> {
    const puntosStrike = dto.puntosStrike ?? 1;
    const multaBs = redondearBs(dto.multaBs ?? 0);

    const resultado = await this.prisma.$transaction(async (tx) => {
      const reserva = await tx.reserva.findUnique({
        where: { id: dto.reservaId },
        include: { cliente: true },
      });

      if (!reserva) {
        throw new NotFoundException(
          `No se encontró la reserva con ID ${dto.reservaId}.`,
        );
      }

      if (
        dto.motivo === MotivoPenalizacion.NO_SHOW &&
        [
          EstadoReserva.HOLD,
          EstadoReserva.CONFIRMADA,
          EstadoReserva.PEND_APROB_ADMIN,
        ].includes(reserva.estado as EstadoReserva)
      ) {
        await tx.detalleReserva.updateMany({
          where: { reservaId: reserva.id },
          data: { estadoBloque: EstadoReserva.NO_SHOW },
        });
        await tx.reserva.update({
          where: { id: reserva.id },
          data: {
            estado: EstadoReserva.NO_SHOW,
            expiraHoldEn: null,
          },
        });
      }

      const creada = await tx.penalizacion.create({
        data: {
          usuarioId: reserva.clienteId,
          reservaId: reserva.id,
          registradoPorId: actor.id,
          motivo: dto.motivo,
          puntosStrike,
          multaBs,
          resuelta: false,
        },
      });

      const { strikesActivos, estadoUsuarioFinal } =
        await this.recalcularStrikesUsuario(tx, reserva.clienteId);

      const hidratada = await tx.penalizacion.findUniqueOrThrow({
        where: { id: creada.id },
        include: INCLUDE_PENALIZACION,
      });

      return {
        hidratada,
        strikesAnteriores: reserva.cliente.strikesAcumulados,
        strikesActivos,
        estadoUsuarioFinal,
      };
    });

    await this.auditoriaService.registrar({
      usuarioId: actor.id,
      accion: 'REGISTRAR_PENALIZACION',
      entidad: 'penalizaciones',
      registroId: resultado.hidratada.id,
      datosAnteriores: {
        strikesAcumulados: resultado.strikesAnteriores,
      },
      datosNuevos: {
        usuarioId: resultado.hidratada.usuarioId,
        reservaId: resultado.hidratada.reservaId,
        codigoReserva: resultado.hidratada.reserva.codigoReserva,
        motivo: dto.motivo,
        puntosStrike,
        multaBs,
        strikesAcumulados: resultado.strikesActivos,
        estadoUsuario: resultado.estadoUsuarioFinal,
        observacion: dto.observacion ?? null,
      },
      ipOrigen: ipOrigen ?? null,
    });

    return this.mapearPenalizacion(resultado.hidratada);
  }

  async resolverPenalizacion(
    id: number,
    dto: ResolverPenalizacionDto,
    actor: UsuarioAutenticado,
    ipOrigen?: string | null,
  ): Promise<PenalizacionDto> {
    const actual = await this.prisma.penalizacion.findUnique({
      where: { id },
      include: INCLUDE_PENALIZACION,
    });

    if (!actual) {
      throw new NotFoundException(
        `No se encontró la penalización con ID ${id}.`,
      );
    }

    if (actual.resuelta) {
      throw new BadRequestException(
        `La penalización #${id} ya fue marcada como resuelta anteriormente.`,
      );
    }

    const resultado = await this.prisma.$transaction(async (tx) => {
      await tx.penalizacion.update({
        where: { id },
        data: { resuelta: true },
      });

      const { strikesActivos, estadoUsuarioFinal } =
        await this.recalcularStrikesUsuario(tx, actual.usuarioId);

      const hidratada = await tx.penalizacion.findUniqueOrThrow({
        where: { id },
        include: INCLUDE_PENALIZACION,
      });

      return { hidratada, strikesActivos, estadoUsuarioFinal };
    });

    await this.auditoriaService.registrar({
      usuarioId: actor.id,
      accion: 'RESOLVER_PENALIZACION',
      entidad: 'penalizaciones',
      registroId: id,
      datosAnteriores: {
        resuelta: false,
        strikesAcumulados: actual.usuario.strikesAcumulados,
      },
      datosNuevos: {
        resuelta: true,
        strikesAcumulados: resultado.strikesActivos,
        estadoUsuario: resultado.estadoUsuarioFinal,
        observacion: dto.observacion ?? null,
      },
      ipOrigen: ipOrigen ?? null,
    });

    return this.mapearPenalizacion(resultado.hidratada);
  }

  async listarTodas(soloPendientes = false): Promise<PenalizacionDto[]> {
    const registros = await this.prisma.penalizacion.findMany({
      where: soloPendientes ? { resuelta: false } : {},
      orderBy: { id: 'desc' },
      include: INCLUDE_PENALIZACION,
    });
    return registros.map((p) => this.mapearPenalizacion(p));
  }

  async listarMias(usuarioId: number): Promise<PenalizacionDto[]> {
    const registros = await this.prisma.penalizacion.findMany({
      where: { usuarioId },
      orderBy: { id: 'desc' },
      include: INCLUDE_PENALIZACION,
    });
    return registros.map((p) => this.mapearPenalizacion(p));
  }

  private async recalcularStrikesUsuario(
    tx: Prisma.TransactionClient,
    usuarioId: number,
  ): Promise<{ strikesActivos: number; estadoUsuarioFinal: string }> {
    const usuario = await tx.usuario.findUniqueOrThrow({
      where: { id: usuarioId },
    });

    const activas = await tx.penalizacion.findMany({
      where: {
        usuarioId,
        resuelta: false,
      },
      select: { puntosStrike: true },
    });

    const strikesActivos = activas.reduce((acc, p) => acc + p.puntosStrike, 0);

    let estadoUsuarioFinal = usuario.estado;
    if (usuario.estado !== EstadoUsuario.INACTIVO) {
      estadoUsuarioFinal =
        strikesActivos >= MAX_STRIKES_SIN_RESTRICCION
          ? EstadoUsuario.RESTRINGIDO
          : EstadoUsuario.ACTIVO;
    }

    await tx.usuario.update({
      where: { id: usuarioId },
      data: {
        strikesAcumulados: strikesActivos,
        estado: estadoUsuarioFinal,
      },
    });

    return { strikesActivos, estadoUsuarioFinal };
  }

  private mapearPenalizacion(p: PenalizacionHidratada): PenalizacionDto {
    return {
      id: p.id,
      usuarioId: p.usuarioId,
      usuarioNombre: p.usuario.nombreCompleto,
      usuarioCiNit: p.usuario.ciNit,
      usuarioCorreo: p.usuario.correo,
      strikesAcumuladosUsuario: p.usuario.strikesAcumulados,
      estadoUsuario: p.usuario.estado,
      reservaId: p.reservaId,
      codigoReserva: p.reserva.codigoReserva,
      registradoPorId: p.registradoPorId,
      registradoPorNombre: p.registradoPor.nombreCompleto,
      motivo: p.motivo,
      puntosStrike: p.puntosStrike,
      multaBs: redondearBs(Number(p.multaBs)),
      resuelta: p.resuelta,
      fechaRegistro: p.fechaRegistro.toISOString(),
    };
  }
}
