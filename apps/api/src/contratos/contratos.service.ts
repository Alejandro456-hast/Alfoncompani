import * as fs from 'fs';
import * as path from 'path';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import PDFDocument from 'pdfkit';
import {
  EstadoFirmaContrato,
  EstadoReserva,
  PermisoCodigo,
  RolNombre,
  ZONA_HORARIA,
  type ContratoDto,
  type DetalleReservaDto,
} from '@alfoncompani/shared';
import { AuditoriaService } from '../auditoria/auditoria.service';
import type { UsuarioAutenticado } from '../auth/interfaces/usuario-autenticado.interface';
import {
  descomponerEnLaPaz,
  formatearTimeDbAHhMm,
  parsearHoraHhMmADate,
  redondearBs,
} from '../infraestructura/utils/tiempo-lapaz.util';
import { PrismaService } from '../prisma/prisma.service';
import type {
  FiltrarContratosDto,
  FirmarContratoDto,
  GenerarContratoDto,
} from './dto/contratos.dto';

const INCLUDE_CONTRATO_COMPLETO = {
  emitidoPor: {
    select: {
      id: true,
      nombreCompleto: true,
      rol: {
        select: {
          nombre: true,
        },
      },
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
      combo: {
        select: {
          id: true,
          nombre: true,
          montoGarantiaBs: true,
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
          servicio: true,
        },
      },
    },
  },
} satisfies Prisma.ContratoInclude;

type ContratoHidratado = Prisma.ContratoGetPayload<{
  include: typeof INCLUDE_CONTRATO_COMPLETO;
}>;

