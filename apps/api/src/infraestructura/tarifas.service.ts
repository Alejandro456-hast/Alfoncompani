import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { TarifaDto } from '@alfoncompani/shared';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { PrismaService } from '../prisma/prisma.service';
import type {
  ActualizarTarifaDto,
  CrearTarifaDto,
  FiltrarTarifasDto,
} from './dto/tarifa.dto';
import {
  formatearTimeDbAHhMm,
  parsearHoraHhMmADate,
} from './utils/tiempo-lapaz.util';

@Injectable()
export class TarifasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoriaService: AuditoriaService,
  ) {}

  async listarTarifas(filtros: FiltrarTarifasDto): Promise<TarifaDto[]> {
    const where: Prisma.TarifaWhereInput = {};
    if (filtros.espacioId) {
      where.espacioId = filtros.espacioId;
    }
    if (filtros.modalidad) {
      where.modalidad = filtros.modalidad;
    }
    if (!filtros.incluirNoVigentes) {
      where.vigente = true;
    }

    const tarifas = await this.prisma.tarifa.findMany({
      where,
      orderBy: [{ espacioId: 'asc' }, { modalidad: 'asc' }, { id: 'asc' }],
      include: {
        espacio: {
          select: { nombre: true },
        },
      },
    });

    return tarifas.map((t) => this.mapearTarifa(t));
  }

  async crearTarifa(
    dto: CrearTarifaDto,
    actorId: number,
    ipOrigen?: string | null,
  ): Promise<TarifaDto> {
    this.validarRangoHorario(dto.horaInicio, dto.horaFin);

    const espacio = await this.prisma.espacio.findUnique({
      where: { id: dto.espacioId },
    });
    if (!espacio) {
      throw new NotFoundException(
        `No se encontró el espacio con ID ${dto.espacioId}.`,
      );
    }

    const creada = await this.prisma.tarifa.create({
      data: {
        espacioId: dto.espacioId,
        modalidad: dto.modalidad,
        diaSemana: dto.diaSemana ?? null,
        esFeriado: dto.esFeriado ?? false,
        horaInicio: parsearHoraHhMmADate(dto.horaInicio),
        horaFin: parsearHoraHhMmADate(dto.horaFin),
        precioBs: dto.precioBs,
        vigente: dto.vigente ?? true,
      },
      include: {
        espacio: { select: { nombre: true } },
      },
    });

    const resultado = this.mapearTarifa(creada);

    await this.auditoriaService.registrar({
      usuarioId: actorId,
      accion: 'CREAR_TARIFA',
      entidad: 'tarifas',
      registroId: creada.id,
      datosNuevos: resultado as unknown as Record<string, unknown>,
      ipOrigen: ipOrigen ?? null,
    });

    return resultado;
  }

  async actualizarTarifa(
    id: number,
    dto: ActualizarTarifaDto,
    actorId: number,
    ipOrigen?: string | null,
  ): Promise<TarifaDto> {
    const actual = await this.prisma.tarifa.findUnique({
      where: { id },
      include: { espacio: { select: { nombre: true } } },
    });
    if (!actual) {
      throw new NotFoundException(`No se encontró la tarifa con ID ${id}.`);
    }

    const horaInicioFinal =
      dto.horaInicio ?? formatearTimeDbAHhMm(actual.horaInicio);
    const horaFinFinal = dto.horaFin ?? formatearTimeDbAHhMm(actual.horaFin);
    this.validarRangoHorario(horaInicioFinal, horaFinFinal);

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

    const actualizada = await this.prisma.tarifa.update({
      where: { id },
      data: {
        ...(dto.espacioId !== undefined ? { espacioId: dto.espacioId } : {}),
        ...(dto.modalidad !== undefined ? { modalidad: dto.modalidad } : {}),
        ...(dto.diaSemana !== undefined ? { diaSemana: dto.diaSemana } : {}),
        ...(dto.esFeriado !== undefined ? { esFeriado: dto.esFeriado } : {}),
        ...(dto.horaInicio !== undefined
          ? { horaInicio: parsearHoraHhMmADate(dto.horaInicio) }
          : {}),
        ...(dto.horaFin !== undefined
          ? { horaFin: parsearHoraHhMmADate(dto.horaFin) }
          : {}),
        ...(dto.precioBs !== undefined ? { precioBs: dto.precioBs } : {}),
        ...(dto.vigente !== undefined ? { vigente: dto.vigente } : {}),
      },
      include: { espacio: { select: { nombre: true } } },
    });

    const anteriorDto = this.mapearTarifa(actual);
    const nuevoDto = this.mapearTarifa(actualizada);

    await this.auditoriaService.registrar({
      usuarioId: actorId,
      accion: 'ACTUALIZAR_TARIFA',
      entidad: 'tarifas',
      registroId: id,
      datosAnteriores: anteriorDto as unknown as Record<string, unknown>,
      datosNuevos: nuevoDto as unknown as Record<string, unknown>,
      ipOrigen: ipOrigen ?? null,
    });

    return nuevoDto;
  }

  private validarRangoHorario(horaInicio: string, horaFin: string): void {
    if (horaInicio.trim() === horaFin.trim()) {
      throw new BadRequestException(
        'horaInicio y horaFin no pueden ser idénticas.',
      );
    }
  }

  private mapearTarifa(t: {
    id: number;
    espacioId: number;
    modalidad: string;
    diaSemana: number | null;
    esFeriado: boolean;
    horaInicio: Date;
    horaFin: Date;
    precioBs: Prisma.Decimal;
    vigente: boolean;
    espacio?: { nombre: string };
  }): TarifaDto {
    return {
      id: t.id,
      espacioId: t.espacioId,
      espacioNombre: t.espacio?.nombre,
      modalidad: t.modalidad,
      diaSemana: t.diaSemana,
      esFeriado: t.esFeriado,
      horaInicio: formatearTimeDbAHhMm(t.horaInicio),
      horaFin: formatearTimeDbAHhMm(t.horaFin),
      precioBs: Number(t.precioBs),
      vigente: t.vigente,
    };
  }
}
