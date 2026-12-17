import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  EstadoEspacio,
  type EspacioDto,
  type TarifaDto,
  type TipoEspacioDto,
} from '@alfoncompani/shared';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { PrismaService } from '../prisma/prisma.service';
import type {
  ActualizarEspacioDto,
  CambiarEstadoEspacioDto,
  CrearEspacioDto,
  FiltrarEspaciosDto,
} from './dto/espacio.dto';
import type {
  ActualizarTipoEspacioDto,
  CrearTipoEspacioDto,
} from './dto/tipo-espacio.dto';
import {
  formatearTimeDbAHhMm,
  parsearHoraHhMmADate,
} from './utils/tiempo-lapaz.util';

@Injectable()
export class EspaciosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoriaService: AuditoriaService,
  ) {}

  async listarTiposEspacio(): Promise<TipoEspacioDto[]> {
    const tipos = await this.prisma.tipoEspacio.findMany({
      orderBy: { id: 'asc' },
    });
    return tipos.map((t) => this.mapearTipoEspacio(t));
  }

  async crearTipoEspacio(
    dto: CrearTipoEspacioDto,
    actorId: number,
    ipOrigen?: string | null,
  ): Promise<TipoEspacioDto> {
    const existente = await this.prisma.tipoEspacio.findUnique({
      where: { nombre: dto.nombre },
    });
    if (existente) {
      throw new ConflictException(
        `Ya existe un tipo de espacio con el nombre "${dto.nombre}".`,
      );
    }

    const creado = await this.prisma.tipoEspacio.create({
      data: {
        nombre: dto.nombre,
        horaCierreDefecto: parsearHoraHhMmADate(dto.horaCierreDefecto),
        permiteExtension0030: dto.permiteExtension0030 ?? false,
        bufferDefectoMin: dto.bufferDefectoMin ?? 10,
        requiereContrato: dto.requiereContrato ?? false,
      },
    });

    const resultado = this.mapearTipoEspacio(creado);

    await this.auditoriaService.registrar({
      usuarioId: actorId,
      accion: 'CREAR_TIPO_ESPACIO',
      entidad: 'tipos_espacio',
      registroId: creado.id,
      datosNuevos: resultado as unknown as Record<string, unknown>,
      ipOrigen: ipOrigen ?? null,
    });

    return resultado;
  }

  async actualizarTipoEspacio(
    id: number,
    dto: ActualizarTipoEspacioDto,
    actorId: number,
    ipOrigen?: string | null,
  ): Promise<TipoEspacioDto> {
    const actual = await this.prisma.tipoEspacio.findUnique({ where: { id } });
    if (!actual) {
      throw new NotFoundException(
        `No se encontró el tipo de espacio con ID ${id}.`,
      );
    }

    if (dto.nombre && dto.nombre !== actual.nombre) {
      const duplicado = await this.prisma.tipoEspacio.findUnique({
        where: { nombre: dto.nombre },
      });
      if (duplicado) {
        throw new ConflictException(
          `Ya existe un tipo de espacio con el nombre "${dto.nombre}".`,
        );
      }
    }

    const actualizado = await this.prisma.tipoEspacio.update({
      where: { id },
      data: {
        ...(dto.nombre !== undefined ? { nombre: dto.nombre } : {}),
        ...(dto.horaCierreDefecto !== undefined
          ? { horaCierreDefecto: parsearHoraHhMmADate(dto.horaCierreDefecto) }
          : {}),
        ...(dto.permiteExtension0030 !== undefined
          ? { permiteExtension0030: dto.permiteExtension0030 }
          : {}),
        ...(dto.bufferDefectoMin !== undefined
          ? { bufferDefectoMin: dto.bufferDefectoMin }
          : {}),
        ...(dto.requiereContrato !== undefined
          ? { requiereContrato: dto.requiereContrato }
          : {}),
      },
    });

    const anteriorDto = this.mapearTipoEspacio(actual);
    const nuevoDto = this.mapearTipoEspacio(actualizado);

    await this.auditoriaService.registrar({
      usuarioId: actorId,
      accion: 'ACTUALIZAR_TIPO_ESPACIO',
      entidad: 'tipos_espacio',
      registroId: id,
      datosAnteriores: anteriorDto as unknown as Record<string, unknown>,
      datosNuevos: nuevoDto as unknown as Record<string, unknown>,
      ipOrigen: ipOrigen ?? null,
    });

    return nuevoDto;
  }

  async listarEspacios(filtros: FiltrarEspaciosDto): Promise<EspacioDto[]> {
    const where: Prisma.EspacioWhereInput = {};
    if (filtros.ubicacion) {
      where.ubicacion = filtros.ubicacion;
    }
    if (filtros.estado) {
      where.estado = filtros.estado;
    }
    if (filtros.tipoEspacioId) {
      where.tipoEspacioId = filtros.tipoEspacioId;
    }

    const espacios = await this.prisma.espacio.findMany({
      where,
      orderBy: { id: 'asc' },
      include: {
        tipoEspacio: true,
        tarifas: {
          where: { vigente: true },
          orderBy: [{ modalidad: 'asc' }, { id: 'asc' }],
        },
      },
    });

    return espacios.map((e) => this.mapearEspacio(e));
  }

  async obtenerEspacioPorId(id: number): Promise<EspacioDto> {
    const espacio = await this.prisma.espacio.findUnique({
      where: { id },
      include: {
        tipoEspacio: true,
        tarifas: {
          where: { vigente: true },
          orderBy: [{ modalidad: 'asc' }, { id: 'asc' }],
        },
      },
    });

    if (!espacio) {
      throw new NotFoundException(`No se encontró el espacio con ID ${id}.`);
    }

    return this.mapearEspacio(espacio);
  }

  async crearEspacio(
    dto: CrearEspacioDto,
    actorId: number,
    ipOrigen?: string | null,
  ): Promise<EspacioDto> {
    const tipo = await this.prisma.tipoEspacio.findUnique({
      where: { id: dto.tipoEspacioId },
    });
    if (!tipo) {
      throw new NotFoundException(
        `No se encontró el tipo de espacio con ID ${dto.tipoEspacioId}.`,
      );
    }

    const creado = await this.prisma.espacio.create({
      data: {
        tipoEspacioId: dto.tipoEspacioId,
        nombre: dto.nombre,
        ubicacion: dto.ubicacion,
        capacidad: dto.capacidad,
        cantidadBalcones: dto.cantidadBalcones ?? 0,
        tieneCocinaAuxiliar: dto.tieneCocinaAuxiliar ?? false,
        duracionMinimaMin: dto.duracionMinimaMin ?? 60,
        tiempoBufferMin: dto.tiempoBufferMin ?? tipo.bufferDefectoMin,
        montoGarantia: dto.montoGarantia ?? 0,
        estado: dto.estado ?? EstadoEspacio.DISPONIBLE,
      },
      include: {
        tipoEspacio: true,
        tarifas: { where: { vigente: true } },
      },
    });

    const resultado = this.mapearEspacio(creado);

    await this.auditoriaService.registrar({
      usuarioId: actorId,
      accion: 'CREAR_ESPACIO',
      entidad: 'espacios',
      registroId: creado.id,
      datosNuevos: {
        id: resultado.id,
        nombre: resultado.nombre,
        ubicacion: resultado.ubicacion,
        capacidad: resultado.capacidad,
        tiempoBufferMin: resultado.tiempoBufferMin,
        montoGarantia: resultado.montoGarantia,
        estado: resultado.estado,
      },
      ipOrigen: ipOrigen ?? null,
    });

    return resultado;
  }

  async actualizarEspacio(
    id: number,
    dto: ActualizarEspacioDto,
    actorId: number,
    ipOrigen?: string | null,
  ): Promise<EspacioDto> {
    const actual = await this.prisma.espacio.findUnique({
      where: { id },
      include: {
        tipoEspacio: true,
        tarifas: { where: { vigente: true } },
      },
    });
    if (!actual) {
      throw new NotFoundException(`No se encontró el espacio con ID ${id}.`);
    }

    if (
      dto.tipoEspacioId !== undefined &&
      dto.tipoEspacioId !== actual.tipoEspacioId
    ) {
      const tipo = await this.prisma.tipoEspacio.findUnique({
        where: { id: dto.tipoEspacioId },
      });
      if (!tipo) {
        throw new NotFoundException(
          `No se encontró el tipo de espacio con ID ${dto.tipoEspacioId}.`,
        );
      }
    }

    const actualizado = await this.prisma.espacio.update({
      where: { id },
      data: {
        ...(dto.tipoEspacioId !== undefined
          ? { tipoEspacioId: dto.tipoEspacioId }
          : {}),
        ...(dto.nombre !== undefined ? { nombre: dto.nombre } : {}),
        ...(dto.ubicacion !== undefined ? { ubicacion: dto.ubicacion } : {}),
        ...(dto.capacidad !== undefined ? { capacidad: dto.capacidad } : {}),
        ...(dto.cantidadBalcones !== undefined
          ? { cantidadBalcones: dto.cantidadBalcones }
          : {}),
        ...(dto.tieneCocinaAuxiliar !== undefined
          ? { tieneCocinaAuxiliar: dto.tieneCocinaAuxiliar }
          : {}),
        ...(dto.duracionMinimaMin !== undefined
          ? { duracionMinimaMin: dto.duracionMinimaMin }
          : {}),
        ...(dto.tiempoBufferMin !== undefined
          ? { tiempoBufferMin: dto.tiempoBufferMin }
          : {}),
        ...(dto.montoGarantia !== undefined
          ? { montoGarantia: dto.montoGarantia }
          : {}),
        ...(dto.estado !== undefined ? { estado: dto.estado } : {}),
      },
      include: {
        tipoEspacio: true,
        tarifas: { where: { vigente: true } },
      },
    });

    const anteriorResumen = {
      nombre: actual.nombre,
      ubicacion: actual.ubicacion,
      capacidad: actual.capacidad,
      cantidadBalcones: actual.cantidadBalcones,
      tieneCocinaAuxiliar: actual.tieneCocinaAuxiliar,
      duracionMinimaMin: actual.duracionMinimaMin,
      tiempoBufferMin: actual.tiempoBufferMin,
      montoGarantia: Number(actual.montoGarantia),
      estado: actual.estado,
    };

    const nuevoDto = this.mapearEspacio(actualizado);

    await this.auditoriaService.registrar({
      usuarioId: actorId,
      accion: 'ACTUALIZAR_ESPACIO',
      entidad: 'espacios',
      registroId: id,
      datosAnteriores: anteriorResumen,
      datosNuevos: {
        nombre: nuevoDto.nombre,
        ubicacion: nuevoDto.ubicacion,
        capacidad: nuevoDto.capacidad,
        cantidadBalcones: nuevoDto.cantidadBalcones,
        tieneCocinaAuxiliar: nuevoDto.tieneCocinaAuxiliar,
        duracionMinimaMin: nuevoDto.duracionMinimaMin,
        tiempoBufferMin: nuevoDto.tiempoBufferMin,
        montoGarantia: nuevoDto.montoGarantia,
        estado: nuevoDto.estado,
      },
      ipOrigen: ipOrigen ?? null,
    });

    return nuevoDto;
  }

  async cambiarEstadoEspacio(
    id: number,
    dto: CambiarEstadoEspacioDto,
    actorId: number,
    ipOrigen?: string | null,
  ): Promise<EspacioDto> {
    const actual = await this.prisma.espacio.findUnique({ where: { id } });
    if (!actual) {
      throw new NotFoundException(`No se encontró el espacio con ID ${id}.`);
    }

    const actualizado = await this.prisma.espacio.update({
      where: { id },
      data: { estado: dto.estado },
      include: {
        tipoEspacio: true,
        tarifas: { where: { vigente: true } },
      },
    });

    await this.auditoriaService.registrar({
      usuarioId: actorId,
      accion: 'CAMBIAR_ESTADO_ESPACIO',
      entidad: 'espacios',
      registroId: id,
      datosAnteriores: { estado: actual.estado },
      datosNuevos: { estado: actualizado.estado },
      ipOrigen: ipOrigen ?? null,
    });

    return this.mapearEspacio(actualizado);
  }

  private mapearTipoEspacio(t: {
    id: number;
    nombre: string;
    horaCierreDefecto: Date;
    permiteExtension0030: boolean;
    bufferDefectoMin: number;
    requiereContrato: boolean;
  }): TipoEspacioDto {
    return {
      id: t.id,
      nombre: t.nombre,
      horaCierreDefecto: formatearTimeDbAHhMm(t.horaCierreDefecto),
      permiteExtension0030: t.permiteExtension0030,
      bufferDefectoMin: t.bufferDefectoMin,
      requiereContrato: t.requiereContrato,
    };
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
  }): TarifaDto {
    return {
      id: t.id,
      espacioId: t.espacioId,
      modalidad: t.modalidad,
      diaSemana: t.diaSemana,
      esFeriado: t.esFeriado,
      horaInicio: formatearTimeDbAHhMm(t.horaInicio),
      horaFin: formatearTimeDbAHhMm(t.horaFin),
      precioBs: Number(t.precioBs),
      vigente: t.vigente,
    };
  }

  private mapearEspacio(e: {
    id: number;
    tipoEspacioId: number;
    nombre: string;
    ubicacion: string;
    capacidad: number;
    cantidadBalcones: number;
    tieneCocinaAuxiliar: boolean;
    duracionMinimaMin: number;
    tiempoBufferMin: number;
    montoGarantia: Prisma.Decimal;
    estado: string;
    tipoEspacio: {
      id: number;
      nombre: string;
      horaCierreDefecto: Date;
      permiteExtension0030: boolean;
      bufferDefectoMin: number;
      requiereContrato: boolean;
    };
    tarifas: Array<{
      id: number;
      espacioId: number;
      modalidad: string;
      diaSemana: number | null;
      esFeriado: boolean;
      horaInicio: Date;
      horaFin: Date;
      precioBs: Prisma.Decimal;
      vigente: boolean;
    }>;
  }): EspacioDto {
    return {
      id: e.id,
      tipoEspacioId: e.tipoEspacioId,
      nombre: e.nombre,
      ubicacion: e.ubicacion,
      capacidad: e.capacidad,
      cantidadBalcones: e.cantidadBalcones,
      tieneCocinaAuxiliar: e.tieneCocinaAuxiliar,
      duracionMinimaMin: e.duracionMinimaMin,
      tiempoBufferMin: e.tiempoBufferMin,
      montoGarantia: Number(e.montoGarantia),
      estado: e.estado,
      tipoEspacio: this.mapearTipoEspacio(e.tipoEspacio),
      tarifas: e.tarifas.map((t) => this.mapearTarifa(t)),
    };
  }
}