@Injectable()
export class ContratosService {
  private readonly directorioContratos: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoriaService: AuditoriaService,
  ) {
    this.directorioContratos = path.resolve(
      process.cwd(),
      'uploads',
      'contratos',
    );
    fs.mkdirSync(this.directorioContratos, { recursive: true });
  }

  async generarContrato(
    reservaId: number,
    dto: GenerarContratoDto,
    actor: UsuarioAutenticado,
    ipOrigen?: string | null,
  ): Promise<ContratoDto> {
    const reserva = await this.prisma.reserva.findUnique({
      where: { id: reservaId },
      include: {
        cliente: true,
        combo: true,
        detalles: {
          orderBy: { fechaInicio: 'asc' },
          include: {
            espacio: {
              include: { tipoEspacio: true },
            },
          },
        },
        servicios: {
          orderBy: { id: 'asc' },
          include: { servicio: true },
        },
        contrato: true,
      },
    });

    if (!reserva) {
      throw new NotFoundException(
        `No se encontró la reserva con ID ${reservaId}.`,
      );
    }

    this.verificarAccesoPropietarioOGestor(reserva.clienteId, actor);

    if (
      [
        EstadoReserva.CANCELADA,
        EstadoReserva.EXPIRADA,
        EstadoReserva.NO_SHOW,
      ].includes(reserva.estado as EstadoReserva)
    ) {
      throw new BadRequestException(
        `No se puede emitir contrato para una reserva en estado ${reserva.estado}.`,
      );
    }

    const requiereContrato =
      reserva.comboId !== null ||
      reserva.esExtensionEspecial ||
      reserva.detalles.some((d) => d.espacio.tipoEspacio.requiereContrato);

    if (!requiereContrato) {
      throw new BadRequestException(
        'Esta reserva corresponde únicamente a espacios exteriores sin paquete combo ni extensión horaria y no requiere Contrato Privado (RN-06).',
      );
    }

    const esGestor = actor.permisos.includes(PermisoCodigo.GESTIONAR_CONTRATOS);
    if (
      reserva.contrato &&
      reserva.contrato.estadoFirma === EstadoFirmaContrato.FIRMADO &&
      !esGestor
    ) {
      throw new BadRequestException(
        'El contrato ya se encuentra firmado formalmente y no puede ser regenerado por el cliente.',
      );
    }

    const ultimoFin =
      reserva.detalles.length > 0
        ? reserva.detalles[reserva.detalles.length - 1].fechaFin
        : new Date();
    const infoFinLaPaz = descomponerEnLaPaz(ultimoFin);
    const hhmmDefecto = `${String(infoFinLaPaz.horas).padStart(2, '0')}:${String(infoFinLaPaz.minutos).padStart(2, '0')}`;
    const horaCierreHhMm = dto.horaCierrePactada ?? hhmmDefecto;
    const horaCierreDb = parsearHoraHhMmADate(horaCierreHhMm);

    const anioLaPaz = descomponerEnLaPaz(reserva.creadoEn).anio;
    const numeroContrato =
      reserva.contrato?.numeroContrato ??
      `CTR-${anioLaPaz}-${String(reserva.id).padStart(5, '0')}`;
    const nombreArchivo = `${numeroContrato}.pdf`;
    const urlPdfRelativa = `contratos/${nombreArchivo}`;

    const clausulas =
      dto.clausulasEspeciales !== undefined
        ? dto.clausulasEspeciales || null
        : (reserva.contrato?.clausulasEspeciales ?? null);

    const guardado = await this.prisma.contrato.upsert({
      where: { reservaId: reserva.id },
      create: {
        reservaId: reserva.id,
        emitidoPorId: actor.id,
        numeroContrato,
        horaCierrePactada: horaCierreDb,
        clausulasEspeciales: clausulas,
        urlPdf: urlPdfRelativa,
        estadoFirma: EstadoFirmaContrato.PENDIENTE,
      },
      update: {
        emitidoPorId: actor.id,
        horaCierrePactada: horaCierreDb,
        clausulasEspeciales: clausulas,
        urlPdf: urlPdfRelativa,
      },
      include: INCLUDE_CONTRATO_COMPLETO,
    });

    await this.escribirPdfEnDisco(guardado);

    await this.auditoriaService.registrar({
      usuarioId: actor.id,
      accion: reserva.contrato ? 'REGENERAR_CONTRATO_PDF' : 'GENERAR_CONTRATO_PDF',
      entidad: 'contratos',
      registroId: guardado.id,
      datosAnteriores: reserva.contrato
        ? {
            estadoFirma: reserva.contrato.estadoFirma,
            clausulasEspeciales: reserva.contrato.clausulasEspeciales,
          }
        : null,
      datosNuevos: {
        numeroContrato: guardado.numeroContrato,
        reservaId: reserva.id,
        codigoReserva: reserva.codigoReserva,
        horaCierrePactada: horaCierreHhMm,
        estadoFirma: guardado.estadoFirma,
      },
      ipOrigen: ipOrigen ?? null,
    });

    return this.mapearContrato(guardado);
  }

  async listarContratos(filtros: FiltrarContratosDto): Promise<ContratoDto[]> {
    const where: Prisma.ContratoWhereInput = {};
    if (filtros.estadoFirma) {
      where.estadoFirma = filtros.estadoFirma;
    }
    if (filtros.q?.trim()) {
      const termino = filtros.q.trim();
      where.OR = [
        { numeroContrato: { contains: termino, mode: 'insensitive' } },
        {
          reserva: {
            codigoReserva: { contains: termino, mode: 'insensitive' },
          },
        },
        {
          reserva: {
            cliente: {
              nombreCompleto: { contains: termino, mode: 'insensitive' },
            },
          },
        },
      ];
    }

    const registros = await this.prisma.contrato.findMany({
      where,
      orderBy: { id: 'desc' },
      include: INCLUDE_CONTRATO_COMPLETO,
    });

    return registros.map((c) => this.mapearContrato(c));
  }

  async obtenerPorReserva(
    reservaId: number,
    actor: UsuarioAutenticado,
  ): Promise<ContratoDto> {
    const contrato = await this.prisma.contrato.findUnique({
      where: { reservaId },
      include: INCLUDE_CONTRATO_COMPLETO,
    });

    if (!contrato) {
      throw new NotFoundException(
        `Aún no se ha generado un contrato para la reserva #${reservaId}.`,
      );
    }

    this.verificarAccesoLecturaContrato(contrato.reserva.clienteId, actor);
    return this.mapearContrato(contrato);
  }

  async obtenerBufferPdf(
    id: number,
    actor: UsuarioAutenticado,
  ): Promise<{ buffer: Buffer; nombreArchivo: string }> {
    const contrato = await this.prisma.contrato.findUnique({
      where: { id },
      include: INCLUDE_CONTRATO_COMPLETO,
    });

    if (!contrato) {
      throw new NotFoundException(`No se encontró el contrato con ID ${id}.`);
    }

    this.verificarAccesoLecturaContrato(contrato.reserva.clienteId, actor);

    const rutaSegura = this.resolverRutaSeguraContrato(contrato.urlPdf);
    if (!fs.existsSync(rutaSegura)) {
      // Si el contenedor o entorno limpió la carpeta temporal uploads/, regenerar determinísticamente el PDF
      await this.escribirPdfEnDisco(contrato);
    }

    const buffer = await fs.promises.readFile(rutaSegura);
    return {
      buffer,
      nombreArchivo: path.basename(rutaSegura),
    };
  }

  async firmarContrato(
    id: number,
    dto: FirmarContratoDto,
    actor: UsuarioAutenticado,
    ipOrigen?: string | null,
  ): Promise<ContratoDto> {
    const actual = await this.prisma.contrato.findUnique({
      where: { id },
      include: INCLUDE_CONTRATO_COMPLETA_ALIAS,
    });

    if (!actual) {
      throw new NotFoundException(`No se encontró el contrato con ID ${id}.`);
    }

    if (actual.estadoFirma === EstadoFirmaContrato.ANULADO) {
      throw new BadRequestException(
        'No se puede firmar un contrato que fue anulado.',
      );
    }

    if (actual.estadoFirma === EstadoFirmaContrato.FIRMADO) {
      throw new BadRequestException(
        `El contrato ${actual.numeroContrato} ya fue firmado previamente.`,
      );
    }

    const ahora = new Date();
    const clausulasFinales =
      dto.clausulasEspeciales && dto.clausulasEspeciales.length > 0
        ? actual.clausulasEspeciales
          ? `${actual.clausulasEspeciales}\n[Firma]: ${dto.clausulasEspeciales}`
          : dto.clausulasEspeciales
        : actual.clausulasEspeciales;

    const firmado = await this.prisma.contrato.update({
      where: { id },
      data: {
        emitidoPorId: actor.id,
        estadoFirma: EstadoFirmaContrato.FIRMADO,
        fechaFirma: ahora,
        clausulasEspeciales: clausulasFinales,
      },
      include: INCLUDE_CONTRATO_COMPLETO,
    });

    await this.escribirPdfEnDisco(firmado);

    await this.auditoriaService.registrar({
      usuarioId: actor.id,
      accion: 'FIRMAR_CONTRATO',
      entidad: 'contratos',
      registroId: firmado.id,
      datosAnteriores: {
        estadoFirma: actual.estadoFirma,
        fechaFirma: null,
      },
      datosNuevos: {
        numeroContrato: firmado.numeroContrato,
        reservaId: firmado.reservaId,
        estadoFirma: firmado.estadoFirma,
        fechaFirma: ahora.toISOString(),
      },
      ipOrigen: ipOrigen ?? null,
    });

    return this.mapearContrato(firmado);
  }

  // =========================================================================
  // GENERACIÓN DE PDF CON PDFKIT Y VALIDACIONES DE RUTA / ACCESO
  // =========================================================================

  private resolverRutaSeguraContrato(urlPdf: string): string {
    const sinQuery = urlPdf.split('?')[0];
    const nombreBase = path.basename(sinQuery);
    if (
      !nombreBase ||
      nombreBase === '.' ||
      nombreBase === '..' ||
      !nombreBase.toLowerCase().endsWith('.pdf')
    ) {
      throw new BadRequestException('Ruta de archivo PDF de contrato inválida.');
    }

    const baseDir = path.resolve(this.directorioContratos);
    const absoluta = path.resolve(baseDir, nombreBase);
    if (!absoluta.startsWith(baseDir + path.sep)) {
      throw new BadRequestException(
        'Acceso a ruta de contrato bloqueado por validación de seguridad.',
      );
    }
    return absoluta;
  }

  private verificarAccesoPropietarioOGestor(
    clienteIdReserva: number,
    actor: UsuarioAutenticado,
  ): void {
    const esPropietario = clienteIdReserva === actor.id;
    const puedeGestionar = actor.permisos.includes(
      PermisoCodigo.GESTIONAR_CONTRATOS,
    );
    if (!esPropietario && !puedeGestionar) {
      throw new ForbiddenException(
        'No tiene autorización para gestionar el contrato de una reserva perteneciente a otro cliente.',
      );
    }
  }

  private verificarAccesoLecturaContrato(
    clienteIdReserva: number,
    actor: UsuarioAutenticado,
  ): void {
    const esPropietario = clienteIdReserva === actor.id;
    const esPersonalAutorizado =
      actor.permisos.includes(PermisoCodigo.GESTIONAR_CONTRATOS) ||
      actor.permisos.includes(PermisoCodigo.VER_TODAS_RESERVAS);
    if (!esPropietario && !esPersonalAutorizado) {
      throw new ForbiddenException(
        'No tiene autorización para consultar o descargar el contrato de otro cliente.',
      );
    }
  }

  private esPersonalOperativoEmisor(c: ContratoHidratado): boolean {
    const rolEmisor = c.emitidoPor.rol.nombre;
    return rolEmisor === RolNombre.ADMIN || rolEmisor === RolNombre.RECEPCION;
  }

  private obtenerLeyendaArrendadorPdf(c: ContratoHidratado): string {
    return this.esPersonalOperativoEmisor(c)
      ? `Emitido por: ${c.emitidoPor.nombreCompleto}`
      : 'Administración — Complejo AlfonCompani';
  }

  private formatearFechaHoraLaPaz(fecha: Date): string {
    const d = descomponerEnLaPaz(fecha);
    const pad2 = (n: number) => String(n).padStart(2, '0');
    return `${d.claveFecha} ${pad2(d.horas)}:${pad2(d.minutos)}`;
  }

  private calcularGarantiaContrato(c: ContratoHidratado): number {
    const r = c.reserva;
    if (r.combo !== null) {
      return redondearBs(Number(r.combo.montoGarantiaBs));
    }

    let maxGarantia = 0;
    for (const d of r.detalles) {
      const base = redondearBs(Number(d.espacio.montoGarantia ?? 0));
      let g = base;
      if (d.espacio.tipoEspacio.nombre === 'Salón de Eventos' && base === 800) {
        const tarifa = Number(d.tarifaAplicadaBs);
        if (r.esExtensionEspecial || tarifa >= 3000) {
          g = 1000;
        } else if (tarifa >= 2500) {
          g = 800;
        } else {
          g = 600;
        }
      }
      if (g > maxGarantia) {
        maxGarantia = g;
      }
    }
    return redondearBs(maxGarantia);
  }

  private async escribirPdfEnDisco(c: ContratoHidratado): Promise<void> {
    const rutaDestino = this.resolverRutaSeguraContrato(c.urlPdf);
    const buffer = await this.renderizarBufferPdf(c);
    await fs.promises.writeFile(rutaDestino, buffer);
  }

  private renderizarBufferPdf(c: ContratoHidratado): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({
        size: 'LETTER',
        margins: { top: 48, bottom: 48, left: 52, right: 52 },
        info: {
          Title: `Contrato Privado ${c.numeroContrato} - AlfonCompani`,
          Author: 'Complejo Privado Deportivo y de Eventos AlfonCompani',
          Subject: `Arrendamiento Temporal Reserva ${c.reserva.codigoReserva}`,
        },
      });

      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      const r = c.reserva;
      const horaCierre = formatearTimeDbAHhMm(c.horaCierrePactada);
      const montoGarantia = this.calcularGarantiaContrato(c);
      const subtotalBs = redondearBs(Number(r.subtotalBs));
      const descuentoBs = redondearBs(Number(r.descuentoBs));
      const totalBs = redondearBs(Number(r.totalBs));

      // Encabezado Institucional
      doc
        .font('Helvetica-Bold')
        .fontSize(13)
        .text(
          'CONTRATO PRIVADO DE ARRENDAMIENTO TEMPORAL DE ESPACIOS',
          { align: 'center' },
        );
      doc
        .font('Helvetica')
        .fontSize(9.5)
        .text(
          'Complejo Privado Deportivo y de Eventos AlfonCompani — Zona Mallasilla, La Paz, Bolivia',
          { align: 'center' },
        );
      doc.moveDown(0.5);
      doc
        .font('Helvetica-Bold')
        .fontSize(10)
        .text(
          `Contrato N°: ${c.numeroContrato}   |   Código Reserva: ${r.codigoReserva}   |   Estado Firma: ${c.estadoFirma}`,
          { align: 'center' },
        );
      doc.moveDown(0.8);

      // Primera: Partes
      doc
        .font('Helvetica-Bold')
        .fontSize(10)
        .text('PRIMERA (DE LAS PARTES CONTRATANTES):');
      doc
        .font('Helvetica')
        .fontSize(9.5)
        .text(
          `Conste por el presente documento privado que celebran, por una parte, la Administración del Complejo Privado Deportivo y de Eventos ALFONCOMPANI (en adelante EL ARRENDADOR), ubicado en Mallasilla, ciudad de La Paz; y por otra parte, ${r.cliente.nombreCompleto}, con CI/NIT N° ${r.cliente.ciNit}, teléfono ${r.cliente.telefono} y correo ${r.cliente.correo} (en adelante EL ARRENDATARIO).`,
          { align: 'justify' },
        );
      doc.moveDown(0.6);

      // Segunda: Objeto, Espacios y Buffer
      doc
        .font('Helvetica-Bold')
        .fontSize(10)
        .text(
          `SEGUNDA (ESPACIOS ARRENDADOS, HORARIOS EN ${ZONA_HORARIA} Y MARGEN BUFFER):`,
        );
      for (const d of r.detalles) {
        const ini = this.formatearFechaHoraLaPaz(d.fechaInicio);
        const fin = this.formatearFechaHoraLaPaz(d.fechaFin);
        const finBuf = this.formatearFechaHoraLaPaz(d.fechaFinConBuffer);
        doc
          .font('Helvetica')
          .fontSize(9)
          .text(
            `• ${d.espacio.nombre} (${d.espacio.ubicacion}, cap. ${d.espacio.capacidad} pers.): desde ${ini} hasta ${fin} [Margen obligatorio de limpieza +${d.espacio.tiempoBufferMin} min hasta ${finBuf}] — Subtotal: ${Number(d.subtotalBs).toFixed(2)} Bs.`,
          );
      }

      if (r.servicios.length > 0) {
        doc.moveDown(0.3);
        doc
          .font('Helvetica-Bold')
          .fontSize(9)
          .text('Equipamiento y servicios adicionales incluidos:');
        for (const s of r.servicios) {
          const subSrv = redondearBs(
            Number(s.precioHistoricoBs) * s.cantidad,
          );
          doc
            .font('Helvetica')
            .fontSize(9)
            .text(
              `• ${s.servicio.nombre} × ${s.cantidad} unid. (${Number(s.precioHistoricoBs).toFixed(2)} Bs c/u) = ${subSrv.toFixed(2)} Bs.`,
            );
        }
      }
      doc.moveDown(0.6);

      // Tercera: Cláusula expresa de límite horario (RN-01 / RN-02)
      doc
        .font('Helvetica-Bold')
        .fontSize(10)
        .text('TERCERA (CLÁUSULA EXPRESA DE LÍMITE HORARIO OPERATIVO):');
      const textoHorario = r.esExtensionEspecial
        ? `Las partes dejan constancia expresa de que la presente reserva cuenta con acuerdo de EXTENSIÓN EXTRAORDINARIA (>00:30, Regla RN-02), fijándose como hora máxima improrrogable de cierre y desalojo las ${horaCierre} (America/La_Paz). Cualquier exceso no autorizado facultará a EL ARRENDADOR a retener la garantía y registrar la penalización correspondiente.`
        : `EL ARRENDATARIO se obliga estrictamente a respetar el horario de cierre pactado a las ${horaCierre} (límite exterior 22:30 y límite ordinario interior 00:30 en America/La_Paz, Regla RN-01), liberando íntegramente las instalaciones al inicio del margen buffer de limpieza.`;
      doc
        .font('Helvetica')
        .fontSize(9.5)
        .text(textoHorario, { align: 'justify' });
      doc.moveDown(0.6);

      // Cuarta: Canon y Garantía (RN-06)
      doc
        .font('Helvetica-Bold')
        .fontSize(10)
        .text('CUARTA (CANON DE ARRENDAMIENTO EN BOLIVIANOS Y DEPÓSITO DE GARANTÍA):');
      doc
        .font('Helvetica')
        .fontSize(9.5)
        .text(
          `Subtotal bruto: ${subtotalBs.toFixed(2)} Bs | Descuentos aplicados: ${descuentoBs.toFixed(2)} Bs | MONTO TOTAL DE ALQUILER: ${totalBs.toFixed(2)} Bs.`,
        );
      doc
        .font('Helvetica-Bold')
        .fontSize(9.5)
        .text(
          `DEPÓSITO DE GARANTÍA REEMBOLSABLE EXIGIDO (RN-06): ${montoGarantia.toFixed(2)} Bs.`,
        );
      doc
        .font('Helvetica')
        .fontSize(9)
        .text(
          'El depósito de garantía deberá estar íntegramente recibido antes del check-in y será restituido tras el Acta de Inspección del área de Mantenimiento, deduciendo cualquier daño o faltante constatado en salones, balcones privados, cocina auxiliar/principal o equipamiento.',
          { align: 'justify' },
        );
      doc.moveDown(0.6);

      // Quinta: Responsabilidad por daños y cláusulas especiales
      doc
        .font('Helvetica-Bold')
        .fontSize(10)
        .text('QUINTA (RESPONSABILIDAD CIVIL, CONSERVACIÓN Y CLÁUSULAS PARTICULARES):');
      doc
        .font('Helvetica')
        .fontSize(9)
        .text(
          'EL ARRENDATARIO asume plena responsabilidad por el buen uso de las instalaciones, mobiliario, balcones, cristalería y equipos entregados, autorizando el descuento directo sobre el depósito de garantía y asumiendo cualquier saldo excedente en caso de deterioro grave.',
          { align: 'justify' },
        );

      if (c.clausulasEspeciales) {
        doc.moveDown(0.3);
        doc
          .font('Helvetica-Bold')
          .fontSize(9)
          .text('Cláusulas y observaciones particulares:');
        doc.font('Helvetica').fontSize(9).text(c.clausulasEspeciales);
      }

      if (c.estadoFirma === EstadoFirmaContrato.FIRMADO && c.fechaFirma) {
        doc.moveDown(0.5);
        doc
          .font('Helvetica-Bold')
          .fontSize(9.5)
          .text(
            `CONSTANCIA DE FIRMA REGISTRADA EN RECEPCIÓN: ${this.formatearFechaHoraLaPaz(c.fechaFirma)} (${ZONA_HORARIA}).`,
          );
      }

      // Bloques de firma
      doc.moveDown(2.2);
      const yFirmas = doc.y;
      doc
        .font('Helvetica')
        .fontSize(9)
        .text('_______________________________', 65, yFirmas)
        .text('_______________________________', 330, yFirmas);
      doc
        .font('Helvetica-Bold')
        .fontSize(9)
        .text('POR ALFONCOMPANI (ARRENDADOR)', 65, yFirmas + 15)
        .text('EL ARRENDATARIO (CLIENTE)', 330, yFirmas + 15);
      doc
        .font('Helvetica')
        .fontSize(8.5)
        .text(this.obtenerLeyendaArrendadorPdf(c), 65, yFirmas + 28)
        .text(
          `${r.cliente.nombreCompleto} — CI/NIT: ${r.cliente.ciNit}`,
          330,
          yFirmas + 28,
        );

      doc.end();
    });
  }

  private mapearContrato(c: ContratoHidratado): ContratoDto {
    const r = c.reserva;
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
      tarifaAplicadaBs: Number(d.tarifaAplicadaBs),
      subtotalBs: Number(d.subtotalBs),
    }));

    return {
      id: c.id,
      reservaId: c.reservaId,
      codigoReserva: r.codigoReserva,
      estadoReserva: r.estado,
      emitidoPorId: c.emitidoPorId,
      emitidoPorNombre: this.esPersonalOperativoEmisor(c)
        ? c.emitidoPor.nombreCompleto
        : 'Administración — Complejo AlfonCompani',
      numeroContrato: c.numeroContrato,
      horaCierrePactada: formatearTimeDbAHhMm(c.horaCierrePactada),
      clausulasEspeciales: c.clausulasEspeciales,
      estadoFirma: c.estadoFirma,
      fechaFirma: c.fechaFirma ? c.fechaFirma.toISOString() : null,
      cliente: r.cliente,
      totalReservaBs: redondearBs(Number(r.totalBs)),
      montoGarantiaBs: this.calcularGarantiaContrato(c),
      detalles,
    };
  }
}

const INCLUDE_CONTRATO_COMPLETA_ALIAS = INCLUDE_CONTRATO_COMPLETO;
