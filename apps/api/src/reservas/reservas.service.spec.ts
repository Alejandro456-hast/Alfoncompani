import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import {
  EstadoReserva,
  EstadoUsuario,
  PermisoCodigo,
  RolNombre,
} from '@alfoncompani/shared';
import type { AuditoriaService } from '../auditoria/auditoria.service';
import type { UsuarioAutenticado } from '../auth/interfaces/usuario-autenticado.interface';
import type { CotizadorService } from '../infraestructura/cotizador.service';
import type { PrismaService } from '../prisma/prisma.service';
import { ReservasCronService } from './reservas-cron.service';
import { ReservasService } from './reservas.service';

describe('ReservasService y ReservasCronService (Pruebas Unitarias — Sprint 3)', () => {
  let reservasService: ReservasService;
  let cronService: ReservasCronService;

  let prismaMock: {
    usuario: { findUnique: jest.Mock; findMany: jest.Mock };
    reserva: {
      findUnique: jest.Mock;
      findUniqueOrThrow: jest.Mock;
      findMany: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
      updateMany: jest.Mock;
    };
    detalleReserva: {
      create: jest.Mock;
      updateMany: jest.Mock;
      findMany: jest.Mock;
    };
    reservaServicio: {
      create: jest.Mock;
      findMany: jest.Mock;
    };
    espacio: { findMany: jest.Mock; findUnique: jest.Mock };
    bloqueoMantenimiento: { findFirst: jest.Mock; findMany: jest.Mock };
    $transaction: jest.Mock;
    $queryRaw: jest.Mock;
  };

  let cotizadorMock: { cotizar: jest.Mock };
  let auditoriaMock: { registrar: jest.Mock };

  const actorCliente: UsuarioAutenticado = {
    id: 4,
    ciNit: '8492015 LP',
    nombreCompleto: 'María Fernanda Gutiérrez',
    correo: 'cliente@alfoncompani.bo',
    telefono: '76543210',
    estado: EstadoUsuario.ACTIVO,
    strikesAcumulados: 0,
    rol: RolNombre.CLIENTE,
    permisos: [
      PermisoCodigo.CREAR_RESERVA,
      PermisoCodigo.VER_RESERVAS_PROPIAS,
    ],
    creadoEn: new Date('2026-01-01T12:00:00Z'),
  };

  const actorRecepcion: UsuarioAutenticado = {
    id: 2,
    ciNit: '6134820 LP',
    nombreCompleto: 'Lucía Mamani Condori',
    correo: 'recepcion@alfoncompani.bo',
    telefono: '71234567',
    estado: EstadoUsuario.ACTIVO,
    strikesAcumulados: 0,
    rol: RolNombre.RECEPCION,
    permisos: [
      PermisoCodigo.CREAR_RESERVA,
      PermisoCodigo.VER_TODAS_RESERVAS,
      PermisoCodigo.REALIZAR_CHECKIN,
      PermisoCodigo.VALIDAR_PAGO_QR,
    ],
    creadoEn: new Date('2026-01-01T12:00:00Z'),
  };

  const crearReservaBaseHidratada = (overrides: Record<string, unknown> = {}) => ({
    id: 10,
    clienteId: 4,
    creadoPorId: 4,
    comboId: null,
    promocionId: null,
    aprobadoPorId: null,
    codigoReserva: 'AC-2026-00010',
    tokenQr: '3b241101-e2bb-4255-8caf-4136c566a962',
    estado: EstadoReserva.HOLD,
    expiraHoldEn: new Date(Date.now() + 15 * 60_000),
    esExtensionEspecial: false,
    subtotalBs: 300,
    descuentoBs: 0,
    totalBs: 300,
    checkinEn: null,
    creadoEn: new Date(),
    cliente: {
      id: 4,
      ciNit: '8492015 LP',
      nombreCompleto: 'María Fernanda Gutiérrez',
      correo: 'cliente@alfoncompani.bo',
      telefono: '76543210',
      estado: EstadoUsuario.ACTIVO,
    },
    creadoPor: { id: 4, nombreCompleto: 'María Fernanda Gutiérrez' },
    aprobadoPor: null,
    combo: null,
    detalles: [
      {
        id: 100,
        reservaId: 10,
        espacioId: 5,
        fechaInicio: new Date('2027-05-10T14:00:00Z'),
        fechaFin: new Date('2027-05-10T16:00:00Z'),
        fechaFinConBuffer: new Date('2027-05-10T16:10:00Z'),
        estadoBloque: EstadoReserva.HOLD,
        tarifaAplicadaBs: 150,
        subtotalBs: 300,
        espacio: {
          id: 5,
          nombre: 'Cancha de Fútbol',
          ubicacion: 'EXTERIOR',
          tiempoBufferMin: 10,
          tipoEspacio: { requiereContrato: false },
        },
      },
    ],
    servicios: [],
    pagos: [],
    ...overrides,
  });

  beforeEach(() => {
    prismaMock = {
      usuario: { findUnique: jest.fn(), findMany: jest.fn() },
      reserva: {
        findUnique: jest.fn(),
        findUniqueOrThrow: jest.fn(),
        findMany: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
      detalleReserva: {
        create: jest.fn(),
        updateMany: jest.fn(),
        findMany: jest.fn(),
      },
      reservaServicio: {
        create: jest.fn(),
        findMany: jest.fn(),
      },
      espacio: { findMany: jest.fn(), findUnique: jest.fn() },
      bloqueoMantenimiento: { findFirst: jest.fn(), findMany: jest.fn() },
      $transaction: jest.fn((cb: (tx: unknown) => unknown) => cb(prismaMock)),
      $queryRaw: jest.fn(),
    };

    cotizadorMock = { cotizar: jest.fn() };
    auditoriaMock = { registrar: jest.fn().mockResolvedValue({ id: '1' }) };

    reservasService = new ReservasService(
      prismaMock as unknown as PrismaService,
      cotizadorMock as unknown as CotizadorService,
      auditoriaMock as unknown as AuditoriaService,
    );

    cronService = new ReservasCronService(
      prismaMock as unknown as PrismaService,
      auditoriaMock as unknown as AuditoriaService,
    );
  });

  it('fuerza clienteId al usuario del JWT cuando el rol es CLIENTE (OWASP A01:2025)', async () => {
    prismaMock.usuario.findUnique.mockResolvedValue({
      id: 4,
      estado: EstadoUsuario.ACTIVO,
    });
    cotizadorMock.cotizar.mockResolvedValue({
      subtotalEspaciosBs: 300,
      subtotalServiciosExtraBs: 0,
      subtotalBrutoBs: 300,
      descuentoBs: 0,
      totalBs: 300,
      requiereAprobacionAdmin: false,
      esExtensionEspecial: false,
      detallesEspacios: [
        {
          espacioId: 5,
          espacioNombre: 'Cancha de Fútbol',
          ubicacion: 'EXTERIOR',
          fechaInicio: '2027-05-10T10:00:00-04:00',
          fechaFin: '2027-05-10T12:00:00-04:00',
          tiempoBufferMin: 10,
          fechaFinConBuffer: '2027-05-10T12:10:00-04:00',
          duracionMinutos: 120,
          modalidadAplicada: 'POR_HORA',
          tarifaReferenciaBs: 150,
          subtotalBs: 300,
          desgloseTramos: [],
        },
      ],
      detallesServicios: [],
    });

    prismaMock.espacio.findMany.mockResolvedValue([
      { id: 5, estado: 'DISPONIBLE' },
    ]);
    prismaMock.bloqueoMantenimiento.findFirst.mockResolvedValue(null);
    prismaMock.reserva.create.mockResolvedValue({ id: 10 });
    prismaMock.reserva.update.mockResolvedValue({ id: 10 });
    prismaMock.reserva.findUniqueOrThrow.mockResolvedValue(
      crearReservaBaseHidratada(),
    );

    await reservasService.crearReserva(
      {
        espacioId: 5,
        fechaInicio: '2027-05-10T10:00:00-04:00',
        fechaFin: '2027-05-10T12:00:00-04:00',
        clienteId: 999, // Intento de suplantar a otro cliente
      },
      actorCliente,
    );

    expect(prismaMock.usuario.findUnique).toHaveBeenCalledWith({
      where: { id: 4 },
    });
    expect(prismaMock.reserva.create.mock.calls[0][0].data.clienteId).toBe(4);
  });

  it('impide que un CLIENTE consulte una reserva perteneciente a otro cliente (403)', async () => {
    prismaMock.reserva.findUnique.mockResolvedValue(
      crearReservaBaseHidratada({ clienteId: 77 }),
    );

    await expect(
      reservasService.obtenerReservaPorId(10, actorCliente),
    ).rejects.toThrow(ForbiddenException);
  });

  it('rechaza generar Pase QR en estado HOLD y lo genera en Base64 cuando está CONFIRMADA', async () => {
    prismaMock.reserva.findUnique.mockResolvedValueOnce(
      crearReservaBaseHidratada({ estado: EstadoReserva.HOLD }),
    );

    await expect(
      reservasService.obtenerPaseQr(10, actorCliente),
    ).rejects.toThrow(BadRequestException);

    prismaMock.reserva.findUnique.mockResolvedValueOnce(
      crearReservaBaseHidratada({ estado: EstadoReserva.CONFIRMADA }),
    );

    const pase = await reservasService.obtenerPaseQr(10, actorCliente);
    expect(pase.qrDataUrl.startsWith('data:image/png;base64,')).toBe(true);
    expect(pase.codigoReserva).toBe('AC-2026-00010');
  });

  it('rechaza doble check-in con 409 Conflict y reservas en HOLD con 400 Bad Request', async () => {
    const token = '3b241101-e2bb-4255-8caf-4136c566a962';

    prismaMock.reserva.findUnique.mockResolvedValueOnce(
      crearReservaBaseHidratada({
        estado: EstadoReserva.EN_CURSO,
        checkinEn: new Date(),
      }),
    );
    await expect(
      reservasService.registrarCheckinQr(token, actorRecepcion),
    ).rejects.toThrow(ConflictException);

    prismaMock.reserva.findUnique.mockResolvedValueOnce(
      crearReservaBaseHidratada({ estado: EstadoReserva.HOLD }),
    );
    await expect(
      reservasService.registrarCheckinQr(token, actorRecepcion),
    ).rejects.toThrow(BadRequestException);
  });

  it('rechaza crear reservas con fechaInicio en el pasado en America/La_Paz (HTTP 400)', async () => {
    prismaMock.usuario.findUnique.mockResolvedValue({
      id: 4,
      estado: EstadoUsuario.ACTIVO,
    });

    await expect(
      reservasService.crearReserva(
        {
          espacioId: 5,
          fechaInicio: '2024-05-10T10:00:00-04:00',
          fechaFin: '2024-05-10T12:00:00-04:00',
        },
        actorCliente,
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      reservasService.crearReserva(
        {
          bloques: [
            {
              espacioId: 5,
              fechaInicio: '2024-06-01T09:00:00-04:00',
              fechaFin: '2024-06-01T11:00:00-04:00',
            },
          ],
        },
        actorCliente,
      ),
    ).rejects.toThrow(BadRequestException);

    expect(cotizadorMock.cotizar).not.toHaveBeenCalled();
    expect(prismaMock.reserva.create).not.toHaveBeenCalled();
  });

  it('permite check-in únicamente entre [primerInicio - 2h, ultimoFin] y rechaza fuera de ventana (HTTP 400)', async () => {
    const token = '3b241101-e2bb-4255-8caf-4136c566a962';
    const reservaConfirmada = crearReservaBaseHidratada({
      estado: EstadoReserva.CONFIRMADA,
      checkinEn: null,
      detalles: [
        {
          id: 100,
          reservaId: 10,
          espacioId: 5,
          fechaInicio: new Date('2027-05-10T10:00:00-04:00'),
          fechaFin: new Date('2027-05-10T12:00:00-04:00'),
          fechaFinConBuffer: new Date('2027-05-10T12:10:00-04:00'),
          estadoBloque: EstadoReserva.CONFIRMADA,
          tarifaAplicadaBs: 150,
          subtotalBs: 300,
          espacio: {
            id: 5,
            nombre: 'Cancha de Fútbol',
            ubicacion: 'EXTERIOR',
            tiempoBufferMin: 10,
            montoGarantia: 0,
            tipoEspacio: { nombre: 'Cancha Deportiva', requiereContrato: false },
          },
        },
      ],
    });

    // 1) 3 horas antes del inicio (07:00 < 08:00 apertura check-in) -> 400 Bad Request
    prismaMock.reserva.findUnique.mockResolvedValueOnce(reservaConfirmada);
    await expect(
      reservasService.registrarCheckinQr(
        token,
        actorRecepcion,
        null,
        new Date('2027-05-10T07:00:00-04:00'),
      ),
    ).rejects.toThrow(BadRequestException);

    // 2) Reserva ya finalizada (12:01 > 12:00 fin) -> 400 Bad Request
    prismaMock.reserva.findUnique.mockResolvedValueOnce(reservaConfirmada);
    await expect(
      reservasService.registrarCheckinQr(
        token,
        actorRecepcion,
        null,
        new Date('2027-05-10T12:01:00-04:00'),
      ),
    ).rejects.toThrow(BadRequestException);

    // 3) Dentro de ventana válida (08:30, 1h30m antes de 10:00) -> 200 EN_CURSO
    prismaMock.reserva.findUnique.mockResolvedValueOnce(reservaConfirmada);
    prismaMock.detalleReserva.updateMany.mockResolvedValueOnce({ count: 1 });
    prismaMock.reserva.update.mockResolvedValueOnce({
      ...reservaConfirmada,
      estado: EstadoReserva.EN_CURSO,
      checkinEn: new Date('2027-05-10T08:30:00-04:00'),
    });

    const resultado = await reservasService.registrarCheckinQr(
      token,
      actorRecepcion,
      '127.0.0.1',
      new Date('2027-05-10T08:30:00-04:00'),
    );
    expect(resultado.estado).toBe(EstadoReserva.EN_CURSO);
    expect(auditoriaMock.registrar).toHaveBeenCalledWith(
      expect.objectContaining({ accion: 'REALIZAR_CHECKIN_QR' }),
    );
  });

  it('ReservasCronService expira reservas HOLD vencidas, libera detalle_reservas y registra auditoría', async () => {
    const vencimiento = new Date('2026-12-17T01:00:00Z');
    prismaMock.reserva.findMany.mockResolvedValue([
      {
        id: 25,
        codigoReserva: 'AC-2026-00025',
        creadoPorId: 4,
        expiraHoldEn: vencimiento,
      },
    ]);
    prismaMock.reserva.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.detalleReserva.updateMany.mockResolvedValue({ count: 2 });

    const res = await cronService.expirarReservasHoldVencidas(
      new Date('2026-12-17T01:05:00Z'),
    );

    expect(res.expiradas).toBe(1);
    expect(res.codigos).toEqual(['AC-2026-00025']);
    expect(prismaMock.detalleReserva.updateMany).toHaveBeenCalledWith({
      where: { reservaId: 25 },
      data: { estadoBloque: EstadoReserva.EXPIRADA },
    });
    expect(auditoriaMock.registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        accion: 'EXPIRAR_HOLD_AUTOMATICO',
        entidad: 'reservas',
        registroId: 25,
      }),
    );
  });
});
