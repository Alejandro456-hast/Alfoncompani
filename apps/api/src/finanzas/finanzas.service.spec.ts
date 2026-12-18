import * as path from 'path';
import { BadRequestException } from '@nestjs/common';
import { EstadoGarantia, TipoDescuento } from '@alfoncompani/shared';
import {
  calcularArqueoTurno,
  calcularDescuentoCupon,
  calcularMontoAdelantoMinimo,
  construirComprobanteUrlConReferencia,
  extraerReferenciaDeComprobanteUrl,
  resolverLiquidacionGarantia,
  resolverRutaSeguraComprobante,
  validarFirmaBinariaComprobante,
} from './reglas-financieras.util';

describe('FinanzasModule — Reglas Financieras, Arqueo, Garantías, Cupones y Seguridad de Archivos (Unitarias Sprint 4)', () => {
  it('calcula adelanto mínimo del 50 % normal y exige 100 % con >= 3 strikes activos (RN-05 / RN-08)', () => {
    const sinStrikes = calcularMontoAdelantoMinimo(3200, 0);
    expect(sinStrikes.porcentaje).toBe(50);
    expect(sinStrikes.montoMinimoBs).toBe(1600);
    expect(sinStrikes.restringidoPorStrikes).toBe(false);

    const dosStrikes = calcularMontoAdelantoMinimo(3200, 2);
    expect(dosStrikes.porcentaje).toBe(50);
    expect(dosStrikes.montoMinimoBs).toBe(1600);

    const tresStrikes = calcularMontoAdelantoMinimo(3200, 3);
    expect(tresStrikes.porcentaje).toBe(100);
    expect(tresStrikes.montoMinimoBs).toBe(3200);
    expect(tresStrikes.restringidoPorStrikes).toBe(true);
  });

  it('calcula arqueo exacto de turno de caja con efectivo inicial, cobros, garantías recibidas y devoluciones (RN-07)', () => {
    // 500 inicial + 1600 cobros efectivo + 800 garantía efectivo - 650 devolución garantía efectivo = 2250 Bs esperados
    const cuadreExacto = calcularArqueoTurno({
      montoInicialBs: 500,
      cobrosEfectivoBs: 1600,
      cobrosQrTransferenciaBs: 950,
      garantiasEfectivoRecibidasBs: 800,
      devolucionesGarantiaEfectivoBs: 650,
      montoContadoBs: 2250,
    });
    expect(cuadreExacto.totalEfectivoEsperado).toBe(2250);
    expect(cuadreExacto.totalQrEsperado).toBe(950);
    expect(cuadreExacto.diferenciaBs).toBe(0);

    // Turno posterior que solo devuelve garantía recibida en turno previo: 1000 inicial - 650 devuelto = 350 Bs
    const turnoDevolucionPosterior = calcularArqueoTurno({
      montoInicialBs: 1000,
      cobrosEfectivoBs: 0,
      cobrosQrTransferenciaBs: 0,
      garantiasEfectivoRecibidasBs: 0,
      devolucionesGarantiaEfectivoBs: 650,
      montoContadoBs: 340,
    });
    expect(turnoDevolucionPosterior.totalEfectivoEsperado).toBe(350);
    expect(turnoDevolucionPosterior.diferenciaBs).toBe(-10);
  });

  it('resuelve liquidación de garantía en DEVUELTA, RETENIDA_PARCIAL y RETENIDA_TOTAL validando límites', () => {
    const devuelta = resolverLiquidacionGarantia(800, 0);
    expect(devuelta.estadoFinal).toBe(EstadoGarantia.DEVUELTA);
    expect(devuelta.montoDevueltoBs).toBe(800);

    const parcial = resolverLiquidacionGarantia(800, 150);
    expect(parcial.estadoFinal).toBe(EstadoGarantia.RETENIDA_PARCIAL);
    expect(parcial.montoRetenidoBs).toBe(150);
    expect(parcial.montoDevueltoBs).toBe(650);

    const total = resolverLiquidacionGarantia(800, 800);
    expect(total.estadoFinal).toBe(EstadoGarantia.RETENIDA_TOTAL);
    expect(total.montoDevueltoBs).toBe(0);

    expect(() => resolverLiquidacionGarantia(800, 850)).toThrow(
      BadRequestException,
    );
  });

  it('aplica cupones promocionales en PORCENTAJE y MONTO_FIJO sin exceder el monto base', () => {
    expect(
      calcularDescuentoCupon(2600, TipoDescuento.PORCENTAJE, 10),
    ).toBe(260);
    expect(
      calcularDescuentoCupon(300, TipoDescuento.MONTO_FIJO, 50),
    ).toBe(50);
    expect(
      calcularDescuentoCupon(100, TipoDescuento.MONTO_FIJO, 250),
    ).toBe(100);
  });

  it('codifica referencias con encodeURIComponent, valida magic bytes y bloquea intentos de path traversal', () => {
    const pngValido = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    ]);
    const resPng = validarFirmaBinariaComprobante(
      pngValido,
      'image/png',
      'pago.png',
    );
    expect(resPng.ext).toBe('.png');

    const ejecutableFalso = Buffer.from('MZ-fake-executable-content');
    expect(() =>
      validarFirmaBinariaComprobante(ejecutableFalso, 'image/png', 'virus.png'),
    ).toThrow(BadRequestException);

    const urlGuardada = construirComprobanteUrlConReferencia(
      'qr-10-test.png',
      'OP/2026?id=99&banco=BNB',
    );
    expect(urlGuardada).toBe(
      'comprobantes/qr-10-test.png?ref=OP%2F2026%3Fid%3D99%26banco%3DBNB',
    );
    expect(extraerReferenciaDeComprobanteUrl(urlGuardada)).toBe(
      'OP/2026?id=99&banco=BNB',
    );

    const dirBase = path.resolve(process.cwd(), 'uploads', 'comprobantes');
    const resuelta = resolverRutaSeguraComprobante(urlGuardada, dirBase);
    expect(resuelta.nombreArchivo).toBe('qr-10-test.png');
    expect(resuelta.rutaAbsoluta.startsWith(dirBase + path.sep)).toBe(true);

    expect(() =>
      resolverRutaSeguraComprobante(
        '../../etc/passwd.png?ref=123',
        dirBase,
      ),
    ).toThrow(BadRequestException);
  });
});
