import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  EstadoReserva,
  type ComboDetalleDto,
  type DisponibilidadServicioDto,
  type PaqueteComboDto,
  type ServicioAdicionalDto,
} from '@alfoncompani/shared';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { PrismaService } from '../prisma/prisma.service';
import type {
  ActualizarComboDto,
  ComboDetalleItemDto,
  CrearComboDto,
  FiltrarCombosDto,
} from './dto/combo.dto';
import type {
  ActualizarServicioDto,
  ConsultarDisponibilidadServiciosDto,
  CrearServicioDto,
  FiltrarServiciosDto,
} from './dto/servicio.dto';

@Injectable()
export class RecursosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoriaService: AuditoriaService,
  ) {}

  // =========================================================================
  // SERVICIOS ADICIONALES Y DISPONIBILIDAD DE STOCK
  // =========================================================================

  async listarServicios(
    filtros: FiltrarServiciosDto,
  ): Promise<ServicioAdicionalDto[]> {
    const where: Prisma.ServicioAdicionalWhereInput = {};
    if (!filtros.incluirInactivos) {
      where.activo = true;
    }

    const servicios = await this.prisma.servicioAdicional.findMany({
      where,
      orderBy: { id: 'asc' },
    });

    return servicios.map((s) => this.mapearServicio(s));
  }

  async consultarDisponibilidadServicios(
    dto: ConsultarDisponibilidadServiciosDto,
  ): Promise<DisponibilidadServicioDto[]> {
    const inicio = new Date(dto.fechaInicio);
    const fin = new Date(dto.fechaFin);

    if (Number.isNaN(inicio.getTime()) || Number.isNaN(fin.getTime())) {
      throw new BadRequestException(
        'Las fechas de consulta de disponibilidad no son válidas.',
      );
    }

    if (inicio.getTime() >= fin.getTime()) {
      throw new BadRequestException(
        'fechaInicio debe ser estrictamente anterior a fechaFin.',
      );
    }

    const estadosActivos = [
      EstadoReserva.HOLD,
      EstadoReserva.CONFIRMADA,
      EstadoReserva.EN_CURSO,
    ];

    const [serviciosActivos, usosSolapados] = await Promise.all([
      this.prisma.servicioAdicional.findMany({
        where: { activo: true },
        orderBy: { id: 'asc' },
      }),
      this.prisma.reservaServicio.findMany({
        where: {
          reserva: {
            estado: { in: estadosActivos },
            detalles: {
              some: {
                estadoBloque: { in: estadosActivos },
                fechaInicio: { lt: fin },
                fechaFinConBuffer: { gt: inicio },
              },
            },
          },
        },
        select: {
          servicioId: true,
          cantidad: true,
        },
      }),
    ]);

    const ocupadosPorServicio = new Map<number, number>();
    for (const uso of usosSolapados) {
      ocupadosPorServicio.set(
        uso.servicioId,
        (ocupadosPorServicio.get(uso.servicioId) ?? 0) + uso.cantidad,
      );
    }

    return serviciosActivos.map((s) => {
      const stockOcupado = ocupadosPorServicio.get(s.id) ?? 0;
      const stockDisponible = Math.max(0, s.stockTotal - stockOcupado);
      return {
        ...this.mapearServicio(s),
        stockOcupado,
        stockDisponible,
      };
    });
  }

  async crearServicio(
    dto: CrearServicioDto,
    actorId: number,
    ipOrigen?: string | null,
  ): Promise<ServicioAdicionalDto> {
    const creado = await this.prisma.servicioAdicional.create({
      data: {
        nombre: dto.nombre,
        stockTotal: dto.stockTotal,
        precioUnitarioBs: dto.precioUnitarioBs,
        requiereGarantiaExtra: dto.requiereGarantiaExtra ?? false,
        activo: dto.activo ?? true,
      },
    });

    const resultado = this.mapearServicio(creado);

    await this.auditoriaService.registrar({
      usuarioId: actorId,
      accion: 'CREAR_SERVICIO',
      entidad: 'servicios_adicionales',
      registroId: creado.id,
      datosNuevos: resultado as unknown as Record<string, unknown>,
      ipOrigen: ipOrigen ?? null,
    });

    return resultado;
  }

  async actualizarServicio(
    id: number,
    dto: ActualizarServicioDto,
    actorId: number,
    ipOrigen?: string | null,
  ): Promise<ServicioAdicionalDto> {
    const actual = await this.prisma.servicioAdicional.findUnique({
      where: { id },
    });
    if (!actual) {
      throw new NotFoundException(
        `No se encontró el servicio adicional con ID ${id}.`,
      );
    }

    const actualizado = await this.prisma.servicioAdicional.update({
      where: { id },
      data: {
        ...(dto.nombre !== undefined ? { nombre: dto.nombre } : {}),
        ...(dto.stockTotal !== undefined ? { stockTotal: dto.stockTotal } : {}),
        ...(dto.precioUnitarioBs !== undefined
          ? { precioUnitarioBs: dto.precioUnitarioBs }
          : {}),
        ...(dto.requiereGarantiaExtra !== undefined
          ? { requiereGarantiaExtra: dto.requiereGarantiaExtra }
          : {}),
        ...(dto.activo !== undefined ? { activo: dto.activo } : {}),
      },
    });

    const anteriorDto = this.mapearServicio(actual);
    const nuevoDto = this.mapearServicio(actualizado);

    await this.auditoriaService.registrar({
      usuarioId: actorId,
      accion: 'ACTUALIZAR_SERVICIO',
      entidad: 'servicios_adicionales',
      registroId: id,
      datosAnteriores: anteriorDto as unknown as Record<string, unknown>,
      datosNuevos: nuevoDto as unknown as Record<string, unknown>,
      ipOrigen: ipOrigen ?? null,
    });

    return nuevoDto;
  }

  // =========================================================================
  // PAQUETES COMBO Y COMBO_DETALLE (TRANSACCIONAL + XOR)
  // =========================================================================

  async listarCombos(filtros: FiltrarCombosDto): Promise<PaqueteComboDto[]> {
    const where: Prisma.PaqueteComboWhereInput = {};
    if (!filtros.incluirInactivos) {
      where.activo = true;
    }

    const combos = await this.prisma.paqueteCombo.findMany({
      where,
      orderBy: { id: 'asc' },
      include: {
        detalles: {
          orderBy: { id: 'asc' },
          include: {
            espacio: {
              select: {
                id: true,
                nombre: true,
                ubicacion: true,
                tiempoBufferMin: true,
              },
            },
            servicio: {
              select: {
                id: true,
                nombre: true,
                precioUnitarioBs: true,
              },
            },
          },
        },
      },
    });

    return combos.map((c) => this.mapearCombo(c));
  }

  async obtenerComboPorId(id: number): Promise<PaqueteComboDto> {
    const combo = await this.prisma.paqueteCombo.findUnique({
      where: { id },
      include: {
        detalles: {
          orderBy: { id: 'asc' },
          include: {
            espacio: {
              select: {
                id: true,
                nombre: true,
                ubicacion: true,
                tiempoBufferMin: true,
              },
            },
            servicio: {
              select: {
                id: true,
                nombre: true,
                precioUnitarioBs: true,
              },
            },
          },
        },
      },
    });

    if (!combo) {
      throw new NotFoundException(
        `No se encontró el paquete combo con ID ${id}.`,
      );
    }

    return this.mapearCombo(combo);
  }

  async crearCombo(
    dto: CrearComboDto,
    actorId: number,
    ipOrigen?: string | null,
  ): Promise<PaqueteComboDto> {
    await this.validarReferenciasDetallesCombo(dto.detalles);

    const creado = await this.prisma.$transaction(async (tx) => {
      const cabecera = await tx.paqueteCombo.create({
        data: {
          nombre: dto.nombre,
          descripcion: dto.descripcion ?? null,
          descuentoPorcentaje: dto.descuentoPorcentaje,
          duracionHoras: dto.duracionHoras,
          montoGarantiaBs: dto.montoGarantiaBs ?? 0,
          activo: dto.activo ?? true,
        },
      });

      for (const item of dto.detalles) {
        await tx.comboDetalle.create({
          data: {
            comboId: cabecera.id,
            espacioId: item.espacioId ?? null,
            servicioId: item.servicioId ?? null,
            cantidad: item.cantidad ?? 1,
            horasIncluidas: item.espacioId
              ? (item.horasIncluidas ?? dto.duracionHoras)
              : null,
          },
        });
      }

      return tx.paqueteCombo.findUniqueOrThrow({
        where: { id: cabecera.id },
        include: {
          detalles: {
            orderBy: { id: 'asc' },
            include: {
              espacio: {
                select: {
                  id: true,
                  nombre: true,
                  ubicacion: true,
                  tiempoBufferMin: true,
                },
              },
              servicio: {
                select: {
                  id: true,
                  nombre: true,
                  precioUnitarioBs: true,
                },
              },
            },
          },
        },
      });
    });

    const resultado = this.mapearCombo(creado);

    await this.auditoriaService.registrar({
      usuarioId: actorId,
      accion: 'CREAR_COMBO',
      entidad: 'paquetes_combo',
      registroId: creado.id,
      datosNuevos: resultado as unknown as Record<string, unknown>,
      ipOrigen: ipOrigen ?? null,
    });

    return resultado;
  }

  async actualizarCombo(
    id: number,
    dto: ActualizarComboDto,
    actorId: number,
    ipOrigen?: string | null,
  ): Promise<PaqueteComboDto> {
    const actual = await this.obtenerComboPorId(id);

    if (dto.detalles) {
      await this.validarReferenciasDetallesCombo(dto.detalles);
    }

    const duracionFinal = dto.duracionHoras ?? actual.duracionHoras;

    const actualizado = await this.prisma.$transaction(async (tx) => {
      await tx.paqueteCombo.update({
        where: { id },
        data: {
          ...(dto.nombre !== undefined ? { nombre: dto.nombre } : {}),
          ...(dto.descripcion !== undefined
            ? { descripcion: dto.descripcion }
            : {}),
          ...(dto.descuentoPorcentaje !== undefined
            ? { descuentoPorcentaje: dto.descuentoPorcentaje }
            : {}),
          ...(dto.duracionHoras !== undefined
            ? { duracionHoras: dto.duracionHoras }
            : {}),
          ...(dto.montoGarantiaBs !== undefined
            ? { montoGarantiaBs: dto.montoGarantiaBs }
            : {}),
          ...(dto.activo !== undefined ? { activo: dto.activo } : {}),
        },
      });

      if (dto.detalles) {
        await tx.comboDetalle.deleteMany({ where: { comboId: id } });
        for (const item of dto.detalles) {
          await tx.comboDetalle.create({
            data: {
              comboId: id,
              espacioId: item.espacioId ?? null,
              servicioId: item.servicioId ?? null,
              cantidad: item.cantidad ?? 1,
              horasIncluidas: item.espacioId
                ? (item.horasIncluidas ?? duracionFinal)
                : null,
            },
          });
        }
      }

      return tx.paqueteCombo.findUniqueOrThrow({
        where: { id },
        include: {
          detalles: {
            orderBy: { id: 'asc' },
            include: {
              espacio: {
                select: {
                  id: true,
                  nombre: true,
                  ubicacion: true,
                  tiempoBufferMin: true,
                },
              },
              servicio: {
                select: {
                  id: true,
                  nombre: true,
                  precioUnitarioBs: true,
                },
              },
            },
          },
        },
      });
    });

    const nuevoDto = this.mapearCombo(actualizado);

    await this.auditoriaService.registrar({
      usuarioId: actorId,
      accion: 'ACTUALIZAR_COMBO',
      entidad: 'paquetes_combo',
      registroId: id,
      datosAnteriores: actual as unknown as Record<string, unknown>,
      datosNuevos: nuevoDto as unknown as Record<string, unknown>,
      ipOrigen: ipOrigen ?? null,
    });

    return nuevoDto;
  }

  private async validarReferenciasDetallesCombo(
    detalles: ComboDetalleItemDto[],
  ): Promise<void> {
    if (!detalles || detalles.length === 0) {
      throw new BadRequestException(
        'El paquete combo debe incluir al menos un ítem en detalles.',
      );
    }

    const espacioIds = new Set<number>();
    const servicioIds = new Set<number>();

    for (const item of detalles) {
      const tieneEspacio =
        item.espacioId !== undefined && item.espacioId !== null;
      const tieneServicio =
        item.servicioId !== undefined && item.servicioId !== null;

      if (tieneEspacio === tieneServicio) {
        throw new BadRequestException(
          'Cada ítem de combo_detalle debe especificar exactamente espacioId O servicioId (nunca ambos ni ninguno).',
        );
      }

      if (tieneEspacio) espacioIds.add(item.espacioId!);
      if (tieneServicio) servicioIds.add(item.servicioId!);
    }

    if (espacioIds.size > 0) {
      const encontrados = await this.prisma.espacio.count({
        where: { id: { in: Array.from(espacioIds) } },
      });
      if (encontrados !== espacioIds.size) {
        throw new NotFoundException(
          'Uno o más espacios indicados en el paquete combo no existen.',
        );
      }
    }

    if (servicioIds.size > 0) {
      const encontrados = await this.prisma.servicioAdicional.count({
        where: { id: { in: Array.from(servicioIds) } },
      });
      if (encontrados !== servicioIds.size) {
        throw new NotFoundException(
          'Uno o más servicios adicionales indicados en el paquete combo no existen.',
        );
      }
    }
  }

  private mapearServicio(s: {
    id: number;
    nombre: string;
    stockTotal: number;
    precioUnitarioBs: Prisma.Decimal;
    requiereGarantiaExtra: boolean;
    activo: boolean;
  }): ServicioAdicionalDto {
    return {
      id: s.id,
      nombre: s.nombre,
      stockTotal: s.stockTotal,
      precioUnitarioBs: Number(s.precioUnitarioBs),
      requiereGarantiaExtra: s.requiereGarantiaExtra,
      activo: s.activo,
    };
  }

  private mapearCombo(c: {
    id: number;
    nombre: string;
    descripcion: string | null;
    descuentoPorcentaje: Prisma.Decimal;
    duracionHoras: number;
    montoGarantiaBs: Prisma.Decimal;
    activo: boolean;
    detalles: Array<{
      id: number;
      comboId: number;
      espacioId: number | null;
      servicioId: number | null;
      cantidad: number;
      horasIncluidas: number | null;
      espacio: {
        id: number;
        nombre: string;
        ubicacion: string;
        tiempoBufferMin: number;
      } | null;
      servicio: {
        id: number;
        nombre: string;
        precioUnitarioBs: Prisma.Decimal;
      } | null;
    }>;
  }): PaqueteComboDto {
    const detalles: ComboDetalleDto[] = c.detalles.map((d) => ({
      id: d.id,
      comboId: d.comboId,
      espacioId: d.espacioId,
      servicioId: d.servicioId,
      cantidad: d.cantidad,
      horasIncluidas: d.horasIncluidas,
      espacio: d.espacio,
      servicio: d.servicio
        ? {
            id: d.servicio.id,
            nombre: d.servicio.nombre,
            precioUnitarioBs: Number(d.servicio.precioUnitarioBs),
          }
        : null,
    }));

    return {
      id: c.id,
      nombre: c.nombre,
      descripcion: c.descripcion,
      descuentoPorcentaje: Number(c.descuentoPorcentaje),
      duracionHoras: c.duracionHoras,
      montoGarantiaBs: Number(c.montoGarantiaBs),
      activo: c.activo,
      detalles,
    };
  }
}
