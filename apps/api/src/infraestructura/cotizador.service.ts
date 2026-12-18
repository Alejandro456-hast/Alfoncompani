import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  ADELANTO_MINIMO_PORCENTAJE,
  EstadoEspacio,
  MAX_STRIKES_SIN_RESTRICCION,
  MONEDA,
  ModalidadTarifa,
  TipoDescuento,
  UbicacionEspacio,
  ZONA_HORARIA,
  type DetalleCotizacionEspacioDto,
  type DetalleCotizacionServicioDto,
  type ResultadoCotizacionDto,
} from '@alfoncompani/shared';
import { PrismaService } from '../prisma/prisma.service';
import type {
  CotizarReservaDto,
  ServicioCotizarItemDto,
} from './dto/cotizar.dto';
import {
  MINUTO_APERTURA,
  MINUTO_CIERRE_ORDINARIO,
  MINUTO_LIMITE_EXT_ESPECIAL,
  MINUTO_LIMITE_EXT_ORDINARIA,
  descomponerEnLaPaz,
  formatearTimeDbAHhMm,
  inicioDiaLaPazUtcMs,
  rangoTarifaEnMinutosJornada,
  redondearBs,
} from './utils/tiempo-lapaz.util';

interface TarifaRegistro {
  id: number;
  espacioId: number;
  modalidad: string;
  diaSemana: number | null;
  esFeriado: boolean;
  horaInicio: Date;
  horaFin: Date;
  precioBs: Prisma.Decimal | number;
  vigente: boolean;
}

interface EspacioConRelaciones {
  id: number;
  nombre: string;
  ubicacion: string;
  duracionMinimaMin: number;
  tiempoBufferMin: number;
  montoGarantia: Prisma.Decimal | number;
  estado: string;
  tipoEspacio: {
    id: number;
    nombre: string;
    permiteExtension0030: boolean;
    requiereContrato: boolean;
  };
  tarifas: TarifaRegistro[];
}

interface CandidatoTarifaOrdinaria {
  modalidad: string;
  tarifaReferenciaBs: number;
  subtotalBs: number;
  desglose: string[];
  esBloqueNocturno: boolean;
  esBloqueDiurno: boolean;
}

interface ResultadoInternoEspacio {
  detalle: DetalleCotizacionEspacioDto;
  esExtensionOrdinaria: boolean;
  esExtensionEspecial: boolean;
  requiereAprobacionAdmin: boolean;
  requiereContrato: boolean;
  montoGarantiaBs: number;
  observaciones: string[];
}

@Injectable()
export class CotizadorService {
  constructor(private readonly prisma: PrismaService) {}

  async cotizar(dto: CotizarReservaDto): Promise<ResultadoCotizacionDto> {
    const tieneEspacio = dto.espacioId !== undefined && dto.espacioId !== null;
    const tieneCombo = dto.comboId !== undefined && dto.comboId !== null;
    if (tieneEspacio === tieneCombo) {
      throw new BadRequestException(
        'Debe especificar exactamente uno: espacioId o comboId.',
      );
    }

    const inicio = new Date(dto.fechaInicio);
    const fin = new Date(dto.fechaFin);

    if (Number.isNaN(inicio.getTime()) || Number.isNaN(fin.getTime())) {
      throw new BadRequestException(
        'Las fechas proporcionadas no tienen un formato válido.',
      );
    }

    if (inicio.getTime() >= fin.getTime()) {
      throw new BadRequestException(
        'La fecha y hora de inicio debe ser estrictamente anterior a la fecha y hora de finalización.',
      );
    }

    const esFeriado = dto.esFeriado ?? false;
    const serviciosExtra = await this.calcularServiciosExtra(
      dto.servicios ?? [],
    );

    const resultadoBase = tieneEspacio
      ? await this.cotizarPorEspacio(
          dto.espacioId!,
          inicio,
          fin,
          esFeriado,
          serviciosExtra,
        )
      : await this.cotizarPorCombo(
          dto.comboId!,
          inicio,
          fin,
          esFeriado,
          serviciosExtra,
        );

    return this.aplicarPromocionYStrikesEnCotizacion(
      resultadoBase,
      dto.codigoPromocion,
      dto.clienteId,
    );
  }

