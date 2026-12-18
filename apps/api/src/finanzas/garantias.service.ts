import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  EstadoGarantia,
  EstadoReserva,
  MetodoPago,
  PermisoCodigo,
  type DepositoGarantiaDto,
} from '@alfoncompani/shared';
import { AuditoriaService } from '../auditoria/auditoria.service';
import type { UsuarioAutenticado } from '../auth/interfaces/usuario-autenticado.interface';
import { redondearBs } from '../infraestructura/utils/tiempo-lapaz.util';
import { PrismaService } from '../prisma/prisma.service';
import { CajaService } from './caja.service';
import type {
  InspeccionarGarantiaDto,
  LiquidarGarantiaDto,
  RegistrarGarantiaDto,
} from './dto/garantias.dto';
import { resolverLiquidacionGarantia } from './reglas-financieras.util';

const INCLUDE_GARANTIA_COMPLETA = {
  inspeccionadoPor: {
    select: {
      id: true,
      nombreCompleto: true,
    },
  },
  reserva: {
    include: {
      cliente: {
        select: {
          id: true,
          ciNit: true,
          nombreCompleto: true,
          correo: true,
          telefono: true,
          estado: true,
          strikesAcumulados: true,
        },
      },
      detalles: {
        include: {
          espacio: true,
        },
      },
    },
  },
} satisfies Prisma.DepositoGarantiaInclude;

type GarantiaHidratada = Prisma.DepositoGarantiaGetPayload<{
  include: typeof INCLUDE_GARANTIA_COMPLETA;
}>;

