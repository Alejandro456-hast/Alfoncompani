import * as path from 'path';
import { BadRequestException } from '@nestjs/common';
import {
  ADELANTO_MINIMO_PORCENTAJE,
  EstadoGarantia,
  MAX_STRIKES_SIN_RESTRICCION,
  TipoDescuento,
} from '@alfoncompani/shared';
import { redondearBs } from '../infraestructura/utils/tiempo-lapaz.util';

export function calcularPorcentajeAdelantoPorStrikes(
  strikesAcumulados: number,
): number {
  return strikesAcumulados >= MAX_STRIKES_SIN_RESTRICCION
    ? 100
    : ADELANTO_MINIMO_PORCENTAJE;
}

export function calcularMontoAdelantoMinimo(
  totalBs: number,
  strikesAcumulados: number,
): {
  porcentaje: number;
  montoMinimoBs: number;
  restringidoPorStrikes: boolean;
} {
  const porcentaje = calcularPorcentajeAdelantoPorStrikes(strikesAcumulados);
  const montoMinimoBs = redondearBs((totalBs * porcentaje) / 100);
  return {
    porcentaje,
    montoMinimoBs,
    restringidoPorStrikes: strikesAcumulados >= MAX_STRIKES_SIN_RESTRICCION,
  };
}

export function calcularDescuentoCupon(
  montoBaseBs: number,
  tipoDescuento: string,
  valor: number,
): number {
  if (montoBaseBs <= 0 || valor <= 0) {
    return 0;
  }
  if (tipoDescuento === TipoDescuento.PORCENTAJE) {
    const calculado = redondearBs((montoBaseBs * valor) / 100);
    return Math.min(montoBaseBs, calculado);
  }
  if (tipoDescuento === TipoDescuento.MONTO_FIJO) {
    return redondearBs(Math.min(montoBaseBs, valor));
  }
  throw new BadRequestException(
    `Tipo de descuento "${tipoDescuento}" no soportado.`,
  );
}

export function calcularArqueoTurno(params: {
  montoInicialBs: number;
  cobrosEfectivoBs: number;
  cobrosQrTransferenciaBs: number;
  garantiasEfectivoRecibidasBs: number;
  devolucionesGarantiaEfectivoBs: number;
  montoContadoBs?: number | null;
}): {
  totalEfectivoEsperado: number;
  totalQrEsperado: number;
  diferenciaBs: number | null;
} {
  const totalEfectivoEsperado = redondearBs(
    params.montoInicialBs +
      params.cobrosEfectivoBs +
      params.garantiasEfectivoRecibidasBs -
      params.devolucionesGarantiaEfectivoBs,
  );
  const totalQrEsperado = redondearBs(params.cobrosQrTransferenciaBs);
  const diferenciaBs =
    params.montoContadoBs !== undefined && params.montoContadoBs !== null
      ? redondearBs(params.montoContadoBs - totalEfectivoEsperado)
      : null;

  return {
    totalEfectivoEsperado,
    totalQrEsperado,
    diferenciaBs,
  };
}

export function resolverLiquidacionGarantia(
  montoRecibidoBs: number,
  montoRetenidoBs: number,
): {
  montoDevueltoBs: number;
  montoRetenidoBs: number;
  estadoFinal: EstadoGarantia;
} {
  if (montoRetenidoBs < 0) {
    throw new BadRequestException(
      'El monto retenido por daños no puede ser negativo.',
    );
  }
  if (montoRetenidoBs > montoRecibidoBs) {
    throw new BadRequestException(
      `El monto a retener (${montoRetenidoBs.toFixed(2)} Bs) no puede superar el depósito recibido (${montoRecibidoBs.toFixed(2)} Bs).`,
    );
  }

  const retenido = redondearBs(montoRetenidoBs);
  const recibido = redondearBs(montoRecibidoBs);
  const devuelto = redondearBs(recibido - retenido);

  let estadoFinal = EstadoGarantia.RETENIDA_PARCIAL;
  if (retenido === 0) {
    estadoFinal = EstadoGarantia.DEVUELTA;
  } else if (devuelto === 0) {
    estadoFinal = EstadoGarantia.RETENIDA_TOTAL;
  }

  return {
    montoDevueltoBs: devuelto,
    montoRetenidoBs: retenido,
    estadoFinal,
  };
}

const EXTENSIONES_PERMITIDAS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.pdf',
]);
const MIMES_PERMITIDOS = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
]);