  private async aplicarPromocionYStrikesEnCotizacion(
    base: ResultadoCotizacionDto,
    codigoPromocionRaw?: string,
    clienteId?: number,
  ): Promise<ResultadoCotizacionDto> {
    let totalBs = base.totalBs;
    let descuentoBs = base.descuentoBs;
    let descuentoPromocionBs = 0;
    let codigoPromocion: string | null = null;
    const observaciones = [...base.observaciones];

    const codigoLimpio = codigoPromocionRaw?.trim().toUpperCase();
    if (codigoLimpio && codigoLimpio.length > 0) {
      const promo = await this.prisma.promocion.findUnique({
        where: { codigoCupon: codigoLimpio },
      });
      if (!promo) {
        throw new NotFoundException(
          `El cupón promocional "${codigoLimpio}" no existe.`,
        );
      }
      if (!promo.activo) {
        throw new BadRequestException(
          `El cupón "${promo.codigoCupon}" se encuentra inactivo.`,
        );
      }
      const hoyLaPaz = descomponerEnLaPaz(new Date()).claveFecha;
      const iniClave = promo.fechaInicio.toISOString().slice(0, 10);
      const finClave = promo.fechaFin.toISOString().slice(0, 10);
      if (hoyLaPaz < iniClave || hoyLaPaz > finClave) {
        throw new BadRequestException(
          `El cupón "${promo.codigoCupon}" está fuera de su rango de vigencia (${iniClave} al ${finClave}).`,
        );
      }
      if (promo.usosActuales >= promo.limiteUsos) {
        throw new BadRequestException(
          `El cupón "${promo.codigoCupon}" ya agotó su límite máximo de usos (${promo.limiteUsos}).`,
        );
      }

      const valor = Number(promo.valor);
      if (promo.tipoDescuento === TipoDescuento.PORCENTAJE) {
        descuentoPromocionBs = Math.min(
          totalBs,
          redondearBs((totalBs * valor) / 100),
        );
      } else {
        descuentoPromocionBs = Math.min(totalBs, redondearBs(valor));
      }

      descuentoBs = redondearBs(descuentoBs + descuentoPromocionBs);
      totalBs = Math.max(0, redondearBs(totalBs - descuentoPromocionBs));
      codigoPromocion = promo.codigoCupon;
      observaciones.push(
        `Cupón promocional "${promo.codigoCupon}" aplicado: -${descuentoPromocionBs.toFixed(2)} Bs.`,
      );
    }

    let porcentajeAdelanto: number = ADELANTO_MINIMO_PORCENTAJE;
    if (clienteId !== undefined && clienteId !== null) {
      const cliente = await this.prisma.usuario.findUnique({
        where: { id: clienteId },
        select: { strikesAcumulados: true },
      });
      if (
        cliente &&
        cliente.strikesAcumulados >= MAX_STRIKES_SIN_RESTRICCION
      ) {
        porcentajeAdelanto = 100;
        observaciones.push(
          `Restricción RN-08 activa (${cliente.strikesAcumulados} strikes): requiere pago del 100 % por adelantado para confirmar.`,
        );
      }
    }

    const adelantoMinimoBs = redondearBs((totalBs * porcentajeAdelanto) / 100);

    return {
      ...base,
      descuentoBs,
      totalBs,
      adelantoMinimoBs,
      porcentajeAdelantoRequerido: porcentajeAdelanto,
      codigoPromocion,
      descuentoPromocionBs,
      observaciones,
    };
  }

  private async cotizarPorEspacio(
    espacioId: number,
    inicio: Date,
    fin: Date,
    esFeriado: boolean,
    serviciosExtra: DetalleCotizacionServicioDto[],
  ): Promise<ResultadoCotizacionDto> {
    const espacio = await this.prisma.espacio.findUnique({
      where: { id: espacioId },
      include: {
        tipoEspacio: true,
        tarifas: { where: { vigente: true } },
      },
    });

    if (!espacio) {
      throw new NotFoundException(
        `No se encontró el espacio con ID ${espacioId}.`,
      );
    }

    if (espacio.estado !== EstadoEspacio.DISPONIBLE) {
      throw new BadRequestException(
        `El espacio "${espacio.nombre}" no se encuentra disponible actualmente (estado: ${espacio.estado}).`,
      );
    }

    await this.verificarSinBloqueoMantenimiento(
      espacio.id,
      espacio.nombre,
      inicio,
      fin,
    );

    const calculo = this.evaluarEspacioEnRango(
      espacio,
      inicio,
      fin,
      esFeriado,
      false,
    );

    const subtotalEspaciosBs = redondearBs(calculo.detalle.subtotalBs);
    const subtotalServiciosExtraBs = redondearBs(
      serviciosExtra.reduce((acc, s) => acc + s.subtotalBs, 0),
    );
    const subtotalBrutoBs = redondearBs(
      subtotalEspaciosBs + subtotalServiciosExtraBs,
    );
    const totalBs = subtotalBrutoBs;
    const adelantoMinimoBs = redondearBs(
      (totalBs * ADELANTO_MINIMO_PORCENTAJE) / 100,
    );

    const observaciones = [...calculo.observaciones];
    if (serviciosExtra.some((s) => s.requiereGarantiaExtra)) {
      observaciones.push(
        'Incluye equipamiento con garantía adicional sujeta a acta de entrega en recepción.',
      );
    }

    return {
      modo: 'ESPACIO',
      zonaHoraria: ZONA_HORARIA,
      moneda: MONEDA,
      comboId: null,
      comboNombre: null,
      fechaInicio: inicio.toISOString(),
      fechaFin: fin.toISOString(),
      fechaFinConBuffer: calculo.detalle.fechaFinConBuffer,
      esFeriado,
      esExtensionOrdinaria: calculo.esExtensionOrdinaria,
      esExtensionEspecial: calculo.esExtensionEspecial,
      requiereAprobacionAdmin: calculo.requiereAprobacionAdmin,
      requiereContrato: calculo.requiereContrato,
      detallesEspacios: [calculo.detalle],
      detallesServicios: serviciosExtra,
      subtotalEspaciosBs,
      subtotalServiciosComboBs: 0,
      subtotalServiciosExtraBs,
      subtotalBrutoBs,
      descuentoPorcentaje: 0,
      descuentoBs: 0,
      totalBs,
      adelantoMinimoBs,
      montoGarantiaBs: calculo.montoGarantiaBs,
      observaciones,
    };
  }

