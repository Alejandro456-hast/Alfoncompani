import { randomUUID } from 'crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as QRCode from 'qrcode';
import {
  ADELANTO_MINIMO_PORCENTAJE,
  EstadoEspacio,
  EstadoFirmaContrato,
  EstadoGarantia,
  EstadoPago,
  EstadoReserva,
  EstadoUsuario,
  HOLD_DURACION_MINUTOS,
  HORA_APERTURA,
  HORA_CIERRE_ORDINARIO,
  HORA_EXTENSION_ORDINARIA_LIMITE,
  PermisoCodigo,
  TipoPago,
  ZONA_HORARIA,
  type ClienteBusquedaDto,
  type DetalleCotizacionEspacioDto,
  type DetalleReservaDto,
  type DisponibilidadEspacioDiaDto,
  type PaseQrDto,
  type ReservaDto,
  type ReservaServicioDto,
  type ValidacionQrRecepcionDto,
} from '@alfoncompani/shared';
import { AuditoriaService } from '../auditoria/auditoria.service';
import type { UsuarioAutenticado } from '../auth/interfaces/usuario-autenticado.interface';
import {
  calcularDescuentoCupon,
  calcularMontoAdelantoMinimo,
} from '../finanzas/reglas-financieras.util';
import { CotizadorService } from '../infraestructura/cotizador.service';
import {
  descomponerEnLaPaz,
  redondearBs,
} from '../infraestructura/utils/tiempo-lapaz.util';
import { PrismaService } from '../prisma/prisma.service';
import type { CrearReservaDto } from './dto/crear-reserva.dto';
import type { ConsultarDisponibilidadDto } from './dto/disponibilidad.dto';
import type {
  BuscarClientesReservaDto,
  FiltrarReservasDto,
} from './dto/filtrar-reservas.dto';
import type {
  AprobarExtensionDto,
  CancelarReservaDto,
  RechazarExtensionDto,
} from './dto/gestion-reserva.dto';

const ESTADOS_ACTIVOS_OCUPACION: string[] = [
  EstadoReserva.HOLD,
  EstadoReserva.CONFIRMADA,
  EstadoReserva.EN_CURSO,
];

const ESTADOS_CANCELABLES: string[] = [
  EstadoReserva.HOLD,
  EstadoReserva.PEND_APROB_ADMIN,
  EstadoReserva.CONFIRMADA,
];

const VENTANA_ANTICIPACION_CHECKIN_MS = 2 * 60 * 60_000; // 2 horas antes del primer fechaInicio

const INCLUDE_RESERVA_COMPLETA = {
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
  creadoPor: {
    select: {
      id: true,
      nombreCompleto: true,
    },
  },
  aprobadoPor: {
    select: {
      id: true,
      nombreCompleto: true,
    },
  },
  combo: {
    select: {
      id: true,
      nombre: true,
      montoGarantiaBs: true,
    },
  },
  promocion: {
    select: {
      id: true,
      codigoCupon: true,
    },
  },
  contrato: {
    select: {
      id: true,
      numeroContrato: true,
      estadoFirma: true,
      fechaFirma: true,
    },
  },
  garantia: {
    select: {
      id: true,
      montoRecibidoBs: true,
      montoRetenidoBs: true,
      estado: true,
      inspeccionadoPorId: true,
    },
  },
  detalles: {
    orderBy: { fechaInicio: 'asc' as const },
    include: {
      espacio: {
        include: {
          tipoEspacio: true,
        },
      },
    },
  },
  servicios: {
    orderBy: { id: 'asc' as const },
    include: {
      servicio: {
        select: {
          id: true,
          nombre: true,
        },
      },
    },
  },
  pagos: {
    where: { estado: EstadoPago.VERIFICADO },
    select: {
      tipoPago: true,
      montoBs: true,
      estado: true,
    },
  },
} satisfies Prisma.ReservaInclude;

type ReservaHidratada = Prisma.ReservaGetPayload<{
  include: typeof INCLUDE_RESERVA_COMPLETA;
}>;

interface ServicioConsolidadoInterno {
  servicioId: number;
  nombre: string;
  cantidad: number;
  precioHistoricoBs: number;
}