export function validarFirmaBinariaComprobante(
  buffer: Buffer,
  mimetype: string,
  originalname: string,
): { ext: string; mimeDetectado: string } {
  if (!buffer || buffer.length < 8) {
    throw new BadRequestException(
      'El archivo de comprobante está vacío o corrupto.',
    );
  }

  const extOriginal = path.extname(originalname || '').toLowerCase();
  if (!EXTENSIONES_PERMITIDAS.has(extOriginal)) {
    throw new BadRequestException(
      'Extensión de archivo no permitida. Solo se aceptan imágenes PNG, JPG, WEBP o documentos PDF.',
    );
  }

  const mimeLimpio = (mimetype || '').toLowerCase().trim();
  if (!MIMES_PERMITIDOS.has(mimeLimpio)) {
    throw new BadRequestException(
      'Tipo MIME de comprobante no permitido. Solo se aceptan PNG, JPG, WEBP o PDF.',
    );
  }

  // Verificación de magic bytes reales para impedir archivos ejecutables o scripts renombrados
  const esPdf =
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46 &&
    buffer[4] === 0x2d; // %PDF-

  const esPng =
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a;

  const esJpeg =
    buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;

  const esWebp =
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP';

  if (esPdf && mimeLimpio === 'application/pdf' && extOriginal === '.pdf') {
    return { ext: '.pdf', mimeDetectado: 'application/pdf' };
  }
  if (esPng && mimeLimpio === 'image/png' && extOriginal === '.png') {
    return { ext: '.png', mimeDetectado: 'image/png' };
  }
  if (
    esJpeg &&
    mimeLimpio === 'image/jpeg' &&
    (extOriginal === '.jpg' || extOriginal === '.jpeg')
  ) {
    return { ext: '.jpg', mimeDetectado: 'image/jpeg' };
  }
  if (esWebp && mimeLimpio === 'image/webp' && extOriginal === '.webp') {
    return { ext: '.webp', mimeDetectado: 'image/webp' };
  }

  throw new BadRequestException(
    'El contenido binario del archivo no coincide con una imagen PNG/JPG/WEBP ni con un PDF válido.',
  );
}

export function construirComprobanteUrlConReferencia(
  nombreArchivo: string,
  referencia?: string | null,
): string {
  const baseLimpia = path.basename(nombreArchivo);
  if (!/^[a-zA-Z0-9._-]+\.(png|jpg|jpeg|webp|pdf)$/i.test(baseLimpia)) {
    throw new BadRequestException('Nombre interno de comprobante inválido.');
  }
  const rutaRelativa = `comprobantes/${baseLimpia}`;
  const refLimpia = referencia?.trim();
  if (!refLimpia) {
    return rutaRelativa;
  }
  return `${rutaRelativa}?ref=${encodeURIComponent(refLimpia)}`;
}

export function extraerReferenciaDeComprobanteUrl(
  comprobanteUrl?: string | null,
): string | null {
  if (!comprobanteUrl) return null;
  const idx = comprobanteUrl.indexOf('?');
  if (idx === -1) return null;
  const qs = comprobanteUrl.slice(idx + 1);
  const params = new URLSearchParams(qs);
  const ref = params.get('ref');
  return ref && ref.trim().length > 0 ? ref.trim() : null;
}

export function resolverRutaSeguraComprobante(
  comprobanteUrl: string,
  directorioComprobantes: string,
): { rutaAbsoluta: string; nombreArchivo: string; contentType: string } {
  const sinQuery = comprobanteUrl.split('?')[0];
  const nombreBase = path.basename(sinQuery);

  // Impedir cualquier intento de path traversal o nombres alterados
  if (
    !nombreBase ||
    nombreBase === '.' ||
    nombreBase === '..' ||
    sinQuery.includes('..') ||
    !/^[a-zA-Z0-9._-]+\.(png|jpg|jpeg|webp|pdf)$/i.test(nombreBase)
  ) {
    throw new BadRequestException(
      'Ruta de comprobante bloqueada por validación de seguridad.',
    );
  }

  const baseDir = path.resolve(directorioComprobantes);
  const rutaAbsoluta = path.resolve(baseDir, nombreBase);
  if (!rutaAbsoluta.startsWith(baseDir + path.sep)) {
    throw new BadRequestException(
      'Intento de path traversal bloqueado en comprobantes.',
    );
  }

  const ext = path.extname(nombreBase).toLowerCase();
  let contentType = 'application/octet-stream';
  if (ext === '.pdf') contentType = 'application/pdf';
  else if (ext === '.png') contentType = 'image/png';
  else if (ext === '.jpg' || ext === '.jpeg') contentType = 'image/jpeg';
  else if (ext === '.webp') contentType = 'image/webp';

  return { rutaAbsoluta, nombreArchivo: nombreBase, contentType };
}