  private async cotizarPorCombo(
    comboId: number,
    inicio: Date,
    fin: Date,
    esFeriado: boolean,
    serviciosExtra: DetalleCotizacionServicioDto[],
  ): Promise<ResultadoCotizacionDto> {
    const combo = await this.prisma.paqueteCombo.findUnique({
      where: { id: comboId },
      include: {
        detalles: {
          include: {
            espacio: {
              include: {
                tipoEspacio: true,
                tarifas: { where: { vigente: true } },
              },
            },
            servicio: true,
          },
          orderBy: { id: 'asc' },
        },
      },
    });

    if (!combo) {
      throw new NotFoundException(
        `No se encontró el paquete combo con ID ${comboId}.`,
      );
    }

    if (!combo.activo) {
      throw new BadRequestException(
        `El paquete combo "${combo.nombre}" no se encuentra activo.`,
      );
    }

    const duracionSolicitadaMin = (fin.getTime() - inicio.getTime()) / 60_000;
    const duracionComboMin = combo.duracionHoras * 60;

    if (duracionSolicitadaMin < duracionComboMin) {
      throw new BadRequestException(
        `El paquete "${combo.nombre}" exige una ventana mínima de ${combo.duracionHoras} horas (${duracionComboMin} minutos).`,
      );
    }

    const detallesEspacios: DetalleCotizacionEspacioDto[] = [];
    const detallesServiciosCombo: DetalleCotizacionServicioDto[] = [];
    let esExtensionOrdinaria = false;
    let esExtensionEspecial = false;
    let requiereAprobacionAdmin = false;
    let maxFinConBufferMs = fin.getTime();
    const observaciones: string[] = [];

    for (const item of combo.detalles) {
      if (item.espacio) {
        if (item.espacio.estado !== EstadoEspacio.DISPONIBLE) {
          throw new BadRequestException(
            `El espacio "${item.espacio.nombre}" incluido en el combo no está disponible (${item.espacio.estado}).`,
          );
        }

        // Si el ítem tiene horasIncluidas menores a la ventana total (ej. 2h Cancha de Fútbol en un combo de 6h),
        // su bloque inicia junto con el combo y dura horasIncluidas; si el cliente extendió más allá de duracionHoras
        // en los espacios principales (horasIncluidas === duracionHoras), acompaña hasta `fin`.
        const horasItem = item.horasIncluidas ?? combo.duracionHoras;
        const finEspacio =
          horasItem < combo.duracionHoras
            ? new Date(inicio.getTime() + horasItem * 60 * 60_000)
            : fin;

        const evalEspacio = this.evaluarEspacioEnRango(
          item.espacio,
          inicio,
          finEspacio,
          esFeriado,
          true,
        );

        await this.verificarSinBloqueoMantenimiento(
          item.espacio.id,
          item.espacio.nombre,
          inicio,
          finEspacio,
        );

        detallesEspacios.push(evalEspacio.detalle);
        esExtensionOrdinaria =
          esExtensionOrdinaria || evalEspacio.esExtensionOrdinaria;
        esExtensionEspecial =
          esExtensionEspecial || evalEspacio.esExtensionEspecial;
        requiereAprobacionAdmin =
          requiereAprobacionAdmin || evalEspacio.requiereAprobacionAdmin;

        const finBufferMs = new Date(
          evalEspacio.detalle.fechaFinConBuffer,
        ).getTime();
        if (finBufferMs > maxFinConBufferMs) {
          maxFinConBufferMs = finBufferMs;
        }
        observaciones.push(...evalEspacio.observaciones);
      } else if (item.servicio) {
        if (!item.servicio.activo) {
          throw new BadRequestException(
            `El servicio "${item.servicio.nombre}" incluido en el combo se encuentra inactivo.`,
          );
        }
        if (item.cantidad > item.servicio.stockTotal) {
          throw new BadRequestException(
            `Stock insuficiente en catálogo para "${item.servicio.nombre}" (requerido: ${item.cantidad}, total: ${item.servicio.stockTotal}).`,
          );
        }
        const precioUnit = Number(item.servicio.precioUnitarioBs);
        const subtotal = redondearBs(precioUnit * item.cantidad);
        detallesServiciosCombo.push({
          servicioId: item.servicio.id,
          nombre: item.servicio.nombre,
          cantidad: item.cantidad,
          precioUnitarioBs: precioUnit,
          subtotalBs: subtotal,
          incluidoEnCombo: true,
          requiereGarantiaExtra: item.servicio.requiereGarantiaExtra,
        });
      }
    }

    const subtotalEspaciosBs = redondearBs(
      detallesEspacios.reduce((acc, e) => acc + e.subtotalBs, 0),
    );
    const subtotalServiciosComboBs = redondearBs(
      detallesServiciosCombo.reduce((acc, s) => acc + s.subtotalBs, 0),
    );
    const baseComboBs = redondearBs(
      subtotalEspaciosBs + subtotalServiciosComboBs,
    );
    const descuentoPorcentaje = Number(combo.descuentoPorcentaje);
    const descuentoBs = redondearBs(
      (baseComboBs * descuentoPorcentaje) / 100,
    );

    const subtotalServiciosExtraBs = redondearBs(
      serviciosExtra.reduce((acc, s) => acc + s.subtotalBs, 0),
    );

    const subtotalBrutoBs = redondearBs(baseComboBs + subtotalServiciosExtraBs);
    const totalBs = redondearBs(
      baseComboBs - descuentoBs + subtotalServiciosExtraBs,
    );
    const adelantoMinimoBs = redondearBs(
      (totalBs * ADELANTO_MINIMO_PORCENTAJE) / 100,
    );
    const montoGarantiaBs = redondearBs(Number(combo.montoGarantiaBs));

    return {
      modo: 'COMBO',
      zonaHoraria: ZONA_HORARIA,
      moneda: MONEDA,
      comboId: combo.id,
      comboNombre: combo.nombre,
      fechaInicio: inicio.toISOString(),
      fechaFin: fin.toISOString(),
      fechaFinConBuffer: new Date(maxFinConBufferMs).toISOString(),
      esFeriado,
      esExtensionOrdinaria,
      esExtensionEspecial,
      requiereAprobacionAdmin,
      requiereContrato: true, // RN-06: Todo paquete combo exige contrato y garantía
      detallesEspacios,
      detallesServicios: [...detallesServiciosCombo, ...serviciosExtra],
      subtotalEspaciosBs,
      subtotalServiciosComboBs,
      subtotalServiciosExtraBs,
      subtotalBrutoBs,
      descuentoPorcentaje,
      descuentoBs,
      totalBs,
      adelantoMinimoBs,
      montoGarantiaBs,
      observaciones: Array.from(new Set(observaciones)),
    };
  }