@Injectable()
export class GarantiasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cajaService: CajaService,
    private readonly auditoriaService: AuditoriaService,
  ) {}

  async registrarRecepcion(
    dto: RegistrarGarantiaDto,
    actor: UsuarioAutenticado,
    ipOrigen?: string | null,
  ): Promise<DepositoGarantiaDto> {
    const montoRecibidoBs = redondearBs(dto.montoRecibidoBs);

    const guardada = await this.prisma.$transaction(async (tx) => {
      // RN-07: Si se recibe garantía en EFECTIVO, exige turno de caja ABIERTO del operador
      const turnoEfectivo =
        dto.metodo === MetodoPago.EFECTIVO
          ? await this.cajaService.obtenerTurnoAbiertoObligatorio(actor.id, tx)
          : null;

      const reserva = await tx.reserva.findUnique({
        where: { id: dto.reservaId },
        include: {
          combo: true,
          detalles: {
            include: {
              espacio: { include: { tipoEspacio: true } },
            },
          },
          garantia: true,
        },
      });

      if (!reserva) {
        throw new NotFoundException(
          `No se encontró la reserva con ID ${dto.reservaId}.`,
        );
      }

      if (
        [
          EstadoReserva.CANCELADA,
          EstadoReserva.EXPIRADA,
          EstadoReserva.NO_SHOW,
        ].includes(reserva.estado as EstadoReserva)
      ) {
        throw new BadRequestException(
          `No se puede recibir garantía para una reserva en estado ${reserva.estado}.`,
        );
      }

      if (
        reserva.garantia &&
        reserva.garantia.estado !== EstadoGarantia.PENDIENTE
      ) {
        throw new ConflictException(
          `La reserva ${reserva.codigoReserva} ya tiene un depósito de garantía registrado en estado ${reserva.garantia.estado}.`,
        );
      }

      const garantiaMinima = this.calcularGarantiaMinimaExigida(reserva);
      if (garantiaMinima > 0 && montoRecibidoBs < garantiaMinima) {
        throw new BadRequestException(
          `El depósito de garantía mínimo exigido para la reserva ${reserva.codigoReserva} es de ${garantiaMinima.toFixed(2)} Bs (RN-06).`,
        );
      }

      const registro = await tx.depositoGarantia.upsert({
        where: { reservaId: reserva.id },
        create: {
          reservaId: reserva.id,
          // turnoCajaId solo se asigna cuando el ingreso de garantía es en EFECTIVO (para el cuadre físico de caja)
          turnoCajaId: turnoEfectivo?.id ?? null,
          montoRecibidoBs,
          estado: EstadoGarantia.RECIBIDA,
          montoRetenidoBs: 0,
          actaInspeccion: dto.observacion
            ? `[Recepción (${dto.metodo})]: ${dto.observacion}`
            : `[Recepción (${dto.metodo})]`,
        },
        update: {
          turnoCajaId: turnoEfectivo?.id ?? null,
          montoRecibidoBs,
          estado: EstadoGarantia.RECIBIDA,
          montoRetenidoBs: 0,
        },
        include: INCLUDE_GARANTIA_COMPLETA,
      });

      if (turnoEfectivo) {
        await this.cajaService.sincronizarEsperadosTurno(turnoEfectivo.id, tx);
      }

      return registro;
    });

    await this.auditoriaService.registrar({
      usuarioId: actor.id,
      accion: 'RECIBIR_DEPOSITO_GARANTIA',
      entidad: 'depositos_garantia',
      registroId: guardada.id,
      datosNuevos: {
        reservaId: guardada.reservaId,
        codigoReserva: guardada.reserva.codigoReserva,
        metodo: dto.metodo,
        turnoCajaId: guardada.turnoCajaId,
        montoRecibidoBs,
        estado: EstadoGarantia.RECIBIDA,
      },
      ipOrigen: ipOrigen ?? null,
    });

    return this.mapearGarantia(guardada);
  }

  async listarGarantias(estado?: string): Promise<DepositoGarantiaDto[]> {
    const registros = await this.prisma.depositoGarantia.findMany({
      where: estado ? { estado } : {},
      orderBy: { id: 'desc' },
      include: INCLUDE_GARANTIA_COMPLETA,
    });
    return registros.map((g) => this.mapearGarantia(g));
  }

  async obtenerPorReserva(
    reservaId: number,
    actor: UsuarioAutenticado,
  ): Promise<DepositoGarantiaDto> {
    const garantia = await this.prisma.depositoGarantia.findUnique({
      where: { reservaId },
      include: INCLUDE_GARANTIA_COMPLETA,
    });

    if (!garantia) {
      throw new NotFoundException(
        `No existe depósito de garantía registrado para la reserva #${reservaId}.`,
      );
    }

    const esPropietario = garantia.reserva.cliente.id === actor.id;
    const esPersonal =
      actor.permisos.includes(PermisoCodigo.GESTIONAR_GARANTIAS) ||
      actor.permisos.includes(PermisoCodigo.INSPECCIONAR_GARANTIAS) ||
      actor.permisos.includes(PermisoCodigo.VER_TODAS_RESERVAS);
    if (!esPropietario && !esPersonal) {
      throw new ForbiddenException(
        'No tiene autorización para consultar el depósito de garantía de otro cliente.',
      );
    }

    return this.mapearGarantia(garantia);
  }

  async registrarActaInspeccion(
    id: number,
    dto: InspeccionarGarantiaDto,
    actor: UsuarioAutenticado,
    ipOrigen?: string | null,
  ): Promise<DepositoGarantiaDto> {
    const actual = await this.prisma.depositoGarantia.findUnique({
      where: { id },
      include: INCLUDE_GARANTIA_COMPLETA,
    });

    if (!actual) {
      throw new NotFoundException(
        `No se encontró el depósito de garantía con ID ${id}.`,
      );
    }

    if (actual.estado !== EstadoGarantia.RECIBIDA) {
      throw new BadRequestException(
        `Solo se pueden inspeccionar depósitos en estado RECIBIDA (estado actual: ${actual.estado}).`,
      );
    }

    const montoRecibidoBs = redondearBs(Number(actual.montoRecibidoBs));
    const descuentoSugerido = dto.huboDanos
      ? redondearBs(dto.montoDescontadoBs ?? 0)
      : 0;

    if (descuentoSugerido > montoRecibidoBs) {
      throw new BadRequestException(
        `El monto sugerido por daños (${descuentoSugerido.toFixed(2)} Bs) no puede exceder la garantía recibida (${montoRecibidoBs.toFixed(2)} Bs).`,
      );
    }

    const resumenActa = `[Acta de Inspección — ${actor.nombreCompleto} | Daños: ${dto.huboDanos ? 'SÍ' : 'NO'} | Descuento evaluado: ${descuentoSugerido.toFixed(2)} Bs]: ${dto.observaciones}`;
    const actaCombinada = actual.actaInspeccion
      ? `${actual.actaInspeccion}\n${resumenActa}`
      : resumenActa;

    const actualizada = await this.prisma.$transaction(async (tx) => {
      if (Array.isArray(dto.serviciosEstado) && dto.serviciosEstado.length > 0) {
        for (const srv of dto.serviciosEstado) {
          await tx.reservaServicio.updateMany({
            where: {
              id: srv.reservaServicioId,
              reservaId: actual.reservaId,
            },
            data: { estadoDevolucion: srv.estadoDevolucion },
          });
        }
      }

      return tx.depositoGarantia.update({
        where: { id },
        data: {
          inspeccionadoPorId: actor.id,
          actaInspeccion: actaCombinada,
          montoRetenidoBs: descuentoSugerido,
        },
        include: INCLUDE_GARANTIA_COMPLETA,
      });
    });

    await this.auditoriaService.registrar({
      usuarioId: actor.id,
      accion: 'INSPECCIONAR_GARANTIA',
      entidad: 'depositos_garantia',
      registroId: id,
      datosAnteriores: {
        inspeccionadoPorId: actual.inspeccionadoPorId,
        montoRetenidoBs: Number(actual.montoRetenidoBs),
      },
      datosNuevos: {
        inspeccionadoPorId: actor.id,
        huboDanos: dto.huboDanos,
        montoDescontadoEvaluadoBs: descuentoSugerido,
        observaciones: dto.observaciones,
      },
      ipOrigen: ipOrigen ?? null,
    });

    return this.mapearGarantia(actualizada);
  }

  async liquidarGarantia(
    id: number,
    dto: LiquidarGarantiaDto,
    actor: UsuarioAutenticado,
    ipOrigen?: string | null,
  ): Promise<DepositoGarantiaDto> {
    const actual = await this.prisma.depositoGarantia.findUnique({
      where: { id },
      include: INCLUDE_GARANTIA_COMPLETA,
    });

    if (!actual) {
      throw new NotFoundException(
        `No se encontró el depósito de garantía con ID ${id}.`,
      );
    }

    if (actual.estado !== EstadoGarantia.RECIBIDA) {
      throw new BadRequestException(
        `Esta garantía ya fue liquidada o no se encuentra en estado RECIBIDA (estado actual: ${actual.estado}).`,
      );
    }

    if (actual.inspeccionadoPorId === null) {
      throw new BadRequestException(
        'No se puede liquidar ni devolver la garantía antes de que Mantenimiento o Administración registre el Acta de Inspección post-evento.',
      );
    }

    const montoRecibidoBs = redondearBs(Number(actual.montoRecibidoBs));
    const liquidacion = resolverLiquidacionGarantia(
      montoRecibidoBs,
      dto.montoRetenidoBs,
    );
    const ahora = new Date();

    const resultado = await this.prisma.$transaction(async (tx) => {
      // RN-07: Si existe monto a devolver (> 0 Bs) y se entrega en EFECTIVO, exige turno de caja ABIERTO del operador actual.
      // IMPORTANTE: NO se sobrescribe actual.turnoCajaId (que conserva el turno histórico donde ingresó el efectivo),
      // sino que se registra turnoCajaDevolucionId en bitacora_auditoria dentro de la misma transacción para cuadrar
      // tanto devoluciones en el mismo turno como devoluciones en un turno posterior.
      const turnoDevolucionEfectivo =
        liquidacion.montoDevueltoBs > 0 &&
        dto.metodoDevolucion === MetodoPago.EFECTIVO
          ? await this.cajaService.obtenerTurnoAbiertoObligatorio(actor.id, tx)
          : null;

      const notaLiquidacion = `[Liquidación — ${actor.nombreCompleto} (${dto.metodoDevolucion}): Retenido ${liquidacion.montoRetenidoBs.toFixed(2)} Bs / Devuelto ${liquidacion.montoDevueltoBs.toFixed(2)} Bs${dto.observacion ? ` — ${dto.observacion}` : ''}]`;
      const actaFinal = actual.actaInspeccion
        ? `${actual.actaInspeccion}\n${notaLiquidacion}`
        : notaLiquidacion;

      const actualizada = await tx.depositoGarantia.update({
        where: { id },
        data: {
          estado: liquidacion.estadoFinal,
          montoRetenidoBs: liquidacion.montoRetenidoBs,
          actaInspeccion: actaFinal,
          fechaResolucion: ahora,
        },
        include: INCLUDE_GARANTIA_COMPLETA,
      });

      await tx.bitacoraAuditoria.create({
        data: {
          usuarioId: actor.id,
          accion: 'LIQUIDAR_GARANTIA',
          entidad: 'depositos_garantia',
          registroId: String(id),
          datosAnteriores: {
            estado: actual.estado,
            montoRecibidoBs,
          },
          datosNuevos: {
            estado: liquidacion.estadoFinal,
            montoRecibidoBs,
            montoRetenidoBs: liquidacion.montoRetenidoBs,
            montoDevueltoBs: liquidacion.montoDevueltoBs,
            metodoDevolucion: dto.metodoDevolucion,
            turnoCajaRecepcionId: actual.turnoCajaId,
            turnoCajaDevolucionId: turnoDevolucionEfectivo?.id ?? null,
            observacion: dto.observacion ?? null,
          },
          ipOrigen: ipOrigen ?? null,
        },
      });

      if (turnoDevolucionEfectivo) {
        await this.cajaService.sincronizarEsperadosTurno(
          turnoDevolucionEfectivo.id,
          tx,
        );
      }

      return actualizada;
    });

    return this.mapearGarantia(resultado);
  }

  private calcularGarantiaMinimaExigida(reserva: {
    esExtensionEspecial: boolean;
    combo: { montoGarantiaBs: Prisma.Decimal } | null;
    detalles: Array<{
      fechaInicio: Date;
      tarifaAplicadaBs: Prisma.Decimal;
      espacio: {
        montoGarantia: Prisma.Decimal;
        tipoEspacio: { nombre: string };
      };
    }>;
  }): number {
    if (reserva.combo !== null) {
      return redondearBs(Number(reserva.combo.montoGarantiaBs));
    }
    let maxG = 0;
    for (const d of reserva.detalles) {
      const base = redondearBs(Number(d.espacio.montoGarantia ?? 0));
      let g = base;
      if (d.espacio.tipoEspacio.nombre === 'Salón de Eventos' && base === 800) {
        const tarifa = Number(d.tarifaAplicadaBs);
        if (reserva.esExtensionEspecial || tarifa >= 3000) {
          g = 1000;
        } else if (tarifa >= 2500) {
          g = 800;
        } else {
          g = 600;
        }
      }
      if (g > maxG) maxG = g;
    }
    return redondearBs(maxG);
  }

  private mapearGarantia(g: GarantiaHidratada): DepositoGarantiaDto {
    const montoRecibidoBs = redondearBs(Number(g.montoRecibidoBs));
    const montoRetenidoBs = redondearBs(Number(g.montoRetenidoBs));
    const montoDevueltoBs =
      g.estado === EstadoGarantia.DEVUELTA ||
      g.estado === EstadoGarantia.RETENIDA_PARCIAL ||
      g.estado === EstadoGarantia.RETENIDA_TOTAL
        ? Math.max(0, redondearBs(montoRecibidoBs - montoRetenidoBs))
        : 0;

    const espaciosNombres = Array.from(
      new Set(g.reserva.detalles.map((d) => d.espacio.nombre)),
    );

    return {
      id: g.id,
      reservaId: g.reservaId,
      codigoReserva: g.reserva.codigoReserva,
      estadoReserva: g.reserva.estado,
      cliente: g.reserva.cliente,
      espaciosNombres,
      turnoCajaId: g.turnoCajaId,
      inspeccionadoPorId: g.inspeccionadoPorId,
      inspeccionadoPorNombre: g.inspeccionadoPor?.nombreCompleto ?? null,
      montoRecibidoBs,
      montoRetenidoBs,
      montoDevueltoBs,
      estado: g.estado,
      actaInspeccion: g.actaInspeccion,
      fechaResolucion: g.fechaResolucion
        ? g.fechaResolucion.toISOString()
        : null,
    };
  }
}
