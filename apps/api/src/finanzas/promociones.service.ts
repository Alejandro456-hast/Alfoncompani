import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Promocion } from '@prisma/client';
import {
  TipoDescuento,
  type PromocionDto,
  type ValidacionPromocionDto,
} from '@alfoncompani/shared';
import { AuditoriaService } from '../auditoria/auditoria.service';
import type { UsuarioAutenticado } from '../auth/interfaces/usuario-autenticado.interface';
import {
  descomponerEnLaPaz,
  redondearBs,
} from '../infraestructura/utils/tiempo-lapaz.util';
import { PrismaService } from '../prisma/prisma.service';
import type {
  ActualizarPromocionDto,
  CrearPromocionDto,
  ValidarPromocionDto,
} from './dto/promociones-penalizaciones.dto';
import { calcularDescuentoCupon } from './reglas-financieras.util';

@Injectable()
export class PromocionesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoriaService: AuditoriaService,
  ) {}

  async crearPromocion(
    dto: CrearPromocionDto,
    actor: UsuarioAutenticado,
    ipOrigen?: string | null,
  ): Promise<PromocionDto> {
    const codigo = dto.codigoCupon.trim().toUpperCase();
    this.validarRangoYValor(dto.tipoDescuento, dto.valor, dto.fechaInicio, dto.fechaFin);

    const existente = await this.prisma.promocion.findUnique({
      where: { codigoCupon: codigo },
    });
    if (existente) {
      throw new ConflictException(
        `Ya existe una promoción registrada con el código "${codigo}".`,
      );
    }

    const creada = await this.prisma.promocion.create({
      data: {
        codigoCupon: codigo,
        descripcion: dto.descripcion ?? null,
        tipoDescuento: dto.tipoDescuento,
        valor: redondearBs(dto.valor),
        fechaInicio: new Date(`${dto.fechaInicio}T00:00:00.000Z`),
        fechaFin: new Date(`${dto.fechaFin}T00:00:00.000Z`),
        limiteUsos: dto.limiteUsos,
        activo: dto.activo ?? true,
      },
    });

    await this.auditoriaService.registrar({
      usuarioId: actor.id,
      accion: 'CREAR_PROMOCION',
      entidad: 'promociones',
      registroId: creada.id,
      datosNuevos: {
        codigoCupon: creada.codigoCupon,
        tipoDescuento: creada.tipoDescuento,
        valor: Number(creada.valor),
        fechaInicio: dto.fechaInicio,
        fechaFin: dto.fechaFin,
        limiteUsos: creada.limiteUsos,
      },
      ipOrigen: ipOrigen ?? null,
    });

    return this.mapearPromocion(creada);
  }

  async actualizarPromocion(
    id: number,
    dto: ActualizarPromocionDto,
    actor: UsuarioAutenticado,
    ipOrigen?: string | null,
  ): Promise<PromocionDto> {
    const actual = await this.prisma.promocion.findUnique({ where: { id } });
    if (!actual) {
      throw new NotFoundException(`No se encontró la promoción con ID ${id}.`);
    }

    const tipoFinal = dto.tipoDescuento ?? actual.tipoDescuento;
    const valorFinal =
      dto.valor !== undefined ? dto.valor : Number(actual.valor);
    const inicioFinal =
      dto.fechaInicio ?? actual.fechaInicio.toISOString().slice(0, 10);
    const finFinal =
      dto.fechaFin ?? actual.fechaFin.toISOString().slice(0, 10);

    this.validarRangoYValor(tipoFinal, valorFinal, inicioFinal, finFinal);

    if (
      dto.limiteUsos !== undefined &&
      dto.limiteUsos < actual.usosActuales
    ) {
      throw new BadRequestException(
        `El nuevo límite de usos (${dto.limiteUsos}) no puede ser menor a los usos ya consumidos (${actual.usosActuales}).`,
      );
    }

    const codigoNuevo = dto.codigoCupon
      ? dto.codigoCupon.trim().toUpperCase()
      : undefined;
    if (codigoNuevo && codigoNuevo !== actual.codigoCupon) {
      const colision = await this.prisma.promocion.findUnique({
        where: { codigoCupon: codigoNuevo },
      });
      if (colision) {
        throw new ConflictException(
          `Ya existe otra promoción con el código "${codigoNuevo}".`,
        );
      }
    }

    const actualizada = await this.prisma.promocion.update({
      where: { id },
      data: {
        ...(codigoNuevo !== undefined ? { codigoCupon: codigoNuevo } : {}),
        ...(dto.descripcion !== undefined
          ? { descripcion: dto.descripcion }
          : {}),
        ...(dto.tipoDescuento !== undefined
          ? { tipoDescuento: dto.tipoDescuento }
          : {}),
        ...(dto.valor !== undefined ? { valor: redondearBs(dto.valor) } : {}),
        ...(dto.fechaInicio !== undefined
          ? { fechaInicio: new Date(`${dto.fechaInicio}T00:00:00.000Z`) }
          : {}),
        ...(dto.fechaFin !== undefined
          ? { fechaFin: new Date(`${dto.fechaFin}T00:00:00.000Z`) }
          : {}),
        ...(dto.limiteUsos !== undefined ? { limiteUsos: dto.limiteUsos } : {}),
        ...(dto.activo !== undefined ? { activo: dto.activo } : {}),
      },
    });

    await this.auditoriaService.registrar({
      usuarioId: actor.id,
      accion: 'ACTUALIZAR_PROMOCION',
      entidad: 'promociones',
      registroId: id,
      datosAnteriores: {
        codigoCupon: actual.codigoCupon,
        valor: Number(actual.valor),
        limiteUsos: actual.limiteUsos,
        activo: actual.activo,
      },
      datosNuevos: {
        codigoCupon: actualizada.codigoCupon,
        valor: Number(actualizada.valor),
        limiteUsos: actualizada.limiteUsos,
        activo: actualizada.activo,
      },
      ipOrigen: ipOrigen ?? null,
    });

    return this.mapearPromocion(actualizada);
  }

  async listarPromociones(incluirInactivas = false): Promise<PromocionDto[]> {
    const registros = await this.prisma.promocion.findMany({
      where: incluirInactivas ? {} : { activo: true },
      orderBy: { id: 'desc' },
    });
    return registros.map((p) => this.mapearPromocion(p));
  }

  async validarCupon(dto: ValidarPromocionDto): Promise<ValidacionPromocionDto> {
    const codigo = dto.codigoCupon.trim().toUpperCase();
    const promo = await this.prisma.promocion.findUnique({
      where: { codigoCupon: codigo },
    });

    if (!promo) {
      throw new NotFoundException(
        `El cupón promocional "${codigo}" no existe.`,
      );
    }

    this.asegurarVigenciaYCupos(promo);

    const montoBaseBs = redondearBs(dto.montoBaseBs ?? 0);
    const descuentoCalculadoBs = calcularDescuentoCupon(
      montoBaseBs,
      promo.tipoDescuento,
      Number(promo.valor),
    );
    const montoFinalBs = Math.max(
      0,
      redondearBs(montoBaseBs - descuentoCalculadoBs),
    );

    return {
      valido: true,
      mensaje: `Cupón "${promo.codigoCupon}" válido y aplicable.`,
      promocion: this.mapearPromocion(promo),
      montoBaseBs,
      descuentoCalculadoBs,
      montoFinalBs,
    };
  }

  asegurarVigenciaYCupos(promo: Promocion, fechaReferencia = new Date()): void {
    if (!promo.activo) {
      throw new BadRequestException(
        `El cupón "${promo.codigoCupon}" se encuentra inactivo.`,
      );
    }

    const hoyLaPaz = descomponerEnLaPaz(fechaReferencia).claveFecha;
    const inicioClave = promo.fechaInicio.toISOString().slice(0, 10);
    const finClave = promo.fechaFin.toISOString().slice(0, 10);

    if (hoyLaPaz < inicioClave || hoyLaPaz > finClave) {
      throw new BadRequestException(
        `El cupón "${promo.codigoCupon}" está fuera de su periodo de vigencia (${inicioClave} al ${finClave}).`,
      );
    }

    if (promo.usosActuales >= promo.limiteUsos) {
      throw new BadRequestException(
        `El cupón "${promo.codigoCupon}" ya alcanzó su límite máximo de usos (${promo.limiteUsos}).`,
      );
    }
  }

  private validarRangoYValor(
    tipoDescuento: string,
    valor: number,
    fechaInicio: string,
    fechaFin: string,
  ): void {
    if (fechaInicio > fechaFin) {
      throw new BadRequestException(
        'La fechaInicio de la promoción no puede ser posterior a fechaFin.',
      );
    }
    if (tipoDescuento === TipoDescuento.PORCENTAJE && valor > 100) {
      throw new BadRequestException(
        'Un descuento en PORCENTAJE no puede superar el 100 %.',
      );
    }
  }

  mapearPromocion(p: Promocion): PromocionDto {
    const hoyLaPaz = descomponerEnLaPaz(new Date()).claveFecha;
    const fechaInicio = p.fechaInicio.toISOString().slice(0, 10);
    const fechaFin = p.fechaFin.toISOString().slice(0, 10);
    const usosDisponibles = Math.max(0, p.limiteUsos - p.usosActuales);
    const vigenteHoy =
      p.activo &&
      usosDisponibles > 0 &&
      hoyLaPaz >= fechaInicio &&
      hoyLaPaz <= fechaFin;

    return {
      id: p.id,
      codigoCupon: p.codigoCupon,
      descripcion: p.descripcion,
      tipoDescuento: p.tipoDescuento,
      valor: redondearBs(Number(p.valor)),
      fechaInicio,
      fechaFin,
      limiteUsos: p.limiteUsos,
      usosActuales: p.usosActuales,
      usosDisponibles,
      vigenteHoy,
      activo: p.activo,
    };
  }
}