  /**
   * Evalúa un espacio individual en la ventana [inicio, fin] en zona America/La_Paz,
   * validando RN-01, RN-02, RN-03, RN-06 y calculando la tarifa vigente más favorable.
   */
  evaluarEspacioEnRango(
    espacio: EspacioConRelaciones,
    inicio: Date,
    fin: Date,
    esFeriado: boolean,
    esParteDeCombo: boolean,
  ): ResultadoInternoEspacio {
    const inicioDiaMs = inicioDiaLaPazUtcMs(inicio);
    const infoInicio = descomponerEnLaPaz(inicio);
    const diaSemana = infoInicio.diaSemana; // 0=Dom, 1=Lun, 2=Mar, 3=Mié, 4=Jue, 5=Vie, 6=Sáb

    const startMin = (inicio.getTime() - inicioDiaMs) / 60_000;
    const endMin = (fin.getTime() - inicioDiaMs) / 60_000;
    const duracionMinutos = endMin - startMin;

    if (!Number.isInteger(startMin) || !Number.isInteger(endMin)) {
      throw new BadRequestException(
        'Los horarios de inicio y fin deben expresarse en minutos exactos.',
      );
    }

    // RN-01: Apertura desde las 08:00 en America/La_Paz
    if (startMin < MINUTO_APERTURA) {
      throw new BadRequestException(
        `El complejo AlfonCompani abre a las 08:00 (America/La_Paz). No se permiten reservas que inicien antes de las 08:00 (RN-01).`,
      );
    }

    const esExterior =
      !espacio.tipoEspacio.permiteExtension0030 ||
      espacio.ubicacion === UbicacionEspacio.EXTERIOR;

    // RN-01: Espacios exteriores cierran obligatoriamente a las 22:30
    if (esExterior && endMin > MINUTO_CIERRE_ORDINARIO) {
      throw new BadRequestException(
        `El espacio exterior "${espacio.nombre}" opera únicamente hasta las 22:30 (RN-01).`,
      );
    }

    // RN-02: Tope máximo de madrugada para extensión extraordinaria >00:30
    if (!esExterior && endMin > MINUTO_LIMITE_EXT_ESPECIAL) {
      throw new BadRequestException(
        `La reserva de "${espacio.nombre}" supera el límite máximo permitido de madrugada (06:00 del día siguiente).`,
      );
    }

    if (!esParteDeCombo && duracionMinutos < espacio.duracionMinimaMin) {
      throw new BadRequestException(
        `La duración mínima para "${espacio.nombre}" es de ${espacio.duracionMinimaMin} minutos (${espacio.duracionMinimaMin / 60} h).`,
      );
    }

    const esExtensionEspecial =
      !esExterior && endMin > MINUTO_LIMITE_EXT_ORDINARIA;
    const esExtensionOrdinaria =
      !esExterior &&
      !esExtensionEspecial &&
      endMin > MINUTO_CIERRE_ORDINARIO;
    const requiereAprobacionAdmin = esExtensionEspecial;

    const tarifasElegibles = this.filtrarTarifasPorDiaYFeriado(
      espacio.tarifas,
      diaSemana,
      esFeriado,
    );

    const ordEnd = Math.min(endMin, MINUTO_LIMITE_EXT_ORDINARIA);
    if (ordEnd <= startMin) {
      throw new BadRequestException(
        'La reserva debe iniciar dentro del horario operativo del día (08:00 a 23:59).',
      );
    }

    // Evaluar tramo ordinario (<= 00:30)
    const candidatoOrdinario = this.seleccionarMejorTarifaOrdinaria(
      espacio,
      tarifasElegibles,
      startMin,
      ordEnd,
      diaSemana,
      esFeriado,
    );

    let subtotalTotalEspacio = candidatoOrdinario.subtotalBs;
    const desgloseTramos = [...candidatoOrdinario.desglose];
    const observaciones: string[] = [];
    let modalidadFinal = candidatoOrdinario.modalidad;

    // Evaluar tramo extraordinario (> 00:30 — RN-02)
    if (esExtensionEspecial) {
      const extraMin = endMin - MINUTO_LIMITE_EXT_ORDINARIA;
      const horasExtra = extraMin / 60;
      const tarifaExtra = this.buscarTarifaExtra0030(
        tarifasElegibles,
        MINUTO_LIMITE_EXT_ORDINARIA,
        endMin,
      );

      if (tarifaExtra) {
        const precioHoraExtra = Number(tarifaExtra.precioBs);
        const recargoExtra = redondearBs(horasExtra * precioHoraExtra);
        subtotalTotalEspacio = redondearBs(subtotalTotalEspacio + recargoExtra);
        modalidadFinal = `${candidatoOrdinario.modalidad}+${ModalidadTarifa.EXTRA_0030}`;
        desgloseTramos.push(
          `Extensión >00:30 (${horasExtra} h × ${precioHoraExtra.toFixed(2)} Bs/h) = ${recargoExtra.toFixed(2)} Bs`,
        );
      } else {
        modalidadFinal = `${candidatoOrdinario.modalidad}+${ModalidadTarifa.EXTRA_0030}`;
        observaciones.push(
          `Recargo EXTRA_0030 para "${espacio.nombre}" sujeto a definición del Administrador al aprobar (RN-02).`,
        );
      }

      observaciones.push(
        `Solicitud con cierre posterior a 00:30: requiere aprobación previa del Administrador (estado PEND_APROB_ADMIN, RN-02).`,
      );
    } else if (esExtensionOrdinaria) {
      observaciones.push(
        `Incluye extensión horaria ordinaria entre 22:30 y 00:30 (RN-01).`,
      );
    }

    const fechaFinConBuffer = new Date(
      fin.getTime() + espacio.tiempoBufferMin * 60_000,
    );

    const requiereContrato =
      espacio.tipoEspacio.requiereContrato || esExtensionEspecial;

    const montoGarantiaBs = this.calcularGarantiaEspacio(
      espacio,
      candidatoOrdinario,
      esExtensionEspecial,
    );

    return {
      detalle: {
        espacioId: espacio.id,
        espacioNombre: espacio.nombre,
        ubicacion: espacio.ubicacion,
        fechaInicio: inicio.toISOString(),
        fechaFin: fin.toISOString(),
        tiempoBufferMin: espacio.tiempoBufferMin,
        fechaFinConBuffer: fechaFinConBuffer.toISOString(),
        duracionMinutos,
        modalidadAplicada: modalidadFinal,
        tarifaReferenciaBs: candidatoOrdinario.tarifaReferenciaBs,
        subtotalBs: redondearBs(subtotalTotalEspacio),
        desgloseTramos,
      },
      esExtensionOrdinaria,
      esExtensionEspecial,
      requiereAprobacionAdmin,
      requiereContrato,
      montoGarantiaBs,
      observaciones,
    };
  }

