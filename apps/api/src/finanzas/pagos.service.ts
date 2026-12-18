import { randomUUID } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as QRCode from 'qrcode';
import {
  EstadoPago,
  EstadoReserva,
  MetodoPago,
  PermisoCodigo,
  TipoPago,
  type InstruccionesQrReservaDto,
  type PagoDto,
} from '@alfoncompani/shared';
import { AuditoriaService } from '../auditoria/auditoria.service';
import type { UsuarioAutenticado } from '../auth/interfaces/usuario-autenticado.interface';
import { redondearBs } from '../infraestructura/utils/tiempo-lapaz.util';
import { PrismaService } from '../prisma/prisma.service';
import { CajaService } from './caja.service';
import type {
  RegistrarPagoPresencialDto,
  SubirComprobanteQrDto,
  ValidarPagoQrDto,
} from './dto/pagos.dto';
import {
  calcularMontoAdelantoMinimo,
  construirComprobanteUrlConReferencia,
  extraerReferenciaDeComprobanteUrl,
  resolverRutaSeguraComprobante,
  validarFirmaBinariaComprobante,
} from './reglas-financieras.util';

const INCLUDE_PAGO_COMPLETO = {
  validadoPor: {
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
          strikesAcumulados: true,
        },
      },
    },
  },
} satisfies Prisma.PagoInclude;

type PagoHidratado = Prisma.PagoGetPayload<{
  include: typeof INCLUDE_PAGO_COMPLETO;
}>;