@Injectable()
export class ReservasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cotizadorService: CotizadorService,
    private readonly auditoriaService: AuditoriaService,
  ) {}

  // =========================================================================
  // HU-09: DISPONIBILIDAD EN TIEMPO REAL EN AMERICA/LA_PAZ
  // =========================================================================

  async consultarDisponibilidad(
    dto: ConsultarDisponibilidadDto,
  ): Promise<DisponibilidadEspacioDiaDto[]> {
    this.validarFechaCalendarioIso(dto.fecha);

    // Ventana desde 00:00 del día consultado hasta 06:00 (+30h) del día siguiente en America/La_Paz (-04:00)
    const inicioVentana = new Date(`${dto.fecha}T00:00:00-04:00`);
    const finVentana = new Date(inicioVentana.getTime() + 30 * 60 * 60_000);
    const ahora = new Date();

    if (dto.espacioId !== undefined) {
      const existe = await this.prisma.espacio.findUnique({
        where: { id: dto.espacioId },
      });
      if (!existe) {
        throw new NotFoundException(
          `No se encontró el espacio con ID ${dto.espacioId}.`,
        );
      }
    }

    const [espacios, detallesActivos, bloqueosActivos] = await Promise.all([
      this.prisma.espacio.findMany({
        where: dto.espacioId !== undefined ? { id: dto.espacioId } : {},
        orderBy: { id: 'asc' },
        include: { tipoEspacio: true },
      }),
      this.prisma.detalleReserva.findMany({
        where: {
          ...(dto.espacioId !== undefined ? { espacioId: dto.espacioId } : {}),
          estadoBloque: { in: ESTADOS_ACTIVOS_OCUPACION },
          fechaInicio: { lt: finVentana },
          fechaFinConBuffer: { gt: inicioVentana },
        },
        orderBy: { fechaInicio: 'asc' },
        include: {
          reserva: {
            select: {
              estado: true,
              expiraHoldEn: true,
            },
          },
        },
      }),
      this.prisma.bloqueoMantenimiento.findMany({
        where: {
          ...(dto.espacioId !== undefined ? { espacioId: dto.espacioId } : {}),
          activo: true,
          fechaInicio: { lt: finVentana },
          fechaFin: { gt: inicioVentana },
        },
        orderBy: { fechaInicio: 'asc' },
      }),
    ]);

    return espacios.map((esp) => {
      const bloquesEspacio = detallesActivos
        .filter((d) => {
          if (d.espacioId !== esp.id) return false;
          // Omitir visualmente HOLD vencidos que estén por procesarse en el siguiente tick del cron
          if (
            d.estadoBloque === EstadoReserva.HOLD &&
            d.reserva.expiraHoldEn &&
            d.reserva.expiraHoldEn.getTime() <= ahora.getTime()
          ) {
            return false;
          }
          return true;
        })
        .map((d) => ({
          detalleReservaId: d.id,
          estadoBloque: d.estadoBloque,
          fechaInicio: d.fechaInicio.toISOString(),
          fechaFin: d.fechaFin.toISOString(),
          fechaFinConBuffer: d.fechaFinConBuffer.toISOString(),
          expiraHoldEn: d.reserva.expiraHoldEn
            ? d.reserva.expiraHoldEn.toISOString()
            : null,
        }));

      const bloqueosEspacio = bloqueosActivos
        .filter((b) => b.espacioId === esp.id)
        .map((b) => ({
          id: b.id,
          motivo: b.motivo,
          fechaInicio: b.fechaInicio.toISOString(),
          fechaFin: b.fechaFin.toISOString(),
        }));

      return {
        fecha: dto.fecha,
        zonaHoraria: ZONA_HORARIA,
        espacioId: esp.id,
        nombre: esp.nombre,
        ubicacion: esp.ubicacion,
        tipoEspacioNombre: esp.tipoEspacio.nombre,
        estadoEspacio: esp.estado,
        capacidad: esp.capacidad,
        duracionMinimaMin: esp.duracionMinimaMin,
        tiempoBufferMin: esp.tiempoBufferMin,
        permiteExtension0030: esp.tipoEspacio.permiteExtension0030,
        requiereContrato: esp.tipoEspacio.requiereContrato,
        horarioOperativo: {
          apertura: HORA_APERTURA,
          cierreOrdinario: HORA_CIERRE_ORDINARIO,
          cierreExtensionOrdinaria: esp.tipoEspacio.permiteExtension0030
            ? `${HORA_EXTENSION_ORDINARIA_LIMITE} (+1d)`
            : null,
        },
        bloquesOcupados: bloquesEspacio,
        bloqueosMantenimiento: bloqueosEspacio,
      };
    });
  }

  // =========================================================================
  // BÚSQUEDA DE CLIENTES PARA RESERVA PRESENCIAL (VER_TODAS_RESERVAS)
  // =========================================================================

  async buscarClientesParaReserva(
    dto: BuscarClientesReservaDto,
  ): Promise<ClienteBusquedaDto[]> {
    const termino = dto.q?.trim();
    const where: Prisma.UsuarioWhereInput = {
      estado: { not: EstadoUsuario.INACTIVO },
    };

    if (termino && termino.length > 0) {
      where.OR = [
        { nombreCompleto: { contains: termino, mode: 'insensitive' } },
        { ciNit: { contains: termino, mode: 'insensitive' } },
        { correo: { contains: termino, mode: 'insensitive' } },
      ];
    }

    const usuarios = await this.prisma.usuario.findMany({
      where,
      orderBy: { nombreCompleto: 'asc' },
      take: 25,
      select: {
        id: true,
        ciNit: true,
        nombreCompleto: true,
        correo: true,
        telefono: true,
        estado: true,
      },
    });

    return usuarios;
  }

  // =========================================================================
  // HU-10 & HU-11: MOTOR TRANSACCIONAL ACID DE RESERVAS (SIMPLE / MÚLTIPLE / RECURRENTE / COMBO / >00:30)
  // =========================================================================

  async crearReserva(
    dto: CrearReservaDto,
    actor: UsuarioAutenticado,
    ipOrigen?: string | null,
  ): Promise<ReservaDto> {
    // OWASP A01:2025: Solo personal con ver_todas_reservas puede reservar a nombre de otro cliente;
    // para el rol CLIENTE se fuerza siempre el ID del token JWT.
    const puedeDelegarCliente = actor.permisos.includes(
      PermisoCodigo.VER_TODAS_RESERVAS,
    );
    const clienteIdFinal =
      puedeDelegarCliente && dto.clienteId ? dto.clienteId : actor.id;

    const cliente = await this.prisma.usuario.findUnique({
      where: { id: clienteIdFinal },
    });
    if (!cliente) {
      throw new NotFoundException(
        `No se encontró el cliente con ID ${clienteIdFinal}.`,
      );
    }
    if (cliente.estado === EstadoUsuario.INACTIVO) {
      throw new BadRequestException(
        'La cuenta del cliente titular se encuentra inactiva y no puede registrar reservas.',
      );
    }

    const ahoraValidacion = new Date();
    this.verificarDtoSinFechasEnElPasado(dto, ahoraValidacion);

    const plan = await this.prepararPlanCotizado(dto);
    this.verificarBloquesPlanSinPasado(plan.detallesEspacios, ahoraValidacion);

    // Verificar ausencia de auto-colisión entre bloques de una misma solicitud múltiple/recurrente
    this.verificarSinAutoSolapamientoEnSolicitud(plan.detallesEspacios);

    try {
      const creada = await this.prisma.$transaction(async (tx) => {
        const ahora = new Date();

        // 1. Validar dentro de la transacción que cada espacio siga DISPONIBLE y sin bloqueos_mantenimiento en [fechaInicio, fechaFinConBuffer)
        await this.validarEspaciosYBloqueosEnTx(tx, plan.detallesEspacios);

        // 2. Validar stock de servicios adicionales con bloqueo de fila (SELECT ... FOR UPDATE)
        await this.validarStockServiciosEnTx(
          tx,
          plan.serviciosConsolidados,
          plan.detallesEspacios,
          ahora,
        );

        const estadoInicial = plan.requiereAprobacionAdmin
          ? EstadoReserva.PEND_APROB_ADMIN
          : EstadoReserva.HOLD;

        const expiraHoldEn = plan.requiereAprobacionAdmin
          ? null
          : new Date(ahora.getTime() + HOLD_DURACION_MINUTOS * 60_000);

        // 2b. Si incluye código promocional (HU-17), validar con bloqueo FOR UPDATE e incrementar usosActuales atómicamente
        let promocionIdFinal: number | null = null;
        let descuentoFinalBs = plan.descuentoBs;
        let totalFinalBs = plan.totalBs;

        const codigoPromo = dto.codigoPromocion?.trim().toUpperCase();
        if (codigoPromo && codigoPromo.length > 0) {
          const filasPromo = await tx.$queryRaw<
            Array<{
              id: number;
              codigo_cupon: string;
              tipo_descuento: string;
              valor: Prisma.Decimal;
              fecha_inicio: Date;
              fecha_fin: Date;
              limite_usos: number;
              usos_actuales: number;
              activo: boolean;
            }>
          >`SELECT id, codigo_cupon, tipo_descuento, valor, fecha_inicio, fecha_fin, limite_usos, usos_actuales, activo FROM promociones WHERE codigo_cupon = ${codigoPromo} FOR UPDATE`;

          const promo = filasPromo[0];
          if (!promo) {
            throw new NotFoundException(
              `El cupón promocional "${codigoPromo}" no existe.`,
            );
          }
          if (!promo.activo) {
            throw new BadRequestException(
              `El cupón "${promo.codigo_cupon}" se encuentra inactivo.`,
            );
          }
          const hoyLaPaz = descomponerEnLaPaz(ahora).claveFecha;
          const iniClave = promo.fecha_inicio.toISOString().slice(0, 10);
          const finClave = promo.fecha_fin.toISOString().slice(0, 10);
          if (hoyLaPaz < iniClave || hoyLaPaz > finClave) {
            throw new BadRequestException(
              `El cupón "${promo.codigo_cupon}" está fuera de su periodo de vigencia (${iniClave} al ${finClave}).`,
            );
          }
          if (promo.usos_actuales >= promo.limite_usos) {
            throw new BadRequestException(
              `El cupón "${promo.codigo_cupon}" ya alcanzó su límite máximo de usos (${promo.limite_usos}).`,
            );
          }

          const descuentoCuponBs = calcularDescuentoCupon(
            plan.totalBs,
            promo.tipo_descuento,
            Number(promo.valor),
          );
          await tx.promocion.update({
            where: { id: promo.id },
            data: { usosActuales: { increment: 1 } },
          });

          promocionIdFinal = promo.id;
          descuentoFinalBs = redondearBs(plan.descuentoBs + descuentoCuponBs);
          totalFinalBs = Math.max(
            0,
            redondearBs(plan.totalBs - descuentoCuponBs),
          );
        }

        // 3. Crear cabecera con código temporal único para obtener ID secuencial sin colisión P2002 bajo concurrencia
        const codigoTemporal = `TMP-${randomUUID().replace(/-/g, '').slice(0, 24)}`;
        const cabecera = await tx.reserva.create({
          data: {
            clienteId: clienteIdFinal,
            creadoPorId: actor.id,
            comboId: plan.comboId,
            promocionId: promocionIdFinal,
            codigoReserva: codigoTemporal,
            estado: estadoInicial,
            expiraHoldEn,
            esExtensionEspecial: plan.esExtensionEspecial,
            subtotalBs: plan.subtotalBs,
            descuentoBs: descuentoFinalBs,
            totalBs: totalFinalBs,
          },
        });

        const anioLaPaz = descomponerEnLaPaz(ahora).anio;
        const codigoFinal = `AC-${anioLaPaz}-${String(cabecera.id).padStart(5, '0')}`;

        await tx.reserva.update({
          where: { id: cabecera.id },
          data: { codigoReserva: codigoFinal },
        });

        // 4. Insertar detalle_reservas: PostgreSQL calcula rango_efectivo y valida btree_gist (23P01) atómicamente
        for (const det of plan.detallesEspacios) {
          await tx.detalleReserva.create({
            data: {
              reservaId: cabecera.id,
              espacioId: det.espacioId,
              fechaInicio: new Date(det.fechaInicio),
              fechaFin: new Date(det.fechaFin),
              fechaFinConBuffer: new Date(det.fechaFinConBuffer),
              estadoBloque: estadoInicial,
              tarifaAplicadaBs: det.tarifaReferenciaBs,
              subtotalBs: det.subtotalBs,
            },
          });
        }

        // 5. Insertar reserva_servicios si corresponde
        for (const srv of plan.serviciosConsolidados) {
          await tx.reservaServicio.create({
            data: {
              reservaId: cabecera.id,
              servicioId: srv.servicioId,
              cantidad: srv.cantidad,
              precioHistoricoBs: srv.precioHistoricoBs,
            },
          });
        }

        return tx.reserva.findUniqueOrThrow({
          where: { id: cabecera.id },
          include: INCLUDE_RESERVA_COMPLETA,
        });
      });

      const resultado = this.mapearReserva(creada);

      await this.auditoriaService.registrar({
        usuarioId: actor.id,
        accion: plan.requiereAprobacionAdmin
          ? 'SOLICITAR_RESERVA_EXT_0030'
          : 'CREAR_RESERVA',
        entidad: 'reservas',
        registroId: creada.id,
        datosNuevos: {
          codigoReserva: resultado.codigoReserva,
          clienteId: resultado.clienteId,
          modo: plan.modo,
          estado: resultado.estado,
          esExtensionEspecial: resultado.esExtensionEspecial,
          bloques: resultado.detalles.length,
          totalBs: resultado.totalBs,
        },
        ipOrigen: ipOrigen ?? null,
      });

      return resultado;
    } catch (error) {
      this.lanzarSiViolacionExclusion23P01(error);
      throw error;
    }
  }

  // =========================================================================
  // CONSULTAS Y CANCELACIÓN DE RESERVAS
  // =========================================================================

  async listarMisReservas(actorId: number): Promise<ReservaDto[]> {
    const reservas = await this.prisma.reserva.findMany({
      where: { clienteId: actorId },
      orderBy: { id: 'desc' },
      include: INCLUDE_RESERVA_COMPLETA,
    });

    return reservas.map((r) => this.mapearReserva(r));
  }

  async listarTodasReservas(filtros: FiltrarReservasDto): Promise<ReservaDto[]> {
    const where: Prisma.ReservaWhereInput = {};

    if (filtros.estado) {
      where.estado = filtros.estado;
    }
    if (filtros.codigoReserva) {
      where.codigoReserva = {
        contains: filtros.codigoReserva,
        mode: 'insensitive',
      };
    }

    if (filtros.fecha || filtros.espacioId) {
      const filtroDetalle: Prisma.DetalleReservaWhereInput = {};
      if (filtros.espacioId) {
        filtroDetalle.espacioId = filtros.espacioId;
      }
      if (filtros.fecha) {
        this.validarFechaCalendarioIso(filtros.fecha);
        const inicioDia = new Date(`${filtros.fecha}T00:00:00-04:00`);
        const finDia = new Date(inicioDia.getTime() + 30 * 60 * 60_000);
        filtroDetalle.fechaInicio = { lt: finDia };
        filtroDetalle.fechaFinConBuffer = { gt: inicioDia };
      }
      where.detalles = { some: filtroDetalle };
    }

    const reservas = await this.prisma.reserva.findMany({
      where,
      orderBy: { id: 'desc' },
      include: INCLUDE_RESERVA_COMPLETA,
    });

    return reservas.map((r) => this.mapearReserva(r));
  }

  async obtenerReservaPorId(
    id: number,
    actor: UsuarioAutenticado,
  ): Promise<ReservaDto> {
    const reserva = await this.prisma.reserva.findUnique({
      where: { id },
      include: INCLUDE_RESERVA_COMPLETA,
    });

    if (!reserva) {
      throw new NotFoundException(`No se encontró la reserva con ID ${id}.`);
    }

    this.verificarAccesoPropietarioOPersonal(reserva.clienteId, actor);
    return this.mapearReserva(reserva);
  }

  async cancelarReserva(
    id: number,
    dto: CancelarReservaDto,
    actor: UsuarioAutenticado,
    ipOrigen?: string | null,
  ): Promise<ReservaDto> {
    const actual = await this.prisma.reserva.findUnique({
      where: { id },
      include: INCLUDE_RESERVA_COMPLETA,
    });

    if (!actual) {
      throw new NotFoundException(`No se encontró la reserva con ID ${id}.`);
    }

    this.verificarAccesoPropietarioOPersonal(actual.clienteId, actor);

    if (!ESTADOS_CANCELABLES.includes(actual.estado)) {
      throw new BadRequestException(
        `No es posible cancelar una reserva en estado "${actual.estado}".`,
      );
    }

    const actualizada = await this.prisma.$transaction(async (tx) => {
      await tx.detalleReserva.updateMany({
        where: { reservaId: id },
        data: { estadoBloque: EstadoReserva.CANCELADA },
      });

      return tx.reserva.update({
        where: { id },
        data: {
          estado: EstadoReserva.CANCELADA,
          expiraHoldEn: null,
        },
        include: INCLUDE_RESERVA_COMPLETA,
      });
    });

    await this.auditoriaService.registrar({
      usuarioId: actor.id,
      accion: 'CANCELAR_RESERVA',
      entidad: 'reservas',
      registroId: id,
      datosAnteriores: { estado: actual.estado },
      datosNuevos: {
        estado: EstadoReserva.CANCELADA,
        codigoReserva: actual.codigoReserva,
        motivo: dto.motivo ?? null,
      },
      ipOrigen: ipOrigen ?? null,
    });

    return this.mapearReserva(actualizada);
  }

  // =========================================================================
  // HU-11: FLUJO DE APROBACIÓN / RECHAZO DE EXTENSIÓN >00:30 (RN-02)
  // =========================================================================

  async listarExtensionesPendientes(): Promise<ReservaDto[]> {
    const pendientes = await this.prisma.reserva.findMany({
      where: { estado: EstadoReserva.PEND_APROB_ADMIN },
      orderBy: { creadoEn: 'asc' },
      include: INCLUDE_RESERVA_COMPLETA,
    });

    return pendientes.map((r) => this.mapearReserva(r));
  }

  async aprobarExtension(
    id: number,
    dto: AprobarExtensionDto,
    admin: UsuarioAutenticado,
    ipOrigen?: string | null,
  ): Promise<ReservaDto> {
    const actual = await this.prisma.reserva.findUnique({
      where: { id },
      include: INCLUDE_RESERVA_COMPLETA,
    });

    if (!actual) {
      throw new NotFoundException(`No se encontró la reserva con ID ${id}.`);
    }

    if (actual.estado !== EstadoReserva.PEND_APROB_ADMIN) {
      throw new BadRequestException(
        `Solo pueden aprobarse solicitudes en estado PEND_APROB_ADMIN (estado actual: ${actual.estado}).`,
      );
    }

    const recargoAdicionalBs = redondearBs(dto.recargoExtraBs ?? 0);
    const nuevoSubtotalBs = redondearBs(
      Number(actual.subtotalBs) + recargoAdicionalBs,
    );
    const nuevoTotalBs = redondearBs(
      Number(actual.totalBs) + recargoAdicionalBs,
    );

    const detallesParaValidar: Pick<
      DetalleCotizacionEspacioDto,
      'espacioId' | 'espacioNombre' | 'fechaInicio' | 'fechaFinConBuffer'
    >[] = actual.detalles.map((d) => ({
      espacioId: d.espacioId,
      espacioNombre: d.espacio.nombre,
      fechaInicio: d.fechaInicio.toISOString(),
      fechaFinConBuffer: d.fechaFinConBuffer.toISOString(),
    }));

    const serviciosParaValidar: ServicioConsolidadoInterno[] =
      actual.servicios.map((s) => ({
        servicioId: s.servicioId,
        nombre: s.servicio.nombre,
        cantidad: s.cantidad,
        precioHistoricoBs: Number(s.precioHistoricoBs),
      }));

    try {
      const aprobada = await this.prisma.$transaction(async (tx) => {
        const ahora = new Date();

        await this.validarEspaciosYBloqueosEnTx(tx, detallesParaValidar);
        await this.validarStockServiciosEnTx(
          tx,
          serviciosParaValidar,
          detallesParaValidar,
          ahora,
        );

        const expiraHoldEn = new Date(
          ahora.getTime() + HOLD_DURACION_MINUTOS * 60_000,
        );

        // Si hubo recargo adicional pactado, sumarlo al primer detalle para coherencia contable
        if (recargoAdicionalBs > 0 && actual.detalles.length > 0) {
          const primerDetalle = actual.detalles[0];
          await tx.detalleReserva.update({
            where: { id: primerDetalle.id },
            data: {
              subtotalBs: redondearBs(
                Number(primerDetalle.subtotalBs) + recargoAdicionalBs,
              ),
            },
          });
        }

        // Al pasar estadoBloque a HOLD, PostgreSQL valida atómicamente no_solapamiento_espacio_activo (23P01)
        await tx.detalleReserva.updateMany({
          where: { reservaId: id },
          data: { estadoBloque: EstadoReserva.HOLD },
        });

        return tx.reserva.update({
          where: { id },
          data: {
            estado: EstadoReserva.HOLD,
            aprobadoPorId: admin.id,
            expiraHoldEn,
            subtotalBs: nuevoSubtotalBs,
            totalBs: nuevoTotalBs,
          },
          include: INCLUDE_RESERVA_COMPLETA,
        });
      });

      await this.auditoriaService.registrar({
        usuarioId: admin.id,
        accion: 'APROBAR_EXTENSION_0030',
        entidad: 'reservas',
        registroId: id,
        datosAnteriores: {
          estado: actual.estado,
          totalBs: Number(actual.totalBs),
        },
        datosNuevos: {
          estado: EstadoReserva.HOLD,
          codigoReserva: actual.codigoReserva,
          recargoAdicionalBs,
          totalBs: nuevoTotalBs,
          notaAcuerdo: dto.notaAcuerdo ?? null,
        },
        ipOrigen: ipOrigen ?? null,
      });

      return this.mapearReserva(aprobada);
    } catch (error) {
      this.lanzarSiViolacionExclusion23P01(error);
      throw error;
    }
  }

  async rechazarExtension(
    id: number,
    dto: RechazarExtensionDto,
    admin: UsuarioAutenticado,
    ipOrigen?: string | null,
  ): Promise<ReservaDto> {
    const actual = await this.prisma.reserva.findUnique({
      where: { id },
      include: INCLUDE_RESERVA_COMPLETA,
    });

    if (!actual) {
      throw new NotFoundException(`No se encontró la reserva con ID ${id}.`);
    }

    if (actual.estado !== EstadoReserva.PEND_APROB_ADMIN) {
      throw new BadRequestException(
        `Solo pueden rechazarse solicitudes en estado PEND_APROB_ADMIN (estado actual: ${actual.estado}).`,
      );
    }

    const rechazada = await this.prisma.$transaction(async (tx) => {
      await tx.detalleReserva.updateMany({
        where: { reservaId: id },
        data: { estadoBloque: EstadoReserva.CANCELADA },
      });

      return tx.reserva.update({
        where: { id },
        data: {
          estado: EstadoReserva.CANCELADA,
          expiraHoldEn: null,
        },
        include: INCLUDE_RESERVA_COMPLETA,
      });
    });

    await this.auditoriaService.registrar({
      usuarioId: admin.id,
      accion: 'RECHAZAR_EXTENSION_0030',
      entidad: 'reservas',
      registroId: id,
      datosAnteriores: { estado: actual.estado },
      datosNuevos: {
        estado: EstadoReserva.CANCELADA,
        codigoReserva: actual.codigoReserva,
        motivo: dto.motivo,
      },
      ipOrigen: ipOrigen ?? null,
    });

    return this.mapearReserva(rechazada);
  }

  // =========================================================================
  // HU-12: CONFIRMACIÓN PUENTE, PASE DIGITAL QR Y CHECK-IN EN RECEPCIÓN
  // =========================================================================

  /**
   * Puente operativo del Sprint 3 para confirmar reservas en HOLD y probar Pase QR + Check-in.
   * TODO Sprint 4 (RN-05 / RN-07): enlazar obligatoriamente esta transición a la verificación
   * de un adelanto >= 50 % del total_bs por QR o cobro presencial en un TurnoCaja ABIERTO.
   */
  async confirmarReservaPuente(
    id: number,
    actor: UsuarioAutenticado,
    ipOrigen?: string | null,
  ): Promise<ReservaDto> {
    const actual = await this.prisma.reserva.findUnique({
      where: { id },
      include: INCLUDE_RESERVA_COMPLETA,
    });

    if (!actual) {
      throw new NotFoundException(`No se encontró la reserva con ID ${id}.`);
    }

    if (actual.estado !== EstadoReserva.HOLD) {
      throw new BadRequestException(
        `Solo se pueden confirmar reservas en estado HOLD (estado actual: ${actual.estado}).`,
      );
    }

    const ahora = new Date();
    if (actual.expiraHoldEn && actual.expiraHoldEn.getTime() <= ahora.getTime()) {
      throw new BadRequestException(
        'El tiempo de bloqueo temporal (HOLD de 15 minutos) de esta reserva ya expiró.',
      );
    }

    // RN-05 + RN-08: Exigir pagos verificados suficientes (50 % normal o 100 % si strikesAcumulados >= 3)
    const dtoActual = this.mapearReserva(actual);
    const adelantoReq = calcularMontoAdelantoMinimo(
      dtoActual.totalBs,
      actual.cliente.strikesAcumulados ?? 0,
    );
    if (dtoActual.pagadoBs < adelantoReq.montoMinimoBs) {
      throw new BadRequestException(
        `No se puede confirmar la reserva ${actual.codigoReserva} sin pago verificado suficiente (RN-05/RN-08): se requiere al menos ${adelantoReq.montoMinimoBs.toFixed(2)} Bs (${adelantoReq.porcentaje} % del total${adelantoReq.restringidoPorStrikes ? ' por restricción de 3+ strikes' : ''}) y solo registra ${dtoActual.pagadoBs.toFixed(2)} Bs verificados.`,
      );
    }

    const confirmada = await this.prisma.$transaction(async (tx) => {
      await tx.detalleReserva.updateMany({
        where: { reservaId: id },
        data: { estadoBloque: EstadoReserva.CONFIRMADA },
      });

      return tx.reserva.update({
        where: { id },
        data: {
          estado: EstadoReserva.CONFIRMADA,
          expiraHoldEn: null,
        },
        include: INCLUDE_RESERVA_COMPLETA,
      });
    });

    await this.auditoriaService.registrar({
      usuarioId: actor.id,
      accion: 'CONFIRMAR_RESERVA',
      entidad: 'reservas',
      registroId: id,
      datosAnteriores: { estado: actual.estado },
      datosNuevos: {
        estado: EstadoReserva.CONFIRMADA,
        codigoReserva: actual.codigoReserva,
      },
      ipOrigen: ipOrigen ?? null,
    });

    return this.mapearReserva(confirmada);
  }

  async obtenerPaseQr(
    id: number,
    actor: UsuarioAutenticado,
  ): Promise<PaseQrDto> {
    const reserva = await this.prisma.reserva.findUnique({
      where: { id },
      include: INCLUDE_RESERVA_COMPLETA,
    });

    if (!reserva) {
      throw new NotFoundException(`No se encontró la reserva con ID ${id}.`);
    }

    this.verificarAccesoPropietarioOPersonal(reserva.clienteId, actor);

    if (
      reserva.estado !== EstadoReserva.CONFIRMADA &&
      reserva.estado !== EstadoReserva.EN_CURSO
    ) {
      throw new BadRequestException(
        `El pase digital QR solo está disponible para reservas en estado CONFIRMADA o EN_CURSO (estado actual: ${reserva.estado}).`,
      );
    }

    const qrDataUrl = await QRCode.toDataURL(reserva.tokenQr, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 320,
    });

    const dto = this.mapearReserva(reserva);

    return {
      reservaId: dto.id,
      codigoReserva: dto.codigoReserva,
      tokenQr: reserva.tokenQr,
      qrDataUrl,
      estado: dto.estado,
      checkinEn: dto.checkinEn,
      cliente: dto.cliente,
      detalles: dto.detalles,
      servicios: dto.servicios,
      totalBs: dto.totalBs,
      pagadoBs: dto.pagadoBs,
      saldoPendienteBs: dto.saldoPendienteBs,
    };
  }

  async validarTokenQrRecepcion(
    tokenQr: string,
    ahoraReferencia?: Date,
  ): Promise<ValidacionQrRecepcionDto> {
    this.validarFormatoUuid(tokenQr);

    const reserva = await this.prisma.reserva.findUnique({
      where: { tokenQr },
      include: INCLUDE_RESERVA_COMPLETA,
    });

    if (!reserva) {
      throw new NotFoundException(
        'No se encontró ninguna reserva asociada al token QR proporcionado.',
      );
    }

    const ahora = ahoraReferencia ?? new Date();
    const dto = this.mapearReserva(reserva);
    const ventana = this.evaluarVentanaCheckin(reserva.detalles, ahora);

    let puedeHacerCheckin = false;
    let motivoEstado =
      'Pase válido y dentro de la ventana habilitada para registrar check-in.';

    if (reserva.estado === EstadoReserva.EN_CURSO || reserva.checkinEn) {
      motivoEstado = 'El cliente ya realizó check-in con este pase QR.';
    } else if (reserva.estado !== EstadoReserva.CONFIRMADA) {
      motivoEstado = `La reserva se encuentra en estado ${reserva.estado} y no admite check-in.`;
    } else if (!ventana.enVentana && ventana.razon === 'ANTES') {
      motivoEstado = `Reserva confirmada, pero fuera de ventana de check-in: se habilita desde 2 horas antes del inicio (${this.formatearFechaHoraLaPaz(ventana.aperturaCheckin)}) hasta las ${this.formatearFechaHoraLaPaz(ventana.ultimoFin)}.`;
    } else if (!ventana.enVentana && ventana.razon === 'DESPUES') {
      motivoEstado = `El horario reservado ya finalizó el ${this.formatearFechaHoraLaPaz(ventana.ultimoFin)} y no admite check-in.`;
    } else if (
      dto.requiereContrato &&
      (!reserva.contrato ||
        reserva.contrato.estadoFirma !== EstadoFirmaContrato.FIRMADO)
    ) {
      motivoEstado =
        'Check-in bloqueado (RN-06): falta emitir y firmar el Contrato Privado en recepción antes del ingreso.';
    } else if (
      dto.requiereContrato &&
      dto.montoGarantiaBs > 0 &&
      (!reserva.garantia ||
        reserva.garantia.estado !== EstadoGarantia.RECIBIDA)
    ) {
      motivoEstado = `Check-in bloqueado (RN-06): falta registrar la recepción del depósito de garantía (${dto.montoGarantiaBs.toFixed(2)} Bs) antes del ingreso.`;
    } else {
      puedeHacerCheckin = true;
    }

    return {
      reservaId: dto.id,
      codigoReserva: dto.codigoReserva,
      tokenQr: reserva.tokenQr,
      estado: dto.estado,
      puedeHacerCheckin,
      motivoEstado,
      checkinEn: dto.checkinEn,
      esExtensionEspecial: dto.esExtensionEspecial,
      requiereContrato: dto.requiereContrato,
      montoGarantiaBs: dto.montoGarantiaBs,
      contratoResumen: dto.contratoResumen ?? null,
      garantiaResumen: dto.garantiaResumen ?? null,
      cliente: dto.cliente,
      detalles: dto.detalles,
      servicios: dto.servicios,
      resumenFinanciero: {
        subtotalBs: dto.subtotalBs,
        descuentoBs: dto.descuentoBs,
        totalBs: dto.totalBs,
        pagadoBs: dto.pagadoBs,
        saldoPendienteBs: dto.saldoPendienteBs,
      },
    };
  }

  async registrarCheckinQr(
    tokenQr: string,
    actor: UsuarioAutenticado,
    ipOrigen?: string | null,
    ahoraReferencia?: Date,
  ): Promise<ReservaDto> {
    this.validarFormatoUuid(tokenQr);

    const actual = await this.prisma.reserva.findUnique({
      where: { tokenQr },
      include: INCLUDE_RESERVA_COMPLETA,
    });

    if (!actual) {
      throw new NotFoundException(
        'No se encontró ninguna reserva asociada al token QR proporcionado.',
      );
    }

    if (actual.estado === EstadoReserva.EN_CURSO || actual.checkinEn !== null) {
      throw new ConflictException(
        `El pase QR de la reserva ${actual.codigoReserva} ya fue utilizado para check-in previamente.`,
      );
    }

    if (actual.estado !== EstadoReserva.CONFIRMADA) {
      throw new BadRequestException(
        `Solo se puede realizar check-in de reservas en estado CONFIRMADA (estado actual: ${actual.estado}).`,
      );
    }

    const ahora = ahoraReferencia ?? new Date();
    const ventana = this.evaluarVentanaCheckin(actual.detalles, ahora);
    if (!ventana.enVentana) {
      if (ventana.razon === 'ANTES') {
        throw new BadRequestException(
          `No se puede realizar el check-in de una reserva futura fuera de ventana: el ingreso para ${actual.codigoReserva} se habilita únicamente desde 2 horas antes del inicio (${this.formatearFechaHoraLaPaz(ventana.aperturaCheckin)}) hasta las ${this.formatearFechaHoraLaPaz(ventana.ultimoFin)}.`,
        );
      }
      throw new BadRequestException(
        `No se puede realizar el check-in de la reserva ${actual.codigoReserva} porque su horario ya finalizó el ${this.formatearFechaHoraLaPaz(ventana.ultimoFin)}.`,
      );
    }

    // RN-06: Si la reserva requiere contrato y garantía (Salón, Cocina Principal, Combo o >00:30),
    // exigir Contrato Privado FIRMADO y Depósito de Garantía RECIBIDA antes de pasar a EN_CURSO.
    const dtoCheckin = this.mapearReserva(actual);
    if (dtoCheckin.requiereContrato) {
      if (
        !actual.contrato ||
        actual.contrato.estadoFirma !== EstadoFirmaContrato.FIRMADO
      ) {
        throw new BadRequestException(
          `Check-in bloqueado por Regla RN-06: la reserva ${actual.codigoReserva} exige que el Contrato Privado esté generado y FIRMADO antes de autorizar el ingreso.`,
        );
      }

      if (
        dtoCheckin.montoGarantiaBs > 0 &&
        (!actual.garantia ||
          actual.garantia.estado !== EstadoGarantia.RECIBIDA)
      ) {
        throw new BadRequestException(
          `Check-in bloqueado por Regla RN-06: falta registrar la recepción del depósito de garantía (${dtoCheckin.montoGarantiaBs.toFixed(2)} Bs) para la reserva ${actual.codigoReserva}.`,
        );
      }
    }

    const enCurso = await this.prisma.$transaction(async (tx) => {
      await tx.detalleReserva.updateMany({
        where: { reservaId: actual.id },
        data: { estadoBloque: EstadoReserva.EN_CURSO },
      });

      return tx.reserva.update({
        where: { id: actual.id },
        data: {
          estado: EstadoReserva.EN_CURSO,
          checkinEn: ahora,
        },
        include: INCLUDE_RESERVA_COMPLETA,
      });
    });

    await this.auditoriaService.registrar({
      usuarioId: actor.id,
      accion: 'REALIZAR_CHECKIN_QR',
      entidad: 'reservas',
      registroId: actual.id,
      datosAnteriores: { estado: actual.estado, checkinEn: null },
      datosNuevos: {
        estado: EstadoReserva.EN_CURSO,
        codigoReserva: actual.codigoReserva,
        checkinEn: ahora.toISOString(),
      },
      ipOrigen: ipOrigen ?? null,
    });

    return this.mapearReserva(enCurso);
  }

  // =========================================================================
  // MÉTODOS AUXILIARES PRIVADOS
  // =========================================================================

  private async prepararPlanCotizado(dto: CrearReservaDto): Promise<{
    modo: 'SIMPLE' | 'RECURRENTE' | 'MULTIPLE' | 'COMBO';
    comboId: number | null;
    detallesEspacios: DetalleCotizacionEspacioDto[];
    serviciosConsolidados: ServicioConsolidadoInterno[];
    subtotalBs: number;
    descuentoBs: number;
    totalBs: number;
    requiereAprobacionAdmin: boolean;
    esExtensionEspecial: boolean;
  }> {
    const esFeriado = dto.esFeriado ?? false;

    // 1. Paquete Combo
    if (dto.comboId !== undefined && dto.comboId !== null) {
      const cot = await this.cotizadorService.cotizar({
        comboId: dto.comboId,
        fechaInicio: dto.fechaInicio!,
        fechaFin: dto.fechaFin!,
        esFeriado,
        servicios: dto.servicios,
      });

      return {
        modo: 'COMBO',
        comboId: dto.comboId,
        detallesEspacios: cot.detallesEspacios,
        serviciosConsolidados: this.consolidarServiciosCotizados(
          cot.detallesServicios,
        ),
        subtotalBs: cot.subtotalBrutoBs,
        descuentoBs: cot.descuentoBs,
        totalBs: cot.totalBs,
        requiereAprobacionAdmin: cot.requiereAprobacionAdmin,
        esExtensionEspecial: cot.esExtensionEspecial,
      };
    }

    // 2. Construir lista de bloques para Simple, Recurrente o Múltiple
    let modo: 'SIMPLE' | 'RECURRENTE' | 'MULTIPLE' = 'SIMPLE';
    const bloquesEntrada: Array<{
      espacioId: number;
      fechaInicio: string;
      fechaFin: string;
    }> = [];

    if (Array.isArray(dto.bloques) && dto.bloques.length > 0) {
      modo = 'MULTIPLE';
      for (const b of dto.bloques) {
        bloquesEntrada.push({
          espacioId: b.espacioId,
          fechaInicio: b.fechaInicio,
          fechaFin: b.fechaFin,
        });
      }
    } else if (dto.espacioId !== undefined && dto.espacioId !== null) {
      const semanas = dto.semanas ?? 1;
      modo = semanas > 1 ? 'RECURRENTE' : 'SIMPLE';
      const baseInicioMs = new Date(dto.fechaInicio!).getTime();
      const baseFinMs = new Date(dto.fechaFin!).getTime();
      const semanaMs = 7 * 24 * 60 * 60_000;

      for (let k = 0; k < semanas; k++) {
        bloquesEntrada.push({
          espacioId: dto.espacioId,
          fechaInicio: new Date(baseInicioMs + k * semanaMs).toISOString(),
          fechaFin: new Date(baseFinMs + k * semanaMs).toISOString(),
        });
      }
    } else {
      throw new BadRequestException(
        'Debe especificar espacioId, comboId o bloques para crear una reserva.',
      );
    }

    const detallesEspacios: DetalleCotizacionEspacioDto[] = [];
    let serviciosConsolidados: ServicioConsolidadoInterno[] = [];
    let subtotalEspacios = 0;
    let subtotalServicios = 0;
    let requiereAprobacionAdmin = false;
    let esExtensionEspecial = false;

    for (let idx = 0; idx < bloquesEntrada.length; idx++) {
      const bloque = bloquesEntrada[idx];
      const cot = await this.cotizadorService.cotizar({
        espacioId: bloque.espacioId,
        fechaInicio: bloque.fechaInicio,
        fechaFin: bloque.fechaFin,
        esFeriado,
        // Cotizar servicios adicionales una sola vez para la cabecera de reserva
        servicios: idx === 0 ? dto.servicios : undefined,
      });

      detallesEspacios.push(...cot.detallesEspacios);
      subtotalEspacios = redondearBs(
        subtotalEspacios + cot.subtotalEspaciosBs,
      );

      if (idx === 0) {
        serviciosConsolidados = this.consolidarServiciosCotizados(
          cot.detallesServicios,
        );
        subtotalServicios = cot.subtotalServiciosExtraBs;
      }

      requiereAprobacionAdmin =
        requiereAprobacionAdmin || cot.requiereAprobacionAdmin;
      esExtensionEspecial = esExtensionEspecial || cot.esExtensionEspecial;
    }

    const subtotalBs = redondearBs(subtotalEspacios + subtotalServicios);

    return {
      modo,
      comboId: null,
      detallesEspacios,
      serviciosConsolidados,
      subtotalBs,
      descuentoBs: 0,
      totalBs: subtotalBs,
      requiereAprobacionAdmin,
      esExtensionEspecial,
    };
  }

  private consolidarServiciosCotizados(
    items: Array<{
      servicioId: number;
      nombre: string;
      cantidad: number;
      precioUnitarioBs: number;
    }>,
  ): ServicioConsolidadoInterno[] {
    const mapa = new Map<number, ServicioConsolidadoInterno>();
    for (const item of items) {
      const prev = mapa.get(item.servicioId);
      if (prev) {
        prev.cantidad += item.cantidad;
      } else {
        mapa.set(item.servicioId, {
          servicioId: item.servicioId,
          nombre: item.nombre,
          cantidad: item.cantidad,
          precioHistoricoBs: item.precioUnitarioBs,
        });
      }
    }
    return Array.from(mapa.values());
  }

  private verificarSinAutoSolapamientoEnSolicitud(
    detalles: DetalleCotizacionEspacioDto[],
  ): void {
    for (let i = 0; i < detalles.length; i++) {
      for (let j = i + 1; j < detalles.length; j++) {
        const a = detalles[i];
        const b = detalles[j];
        if (a.espacioId !== b.espacioId) continue;

        const aIni = new Date(a.fechaInicio).getTime();
        const aFinBuf = new Date(a.fechaFinConBuffer).getTime();
        const bIni = new Date(b.fechaInicio).getTime();
        const bFinBuf = new Date(b.fechaFinConBuffer).getTime();

        if (aIni < bFinBuf && bIni < aFinBuf) {
          throw new ConflictException(
            `Los bloques solicitados para "${a.espacioNombre}" se solapan entre sí (incluyendo el margen de limpieza).`,
          );
        }
      }
    }
  }

  private async validarEspaciosYBloqueosEnTx(
    tx: Prisma.TransactionClient,
    detalles: Array<
      Pick<
        DetalleCotizacionEspacioDto,
        'espacioId' | 'espacioNombre' | 'fechaInicio' | 'fechaFinConBuffer'
      >
    >,
  ): Promise<void> {
    const espacioIds = Array.from(new Set(detalles.map((d) => d.espacioId)));
    const espacios = await tx.espacio.findMany({
      where: { id: { in: espacioIds } },
    });
    const mapaEspacios = new Map(espacios.map((e) => [e.id, e]));

    for (const det of detalles) {
      const esp = mapaEspacios.get(det.espacioId);
      if (!esp || esp.estado !== EstadoEspacio.DISPONIBLE) {
        throw new ConflictException(
          `El espacio "${det.espacioNombre}" no se encuentra disponible (estado: ${esp?.estado ?? 'DESCONOCIDO'}).`,
        );
      }

      const inicio = new Date(det.fechaInicio);
      const finConBuffer = new Date(det.fechaFinConBuffer);

      const bloqueo = await tx.bloqueoMantenimiento.findFirst({
        where: {
          espacioId: det.espacioId,
          activo: true,
          fechaInicio: { lt: finConBuffer },
          fechaFin: { gt: inicio },
        },
      });

      if (bloqueo) {
        throw new ConflictException(
          `El espacio "${det.espacioNombre}" tiene un bloqueo de mantenimiento activo en el rango solicitado (${bloqueo.motivo}).`,
        );
      }
    }
  }

  private async validarStockServiciosEnTx(
    tx: Prisma.TransactionClient,
    servicios: ServicioConsolidadoInterno[],
    detalles: Array<
      Pick<DetalleCotizacionEspacioDto, 'fechaInicio' | 'fechaFinConBuffer'>
    >,
    ahora: Date,
  ): Promise<void> {
    if (servicios.length === 0) return;

    const servicioIds = servicios
      .map((s) => s.servicioId)
      .sort((a, b) => a - b);

    // Bloqueo pesimista sobre las filas de servicios solicitados para serializar peticiones concurrentes de stock
    const filasBloqueadas = await tx.$queryRaw<
      Array<{ id: number; nombre: string; stock_total: number; activo: boolean }>
    >`
      SELECT id, nombre, stock_total, activo
      FROM servicios_adicionales
      WHERE id IN (${Prisma.join(servicioIds)})
      ORDER BY id ASC
      FOR UPDATE;
    `;

    const mapaServicios = new Map(filasBloqueadas.map((f) => [f.id, f]));

    for (const srv of servicios) {
      const fila = mapaServicios.get(srv.servicioId);
      if (!fila || !fila.activo) {
        throw new BadRequestException(
          `El servicio adicional "${srv.nombre}" no está disponible.`,
        );
      }

      for (const det of detalles) {
        const inicio = new Date(det.fechaInicio);
        const finConBuffer = new Date(det.fechaFinConBuffer);

        const usos = await tx.reservaServicio.findMany({
          where: {
            servicioId: srv.servicioId,
            reserva: {
              OR: [
                { estado: { in: [EstadoReserva.CONFIRMADA, EstadoReserva.EN_CURSO] } },
                {
                  estado: EstadoReserva.HOLD,
                  OR: [{ expiraHoldEn: null }, { expiraHoldEn: { gt: ahora } }],
                },
              ],
              detalles: {
                some: {
                  estadoBloque: { in: ESTADOS_ACTIVOS_OCUPACION },
                  fechaInicio: { lt: finConBuffer },
                  fechaFinConBuffer: { gt: inicio },
                },
              },
            },
          },
          select: { cantidad: true },
        });

        const ocupado = usos.reduce((acc, u) => acc + u.cantidad, 0);
        const disponible = Math.max(0, fila.stock_total - ocupado);

        if (srv.cantidad > disponible) {
          throw new ConflictException(
            `Stock insuficiente para "${fila.nombre}" en el horario solicitado: disponibles ${disponible} de ${fila.stock_total} (solicitados: ${srv.cantidad}).`,
          );
        }
      }
    }
  }

  private verificarAccesoPropietarioOPersonal(
    clienteIdReserva: number,
    actor: UsuarioAutenticado,
  ): void {
    const esPropietario = clienteIdReserva === actor.id;
    const puedeVerTodas = actor.permisos.includes(
      PermisoCodigo.VER_TODAS_RESERVAS,
    );

    if (!esPropietario && !puedeVerTodas) {
      throw new ForbiddenException(
        'No tiene autorización para acceder o modificar una reserva perteneciente a otro cliente.',
      );
    }
  }

  private formatearFechaHoraLaPaz(fecha: Date): string {
    const d = descomponerEnLaPaz(fecha);
    const hh = String(d.horas).padStart(2, '0');
    const mm = String(d.minutos).padStart(2, '0');
    return `${d.claveFecha} ${hh}:${mm} (${ZONA_HORARIA})`;
  }

  private verificarDtoSinFechasEnElPasado(
    dto: CrearReservaDto,
    ahora: Date,
  ): void {
    const iniciosIso: string[] = [];
    if (dto.fechaInicio) {
      iniciosIso.push(dto.fechaInicio);
    }
    if (Array.isArray(dto.bloques)) {
      for (const b of dto.bloques) {
        if (b.fechaInicio) {
          iniciosIso.push(b.fechaInicio);
        }
      }
    }

    for (const iso of iniciosIso) {
      const inicio = new Date(iso);
      if (
        !Number.isNaN(inicio.getTime()) &&
        inicio.getTime() < ahora.getTime()
      ) {
        throw new BadRequestException(
          `No se permiten reservas en fechas u horarios pasados: el inicio solicitado (${this.formatearFechaHoraLaPaz(inicio)}) es anterior a la hora actual en Bolivia (${this.formatearFechaHoraLaPaz(ahora)}).`,
        );
      }
    }
  }

  private verificarBloquesPlanSinPasado(
    detalles: Array<Pick<DetalleCotizacionEspacioDto, 'espacioNombre' | 'fechaInicio'>>,
    ahora: Date,
  ): void {
    for (const det of detalles) {
      const inicio = new Date(det.fechaInicio);
      if (inicio.getTime() < ahora.getTime()) {
        throw new BadRequestException(
          `No se permiten reservas en fechas u horarios pasados: el bloque para "${det.espacioNombre}" inicia el ${this.formatearFechaHoraLaPaz(inicio)} y la hora actual en Bolivia es ${this.formatearFechaHoraLaPaz(ahora)}.`,
        );
      }
    }
  }

  private evaluarVentanaCheckin(
    detalles: Array<{ fechaInicio: Date; fechaFin: Date }>,
    ahora: Date,
  ): {
    enVentana: boolean;
    razon: 'OK' | 'ANTES' | 'DESPUES';
    aperturaCheckin: Date;
    primerInicio: Date;
    ultimoFin: Date;
  } {
    if (detalles.length === 0) {
      throw new BadRequestException(
        'La reserva no contiene bloques horarios válidos para realizar check-in.',
      );
    }

    const primerInicioMs = Math.min(
      ...detalles.map((d) => d.fechaInicio.getTime()),
    );
    const ultimoFinMs = Math.max(...detalles.map((d) => d.fechaFin.getTime()));
    const aperturaCheckinMs = primerInicioMs - VENTANA_ANTICIPACION_CHECKIN_MS;
    const ahoraMs = ahora.getTime();

    const aperturaCheckin = new Date(aperturaCheckinMs);
    const primerInicio = new Date(primerInicioMs);
    const ultimoFin = new Date(ultimoFinMs);

    if (ahoraMs < aperturaCheckinMs) {
      return {
        enVentana: false,
        razon: 'ANTES',
        aperturaCheckin,
        primerInicio,
        ultimoFin,
      };
    }

    if (ahoraMs > ultimoFinMs) {
      return {
        enVentana: false,
        razon: 'DESPUES',
        aperturaCheckin,
        primerInicio,
        ultimoFin,
      };
    }

    return {
      enVentana: true,
      razon: 'OK',
      aperturaCheckin,
      primerInicio,
      ultimoFin,
    };
  }

  private validarFechaCalendarioIso(fecha: string): void {
    const partes = fecha.split('-').map(Number);
    if (partes.length !== 3) {
      throw new BadRequestException(
        'La fecha debe tener formato YYYY-MM-DD válido.',
      );
    }
    const [y, m, d] = partes;
    const prueba = new Date(Date.UTC(y, m - 1, d));
    if (
      prueba.getUTCFullYear() !== y ||
      prueba.getUTCMonth() + 1 !== m ||
      prueba.getUTCDate() !== d
    ) {
      throw new BadRequestException(
        `La fecha "${fecha}" no corresponde a un día calendario válido.`,
      );
    }
  }

  private validarFormatoUuid(token: string): void {
    const uuidRegex =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!uuidRegex.test(token)) {
      throw new BadRequestException(
        'El token QR proporcionado no tiene un formato UUID válido.',
      );
    }
  }

  private lanzarSiViolacionExclusion23P01(error: unknown): void {
    const msg = error instanceof Error ? error.message : String(error);
    if (
      msg.includes('23P01') ||
      msg.includes('no_solapamiento_espacio_activo') ||
      msg.includes('exclusion constraint')
    ) {
      throw new ConflictException({
        statusCode: 409,
        error: 'Conflict',
        codigoPg: '23P01',
        message:
          'El horario seleccionado se solapa con una reserva activa en ese espacio (incluyendo el margen de limpieza).',
      });
    }
  }

  private calcularGarantiaReserva(r: ReservaHidratada): number {
    if (r.combo !== null) {
      return redondearBs(Number(r.combo.montoGarantiaBs));
    }

    let maxGarantia = 0;
    for (const d of r.detalles) {
      const base = redondearBs(Number(d.espacio.montoGarantia ?? 0));
      let garantiaItem = base;

      if (
        d.espacio.tipoEspacio.nombre === 'Salón de Eventos' &&
        base === 800
      ) {
        const tarifaAplicada = Number(d.tarifaAplicadaBs);
        if (r.esExtensionEspecial || tarifaAplicada >= 3000) {
          garantiaItem = 1000;
        } else if (tarifaAplicada >= 2500) {
          garantiaItem = 800;
        } else {
          garantiaItem = 600;
        }
      }

      if (garantiaItem > maxGarantia) {
        maxGarantia = garantiaItem;
      }
    }

    return redondearBs(maxGarantia);
  }

  private mapearReserva(r: ReservaHidratada): ReservaDto {
    const subtotalBs = redondearBs(Number(r.subtotalBs));
    const descuentoBs = redondearBs(Number(r.descuentoBs));
    const totalBs = redondearBs(Number(r.totalBs));

    const pagadoBruto = r.pagos.reduce((acc, p) => {
      const monto = Number(p.montoBs);
      return p.tipoPago === TipoPago.REEMBOLSO ? acc - monto : acc + monto;
    }, 0);
    const pagadoBs = Math.max(0, redondearBs(pagadoBruto));
    const saldoPendienteBs = Math.max(0, redondearBs(totalBs - pagadoBs));
    const adelantoCalc = calcularMontoAdelantoMinimo(
      totalBs,
      r.cliente.strikesAcumulados ?? 0,
    );
    const adelantoMinimoBs = adelantoCalc.montoMinimoBs;

    const requiereContrato =
      r.comboId !== null ||
      r.esExtensionEspecial ||
      r.detalles.some((d) => d.espacio.tipoEspacio.requiereContrato);

    const montoGarantiaBs = this.calcularGarantiaReserva(r);

    const detalles: DetalleReservaDto[] = r.detalles.map((d) => ({
      id: d.id,
      reservaId: d.reservaId,
      espacioId: d.espacioId,
      espacioNombre: d.espacio.nombre,
      espacioUbicacion: d.espacio.ubicacion,
      tiempoBufferMin: d.espacio.tiempoBufferMin,
      fechaInicio: d.fechaInicio.toISOString(),
      fechaFin: d.fechaFin.toISOString(),
      fechaFinConBuffer: d.fechaFinConBuffer.toISOString(),
      estadoBloque: d.estadoBloque,
      tarifaAplicadaBs: redondearBs(Number(d.tarifaAplicadaBs)),
      subtotalBs: redondearBs(Number(d.subtotalBs)),
    }));

    const servicios: ReservaServicioDto[] = r.servicios.map((s) => {
      const precioUnit = Number(s.precioHistoricoBs);
      return {
        id: s.id,
        reservaId: s.reservaId,
        servicioId: s.servicioId,
        servicioNombre: s.servicio.nombre,
        cantidad: s.cantidad,
        precioHistoricoBs: precioUnit,
        subtotalBs: redondearBs(precioUnit * s.cantidad),
        estadoDevolucion: s.estadoDevolucion,
      };
    });

    return {
      id: r.id,
      codigoReserva: r.codigoReserva,
      clienteId: r.clienteId,
      cliente: r.cliente,
      creadoPorId: r.creadoPorId,
      creadoPorNombre: r.creadoPor.nombreCompleto,
      aprobadoPorId: r.aprobadoPorId,
      aprobadoPorNombre: r.aprobadoPor?.nombreCompleto ?? null,
      comboId: r.comboId,
      comboNombre: r.combo?.nombre ?? null,
      promocionId: r.promocionId ?? null,
      codigoPromocion: r.promocion?.codigoCupon ?? null,
      estado: r.estado,
      expiraHoldEn: r.expiraHoldEn ? r.expiraHoldEn.toISOString() : null,
      esExtensionEspecial: r.esExtensionEspecial,
      requiereContrato,
      subtotalBs,
      descuentoBs,
      totalBs,
      pagadoBs,
      saldoPendienteBs,
      porcentajeAdelantoRequerido: adelantoCalc.porcentaje,
      adelantoMinimoBs,
      montoGarantiaBs,
      checkinEn: r.checkinEn ? r.checkinEn.toISOString() : null,
      creadoEn: r.creadoEn.toISOString(),
      contratoResumen: r.contrato
        ? {
            id: r.contrato.id,
            numeroContrato: r.contrato.numeroContrato,
            estadoFirma: r.contrato.estadoFirma,
            fechaFirma: r.contrato.fechaFirma
              ? r.contrato.fechaFirma.toISOString()
              : null,
          }
        : null,
      garantiaResumen: r.garantia
        ? {
            id: r.garantia.id,
            montoRecibidoBs: redondearBs(Number(r.garantia.montoRecibidoBs)),
            montoRetenidoBs: redondearBs(Number(r.garantia.montoRetenidoBs)),
            estado: r.garantia.estado,
            inspeccionada: r.garantia.inspeccionadoPorId !== null,
          }
        : null,
      detalles,
      servicios,
    };
  }
}