  private filtrarTarifasPorDiaYFeriado(
    tarifas: TarifaRegistro[],
    diaSemana: number,
    esFeriado: boolean,
  ): TarifaRegistro[] {
    const vigentes = tarifas.filter((t) => t.vigente);

    if (esFeriado) {
      // En feriado: aplican tarifas explícitas de feriado o tarifas generales (diaSemana === null),
      // evitando aplicar descuentos exclusivos de días laborales lunes-jueves.
      return vigentes.filter(
        (t) => t.esFeriado || (!t.esFeriado && t.diaSemana === null),
      );
    }

    return vigentes.filter(
      (t) =>
        !t.esFeriado && (t.diaSemana === null || t.diaSemana === diaSemana),
    );
  }

  private seleccionarMejorTarifaOrdinaria(
    espacio: EspacioConRelaciones,
    tarifasElegibles: TarifaRegistro[],
    startMin: number,
    ordEnd: number,
    diaSemana: number,
    esFeriado: boolean,
  ): CandidatoTarifaOrdinaria {
    const candidatos: CandidatoTarifaOrdinaria[] = [];
    const ordMin = ordEnd - startMin;

    // Candidato A: Cálculo por tramos POR_HORA
    const porHora = this.evaluarTramosPorHora(
      tarifasElegibles,
      startMin,
      ordEnd,
      diaSemana,
      esFeriado,
    );
    if (porHora) {
      candidatos.push(porHora);
    }

    // Candidato B: Tarifas BLOQUE_6H (+ cola eventual por hora ej. extensión 22:30-00:30)
    const tarifasBloque = tarifasElegibles.filter(
      (t) => t.modalidad === ModalidadTarifa.BLOQUE_6H,
    );

    for (const tb of tarifasBloque) {
      const { inicioMin: bInicio, finMin: bFin } = rangoTarifaEnMinutosJornada(
        tb.horaInicio,
        tb.horaFin,
      );
      const amplitudVentana = bFin - bInicio;
      const precioBloque = Number(tb.precioBs);
      const etiquetaRango = `${formatearTimeDbAHhMm(tb.horaInicio)}–${formatearTimeDbAHhMm(tb.horaFin)}`;
      const esNocturno = bInicio >= 17 * 60;
      const esDiurno = !esNocturno && bFin <= 17 * 60;

      // Caso B1: Tarifa de jornada amplia (ej. Cocina Principal 08:00-00:30 = 450 Bs)
      if (amplitudVentana > 600 && startMin >= bInicio && ordEnd <= bFin) {
        if (ordMin > 0) {
          candidatos.push({
            modalidad: ModalidadTarifa.BLOQUE_6H,
            tarifaReferenciaBs: precioBloque,
            subtotalBs: redondearBs(precioBloque),
            desglose: [
              `Bloque de evento (${etiquetaRango}) = ${precioBloque.toFixed(2)} Bs`,
            ],
            esBloqueNocturno: false,
            esBloqueDiurno: false,
          });
        }
        continue;
      }

      // Caso B2: Bloque de hasta 6 horas ordinarias (<= 360 min) dentro de [bInicio, bFin].
      // Permite iniciar p. ej. a las 19:00 o 20:00 en viernes–domingo cubriendo hasta las 00:30 con el bloque nocturno
      // (y sumando EXTRA_0030 si continúa después de las 00:30), respetando siempre duracionMinimaMin total del espacio.
      if (ordMin > 0 && ordMin <= 360 && startMin >= bInicio && ordEnd <= bFin) {
        const etiquetaBloque =
          ordMin === 360
            ? `Bloque 6h (${etiquetaRango}) = ${precioBloque.toFixed(2)} Bs`
            : `Bloque hasta 6h (${etiquetaRango}) = ${precioBloque.toFixed(2)} Bs`;
        candidatos.push({
          modalidad: ModalidadTarifa.BLOQUE_6H,
          tarifaReferenciaBs: precioBloque,
          subtotalBs: redondearBs(precioBloque),
          desglose: [etiquetaBloque],
          esBloqueNocturno: esNocturno,
          esBloqueDiurno: esDiurno,
        });
      }

      // Caso B3: Bloque de 6 horas + horas adicionales ordinarias (ej. 17:00-00:30 = 6h bloque + 1.5h ext. 22:30-00:30)
      if (
        ordMin > 360 &&
        startMin >= bInicio &&
        startMin + 360 <= bFin
      ) {
        const cola = this.evaluarTramosPorHora(
          tarifasElegibles,
          startMin + 360,
          ordEnd,
          diaSemana,
          esFeriado,
        );
        if (cola) {
          candidatos.push({
            modalidad: `${ModalidadTarifa.BLOQUE_6H}+${ModalidadTarifa.POR_HORA}`,
            tarifaReferenciaBs: precioBloque,
            subtotalBs: redondearBs(precioBloque + cola.subtotalBs),
            desglose: [
              `Bloque 6h (${etiquetaRango}) = ${precioBloque.toFixed(2)} Bs`,
              ...cola.desglose,
            ],
            esBloqueNocturno: esNocturno,
            esBloqueDiurno: esDiurno,
          });
        }
      }
    }

    if (candidatos.length === 0) {
      throw new BadRequestException(
        `No existe una tarifa vigente aplicable para "${espacio.nombre}" en el día y horario solicitados. Verifique si requiere reservar un bloque completo de 6 horas (diurno 08:00–17:00 o nocturno 17:00–00:30).`,
      );
    }

    // Criterio aprobado: seleccionar la opción válida más favorable (menor costo) para el cliente
    candidatos.sort((a, b) => a.subtotalBs - b.subtotalBs);
    return candidatos[0];
  }

