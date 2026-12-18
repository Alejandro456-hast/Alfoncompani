import * as fs from 'fs';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import {
  EstadoFirmaContrato,
  EstadoGarantia,
  EstadoPago,
  EstadoReserva,
  EstadoTurnoCaja,
  EstadoUsuario,
  MetodoPago,
  MotivoPenalizacion,
  TipoDescuento,
} from '@alfoncompani/shared';
import { configurarAplicacion } from '../src/app.config';
import { AppModule } from '../src/app.module';
import { descomponerEnLaPaz } from '../src/infraestructura/utils/tiempo-lapaz.util';
import { PrismaService } from '../src/prisma/prisma.service';

// Imagen PNG mínima real (1x1 px) con magic bytes válidos (\x89PNG\r\n\x1a\n)
const PNG_MINIMO_BUFFER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);

describe('Sprint 4 — Contratos PDF, Turnos de Caja, Pagos QR, Garantías, Promociones y Strikes (E2E)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  let adminToken: string;
  let recepcionToken: string;
  let recepcionId: number;
  let mantenimientoToken: string;
  let cliente1Token: string;
  let cliente2Token: string;
  let clienteStrikesToken: string;
  let clienteStrikesId: number;

  const idsLimpieza = {
    penalizaciones: [] as number[],
    garantias: [] as number[],
    pagos: [] as number[],
    contratos: [] as number[],
    turnosCaja: [] as number[],
    promociones: [] as number[],
    reservas: [] as number[],
    tarifasTemp: [] as number[],
    espaciosTemp: [] as number[],
    usuarios: [] as number[],
    archivosDisco: [] as string[],
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configurarAplicacion(app);
    await app.init();

    prisma = app.get(PrismaService);

    await prisma.espacio.updateMany({
      where: {
        nombre: {
          in: [
            'Salón 1',
            'Salón 2',
            'Salón 3',
            'Cocina Principal',
            'Cancha de Fútbol',
            'Cancha de Básquetbol',
            'Cancha de Voleibol',
            'Patio Multifuncional',
          ],
        },
      },
      data: { estado: 'DISPONIBLE' },
    });

    const login = async (correo: string, password: string) => {
      const res = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ correo, password })
        .expect(200);
      return res.body as { accessToken: string; usuario: { id: number } };
    };

    adminToken = (await login('admin@alfoncompani.bo', 'Admin2026!'))
      .accessToken;
    const sesionRec = await login(
      'recepcion@alfoncompani.bo',
      'Recepcion2026!',
    );
    recepcionToken = sesionRec.accessToken;
    recepcionId = sesionRec.usuario.id;

    mantenimientoToken = (
      await login('mantenimiento@alfoncompani.bo', 'Mant2026!')
    ).accessToken;

    cliente1Token = (await login('cliente@alfoncompani.bo', 'Cliente2026!'))
      .accessToken;

    // Cerrar cualquier turno abierto residual de Recepción antes de iniciar las pruebas E2E
    const turnoResidual = await prisma.turnoCaja.findFirst({
      where: { operadorId: recepcionId, estado: EstadoTurnoCaja.ABIERTO },
    });
    if (turnoResidual) {
      await request(app.getHttpServer())
        .post('/api/caja/cerrar')
        .set('Authorization', `Bearer ${recepcionToken}`)
        .send({
          montoContadoBs: Number(turnoResidual.montoInicialBs),
          observaciones: 'Cierre preventivo pre-test E2E Sprint 4',
        })
        .expect(200);
    }

    // Segundo cliente para aislamiento OWASP A01:2025
    const ts = Date.now();
    const reg2 = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        ciNit: '9911223 LP',
        nombreCompleto: 'Valeria Mendoza Quispe',
        correo: `cliente2.s4.${ts}@alfoncompani.bo`,
        telefono: '77112233',
        password: 'ClaveSegura2026',
      })
      .expect(201);
    cliente2Token = reg2.body.accessToken as string;
    idsLimpieza.usuarios.push(reg2.body.usuario.id as number);

    // Tercer cliente exclusivo para probar acumulación de 3 strikes (RN-08) sin afectar usuarios base
    const regStrikes = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        ciNit: '8833445 LP',
        nombreCompleto: 'Fernando Choque Flores',
        correo: `strikes.s4.${ts}@alfoncompani.bo`,
        telefono: '76554433',
        password: 'ClaveSegura2026',
      })
      .expect(201);
    clienteStrikesToken = regStrikes.body.accessToken as string;
    clienteStrikesId = regStrikes.body.usuario.id as number;
    idsLimpieza.usuarios.push(clienteStrikesId);
  });

  afterAll(async () => {
    for (const ruta of idsLimpieza.archivosDisco) {
      if (fs.existsSync(ruta)) {
        await fs.promises.unlink(ruta).catch(() => undefined);
      }
    }

    if (idsLimpieza.penalizaciones.length > 0) {
      await prisma.bitacoraAuditoria.deleteMany({
        where: {
          entidad: 'penalizaciones',
          registroId: { in: idsLimpieza.penalizaciones.map(String) },
        },
      });
      await prisma.penalizacion.deleteMany({
        where: { id: { in: idsLimpieza.penalizaciones } },
      });
    }

    if (idsLimpieza.reservas.length > 0) {
      const garantias = await prisma.depositoGarantia.findMany({
        where: { reservaId: { in: idsLimpieza.reservas } },
        select: { id: true },
      });
      if (garantias.length > 0) {
        await prisma.bitacoraAuditoria.deleteMany({
          where: {
            entidad: 'depositos_garantia',
            registroId: { in: garantias.map((g) => String(g.id)) },
          },
        });
        await prisma.depositoGarantia.deleteMany({
          where: { reservaId: { in: idsLimpieza.reservas } },
        });
      }

      const contratos = await prisma.contrato.findMany({
        where: { reservaId: { in: idsLimpieza.reservas } },
        select: { id: true },
      });
      if (contratos.length > 0) {
        await prisma.bitacoraAuditoria.deleteMany({
          where: {
            entidad: 'contratos',
            registroId: { in: contratos.map((c) => String(c.id)) },
          },
        });
        await prisma.contrato.deleteMany({
          where: { reservaId: { in: idsLimpieza.reservas } },
        });
      }

      const pagos = await prisma.pago.findMany({
        where: { reservaId: { in: idsLimpieza.reservas } },
        select: { id: true },
      });
      if (pagos.length > 0) {
        await prisma.bitacoraAuditoria.deleteMany({
          where: {
            entidad: 'pagos',
            registroId: { in: pagos.map((p) => String(p.id)) },
          },
        });
        await prisma.pago.deleteMany({
          where: { reservaId: { in: idsLimpieza.reservas } },
        });
      }

      await prisma.bitacoraAuditoria.deleteMany({
        where: {
          entidad: 'reservas',
          registroId: { in: idsLimpieza.reservas.map(String) },
        },
      });
      await prisma.reserva.deleteMany({
        where: { id: { in: idsLimpieza.reservas } },
      });
    }

    if (idsLimpieza.tarifasTemp.length > 0) {
      await prisma.tarifa.deleteMany({
        where: { id: { in: idsLimpieza.tarifasTemp } },
      });
    }

    if (idsLimpieza.espaciosTemp.length > 0) {
      await prisma.espacio.deleteMany({
        where: { id: { in: idsLimpieza.espaciosTemp } },
      });
    }

    if (idsLimpieza.turnosCaja.length > 0) {
      await prisma.bitacoraAuditoria.deleteMany({
        where: {
          entidad: 'turnos_caja',
          registroId: { in: idsLimpieza.turnosCaja.map(String) },
        },
      });
      await prisma.turnoCaja.deleteMany({
        where: { id: { in: idsLimpieza.turnosCaja } },
      });
    }

    if (idsLimpieza.promociones.length > 0) {
      await prisma.bitacoraAuditoria.deleteMany({
        where: {
          entidad: 'promociones',
          registroId: { in: idsLimpieza.promociones.map(String) },
        },
      });
      await prisma.promocion.deleteMany({
        where: { id: { in: idsLimpieza.promociones } },
      });
    }

    if (idsLimpieza.usuarios.length > 0) {
      await prisma.bitacoraAuditoria.deleteMany({
        where: { usuarioId: { in: idsLimpieza.usuarios } },
      });
      await prisma.usuario.deleteMany({
        where: { id: { in: idsLimpieza.usuarios } },
      });
    }

    await app.close();
  });

  describe('1. Contratos Privados en PDF (HU-13 — PDFKit, firma y aislamiento OWASP A01:2025)', () => {
    it('genera y descarga un PDF real (%PDF-), bloquea acceso de terceros (403) y registra firma formal', async () => {
      const salon1 = await prisma.espacio.findFirstOrThrow({
        where: { nombre: 'Salón 1' },
      });
      const canchaFutbol = await prisma.espacio.findFirstOrThrow({
        where: { nombre: 'Cancha de Fútbol' },
      });

      // Reserva exterior sin combo no requiere contrato -> debe rechazar con 400
      const resExterior = await request(app.getHttpServer())
        .post('/api/reservas')
        .set('Authorization', `Bearer ${cliente1Token}`)
        .send({
          espacioId: canchaFutbol.id,
          fechaInicio: '2027-12-01T10:00:00-04:00',
          fechaFin: '2027-12-01T12:00:00-04:00',
        })
        .expect(201);
      idsLimpieza.reservas.push(resExterior.body.id as number);

      await request(app.getHttpServer())
        .post(`/api/contratos/generar/${resExterior.body.id}`)
        .set('Authorization', `Bearer ${cliente1Token}`)
        .send({})
        .expect(400);

      // Reserva de Salón 1 sí exige contrato
      const resSalon = await request(app.getHttpServer())
        .post('/api/reservas')
        .set('Authorization', `Bearer ${cliente1Token}`)
        .send({
          espacioId: salon1.id,
          fechaInicio: '2027-12-04T10:00:00-04:00',
          fechaFin: '2027-12-04T16:00:00-04:00',
        })
        .expect(201);
      const reservaSalonId = resSalon.body.id as number;
      idsLimpieza.reservas.push(reservaSalonId);

      const gen = await request(app.getHttpServer())
        .post(`/api/contratos/generar/${reservaSalonId}`)
        .set('Authorization', `Bearer ${cliente1Token}`)
        .send({
          clausulasEspeciales: 'Evento familiar diurno sin pirotecnia.',
        })
        .expect(201);
      const contratoId = gen.body.id as number;
      expect(gen.body.estadoFirma).toBe(EstadoFirmaContrato.PENDIENTE);
      expect(gen.body.numeroContrato).toMatch(/^CTR-/);
      // Cuando lo genera un CLIENTE, el bloque del arrendador muestra "Administración — Complejo AlfonCompani"
      expect(gen.body.emitidoPorNombre).toBe(
        'Administración — Complejo AlfonCompani',
      );

      // Aislamiento OWASP A01:2025: cliente2 recibe 403 al intentar consultar o descargar el PDF
      await request(app.getHttpServer())
        .get(`/api/contratos/${contratoId}/pdf`)
        .set('Authorization', `Bearer ${cliente2Token}`)
        .expect(403);

      await request(app.getHttpServer())
        .patch(`/api/contratos/${contratoId}/firmar`)
        .set('Authorization', `Bearer ${cliente1Token}`)
        .send({})
        .expect(403);

      // Descarga real por el propietario verificando cabecera binaria %PDF-
      const descargaPdf = await request(app.getHttpServer())
        .get(`/api/contratos/${contratoId}/pdf`)
        .set('Authorization', `Bearer ${cliente1Token}`)
        .buffer(true)
        .parse((res, cb) => {
          const chunks: Buffer[] = [];
          res.on('data', (chunk: Buffer) => chunks.push(chunk));
          res.on('end', () => cb(null, Buffer.concat(chunks)));
        })
        .expect(200);

      expect(descargaPdf.headers['content-type']).toContain('application/pdf');
      const cuerpoPdf = descargaPdf.body as Buffer;
      expect(cuerpoPdf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
      expect(cuerpoPdf.length).toBeGreaterThan(800);

      // Recepción registra la firma formal -> pasa a FIRMADO
      const firmado = await request(app.getHttpServer())
        .patch(`/api/contratos/${contratoId}/firmar`)
        .set('Authorization', `Bearer ${recepcionToken}`)
        .send({
          clausulasEspeciales: 'Firmado en recepción con CI original.',
        })
        .expect(200);
      expect(firmado.body.estadoFirma).toBe(EstadoFirmaContrato.FIRMADO);
      expect(firmado.body.fechaFirma).not.toBeNull();
      // Al firmarlo personal RECEPCION/ADMIN, ahora muestra el nombre real del operador
      expect(firmado.body.emitidoPorNombre).not.toBe(
        'Administración — Complejo AlfonCompani',
      );
      expect(firmado.body.emitidoPorId).toBe(recepcionId);
    });
  });

  describe('2. Turnos de Caja y Restricción RN-07 (uq_turno_abierto_por_operador -> 23505 / 409)', () => {
    it('rechaza efectivo sin turno abierto, bloquea doble turno simultáneo (409) y calcula diferenciaBs al cierre', async () => {
      const canchaVoley = await prisma.espacio.findFirstOrThrow({
        where: { nombre: 'Cancha de Voleibol' },
      });

      const res = await request(app.getHttpServer())
        .post('/api/reservas')
        .set('Authorization', `Bearer ${cliente1Token}`)
        .send({
          espacioId: canchaVoley.id,
          fechaInicio: '2027-12-06T10:00:00-04:00',
          fechaFin: '2027-12-06T12:00:00-04:00', // 2h * 80 = 160 Bs
        })
        .expect(201);
      const reservaId = res.body.id as number;
      idsLimpieza.reservas.push(reservaId);

      // 1) Sin turno abierto, cobro presencial en EFECTIVO debe rechazarse con 409 Conflict (RN-07)
      await request(app.getHttpServer())
        .post('/api/pagos/presencial')
        .set('Authorization', `Bearer ${recepcionToken}`)
        .send({
          reservaId,
          metodo: MetodoPago.EFECTIVO,
          montoBs: 80,
        })
        .expect(409);

      // 2) Abrir turno con fondo inicial 500 Bs
      const apertura = await request(app.getHttpServer())
        .post('/api/caja/abrir')
        .set('Authorization', `Bearer ${recepcionToken}`)
        .send({ montoInicialBs: 500 })
        .expect(201);
      const turnoId = apertura.body.id as number;
      idsLimpieza.turnosCaja.push(turnoId);
      expect(apertura.body.estado).toBe(EstadoTurnoCaja.ABIERTO);

      // 3) Intento de abrir un segundo turno simultáneo para el mismo operador -> 409 Conflict (23505)
      const dobleTurno = await request(app.getHttpServer())
        .post('/api/caja/abrir')
        .set('Authorization', `Bearer ${recepcionToken}`)
        .send({ montoInicialBs: 300 })
        .expect(409);
      expect(dobleTurno.body.codigoPg).toBe('23505');

      // 4) Cobro presencial en EFECTIVO de 160 Bs -> confirma reserva y suma al efectivo esperado (500 + 160 = 660 Bs)
      const cobro = await request(app.getHttpServer())
        .post('/api/pagos/presencial')
        .set('Authorization', `Bearer ${recepcionToken}`)
        .send({
          reservaId,
          metodo: MetodoPago.EFECTIVO,
          montoBs: 160,
          referencia: 'REC-EF-001',
        })
        .expect(201);
      expect(cobro.body.reservaConfirmadaAutomaticamente).toBe(true);
      expect(cobro.body.estadoReservaActual).toBe(EstadoReserva.CONFIRMADA);

      const estadoVivo = await request(app.getHttpServer())
        .get('/api/caja/turno-actual')
        .set('Authorization', `Bearer ${recepcionToken}`)
        .expect(200);
      expect(estadoVivo.body.abierto).toBe(true);
      expect(estadoVivo.body.turno.totalEfectivoEsperado).toBe(660);

      // 5) Cerrar turno declarando 655 Bs -> diferenciaBs = -5 Bs
      const cierre = await request(app.getHttpServer())
        .post('/api/caja/cerrar')
        .set('Authorization', `Bearer ${recepcionToken}`)
        .send({
          montoContadoBs: 655,
          observaciones: 'Faltante menor de cambio 5 Bs',
        })
        .expect(200);
      expect(cierre.body.estado).toBe(EstadoTurnoCaja.CERRADO);
      expect(cierre.body.totalEfectivoEsperado).toBe(660);
      expect(cierre.body.totalRealDeclarado).toBe(655);
      expect(cierre.body.diferenciaBs).toBe(-5);
    });
  });

  describe('3. Flujo de Pago QR Multipart y Confirmación Automática (HU-14 — RN-05)', () => {
    it('rechaza archivos inválidos, acepta comprobante PNG con referencia codificada y confirma HOLD al validar 50 %', async () => {
      const canchaBasquet = await prisma.espacio.findFirstOrThrow({
        where: { nombre: 'Cancha de Básquetbol' },
      });

      const res = await request(app.getHttpServer())
        .post('/api/reservas')
        .set('Authorization', `Bearer ${cliente1Token}`)
        .send({
          espacioId: canchaBasquet.id,
          fechaInicio: '2027-12-08T14:00:00-04:00',
          fechaFin: '2027-12-08T16:00:00-04:00', // 2h * 90 = 180 Bs -> adelanto 50 % = 90 Bs
        })
        .expect(201);
      const reservaId = res.body.id as number;
      idsLimpieza.reservas.push(reservaId);

      // Instrucciones QR institucionales simuladas
      const instr = await request(app.getHttpServer())
        .get(`/api/pagos/qr-instrucciones/${reservaId}`)
        .set('Authorization', `Bearer ${cliente1Token}`)
        .expect(200);
      expect(instr.body.adelantoMinimoRequeridoBs).toBe(90);
      expect(instr.body.qrPagoDataUrl).toMatch(/^data:image\/png;base64,/);

      // Rechazo de archivo con extensión / contenido no permitido (.exe o falso PNG)
      await request(app.getHttpServer())
        .post('/api/pagos/qr-comprobante')
        .set('Authorization', `Bearer ${cliente1Token}`)
        .field('reservaId', String(reservaId))
        .field('montoBs', '90')
        .field('referencia', 'FAKE-01')
        .attach('archivo', Buffer.from('MZ-ejecutable'), {
          filename: 'script.exe',
          contentType: 'application/x-msdownload',
        })
        .expect(400);

      // Subida válida de PNG por 90 Bs con caracteres especiales en referencia
      const refEspecial = 'BNB/QR?op=7741&suc=LP';
      const subida = await request(app.getHttpServer())
        .post('/api/pagos/qr-comprobante')
        .set('Authorization', `Bearer ${cliente1Token}`)
        .field('reservaId', String(reservaId))
        .field('montoBs', '90')
        .field('referencia', refEspecial)
        .attach('archivo', PNG_MINIMO_BUFFER, {
          filename: 'comprobante-qr.png',
          contentType: 'image/png',
        })
        .expect(201);
      const pagoId = subida.body.id as number;
      expect(subida.body.estado).toBe(EstadoPago.PENDIENTE);
      expect(subida.body.referencia).toBe(refEspecial);
      expect(subida.body.tieneComprobante).toBe(true);

      // Aislamiento: cliente2 NO puede descargar el comprobante de cliente1 (403)
      await request(app.getHttpServer())
        .get(`/api/pagos/${pagoId}/comprobante`)
        .set('Authorization', `Bearer ${cliente2Token}`)
        .expect(403);

      // Recepción sí descarga el comprobante válido
      const comp = await request(app.getHttpServer())
        .get(`/api/pagos/${pagoId}/comprobante`)
        .set('Authorization', `Bearer ${recepcionToken}`)
        .expect(200);
      expect(comp.headers['content-type']).toContain('image/png');

      // Recepción valida el comprobante -> pasa automáticamente de HOLD a CONFIRMADA y habilita Pase QR
      const validado = await request(app.getHttpServer())
        .patch(`/api/pagos/${pagoId}/validar`)
        .set('Authorization', `Bearer ${recepcionToken}`)
        .send({ aprobar: true, motivo: 'Transferencia QR conciliada' })
        .expect(200);
      expect(validado.body.pago.estado).toBe(EstadoPago.VERIFICADO);
      expect(validado.body.reservaConfirmadaAutomaticamente).toBe(true);
      expect(validado.body.estadoReservaActual).toBe(EstadoReserva.CONFIRMADA);

      await request(app.getHttpServer())
        .get(`/api/reservas/${reservaId}/pase-qr`)
        .set('Authorization', `Bearer ${cliente1Token}`)
        .expect(200);
    });
  });

  describe('4. Garantías, Bloqueo RN-06 en Check-in, Inspección y Arqueo en Turno Posterior (HU-16)', () => {
    it('bloquea check-in sin contrato firmado o garantía, valida RBAC 403 y cuadra devolución en efectivo en turno posterior', async () => {
      const salonBase = await prisma.espacio.findFirstOrThrow({
        where: { nombre: 'Salón 3' },
      });

      // Salón efímero aislado del tipo "Salón de Eventos" para no colisionar con reservas manuales del día actual en BD
      const salonTemp = await prisma.espacio.create({
        data: {
          tipoEspacioId: salonBase.tipoEspacioId,
          nombre: `Salón E2E Garantía ${Date.now()}`,
          ubicacion: 'INTERIOR',
          capacidad: 120,
          cantidadBalcones: 4,
          tieneCocinaAuxiliar: true,
          duracionMinimaMin: 240,
          tiempoBufferMin: 60,
          montoGarantia: 800,
          estado: 'DISPONIBLE',
        },
      });
      idsLimpieza.espaciosTemp.push(salonTemp.id);

      const tarifaTemp = await prisma.tarifa.create({
        data: {
          espacioId: salonTemp.id,
          modalidad: 'BLOQUE_6H',
          horaInicio: new Date('1970-01-01T08:00:00Z'),
          horaFin: new Date('1970-01-01T17:00:00Z'),
          esFeriado: false,
          precioBs: 2600,
          vigente: true,
        },
      });
      idsLimpieza.tarifasTemp.push(tarifaTemp.id);

      // Crear reserva en salón en horario futuro válido y luego ubicarla en ventana de check-in [ahora + 20m, ahora + 380m]
      const resSalon = await request(app.getHttpServer())
        .post('/api/reservas')
        .set('Authorization', `Bearer ${cliente1Token}`)
        .send({
          espacioId: salonTemp.id,
          fechaInicio: '2027-12-11T10:00:00-04:00',
          fechaFin: '2027-12-11T16:00:00-04:00', // Bloque diurno 2600 Bs, garantía 800 Bs
        })
        .expect(201);
      const reservaId = resSalon.body.id as number;
      idsLimpieza.reservas.push(reservaId);

      // Pagar adelanto del 50 % (1300 Bs) por transferencia para pasar a CONFIRMADA
      await request(app.getHttpServer())
        .post('/api/pagos/presencial')
        .set('Authorization', `Bearer ${recepcionToken}`)
        .send({
          reservaId,
          metodo: MetodoPago.TRANSFERENCIA,
          montoBs: 1300,
        })
        .expect(201);

      // Ubicar los bloques dentro de la ventana válida de check-in [-2h, fin]
      const baseMinMs = Math.ceil(Date.now() / 60_000) * 60_000;
      const iniVentana = new Date(baseMinMs + 20 * 60_000);
      const finVentana = new Date(baseMinMs + 380 * 60_000);
      await prisma.detalleReserva.updateMany({
        where: { reservaId },
        data: {
          fechaInicio: iniVentana,
          fechaFin: finVentana,
          fechaFinConBuffer: new Date(finVentana.getTime() + 60 * 60_000),
        },
      });

      const pase = await request(app.getHttpServer())
        .get(`/api/reservas/${reservaId}/pase-qr`)
        .set('Authorization', `Bearer ${cliente1Token}`)
        .expect(200);
      const tokenQr = pase.body.tokenQr as string;

      // 1) Intento de check-in SIN contrato generado/firmado -> rechazado con 400 (RN-06)
      await request(app.getHttpServer())
        .post(`/api/reservas/qr/${tokenQr}/checkin`)
        .set('Authorization', `Bearer ${recepcionToken}`)
        .expect(400);

      // Generar y firmar contrato
      const ctr = await request(app.getHttpServer())
        .post(`/api/contratos/generar/${reservaId}`)
        .set('Authorization', `Bearer ${recepcionToken}`)
        .send({})
        .expect(201);

      // Con contrato aún en PENDIENTE (no firmado), check-in sigue bloqueado -> 400
      await request(app.getHttpServer())
        .post(`/api/reservas/qr/${tokenQr}/checkin`)
        .set('Authorization', `Bearer ${recepcionToken}`)
        .expect(400);

      await request(app.getHttpServer())
        .patch(`/api/contratos/${ctr.body.id}/firmar`)
        .set('Authorization', `Bearer ${recepcionToken}`)
        .send({})
        .expect(200);

      // 2) Contrato ya firmado, pero FALTA depósito de garantía recibido -> check-in bloqueado con 400 (RN-06)
      await request(app.getHttpServer())
        .post(`/api/reservas/qr/${tokenQr}/checkin`)
        .set('Authorization', `Bearer ${recepcionToken}`)
        .expect(400);

      // 3) Abrir Turno #1 (fondo inicial 400 Bs) y recibir garantía de 800 Bs en EFECTIVO
      const turno1 = await request(app.getHttpServer())
        .post('/api/caja/abrir')
        .set('Authorization', `Bearer ${recepcionToken}`)
        .send({ montoInicialBs: 400 })
        .expect(201);
      idsLimpieza.turnosCaja.push(turno1.body.id as number);

      const gar = await request(app.getHttpServer())
        .post('/api/garantias')
        .set('Authorization', `Bearer ${recepcionToken}`)
        .send({
          reservaId,
          montoRecibidoBs: 800,
          metodo: MetodoPago.EFECTIVO,
        })
        .expect(201);
      const garantiaId = gar.body.id as number;
      expect(gar.body.estado).toBe(EstadoGarantia.RECIBIDA);

      // Cerrar Turno #1: efectivo esperado = 400 + 800 = 1200 Bs (la devolución ocurrirá en un turno posterior)
      const cierreTurno1 = await request(app.getHttpServer())
        .post('/api/caja/cerrar')
        .set('Authorization', `Bearer ${recepcionToken}`)
        .send({ montoContadoBs: 1200 })
        .expect(200);
      expect(cierreTurno1.body.totalEfectivoEsperado).toBe(1200);
      expect(cierreTurno1.body.diferenciaBs).toBe(0);

      // 4) Verificar que GET /api/reservas/qr/:tokenQr expone estado real de contrato y garantía, y Check-in pasa a EN_CURSO
      const valQrLista = await request(app.getHttpServer())
        .get(`/api/reservas/qr/${tokenQr}`)
        .set('Authorization', `Bearer ${recepcionToken}`)
        .expect(200);
      expect(valQrLista.body.contratoResumen?.estadoFirma).toBe(
        EstadoFirmaContrato.FIRMADO,
      );
      expect(valQrLista.body.garantiaResumen?.estado).toBe(
        EstadoGarantia.RECIBIDA,
      );
      expect(valQrLista.body.montoGarantiaBs).toBe(800);

      const checkinOk = await request(app.getHttpServer())
        .post(`/api/reservas/qr/${tokenQr}/checkin`)
        .set('Authorization', `Bearer ${recepcionToken}`)
        .expect(200);
      expect(checkinOk.body.estado).toBe(EstadoReserva.EN_CURSO);

      // 5) Verificación RBAC: MANTENIMIENTO recibe 403 al intentar cobrar en caja o liquidar garantías
      await request(app.getHttpServer())
        .post('/api/caja/abrir')
        .set('Authorization', `Bearer ${mantenimientoToken}`)
        .send({ montoInicialBs: 100 })
        .expect(403);

      await request(app.getHttpServer())
        .patch(`/api/garantias/${garantiaId}/liquidar`)
        .set('Authorization', `Bearer ${mantenimientoToken}`)
        .send({ montoRetenidoBs: 150, metodoDevolucion: MetodoPago.EFECTIVO })
        .expect(403);

      // 6) MANTENIMIENTO registra Acta de Inspección con daño parcial evaluado en 150 Bs
      const insp = await request(app.getHttpServer())
        .patch(`/api/garantias/${garantiaId}/inspeccion`)
        .set('Authorization', `Bearer ${mantenimientoToken}`)
        .send({
          observaciones: 'Raspadura en puerta de balcón #1.',
          huboDanos: true,
          montoDescontadoBs: 150,
        })
        .expect(200);
      expect(insp.body.montoRetenidoBs).toBe(150);

      // 7) Resguardo de arqueo entre turnos distintos:
      // Recepción abre Turno #2 (fondo inicial 1000 Bs) y devuelve en EFECTIVO los 650 Bs restantes (800 - 150)
      const turno2 = await request(app.getHttpServer())
        .post('/api/caja/abrir')
        .set('Authorization', `Bearer ${recepcionToken}`)
        .send({ montoInicialBs: 1000 })
        .expect(201);
      idsLimpieza.turnosCaja.push(turno2.body.id as number);

      const liq = await request(app.getHttpServer())
        .patch(`/api/garantias/${garantiaId}/liquidar`)
        .set('Authorization', `Bearer ${recepcionToken}`)
        .send({
          montoRetenidoBs: 150,
          metodoDevolucion: MetodoPago.EFECTIVO,
          observacion: 'Devolución parcial entregada en turno posterior',
        })
        .expect(200);
      expect(liq.body.estado).toBe(EstadoGarantia.RETENIDA_PARCIAL);
      expect(liq.body.montoDevueltoBs).toBe(650);

      // Turno #2 debe reflejar 0 recibidas en este turno, 650 devueltas en efectivo -> esperado = 1000 - 650 = 350 Bs
      const cierreTurno2 = await request(app.getHttpServer())
        .post('/api/caja/cerrar')
        .set('Authorization', `Bearer ${recepcionToken}`)
        .send({ montoContadoBs: 350 })
        .expect(200);
      expect(cierreTurno2.body.garantiasEfectivoRecibidasBs).toBe(0);
      expect(cierreTurno2.body.devolucionesGarantiaEfectivoBs).toBe(650);
      expect(cierreTurno2.body.totalEfectivoEsperado).toBe(350);
      expect(cierreTurno2.body.diferenciaBs).toBe(0);

      // Y el Turno #1 histórico conserva intacto su arqueo original de 1200 Bs
      const turnosHist = await request(app.getHttpServer())
        .get('/api/caja/turnos')
        .set('Authorization', `Bearer ${recepcionToken}`)
        .expect(200);
      const t1Hist = (turnosHist.body as Array<{ id: number; totalEfectivoEsperado: number }>).find(
        (t) => t.id === turno1.body.id,
      );
      expect(t1Hist?.totalEfectivoEsperado).toBe(1200);
    });
  });

  describe('5. Promociones / Cupones y Penalizaciones / Strikes RN-08 (HU-17)', () => {
    it('aplica descuento de cupón respetando limiteUsos y exige 100 % de adelanto al alcanzar 3 strikes', async () => {
      const patio = await prisma.espacio.findFirstOrThrow({
        where: { nombre: 'Patio Multifuncional' },
      });
      const hoy = descomponerEnLaPaz(new Date()).claveFecha;

      // 1) ADMIN crea cupón de 1 solo uso (10 % descuento)
      const codigoCupon = `CUPON10_${Date.now().toString().slice(-5)}`;
      const promo = await request(app.getHttpServer())
        .post('/api/promociones')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          codigoCupon,
          descripcion: 'Cupón E2E límite 1 uso',
          tipoDescuento: TipoDescuento.PORCENTAJE,
          valor: 10,
          fechaInicio: hoy,
          fechaFin: '2028-12-31',
          limiteUsos: 1,
        })
        .expect(201);
      idsLimpieza.promociones.push(promo.body.id as number);

      // Reserva 1 con cupón: Patio 2h diurno = 140 Bs - 10 % (14 Bs) = 126 Bs
      const rCupon = await request(app.getHttpServer())
        .post('/api/reservas')
        .set('Authorization', `Bearer ${clienteStrikesToken}`)
        .send({
          espacioId: patio.id,
          fechaInicio: '2027-12-14T09:00:00-04:00',
          fechaFin: '2027-12-14T11:00:00-04:00',
          codigoPromocion: codigoCupon,
        })
        .expect(201);
      const rCuponId = rCupon.body.id as number;
      idsLimpieza.reservas.push(rCuponId);
      expect(rCupon.body.descuentoBs).toBe(14);
      expect(rCupon.body.totalBs).toBe(126);

      // Segundo intento con el mismo cupón (limiteUsos=1 agotado) -> 400 Bad Request
      await request(app.getHttpServer())
        .post('/api/reservas')
        .set('Authorization', `Bearer ${clienteStrikesToken}`)
        .send({
          espacioId: patio.id,
          fechaInicio: '2027-12-14T12:00:00-04:00',
          fechaFin: '2027-12-14T14:00:00-04:00',
          codigoPromocion: codigoCupon,
        })
        .expect(400);

      // 2) Acumular 3 strikes sobre clienteStrikes (NO_SHOW + 2 cancelaciones tardías) -> RN-08
      const pen1 = await request(app.getHttpServer())
        .post('/api/penalizaciones')
        .set('Authorization', `Bearer ${recepcionToken}`)
        .send({
          reservaId: rCuponId,
          motivo: MotivoPenalizacion.NO_SHOW,
          puntosStrike: 1,
          multaBs: 50,
        })
        .expect(201);
      idsLimpieza.penalizaciones.push(pen1.body.id as number);

      // Al marcarse NO_SHOW, rCupon quedó liberada en estado NO_SHOW
      const rLiberada = await prisma.reserva.findUniqueOrThrow({
        where: { id: rCuponId },
      });
      expect(rLiberada.estado).toBe(EstadoReserva.NO_SHOW);

      const pen2 = await request(app.getHttpServer())
        .post('/api/penalizaciones')
        .set('Authorization', `Bearer ${recepcionToken}`)
        .send({
          reservaId: rCuponId,
          motivo: MotivoPenalizacion.CANCELACION_TARDIA,
          puntosStrike: 2,
        })
        .expect(201);
      idsLimpieza.penalizaciones.push(pen2.body.id as number);
      expect(pen2.body.strikesAcumuladosUsuario).toBe(3);
      expect(pen2.body.estadoUsuario).toBe(EstadoUsuario.RESTRINGIDO);

      // 3) Con 3 strikes activos, clienteStrikes crea nueva reserva (140 Bs): debe exigir 100 % por adelantado (140 Bs)
      const rRestringida = await request(app.getHttpServer())
        .post('/api/reservas')
        .set('Authorization', `Bearer ${clienteStrikesToken}`)
        .send({
          espacioId: patio.id,
          fechaInicio: '2027-12-15T10:00:00-04:00',
          fechaFin: '2027-12-15T12:00:00-04:00', // 140 Bs
        })
        .expect(201);
      const rRestringidaId = rRestringida.body.id as number;
      idsLimpieza.reservas.push(rRestringidaId);
      expect(rRestringida.body.porcentajeAdelantoRequerido).toBe(100);
      expect(rRestringida.body.adelantoMinimoBs).toBe(140);

      // Pagar solo el 50 % (70 Bs) NO debe confirmar la reserva -> permanece en HOLD
      const pago50 = await request(app.getHttpServer())
        .post('/api/pagos/presencial')
        .set('Authorization', `Bearer ${recepcionToken}`)
        .send({
          reservaId: rRestringidaId,
          metodo: MetodoPago.TRANSFERENCIA,
          montoBs: 70,
        })
        .expect(201);
      expect(pago50.body.reservaConfirmadaAutomaticamente).toBe(false);
      expect(pago50.body.estadoReservaActual).toBe(EstadoReserva.HOLD);

      // Completar el 50 % restante (70 Bs -> 140 Bs = 100 %) -> ahora SÍ transiciona a CONFIRMADA
      const pago100 = await request(app.getHttpServer())
        .post('/api/pagos/presencial')
        .set('Authorization', `Bearer ${recepcionToken}`)
        .send({
          reservaId: rRestringidaId,
          metodo: MetodoPago.TRANSFERENCIA,
          montoBs: 70,
        })
        .expect(201);
      expect(pago100.body.reservaConfirmadaAutomaticamente).toBe(true);
      expect(pago100.body.estadoReservaActual).toBe(EstadoReserva.CONFIRMADA);
    });
  });
});