@Injectable()
export class PagosService {
  private readonly directorioComprobantes: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly cajaService: CajaService,
    private readonly auditoriaService: AuditoriaService,
  ) {
    this.directorioComprobantes = path.resolve(
      process.cwd(),
      'uploads',
      'comprobantes',
    );
    fs.mkdirSync(this.directorioComprobantes, { recursive: true });
  }

  async obtenerInstruccionesQr(
    reservaId: number,
    actor: UsuarioAutenticado,
  ): Promise<InstruccionesQrReservaDto> {
    const reserva = await this.prisma.reserva.findUnique({
      where: { id: reservaId },
      include: {
        cliente: true,
        pagos: true,
      },
    });

    if (!reserva) {
      throw new NotFoundException(
        `No se encontró la reserva con ID ${reservaId}.`,
      );
    }

    this.verificarAccesoLecturaPagos(reserva.clienteId, actor);

    const totalBs = redondearBs(Number(reserva.totalBs));
    const pagadoVerificadoBs = this.calcularPagadoVerificado(reserva.pagos);
    const pagadoPendienteBs = redondearBs(
      reserva.pagos
        .filter((p) => p.estado === EstadoPago.PENDIENTE)
        .reduce((acc, p) => acc + Number(p.montoBs), 0),
    );

    const adelanto = calcularMontoAdelantoMinimo(
      totalBs,
      reserva.cliente.strikesAcumulados,
    );
    const faltaParaConfirmarBs = Math.max(
      0,
      redondearBs(adelanto.montoMinimoBs - pagadoVerificadoBs),
    );
    const saldoTotalPendienteBs = Math.max(
      0,
      redondearBs(totalBs - pagadoVerificadoBs),
    );

    const glosaSugerida = `ALFONCOMPANI ${reserva.codigoReserva}`;
    const payloadQrSimulado = JSON.stringify({
      comercio: 'Complejo AlfonCompani - Mallasilla',
      moneda: 'BOB',
      codigoReserva: reserva.codigoReserva,
      montoSugeridoBs:
        faltaParaConfirmarBs > 0 ? faltaParaConfirmarBs : saldoTotalPendienteBs,
      glosa: glosaSugerida,
    });

    const qrPagoDataUrl = await QRCode.toDataURL(payloadQrSimulado, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 260,
    });

    return {
      reservaId: reserva.id,
      codigoReserva: reserva.codigoReserva,
      estadoReserva: reserva.estado,
      bancoSimulado: 'QR Simple Interbancario (Simulado — AlfonCompani)',
      titularCuenta: 'Complejo Deportivo y de Eventos AlfonCompani S.R.L.',
      glosaSugerida,
      qrPagoDataUrl,
      totalBs,
      pagadoVerificadoBs,
      pagadoPendienteBs,
      porcentajeAdelantoRequerido: adelanto.porcentaje,
      adelantoMinimoRequeridoBs: adelanto.montoMinimoBs,
      faltaParaConfirmarBs,
      saldoTotalPendienteBs,
      restringidoPorStrikes: adelanto.restringidoPorStrikes,
      strikesCliente: reserva.cliente.strikesAcumulados,
    };
  }

  async subirComprobanteQr(
    dto: SubirComprobanteQrDto,
    archivo: Express.Multer.File | undefined,
    actor: UsuarioAutenticado,
    ipOrigen?: string | null,
  ): Promise<PagoDto> {
    if (!archivo) {
      throw new BadRequestException(
        'Es obligatorio adjuntar el archivo del comprobante QR (PNG, JPG, WEBP o PDF de hasta 5 MB).',
      );
    }

    const { ext } = validarFirmaBinariaComprobante(
      archivo.buffer,
      archivo.mimetype,
      archivo.originalname,
    );

    const reserva = await this.prisma.reserva.findUnique({
      where: { id: dto.reservaId },
      include: {
        cliente: true,
        pagos: true,
      },
    });

    if (!reserva) {
      throw new NotFoundException(
        `No se encontró la reserva con ID ${dto.reservaId}.`,
      );
    }

    const esPersonal =
      actor.permisos.includes(PermisoCodigo.VALIDAR_PAGO_QR) ||
      actor.permisos.includes(PermisoCodigo.VER_TODAS_RESERVAS);
    if (!esPersonal && reserva.clienteId !== actor.id) {
      throw new ForbiddenException(
        'No puede enviar comprobantes de pago para una reserva perteneciente a otro cliente.',
      );
    }

    if (
      ![
        EstadoReserva.HOLD,
        EstadoReserva.CONFIRMADA,
        EstadoReserva.EN_CURSO,
      ].includes(reserva.estado as EstadoReserva)
    ) {
      throw new BadRequestException(
        `La reserva ${reserva.codigoReserva} se encuentra en estado ${reserva.estado} y no admite recepción de comprobantes QR.`,
      );
    }

    const ahora = new Date();
    if (
      reserva.estado === EstadoReserva.HOLD &&
      reserva.expiraHoldEn &&
      reserva.expiraHoldEn.getTime() <= ahora.getTime()
    ) {
      throw new BadRequestException(
        'El bloqueo temporal (HOLD de 15 minutos) de esta reserva ya expiró.',
      );
    }

    const totalBs = redondearBs(Number(reserva.totalBs));
    const pagadoVerificado = this.calcularPagadoVerificado(reserva.pagos);
    const montoBs = redondearBs(dto.montoBs);

    if (redondearBs(pagadoVerificado + montoBs) > redondearBs(totalBs + 0.01)) {
      throw new BadRequestException(
        `El monto enviado (${montoBs.toFixed(2)} Bs) supera el saldo pendiente de la reserva (${Math.max(0, redondearBs(totalBs - pagadoVerificado)).toFixed(2)} Bs).`,
      );
    }

    const nombreArchivo = `qr-${reserva.id}-${Date.now()}-${randomUUID().slice(0, 8)}${ext}`;
    const comprobanteUrl = construirComprobanteUrlConReferencia(
      nombreArchivo,
      dto.referencia,
    );
    const { rutaAbsoluta } = resolverRutaSeguraComprobante(
      comprobanteUrl,
      this.directorioComprobantes,
    );

    await fs.promises.writeFile(rutaAbsoluta, archivo.buffer);

    const tipoPago =
      dto.tipoPago ??
      (redondearBs(pagadoVerificado + montoBs) >= totalBs
        ? TipoPago.TOTAL
        : pagadoVerificado === 0
          ? TipoPago.ADELANTO_50
          : TipoPago.SALDO);

    const creado = await this.prisma.pago.create({
      data: {
        reservaId: reserva.id,
        tipoPago,
        metodo: MetodoPago.QR,
        montoBs,
        comprobanteUrl,
        estado: EstadoPago.PENDIENTE,
      },
      include: INCLUDE_PAGO_COMPLETO,
    });

    await this.auditoriaService.registrar({
      usuarioId: actor.id,
      accion: 'SUBIR_COMPROBANTE_PAGO_QR',
      entidad: 'pagos',
      registroId: creado.id,
      datosNuevos: {
        reservaId: reserva.id,
        codigoReserva: reserva.codigoReserva,
        montoBs,
        referencia: dto.referencia,
        estado: EstadoPago.PENDIENTE,
      },
      ipOrigen: ipOrigen ?? null,
    });

    return this.mapearPago(creado);
  }

  async validarComprobanteQr(
    pagoId: number,
    dto: ValidarPagoQrDto,
    actor: UsuarioAutenticado,
    ipOrigen?: string | null,
  ): Promise<{
    pago: PagoDto;
    reservaConfirmadaAutomaticamente: boolean;
    estadoReservaActual: string;
  }> {
    const pagoActual = await this.prisma.pago.findUnique({
      where: { id: pagoId },
      include: {
        reserva: {
          include: {
            cliente: true,
            pagos: true,
          },
        },
      },
    });

    if (!pagoActual) {
      throw new NotFoundException(`No se encontró el pago con ID ${pagoId}.`);
    }

    if (pagoActual.estado !== EstadoPago.PENDIENTE) {
      throw new BadRequestException(
        `Solo se pueden validar pagos en estado PENDIENTE (estado actual: ${pagoActual.estado}).`,
      );
    }

    if (!dto.aprobar) {
      if (!dto.motivo) {
        throw new BadRequestException(
          'Debe indicar un motivo obligatorio para rechazar el comprobante QR.',
        );
      }

      const rechazado = await this.prisma.pago.update({
        where: { id: pagoId },
        data: {
          estado: EstadoPago.RECHAZADO,
          validadoPorId: actor.id,
        },
        include: INCLUDE_PAGO_COMPLETO,
      });

      await this.auditoriaService.registrar({
        usuarioId: actor.id,
        accion: 'RECHAZAR_PAGO_QR',
        entidad: 'pagos',
        registroId: pagoId,
        datosAnteriores: { estado: EstadoPago.PENDIENTE },
        datosNuevos: {
          estado: EstadoPago.RECHAZADO,
          motivo: dto.motivo,
          reservaId: pagoActual.reservaId,
        },
        ipOrigen: ipOrigen ?? null,
      });

      return {
        pago: this.mapearPago(rechazado),
        reservaConfirmadaAutomaticamente: false,
        estadoReservaActual: rechazado.reserva.estado,
      };
    }

    const ahora = new Date();
    const resultadoTx = await this.prisma.$transaction(async (tx) => {
      const reserva = await tx.reserva.findUniqueOrThrow({
        where: { id: pagoActual.reservaId },
        include: {
          cliente: true,
          pagos: true,
        },
      });

      if (
        [
          EstadoReserva.CANCELADA,
          EstadoReserva.EXPIRADA,
          EstadoReserva.NO_SHOW,
        ].includes(reserva.estado as EstadoReserva)
      ) {
        throw new BadRequestException(
          `No se puede aprobar el pago porque la reserva está en estado ${reserva.estado}.`,
        );
      }

      if (
        reserva.estado === EstadoReserva.HOLD &&
        reserva.expiraHoldEn &&
        reserva.expiraHoldEn.getTime() <= ahora.getTime()
      ) {
        throw new BadRequestException(
          'El bloqueo temporal (HOLD) de la reserva expiró antes de validar el pago.',
        );
      }

      const totalBs = redondearBs(Number(reserva.totalBs));
      const pagadoPrevio = this.calcularPagadoVerificado(reserva.pagos);
      const montoActual = redondearBs(Number(pagoActual.montoBs));

      if (redondearBs(pagadoPrevio + montoActual) > redondearBs(totalBs + 0.01)) {
        throw new BadRequestException(
          `Aprobar este comprobante excedería el monto total de la reserva (${totalBs.toFixed(2)} Bs).`,
        );
      }

      const turnoAbierto = await this.cajaService.obtenerTurnoAbiertoOpcional(
        actor.id,
        tx,
      );

      const verificado = await tx.pago.update({
        where: { id: pagoId },
        data: {
          estado: EstadoPago.VERIFICADO,
          validadoPorId: actor.id,
          turnoCajaId: turnoAbierto?.id ?? null,
        },
        include: INCLUDE_PAGO_COMPLETO,
      });

      if (turnoAbierto) {
        await this.cajaService.sincronizarEsperadosTurno(turnoAbierto.id, tx);
      }

      const nuevoPagadoTotal = redondearBs(pagadoPrevio + montoActual);
      const adelantoReq = calcularMontoAdelantoMinimo(
        totalBs,
        reserva.cliente.strikesAcumulados,
      );

      let confirmadaAuto = false;
      let estadoFinalReserva = reserva.estado;

      if (
        reserva.estado === EstadoReserva.HOLD &&
        nuevoPagadoTotal >= adelantoReq.montoMinimoBs
      ) {
        await tx.detalleReserva.updateMany({
          where: { reservaId: reserva.id },
          data: { estadoBloque: EstadoReserva.CONFIRMADA },
        });
        await tx.reserva.update({
          where: { id: reserva.id },
          data: {
            estado: EstadoReserva.CONFIRMADA,
            expiraHoldEn: null,
          },
        });
        confirmadaAuto = true;
        estadoFinalReserva = EstadoReserva.CONFIRMADA;
      }

      return {
        verificado: {
          ...verificado,
          reserva: { ...verificado.reserva, estado: estadoFinalReserva },
        },
        confirmadaAuto,
        estadoFinalReserva,
        nuevoPagadoTotal,
        adelantoReq,
      };
    });

    await this.auditoriaService.registrar({
      usuarioId: actor.id,
      accion: 'APROBAR_PAGO_QR',
      entidad: 'pagos',
      registroId: pagoId,
      datosAnteriores: { estado: EstadoPago.PENDIENTE },
      datosNuevos: {
        estado: EstadoPago.VERIFICADO,
        reservaId: pagoActual.reservaId,
        pagadoTotalVerificadoBs: resultadoTx.nuevoPagadoTotal,
        adelantoExigidoBs: resultadoTx.adelantoReq.montoMinimoBs,
        porcentajeAdelantoExigido: resultadoTx.adelantoReq.porcentaje,
        reservaConfirmadaAutomaticamente: resultadoTx.confirmadaAuto,
        motivo: dto.motivo ?? null,
      },
      ipOrigen: ipOrigen ?? null,
    });

    if (resultadoTx.confirmadaAuto) {
      await this.auditoriaService.registrar({
        usuarioId: actor.id,
        accion: 'CONFIRMAR_RESERVA_POR_PAGO',
        entidad: 'reservas',
        registroId: pagoActual.reservaId,
        datosAnteriores: { estado: EstadoReserva.HOLD },
        datosNuevos: {
          estado: EstadoReserva.CONFIRMADA,
          origen: 'VALIDACION_PAGO_QR',
          pagadoVerificadoBs: resultadoTx.nuevoPagadoTotal,
        },
        ipOrigen: ipOrigen ?? null,
      });
    }

    return {
      pago: this.mapearPago(resultadoTx.verificado),
      reservaConfirmadaAutomaticamente: resultadoTx.confirmadaAuto,
      estadoReservaActual: resultadoTx.estadoFinalReserva,
    };
  }

  async registrarPagoPresencial(
    dto: RegistrarPagoPresencialDto,
    actor: UsuarioAutenticado,
    ipOrigen?: string | null,
  ): Promise<{
    pago: PagoDto;
    reservaConfirmadaAutomaticamente: boolean;
    estadoReservaActual: string;
  }> {
    const ahora = new Date();
    const montoBs = redondearBs(dto.montoBs);

    const resultadoTx = await this.prisma.$transaction(async (tx) => {
      // RN-07: Efectivo exige obligatoriamente turno de caja ABIERTO del operador autenticado
      const turnoCaja =
        dto.metodo === MetodoPago.EFECTIVO
          ? await this.cajaService.obtenerTurnoAbiertoObligatorio(actor.id, tx)
          : await this.cajaService.obtenerTurnoAbiertoOpcional(actor.id, tx);

      const reserva = await tx.reserva.findUnique({
        where: { id: dto.reservaId },
        include: {
          cliente: true,
          pagos: true,
        },
      });

      if (!reserva) {
        throw new NotFoundException(
          `No se encontró la reserva con ID ${dto.reservaId}.`,
        );
      }

      if (
        ![
          EstadoReserva.HOLD,
          EstadoReserva.CONFIRMADA,
          EstadoReserva.EN_CURSO,
        ].includes(reserva.estado as EstadoReserva)
      ) {
        throw new BadRequestException(
          `La reserva ${reserva.codigoReserva} se encuentra en estado ${reserva.estado} y no admite cobros presenciales.`,
        );
      }

      if (
        reserva.estado === EstadoReserva.HOLD &&
        reserva.expiraHoldEn &&
        reserva.expiraHoldEn.getTime() <= ahora.getTime()
      ) {
        throw new BadRequestException(
          'El bloqueo temporal (HOLD de 15 minutos) de esta reserva ya expiró.',
        );
      }

      const totalBs = redondearBs(Number(reserva.totalBs));
      const pagadoPrevio = this.calcularPagadoVerificado(reserva.pagos);
      if (redondearBs(pagadoPrevio + montoBs) > redondearBs(totalBs + 0.01)) {
        throw new BadRequestException(
          `El monto a cobrar (${montoBs.toFixed(2)} Bs) supera el saldo pendiente de la reserva (${Math.max(0, redondearBs(totalBs - pagadoPrevio)).toFixed(2)} Bs).`,
        );
      }

      const tipoPago =
        dto.tipoPago ??
        (redondearBs(pagadoPrevio + montoBs) >= totalBs
          ? TipoPago.TOTAL
          : pagadoPrevio === 0
            ? TipoPago.ADELANTO_50
            : TipoPago.SALDO);

      const comprobanteMeta = dto.referencia
        ? `?ref=${encodeURIComponent(dto.referencia)}`
        : null;

      const pagoCreado = await tx.pago.create({
        data: {
          reservaId: reserva.id,
          turnoCajaId: turnoCaja?.id ?? null,
          validadoPorId: actor.id,
          tipoPago,
          metodo: dto.metodo,
          montoBs,
          comprobanteUrl: comprobanteMeta,
          estado: EstadoPago.VERIFICADO,
        },
        include: INCLUDE_PAGO_COMPLETO,
      });

      if (turnoCaja) {
        await this.cajaService.sincronizarEsperadosTurno(turnoCaja.id, tx);
      }

      const nuevoPagadoTotal = redondearBs(pagadoPrevio + montoBs);
      const adelantoReq = calcularMontoAdelantoMinimo(
        totalBs,
        reserva.cliente.strikesAcumulados,
      );

      let confirmadaAuto = false;
      let estadoFinalReserva = reserva.estado;

      if (
        reserva.estado === EstadoReserva.HOLD &&
        nuevoPagadoTotal >= adelantoReq.montoMinimoBs
      ) {
        await tx.detalleReserva.updateMany({
          where: { reservaId: reserva.id },
          data: { estadoBloque: EstadoReserva.CONFIRMADA },
        });
        await tx.reserva.update({
          where: { id: reserva.id },
          data: {
            estado: EstadoReserva.CONFIRMADA,
            expiraHoldEn: null,
          },
        });
        confirmadaAuto = true;
        estadoFinalReserva = EstadoReserva.CONFIRMADA;
      }

      return {
        pago: {
          ...pagoCreado,
          reserva: { ...pagoCreado.reserva, estado: estadoFinalReserva },
        },
        confirmadaAuto,
        estadoFinalReserva,
        nuevoPagadoTotal,
        turnoCajaId: turnoCaja?.id ?? null,
      };
    });

    await this.auditoriaService.registrar({
      usuarioId: actor.id,
      accion: 'REGISTRAR_PAGO_PRESENCIAL',
      entidad: 'pagos',
      registroId: resultadoTx.pago.id,
      datosNuevos: {
        reservaId: dto.reservaId,
        metodo: dto.metodo,
        montoBs,
        turnoCajaId: resultadoTx.turnoCajaId,
        reservaConfirmadaAutomaticamente: resultadoTx.confirmadaAuto,
      },
      ipOrigen: ipOrigen ?? null,
    });

    if (resultadoTx.confirmadaAuto) {
      await this.auditoriaService.registrar({
        usuarioId: actor.id,
        accion: 'CONFIRMAR_RESERVA_POR_PAGO',
        entidad: 'reservas',
        registroId: dto.reservaId,
        datosAnteriores: { estado: EstadoReserva.HOLD },
        datosNuevos: {
          estado: EstadoReserva.CONFIRMADA,
          origen: 'COBRO_PRESENCIAL',
          pagadoVerificadoBs: resultadoTx.nuevoPagadoTotal,
        },
        ipOrigen: ipOrigen ?? null,
      });
    }

    return {
      pago: this.mapearPago(resultadoTx.pago),
      reservaConfirmadaAutomaticamente: resultadoTx.confirmadaAuto,
      estadoReservaActual: resultadoTx.estadoFinalReserva,
    };
  }

  async listarPagosPorReserva(
    reservaId: number,
    actor: UsuarioAutenticado,
  ): Promise<PagoDto[]> {
    const reserva = await this.prisma.reserva.findUnique({
      where: { id: reservaId },
      select: { id: true, clienteId: true },
    });

    if (!reserva) {
      throw new NotFoundException(
        `No se encontró la reserva con ID ${reservaId}.`,
      );
    }

    this.verificarAccesoLecturaPagos(reserva.clienteId, actor);

    const pagos = await this.prisma.pago.findMany({
      where: { reservaId },
      orderBy: { id: 'desc' },
      include: INCLUDE_PAGO_COMPLETO,
    });

    return pagos.map((p) => this.mapearPago(p));
  }

  async listarPendientesQr(): Promise<PagoDto[]> {
    const pagos = await this.prisma.pago.findMany({
      where: {
        metodo: MetodoPago.QR,
        estado: EstadoPago.PENDIENTE,
      },
      orderBy: { fechaPago: 'asc' },
      include: INCLUDE_PAGO_COMPLETO,
    });

    return pagos.map((p) => this.mapearPago(p));
  }

  async obtenerArchivoComprobante(
    pagoId: number,
    actor: UsuarioAutenticado,
  ): Promise<{ buffer: Buffer; nombreArchivo: string; contentType: string }> {
    const pago = await this.prisma.pago.findUnique({
      where: { id: pagoId },
      include: INCLUDE_PAGO_COMPLETO,
    });

    if (!pago) {
      throw new NotFoundException(`No se encontró el pago con ID ${pagoId}.`);
    }

    this.verificarAccesoLecturaPagos(pago.reserva.clienteId, actor);

    if (!pago.comprobanteUrl || pago.comprobanteUrl.startsWith('?')) {
      throw new NotFoundException(
        'Este pago no cuenta con un archivo digital adjunto.',
      );
    }

    const { rutaAbsoluta, nombreArchivo, contentType } =
      resolverRutaSeguraComprobante(
        pago.comprobanteUrl,
        this.directorioComprobantes,
      );

    if (!fs.existsSync(rutaAbsoluta)) {
      throw new NotFoundException(
        'El archivo físico del comprobante no se encuentra en el servidor.',
      );
    }

    const buffer = await fs.promises.readFile(rutaAbsoluta);
    return { buffer, nombreArchivo, contentType };
  }

  private verificarAccesoLecturaPagos(
    clienteIdReserva: number,
    actor: UsuarioAutenticado,
  ): void {
    const esPropietario = clienteIdReserva === actor.id;
    const esPersonal =
      actor.permisos.includes(PermisoCodigo.VALIDAR_PAGO_QR) ||
      actor.permisos.includes(PermisoCodigo.VER_TODAS_RESERVAS);
    if (!esPropietario && !esPersonal) {
      throw new ForbiddenException(
        'No tiene autorización para consultar pagos o comprobantes de otro cliente.',
      );
    }
  }

  private calcularPagadoVerificado(
    pagos: Array<{ estado: string; tipoPago: string; montoBs: Prisma.Decimal }>,
  ): number {
    const neto = pagos
      .filter((p) => p.estado === EstadoPago.VERIFICADO)
      .reduce((acc, p) => {
        const m = Number(p.montoBs);
        return p.tipoPago === TipoPago.REEMBOLSO ? acc - m : acc + m;
      }, 0);
    return Math.max(0, redondearBs(neto));
  }

  private mapearPago(p: PagoHidratado): PagoDto {
    const tieneArchivo =
      Boolean(p.comprobanteUrl) && !p.comprobanteUrl!.startsWith('?');
    return {
      id: p.id,
      reservaId: p.reservaId,
      codigoReserva: p.reserva.codigoReserva,
      estadoReserva: p.reserva.estado,
      clienteId: p.reserva.cliente.id,
      clienteNombre: p.reserva.cliente.nombreCompleto,
      clienteCiNit: p.reserva.cliente.ciNit,
      turnoCajaId: p.turnoCajaId,
      validadoPorId: p.validadoPorId,
      validadoPorNombre: p.validadoPor?.nombreCompleto ?? null,
      tipoPago: p.tipoPago,
      metodo: p.metodo,
      montoBs: redondearBs(Number(p.montoBs)),
      referencia: extraerReferenciaDeComprobanteUrl(p.comprobanteUrl),
      tieneComprobante: tieneArchivo,
      estado: p.estado,
      fechaPago: p.fechaPago.toISOString(),
    };
  }
}