  private evaluarTramosPorHora(
    tarifasElegibles: TarifaRegistro[],
    inicioMin: number,
    finMin: number,
    diaSemana: number,
    esFeriado: boolean,
  ): CandidatoTarifaOrdinaria | null {
    if (finMin <= inicioMin) {
      return null;
    }

    const tarifasHora = tarifasElegibles
      .filter((t) => t.modalidad === ModalidadTarifa.POR_HORA)
      .map((t) => {
        const rango = rangoTarifaEnMinutosJornada(t.horaInicio, t.horaFin);
        let prioridad = 1;
        if (esFeriado && t.esFeriado) prioridad = 3;
        else if (!esFeriado && t.diaSemana === diaSemana) prioridad = 2;

        return {
          tarifa: t,
          inicioMin: rango.inicioMin,
          finMin: rango.finMin,
          precioBs: Number(t.precioBs),
          prioridad,
        };
      });

    if (tarifasHora.length === 0) {
      return null;
    }

    const cortesSet = new Set<number>([inicioMin, finMin]);
    for (const th of tarifasHora) {
      if (th.inicioMin > inicioMin && th.inicioMin < finMin) {
        cortesSet.add(th.inicioMin);
      }
      if (th.finMin > inicioMin && th.finMin < finMin) {
        cortesSet.add(th.finMin);
      }
    }

    const cortes = Array.from(cortesSet).sort((a, b) => a - b);
    let subtotal = 0;
    let tarifaRef = 0;
    const desglose: string[] = [];

    for (let i = 0; i < cortes.length - 1; i++) {
      const segInicio = cortes[i];
      const segFin = cortes[i + 1];

      const cubridoras = tarifasHora.filter(
        (th) => th.inicioMin <= segInicio && th.finMin >= segFin,
      );
      if (cubridoras.length === 0) {
        return null;
      }

      cubridoras.sort((a, b) => {
        if (b.prioridad !== a.prioridad) return b.prioridad - a.prioridad;
        return a.precioBs - b.precioBs;
      });

      const elegida = cubridoras[0];
      const horasTramo = (segFin - segInicio) / 60;
      const costoTramo = redondearBs(horasTramo * elegida.precioBs);
      subtotal = redondearBs(subtotal + costoTramo);
      if (tarifaRef === 0) {
        tarifaRef = elegida.precioBs;
      }

      const etiqueta = `${this.minutoJornadaAHhMm(segInicio)}–${this.minutoJornadaAHhMm(segFin)}`;
      desglose.push(
        `Tramo ${etiqueta} (${horasTramo} h × ${elegida.precioBs.toFixed(2)} Bs/h) = ${costoTramo.toFixed(2)} Bs`,
      );
    }

    return {
      modalidad: ModalidadTarifa.POR_HORA,
      tarifaReferenciaBs: tarifaRef,
      subtotalBs: subtotal,
      desglose,
      esBloqueNocturno: false,
      esBloqueDiurno: false,
    };
  }

