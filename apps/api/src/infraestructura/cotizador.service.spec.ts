import { BadRequestException } from '@nestjs/common';
import {
  EstadoEspacio,
  ModalidadTarifa,
  UbicacionEspacio,
} from '@alfoncompani/shared';
import type { PrismaService } from '../prisma/prisma.service';
import { CotizadorService } from './cotizador.service';
import { parsearHoraHhMmADate } from './utils/tiempo-lapaz.util';

describe('CotizadorService (Pruebas Unitarias — HU-06)', () => {
  let service: CotizadorService;
  let prismaMock: {
    espacio: { findUnique: jest.Mock };
    paqueteCombo: { findUnique: jest.Mock };
    servicioAdicional: { findMany: jest.Mock };
    bloqueoMantenimiento: { findFirst: jest.Mock };
  };

  const canchaFutbolFixture = {
    id: 5,
    tipoEspacioId: 3,
    nombre: 'Cancha de Fútbol',
    ubicacion: UbicacionEspacio.EXTERIOR,
    capacidad: 22,
    cantidadBalcones: 0,
    tieneCocinaAuxiliar: false,
    duracionMinimaMin: 60,
    tiempoBufferMin: 10,
    montoGarantia: 0,
    estado: EstadoEspacio.DISPONIBLE,
    tipoEspacio: {
      id: 3,
      nombre: 'Cancha Competitiva',
      horaCierreDefecto: parsearHoraHhMmADate('22:30'),
      permiteExtension0030: false,
      bufferDefectoMin: 10,
      requiereContrato: false,
    },
    tarifas: [
      {
        id: 26,
        espacioId: 5,
        modalidad: ModalidadTarifa.POR_HORA,
        diaSemana: null,
        esFeriado: false,
        horaInicio: parsearHoraHhMmADate('08:00'),
        horaFin: parsearHoraHhMmADate('18:00'),
        precioBs: 150,
        vigente: true,
      },
      {
        id: 27,
        espacioId: 5,
        modalidad: ModalidadTarifa.POR_HORA,
        diaSemana: null,
        esFeriado: false,
        horaInicio: parsearHoraHhMmADate('18:00'),
        horaFin: parsearHoraHhMmADate('22:30'),
        precioBs: 190,
        vigente: true,
      },
    ],
  };

  const salon1Fixture = {
    id: 1,
    tipoEspacioId: 1,
    nombre: 'Salón 1',
    ubicacion: UbicacionEspacio.INTERIOR,
    capacidad: 120,
    cantidadBalcones: 4,
    tieneCocinaAuxiliar: true,
    duracionMinimaMin: 240,
    tiempoBufferMin: 60,
    montoGarantia: 800,
    estado: EstadoEspacio.DISPONIBLE,
    tipoEspacio: {
      id: 1,
      nombre: 'Salón de Eventos',
      horaCierreDefecto: parsearHoraHhMmADate('22:30'),
      permiteExtension0030: true,
      bufferDefectoMin: 60,
      requiereContrato: true,
    },
    tarifas: [
      {
        id: 1,
        espacioId: 1,
        modalidad: ModalidadTarifa.BLOQUE_6H,
        diaSemana: null,
        esFeriado: false,
        horaInicio: parsearHoraHhMmADate('08:00'),
        horaFin: parsearHoraHhMmADate('17:00'),
        precioBs: 2600,
        vigente: true,
      },
      {
        id: 2,
        espacioId: 1,
        modalidad: ModalidadTarifa.BLOQUE_6H,
        diaSemana: null,
        esFeriado: false,
        horaInicio: parsearHoraHhMmADate('17:00'),
        horaFin: parsearHoraHhMmADate('00:30'),
        precioBs: 3200,
        vigente: true,
      },
      ...[1, 2, 3, 4].map((dia, idx) => ({
        id: 3 + idx,
        espacioId: 1,
        modalidad: ModalidadTarifa.POR_HORA,
        diaSemana: dia,
        esFeriado: false,
        horaInicio: parsearHoraHhMmADate('08:00'),
        horaFin: parsearHoraHhMmADate('22:30'),
        precioBs: 500,
        vigente: true,
      })),
      {
        id: 7,
        espacioId: 1,
        modalidad: ModalidadTarifa.POR_HORA,
        diaSemana: null,
        esFeriado: false,
        horaInicio: parsearHoraHhMmADate('22:30'),
        horaFin: parsearHoraHhMmADate('00:30'),
        precioBs: 450,
        vigente: true,
      },
      {
        id: 8,
        espacioId: 1,
        modalidad: ModalidadTarifa.EXTRA_0030,
        diaSemana: null,
        esFeriado: false,
        horaInicio: parsearHoraHhMmADate('00:30'),
        horaFin: parsearHoraHhMmADate('06:00'),
        precioBs: 600,
        vigente: true,
      },
    ],
  };

  const cocinaPrincipalFixture = {
    id: 4,
    tipoEspacioId: 2,
    nombre: 'Cocina Principal',
    ubicacion: UbicacionEspacio.INTERIOR,
    capacidad: 15,
    cantidadBalcones: 0,
    tieneCocinaAuxiliar: false,
    duracionMinimaMin: 240,
    tiempoBufferMin: 45,
    montoGarantia: 300,
    estado: EstadoEspacio.DISPONIBLE,
    tipoEspacio: {
      id: 2,
      nombre: 'Cocina Principal',
      horaCierreDefecto: parsearHoraHhMmADate('22:30'),
      permiteExtension0030: true,
      bufferDefectoMin: 45,
      requiereContrato: true,
    },
    tarifas: [
      {
        id: 25,
        espacioId: 4,
        modalidad: ModalidadTarifa.BLOQUE_6H,
        diaSemana: null,
        esFeriado: false,
        horaInicio: parsearHoraHhMmADate('08:00'),
        horaFin: parsearHoraHhMmADate('00:30'),
        precioBs: 450,
        vigente: true,
      },
    ],
  };

  beforeEach(() => {
    prismaMock = {
      espacio: { findUnique: jest.fn() },
      paqueteCombo: { findUnique: jest.fn() },
      servicioAdicional: { findMany: jest.fn().mockResolvedValue([]) },
      bloqueoMantenimiento: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    service = new CotizadorService(prismaMock as unknown as PrismaService);
  });

  it('cotiza cancha deportiva en horario diurno, nocturno y mixto cruzando las 18:00', async () => {
    prismaMock.espacio.findUnique.mockResolvedValue(canchaFutbolFixture);

    // Diurno: 10:00 a 12:00 (2h x 150 = 300 Bs) + buffer 10 min -> 12:10
    const diurno = await service.cotizar({
      espacioId: 5,
      fechaInicio: '2026-12-21T10:00:00-04:00',
      fechaFin: '2026-12-21T12:00:00-04:00',
    });
    expect(diurno.totalBs).toBe(300);
    expect(diurno.adelantoMinimoBs).toBe(150);
    expect(diurno.montoGarantiaBs).toBe(0);
    expect(diurno.requiereContrato).toBe(false);
    expect(diurno.fechaFinConBuffer).toBe(
      new Date('2026-12-21T12:10:00-04:00').toISOString(),
    );

    // Nocturno: 19:00 a 21:00 (2h x 190 = 380 Bs)
    const nocturno = await service.cotizar({
      espacioId: 5,
      fechaInicio: '2026-12-21T19:00:00-04:00',
      fechaFin: '2026-12-21T21:00:00-04:00',
    });
    expect(nocturno.totalBs).toBe(380);
    expect(nocturno.adelantoMinimoBs).toBe(190);

    // Mixto: 17:00 a 19:00 (1h x 150 + 1h x 190 = 340 Bs)
    const mixto = await service.cotizar({
      espacioId: 5,
      fechaInicio: '2026-12-21T17:00:00-04:00',
      fechaFin: '2026-12-21T19:00:00-04:00',
    });
    expect(mixto.totalBs).toBe(340);
  });

  it('rechaza cancha exterior fuera del horario operativo RN-01 (>22:30 o <08:00)', async () => {
    prismaMock.espacio.findUnique.mockResolvedValue(canchaFutbolFixture);

    await expect(
      service.cotizar({
        espacioId: 5,
        fechaInicio: '2026-12-21T21:00:00-04:00',
        fechaFin: '2026-12-21T23:00:00-04:00',
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.cotizar({
        espacioId: 5,
        fechaInicio: '2026-12-21T07:00:00-04:00',
        fechaFin: '2026-12-21T09:00:00-04:00',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('cotiza Salón en bloque 6h diurno (2600 Bs, incluso en lunes eligiendo tarifa más favorable) y bloque 6h nocturno (3200 Bs)', async () => {
    prismaMock.espacio.findUnique.mockResolvedValue(salon1Fixture);

    // 2026-12-21 es LUNES (diaSemana = 1): 6h diurnas (10:00-16:00) -> 2600 Bs (BLOQUE_6H) es más favorable que 6*500=3000 Bs
    const bloqueDiurnoLunes = await service.cotizar({
      espacioId: 1,
      fechaInicio: '2026-12-21T10:00:00-04:00',
      fechaFin: '2026-12-21T16:00:00-04:00',
    });
    expect(bloqueDiurnoLunes.totalBs).toBe(2600);
    expect(bloqueDiurnoLunes.montoGarantiaBs).toBe(800);
    expect(bloqueDiurnoLunes.requiereContrato).toBe(true);
    expect(bloqueDiurnoLunes.requiereAprobacionAdmin).toBe(false);
    expect(bloqueDiurnoLunes.fechaFinConBuffer).toBe(
      new Date('2026-12-21T17:00:00-04:00').toISOString(),
    );

    // 2026-12-19 es SÁBADO (diaSemana = 6): Bloque nocturno 6h (18:00-00:00) -> 3200 Bs, garantía 1000 Bs
    const bloqueNocturno = await service.cotizar({
      espacioId: 1,
      fechaInicio: '2026-12-19T18:00:00-04:00',
      fechaFin: '2026-12-20T00:00:00-04:00',
    });
    expect(bloqueNocturno.totalBs).toBe(3200);
    expect(bloqueNocturno.montoGarantiaBs).toBe(1000);
    expect(bloqueNocturno.requiereContrato).toBe(true);
    expect(bloqueNocturno.requiereAprobacionAdmin).toBe(false);
  });

  it('cotiza Salón por hora de lunes a jueves completos (mín. 4h = 2000 Bs, garantía 600 Bs) y rechaza menos de 4h', async () => {
    prismaMock.espacio.findUnique.mockResolvedValue(salon1Fixture);

    // Lunes (2026-12-21, diaSemana=1) 14:00 a 18:00 (4h) -> 4 * 500 = 2000 Bs, garantía 600 Bs
    const lunes4h = await service.cotizar({
      espacioId: 1,
      fechaInicio: '2026-12-21T14:00:00-04:00',
      fechaFin: '2026-12-21T18:00:00-04:00',
    });
    expect(lunes4h.totalBs).toBe(2000);
    expect(lunes4h.montoGarantiaBs).toBe(600);
    expect(lunes4h.detallesEspacios[0].modalidadAplicada).toBe(
      ModalidadTarifa.POR_HORA,
    );

    // Jueves (2026-12-24, diaSemana=4) 13:00 a 18:00 (5h) -> 5 * 500 = 2500 Bs
    const jueves5h = await service.cotizar({
      espacioId: 1,
      fechaInicio: '2026-12-24T13:00:00-04:00',
      fechaFin: '2026-12-24T18:00:00-04:00',
    });
    expect(jueves5h.totalBs).toBe(2500);
    expect(jueves5h.montoGarantiaBs).toBe(600);

    // Menos de 4h (180 min < duracionMinimaMin 240 min) -> Rechazado
    await expect(
      service.cotizar({
        espacioId: 1,
        fechaInicio: '2026-12-21T14:00:00-04:00',
        fechaFin: '2026-12-21T17:00:00-04:00',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('cotiza extensión ordinaria 22:30–00:30 a 450 Bs/h sin requerir aprobación de administrador', async () => {
    prismaMock.espacio.findUnique.mockResolvedValue(salon1Fixture);

    // Lunes 19:30 a 23:30: 3h (19:30-22:30) x 500 + 1h (22:30-23:30) x 450 = 1950 Bs
    const extLunes = await service.cotizar({
      espacioId: 1,
      fechaInicio: '2026-12-21T19:30:00-04:00',
      fechaFin: '2026-12-21T23:30:00-04:00',
    });
    expect(extLunes.totalBs).toBe(1950);
    expect(extLunes.esExtensionOrdinaria).toBe(true);
    expect(extLunes.esExtensionEspecial).toBe(false);
    expect(extLunes.requiereAprobacionAdmin).toBe(false);

    // Sábado 17:00 a 00:30: Bloque nocturno 6h (17:00-23:00 = 3200) + 1.5h ext. ordinaria (23:00-00:30 = 675) = 3875 Bs
    const extSabado = await service.cotizar({
      espacioId: 1,
      fechaInicio: '2026-12-19T17:00:00-04:00',
      fechaFin: '2026-12-20T00:30:00-04:00',
    });
    expect(extSabado.totalBs).toBe(3875);
    expect(extSabado.esExtensionOrdinaria).toBe(true);
    expect(extSabado.requiereAprobacionAdmin).toBe(false);
  });

  it('cotiza extensión extraordinaria >00:30 marcando requiereAprobacionAdmin=true y aplicando EXTRA_0030 (600 Bs/h)', async () => {
    prismaMock.espacio.findUnique.mockResolvedValue(salon1Fixture);

    // Sábado 18:30 a Domingo 02:30 -> 6h bloque nocturno (18:30-00:30 = 3200) + 2h EXTRA_0030 (00:30-02:30 = 1200) = 4400 Bs
    const extEspecial = await service.cotizar({
      espacioId: 1,
      fechaInicio: '2026-12-19T18:30:00-04:00',
      fechaFin: '2026-12-20T02:30:00-04:00',
    });

    expect(extEspecial.totalBs).toBe(4400);
    expect(extEspecial.adelantoMinimoBs).toBe(2200);
    expect(extEspecial.esExtensionEspecial).toBe(true);
    expect(extEspecial.requiereAprobacionAdmin).toBe(true);
    expect(extEspecial.requiereContrato).toBe(true);
    expect(extEspecial.montoGarantiaBs).toBe(1000);

    // Viernes 19:00 (07:00 PM) a Sábado 02:00 AM -> Bloque nocturno cubre 19:00-00:30 (3200 Bs) + 1.5h EXTRA_0030 (900 Bs) = 4100 Bs
    const viernes19a02 = await service.cotizar({
      espacioId: 1,
      fechaInicio: '2026-12-18T19:00:00-04:00',
      fechaFin: '2026-12-19T02:00:00-04:00',
    });
    expect(viernes19a02.totalBs).toBe(4100);
    expect(viernes19a02.requiereAprobacionAdmin).toBe(true);
    expect(viernes19a02.montoGarantiaBs).toBe(1000);

    // Viernes 19:00 (07:00 PM) a 00:30 AM (5.5h >= 4h mín.) -> Bloque nocturno 3200 Bs directo sin requerir aprobación admin
    const viernes19a0030 = await service.cotizar({
      espacioId: 1,
      fechaInicio: '2026-12-18T19:00:00-04:00',
      fechaFin: '2026-12-19T00:30:00-04:00',
    });
    expect(viernes19a0030.totalBs).toBe(3200);
    expect(viernes19a0030.requiereAprobacionAdmin).toBe(false);
    expect(viernes19a0030.esExtensionOrdinaria).toBe(true);
  });

  it('cotiza Paquete Combo aplicando el 10 % de descuento, garantía 1000 Bs y requiereContrato=true', async () => {
    prismaMock.paqueteCombo.findUnique.mockResolvedValue({
      id: 1,
      nombre: 'Salón 1 + Cocina Principal + 2h Cancha de Fútbol',
      descripcion: 'Combo integral',
      descuentoPorcentaje: 10,
      duracionHoras: 6,
      montoGarantiaBs: 1000,
      activo: true,
      detalles: [
        {
          id: 1,
          comboId: 1,
          espacioId: 1,
          servicioId: null,
          cantidad: 1,
          horasIncluidas: 6,
          espacio: salon1Fixture,
          servicio: null,
        },
        {
          id: 2,
          comboId: 1,
          espacioId: 4,
          servicioId: null,
          cantidad: 1,
          horasIncluidas: 6,
          espacio: cocinaPrincipalFixture,
          servicio: null,
        },
        {
          id: 3,
          comboId: 1,
          espacioId: 5,
          servicioId: null,
          cantidad: 1,
          horasIncluidas: 2,
          espacio: canchaFutbolFixture,
          servicio: null,
        },
      ],
    });

    // Horario diurno 10:00 a 16:00:
    // Salón 1 (2600) + Cocina Principal (450) + 2h Fútbol diurno 10:00-12:00 (300) = 3350 Bs
    // Descuento 10 % = 335 Bs -> Total = 3015 Bs -> Adelanto 50 % = 1507.50 Bs
    const resCombo = await service.cotizar({
      comboId: 1,
      fechaInicio: '2026-12-19T10:00:00-04:00',
      fechaFin: '2026-12-19T16:00:00-04:00',
    });

    expect(resCombo.modo).toBe('COMBO');
    expect(resCombo.subtotalEspaciosBs).toBe(3350);
    expect(resCombo.descuentoPorcentaje).toBe(10);
    expect(resCombo.descuentoBs).toBe(335);
    expect(resCombo.totalBs).toBe(3015);
    expect(resCombo.adelantoMinimoBs).toBe(1507.5);
    expect(resCombo.montoGarantiaBs).toBe(1000);
    expect(resCombo.requiereContrato).toBe(true);
    expect(resCombo.fechaFinConBuffer).toBe(
      new Date('2026-12-19T17:00:00-04:00').toISOString(),
    );
  });
});