  private buscarTarifaExtra0030(
    tarifasElegibles: TarifaRegistro[],
    inicioExtraMin: number,
    finExtraMin: number,
  ): TarifaRegistro | null {
    const candidatas = tarifasElegibles
      .filter((t) => t.modalidad === ModalidadTarifa.EXTRA_0030)
      .filter((t) => {
        const r = rangoTarifaEnMinutosJornada(t.horaInicio, t.horaFin);
        return r.inicioMin <= inicioExtraMin && r.finMin >= finExtraMin;
      });

    if (candidatas.length === 0) return null;
    candidatas.sort((a, b) => Number(a.precioBs) - Number(b.precioBs));
    return candidatas[0];
  }

  private calcularGarantiaEspacio(
    espacio: EspacioConRelaciones,
    candidato: CandidatoTarifaOrdinaria,
    esExtensionEspecial: boolean,
  ): number {
    const base = redondearBs(Number(espacio.montoGarantia));

    // Regla específica SPEC.md Sección 5.5 para Salones de Eventos (base 800 Bs):
    // Bloque diurno 6h = 800 Bs; Bloque nocturno 6h (o >00:30) = 1000 Bs; Por hora lun–jue = 600 Bs.
    if (
      espacio.tipoEspacio.nombre === 'Salón de Eventos' &&
      base === 800
    ) {
      if (candidato.esBloqueNocturno || esExtensionEspecial) {
        return 1000;
      }
      if (candidato.esBloqueDiurno) {
        return 800;
      }
      if (candidato.modalidad === ModalidadTarifa.POR_HORA) {
        return 600;
      }
    }

    return base;
  }

  private async calcularServiciosExtra(
    items: ServicioCotizarItemDto[],
  ): Promise<DetalleCotizacionServicioDto[]> {
    if (!items || items.length === 0) {
      return [];
    }

    // Consolidar cantidades si envían el mismo servicioId más de una vez
    const acumulado = new Map<number, number>();
    for (const it of items) {
      acumulado.set(
        it.servicioId,
        (acumulado.get(it.servicioId) ?? 0) + it.cantidad,
      );
    }

    const ids = Array.from(acumulado.keys());
    const serviciosDb = await this.prisma.servicioAdicional.findMany({
      where: { id: { in: ids } },
    });

    const mapaServicios = new Map(serviciosDb.map((s) => [s.id, s]));
    const resultado: DetalleCotizacionServicioDto[] = [];

    for (const [servicioId, cantidad] of acumulado.entries()) {
      const srv = mapaServicios.get(servicioId);
      if (!srv) {
        throw new NotFoundException(
          `No se encontró el servicio adicional con ID ${servicioId}.`,
        );
      }
      if (!srv.activo) {
        throw new BadRequestException(
          `El servicio adicional "${srv.nombre}" no se encuentra activo.`,
        );
      }
      if (cantidad > srv.stockTotal) {
        throw new BadRequestException(
          `La cantidad solicitada de "${srv.nombre}" (${cantidad}) supera el stock total disponible (${srv.stockTotal}).`,
        );
      }

      const precioUnit = Number(srv.precioUnitarioBs);
      resultado.push({
        servicioId: srv.id,
        nombre: srv.nombre,
        cantidad,
        precioUnitarioBs: precioUnit,
        subtotalBs: redondearBs(precioUnit * cantidad),
        incluidoEnCombo: false,
        requiereGarantiaExtra: srv.requiereGarantiaExtra,
      });
    }

    return resultado;
  }

  private async verificarSinBloqueoMantenimiento(
    espacioId: number,
    espacioNombre: string,
    inicio: Date,
    fin: Date,
  ): Promise<void> {
    const bloqueo = await this.prisma.bloqueoMantenimiento.findFirst({
      where: {
        espacioId,
        activo: true,
        fechaInicio: { lt: fin },
        fechaFin: { gt: inicio },
      },
    });

    if (bloqueo) {
      throw new BadRequestException(
        `El espacio "${espacioNombre}" cuenta con un bloqueo de mantenimiento programado en ese horario (${bloqueo.motivo}).`,
      );
    }
  }

  private minutoJornadaAHhMm(minuto: number): string {
    const normalizado = ((minuto % 1440) + 1440) % 1440;
    const h = Math.floor(normalizado / 60);
    const m = normalizado % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
}
