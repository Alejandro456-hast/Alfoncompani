import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { EstadoReserva } from '@alfoncompani/shared';
import { configurarAplicacion } from '../src/app.config';
import { AppModule } from '../src/app.module';
import { descomponerEnLaPaz } from '../src/infraestructura/utils/tiempo-lapaz.util';
import { PrismaService } from '../src/prisma/prisma.service';
import { ReservasCronService } from '../src/reservas/reservas-cron.service';

describe('Sprint 3 — Motor de Reservas Concurrentes, >00:30, Cron HOLD y Pase QR (E2E)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let cronService: ReservasCronService;

  let adminToken: string;
  let recepcionToken: string;
  let clienteToken: string;
  let cliente2Token: string;
  let cliente1Id: number;
  let cliente2Id: number;

  const idsLimpieza = {
    reservas: [] as number[],
    bloqueos: [] as number[],
    usuarios: [] as number[],
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configurarAplicacion(app);
    await app.init();

    prisma = app.get(PrismaService);
    cronService = app.get(ReservasCronService);

    const login = async (correo: string, password: string) => {
      const res = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ correo, password })
        .expect(200);
      return res.body as { accessToken: string; usuario: { id: number } };
    };

    adminToken = (await login('admin@alfoncompani.bo', 'Admin2026!'))
      .accessToken;
    recepcionToken = (
      await login('recepcion@alfoncompani.bo', 'Recepcion2026!')
    ).accessToken;

    const sesionCliente1 = await login(
      'cliente@alfoncompani.bo',
      'Cliente2026!',
    );
    clienteToken = sesionCliente1.accessToken;
    cliente1Id = sesionCliente1.usuario.id;

    // Garantizar que los 8 espacios base del complejo estén DISPONIBLE para las pruebas E2E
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

    // Registrar un segundo cliente para validar aislamiento OWASP A01:2025
    const correoCliente2 = `cliente2.s3.${Date.now()}@alfoncompani.bo`;
    const reg2 = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        ciNit: '7744112 LP',
        nombreCompleto: 'Roberto Carlos Mamani',
        correo: correoCliente2,
        telefono: '78889900',
        password: 'ClaveSegura2026',
      })
      .expect(201);
    cliente2Token = reg2.body.accessToken as string;
    cliente2Id = reg2.body.usuario.id as number;
    idsLimpieza.usuarios.push(cliente2Id);
  });

  afterAll(async () => {
    if (idsLimpieza.reservas.length > 0) {
      const pagosAsociados = await prisma.pago.findMany({
        where: { reservaId: { in: idsLimpieza.reservas } },
        select: { id: true },
      });
      if (pagosAsociados.length > 0) {
        await prisma.bitacoraAuditoria.deleteMany({
          where: {
            entidad: 'pagos',
            registroId: { in: pagosAsociados.map((p) => String(p.id)) },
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
    if (idsLimpieza.bloqueos.length > 0) {
      await prisma.bloqueoMantenimiento.deleteMany({
        where: { id: { in: idsLimpieza.bloqueos } },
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

  describe('1. Concurrencia real (Promise.all) y restricción btree_gist (23P01 -> HTTP 409)', () => {
    it('debe permitir exactamente 1 reserva (201) y rechazar colisiones simultáneas e invasión de buffer con 409', async () => {
      const canchaFutbol = await prisma.espacio.findFirstOrThrow({
        where: { nombre: 'Cancha de Fútbol' },
      });

      // Cancha de Fútbol tiene tiempoBufferMin = 10 min -> rango_efectivo [10:00, 12:10).
      // 1) Ráfaga concurrente real (Promise.all) con 4 solicitudes simultáneas sobre la misma franja
      const payloadsSimultaneos = Array.from({ length: 4 }, () => ({
        espacioId: canchaFutbol.id,
        fechaInicio: '2027-10-18T10:00:00-04:00',
        fechaFin: '2027-10-18T12:00:00-04:00',
      }));

      const respuestas = await Promise.all(
        payloadsSimultaneos.map((body) =>
          request(app.getHttpServer())
            .post('/api/reservas')
            .set('Authorization', `Bearer ${clienteToken}`)
            .send(body),
        ),
      );

      const creadas = respuestas.filter((r) => r.status === 201);
      const conflictos = respuestas.filter((r) => r.status === 409);

      for (const c of creadas) {
        idsLimpieza.reservas.push(c.body.id as number);
      }

      expect(creadas).toHaveLength(1);
      expect(conflictos).toHaveLength(3);
      expect(creadas[0].body.estado).toBe(EstadoReserva.HOLD);
      expect(creadas[0].body.expiraHoldEn).not.toBeNull();
      expect(conflictos[0].body.codigoPg).toBe('23P01');

      // 2) Petición que invade únicamente los últimos 5 min del margen buffer (12:05 < 12:10) -> 409 Conflict (23P01)
      const invasionBuffer = await request(app.getHttpServer())
        .post('/api/reservas')
        .set('Authorization', `Bearer ${clienteToken}`)
        .send({
          espacioId: canchaFutbol.id,
          fechaInicio: '2027-10-18T12:05:00-04:00',
          fechaFin: '2027-10-18T14:05:00-04:00',
        })
        .expect(409);
      expect(invasionBuffer.body.codigoPg).toBe('23P01');

      // 3) Verificar que una franja contigua exacta al fin del buffer (12:10 a 14:10) SÍ se permite (rango '[)')
      const contigua = await request(app.getHttpServer())
        .post('/api/reservas')
        .set('Authorization', `Bearer ${clienteToken}`)
        .send({
          espacioId: canchaFutbol.id,
          fechaInicio: '2027-10-18T12:10:00-04:00',
          fechaFin: '2027-10-18T14:10:00-04:00',
        })
        .expect(201);
      idsLimpieza.reservas.push(contigua.body.id as number);

      // HU-09: Consultar disponibilidad pública de esa fecha y verificar los 2 bloques con su fechaFinConBuffer
      const disp = await request(app.getHttpServer())
        .get(
          `/api/reservas/disponibilidad?fecha=2027-10-18&espacioId=${canchaFutbol.id}`,
        )
        .expect(200);
      expect(disp.body).toHaveLength(1);
      expect(disp.body[0].bloquesOcupados).toHaveLength(2);
    });
  });

  describe('2. Rechazo por bloqueos_mantenimiento y por stock insuficiente en servicios_adicionales', () => {
    it('debe rechazar reservas que choquen con bloqueos activos (incluso en buffer) o superen el stock disponible', async () => {
      const canchaBasquet = await prisma.espacio.findFirstOrThrow({
        where: { nombre: 'Cancha de Básquetbol' },
      });
      const canchaVoley = await prisma.espacio.findFirstOrThrow({
        where: { nombre: 'Cancha de Voleibol' },
      });
      const patio = await prisma.espacio.findFirstOrThrow({
        where: { nombre: 'Patio Multifuncional' },
      });
      const sonido = await prisma.servicioAdicional.findFirstOrThrow({
        where: { nombre: 'Equipo de Sonido' }, // stockTotal = 3
      });

      // Bloqueo de mantenimiento en Cancha de Básquetbol de 11:05 a 13:00
      const resBloq = await request(app.getHttpServer())
        .post('/api/bloqueos')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          espacioId: canchaBasquet.id,
          motivo: 'Pintura de líneas E2E Sprint 3',
          fechaInicio: '2027-10-19T11:05:00-04:00',
          fechaFin: '2027-10-19T13:00:00-04:00',
        })
        .expect(201);
      idsLimpieza.bloqueos.push(resBloq.body.bloqueo.id as number);

      // Reserva 09:00 a 11:00 -> fechaFinConBuffer = 11:10 -> choca con bloqueo 11:05 -> Rechazada (409)
      await request(app.getHttpServer())
        .post('/api/reservas')
        .set('Authorization', `Bearer ${clienteToken}`)
        .send({
          espacioId: canchaBasquet.id,
          fechaInicio: '2027-10-19T09:00:00-04:00',
          fechaFin: '2027-10-19T11:00:00-04:00',
        })
        .expect(409);

      // Reserva 1 ocupa 2 de los 3 Equipos de Sonido en 2027-10-20 10:00-12:00
      const resConSonido = await request(app.getHttpServer())
        .post('/api/reservas')
        .set('Authorization', `Bearer ${clienteToken}`)
        .send({
          espacioId: canchaVoley.id,
          fechaInicio: '2027-10-20T10:00:00-04:00',
          fechaFin: '2027-10-20T12:00:00-04:00',
          servicios: [{ servicioId: sonido.id, cantidad: 2 }],
        })
        .expect(201);
      idsLimpieza.reservas.push(resConSonido.body.id as number);

      // Otra reserva en otro espacio pero MISMA franja pide 2 Equipos de Sonido (disponible=1) -> 409 Conflict
      await request(app.getHttpServer())
        .post('/api/reservas')
        .set('Authorization', `Bearer ${clienteToken}`)
        .send({
          espacioId: patio.id,
          fechaInicio: '2027-10-20T10:00:00-04:00',
          fechaFin: '2027-10-20T12:00:00-04:00',
          servicios: [{ servicioId: sonido.id, cantidad: 2 }],
        })
        .expect(409);
    });
  });

  describe('3. Reserva Múltiple, Recurrente, Paquete Combo y Reserva Presencial con búsqueda segura', () => {
    it('debe crear reservas múltiple, recurrente (3 semanas), combo y presencial por Recepción', async () => {
      const canchaBasquet = await prisma.espacio.findFirstOrThrow({
        where: { nombre: 'Cancha de Básquetbol' },
      });
      const patio = await prisma.espacio.findFirstOrThrow({
        where: { nombre: 'Patio Multifuncional' },
      });
      const canchaVoley = await prisma.espacio.findFirstOrThrow({
        where: { nombre: 'Cancha de Voleibol' },
      });
      const combo = await prisma.paqueteCombo.findFirstOrThrow({
        where: { nombre: 'Salón 1 + Cocina Principal + 2h Cancha de Fútbol' },
      });

      // Búsqueda de clientes en Recepción sin exponer datos sensibles
      const busq = await request(app.getHttpServer())
        .get('/api/reservas/clientes-busqueda?q=María')
        .set('Authorization', `Bearer ${recepcionToken}`)
        .expect(200);
      expect(busq.body.length).toBeGreaterThanOrEqual(1);
      expect(busq.body[0]).not.toHaveProperty('passwordHash');
      expect(busq.body[0]).not.toHaveProperty('strikesAcumulados');

      // Reserva Múltiple Presencial (Recepción reserva para cliente1Id)
      const resMultiple = await request(app.getHttpServer())
        .post('/api/reservas')
        .set('Authorization', `Bearer ${recepcionToken}`)
        .send({
          clienteId: cliente1Id,
          bloques: [
            {
              espacioId: canchaBasquet.id,
              fechaInicio: '2027-10-22T09:00:00-04:00',
              fechaFin: '2027-10-22T11:00:00-04:00',
            },
            {
              espacioId: patio.id,
              fechaInicio: '2027-10-22T11:00:00-04:00',
              fechaFin: '2027-10-22T13:00:00-04:00',
            },
          ],
        })
        .expect(201);
      idsLimpieza.reservas.push(resMultiple.body.id as number);
      expect(resMultiple.body.clienteId).toBe(cliente1Id);
      expect(resMultiple.body.detalles).toHaveLength(2);

      // Reserva Recurrente (3 semanas consecutivas)
      const resRecurrente = await request(app.getHttpServer())
        .post('/api/reservas')
        .set('Authorization', `Bearer ${clienteToken}`)
        .send({
          espacioId: canchaVoley.id,
          fechaInicio: '2027-11-01T15:00:00-04:00',
          fechaFin: '2027-11-01T17:00:00-04:00',
          semanas: 3,
        })
        .expect(201);
      idsLimpieza.reservas.push(resRecurrente.body.id as number);
      expect(resRecurrente.body.detalles).toHaveLength(3);

      // Reserva por Paquete Combo (10 % de descuento -> 3015 Bs)
      const resCombo = await request(app.getHttpServer())
        .post('/api/reservas')
        .set('Authorization', `Bearer ${clienteToken}`)
        .send({
          comboId: combo.id,
          fechaInicio: '2027-11-13T10:00:00-04:00',
          fechaFin: '2027-11-13T16:00:00-04:00',
        })
        .expect(201);
      idsLimpieza.reservas.push(resCombo.body.id as number);
      expect(resCombo.body.detalles).toHaveLength(3);
      expect(resCombo.body.totalBs).toBe(3015);
      expect(resCombo.body.montoGarantiaBs).toBe(1000);

      // Rechazo obligatorio de reservas en el pasado en America/La_Paz (HTTP 400)
      const resPasado = await request(app.getHttpServer())
        .post('/api/reservas')
        .set('Authorization', `Bearer ${clienteToken}`)
        .send({
          espacioId: canchaVoley.id,
          fechaInicio: '2025-05-10T10:00:00-04:00',
          fechaFin: '2025-05-10T12:00:00-04:00',
        })
        .expect(400);
      expect(String(resPasado.body.message)).toMatch(/pasado|anterior/i);
    });
  });

  describe('4. Expiración automática de HOLD vencido (Cron RN-04) y liberación inmediata', () => {
    it('debe cambiar HOLD vencido a EXPIRADA y permitir reservar inmediatamente la misma franja', async () => {
      const patio = await prisma.espacio.findFirstOrThrow({
        where: { nombre: 'Patio Multifuncional' },
      });

      const r1 = await request(app.getHttpServer())
        .post('/api/reservas')
        .set('Authorization', `Bearer ${clienteToken}`)
        .send({
          espacioId: patio.id,
          fechaInicio: '2027-11-15T09:00:00-04:00',
          fechaFin: '2027-11-15T11:00:00-04:00',
        })
        .expect(201);
      const r1Id = r1.body.id as number;
      idsLimpieza.reservas.push(r1Id);

      // Simular vencimiento de los 15 minutos en BD
      await prisma.reserva.update({
        where: { id: r1Id },
        data: { expiraHoldEn: new Date(Date.now() - 60_000) },
      });

      const ejecucionCron = await cronService.expirarReservasHoldVencidas();
      expect(ejecucionCron.expiradas).toBeGreaterThanOrEqual(1);

      const r1Expirada = await prisma.reserva.findUniqueOrThrow({
        where: { id: r1Id },
        include: { detalles: true },
      });
      expect(r1Expirada.estado).toBe(EstadoReserva.EXPIRADA);
      expect(r1Expirada.detalles[0].estadoBloque).toBe(EstadoReserva.EXPIRADA);

      // Ahora la misma franja exacta debe poder reservarse nuevamente con 201 Created
      const r2 = await request(app.getHttpServer())
        .post('/api/reservas')
        .set('Authorization', `Bearer ${cliente2Token}`)
        .send({
          espacioId: patio.id,
          fechaInicio: '2027-11-15T09:00:00-04:00',
          fechaFin: '2027-11-15T11:00:00-04:00',
        })
        .expect(201);
      idsLimpieza.reservas.push(r2.body.id as number);
    });
  });

  describe('5. Flujo completo de excepción horaria >00:30 (HU-11 — RN-02)', () => {
    it('no bloquea btree_gist en PEND_APROB_ADMIN, exige rol ADMIN, pasa a HOLD al aprobar y detecta colisión 409', async () => {
      const salon2 = await prisma.espacio.findFirstOrThrow({
        where: { nombre: 'Salón 2' },
      });

      // Dos solicitudes >00:30 para el MISMO salón y horario: ambas entran en PEND_APROB_ADMIN sin bloquearse entre sí
      const sol1 = await request(app.getHttpServer())
        .post('/api/reservas')
        .set('Authorization', `Bearer ${clienteToken}`)
        .send({
          espacioId: salon2.id,
          fechaInicio: '2027-11-20T18:30:00-04:00',
          fechaFin: '2027-11-21T02:30:00-04:00',
        })
        .expect(201);
      const sol1Id = sol1.body.id as number;
      idsLimpieza.reservas.push(sol1Id);
      expect(sol1.body.estado).toBe(EstadoReserva.PEND_APROB_ADMIN);
      expect(sol1.body.esExtensionEspecial).toBe(true);
      expect(sol1.body.expiraHoldEn).toBeNull();

      // Segunda solicitud >00:30 iniciando a las 19:00 (07:00 PM) hasta 02:00 AM en fin de semana (3200 + 900 = 4100 Bs)
      const sol2 = await request(app.getHttpServer())
        .post('/api/reservas')
        .set('Authorization', `Bearer ${cliente2Token}`)
        .send({
          espacioId: salon2.id,
          fechaInicio: '2027-11-20T19:00:00-04:00',
          fechaFin: '2027-11-21T02:00:00-04:00',
        })
        .expect(201);
      const sol2Id = sol2.body.id as number;
      idsLimpieza.reservas.push(sol2Id);
      expect(sol2.body.estado).toBe(EstadoReserva.PEND_APROB_ADMIN);
      expect(sol2.body.totalBs).toBe(4100);

      // CLIENTE y RECEPCION reciben 403 al intentar aprobar
      await request(app.getHttpServer())
        .patch(`/api/reservas/${sol1Id}/aprobar-extension`)
        .set('Authorization', `Bearer ${clienteToken}`)
        .send({})
        .expect(403);

      await request(app.getHttpServer())
        .patch(`/api/reservas/${sol1Id}/aprobar-extension`)
        .set('Authorization', `Bearer ${recepcionToken}`)
        .send({})
        .expect(403);

      // ADMIN consulta bandeja y aprueba sol1 con recargo adicional pactado de +200 Bs -> pasa a HOLD
      const bandeja = await request(app.getHttpServer())
        .get('/api/reservas/extensiones-pendientes')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(
        (bandeja.body as Array<{ id: number }>).some((x) => x.id === sol1Id),
      ).toBe(true);

      const aprobada = await request(app.getHttpServer())
        .patch(`/api/reservas/${sol1Id}/aprobar-extension`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          recargoExtraBs: 200,
          notaAcuerdo: 'Autorizado hasta las 02:30 con seguridad extra',
        })
        .expect(200);
      expect(aprobada.body.estado).toBe(EstadoReserva.HOLD);
      expect(aprobada.body.expiraHoldEn).not.toBeNull();
      expect(aprobada.body.totalBs).toBe(4600); // 4400 cotizado + 200 recargo extra

      // Ahora ADMIN intenta aprobar sol2 (mismo horario ya en HOLD por sol1) -> btree_gist dispara 409 Conflict
      await request(app.getHttpServer())
        .patch(`/api/reservas/${sol2Id}/aprobar-extension`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({})
        .expect(409);

      // ADMIN rechaza sol2 con motivo -> pasa a CANCELADA y registra RECHAZAR_EXTENSION_0030 en auditoría
      const rechazada = await request(app.getHttpServer())
        .patch(`/api/reservas/${sol2Id}/rechazar-extension`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ motivo: 'Horario ya adjudicado a otro evento aprobado' })
        .expect(200);
      expect(rechazada.body.estado).toBe(EstadoReserva.CANCELADA);

      const aud = await request(app.getHttpServer())
        .get('/api/auditoria?accion=RECHAZAR_EXTENSION_0030&limite=5')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(aud.body.total).toBeGreaterThanOrEqual(1);
    });
  });

  describe('6 y 7. Pase Digital QR, Ventana de Check-in en Recepción (HU-12) y Aislamiento OWASP A01:2025', () => {
    it('debe proteger reservas entre clientes (403), bloquear check-in fuera de ventana [-2h, fin] (400) y completar HOLD -> CONFIRMADA -> Pase QR -> Check-in EN_CURSO', async () => {
      const canchaFutbol = await prisma.espacio.findFirstOrThrow({
        where: { nombre: 'Cancha de Fútbol' },
      });
      const patio = await prisma.espacio.findFirstOrThrow({
        where: { nombre: 'Patio Multifuncional' },
      });

      // A) Reserva en día futuro lejano (2027-11-25) para probar aislamiento 403 y rechazo de check-in fuera de ventana
      const resFutura = await request(app.getHttpServer())
        .post('/api/reservas')
        .set('Authorization', `Bearer ${clienteToken}`)
        .send({
          espacioId: canchaFutbol.id,
          fechaInicio: '2027-11-25T16:00:00-04:00',
          fechaFin: '2027-11-25T18:00:00-04:00',
        })
        .expect(201);
      const reservaFuturaId = resFutura.body.id as number;
      idsLimpieza.reservas.push(reservaFuturaId);

      // 7. Aislamiento OWASP A01:2025: cliente2 NO puede ver ni cancelar la reserva de cliente1
      await request(app.getHttpServer())
        .get(`/api/reservas/${reservaFuturaId}`)
        .set('Authorization', `Bearer ${cliente2Token}`)
        .expect(403);

      await request(app.getHttpServer())
        .patch(`/api/reservas/${reservaFuturaId}/cancelar`)
        .set('Authorization', `Bearer ${cliente2Token}`)
        .send({ motivo: 'Intento malicioso' })
        .expect(403);

      // 6.1 En estado HOLD, el Pase QR aún no está disponible -> 400
      await request(app.getHttpServer())
        .get(`/api/reservas/${reservaFuturaId}/pase-qr`)
        .set('Authorization', `Bearer ${clienteToken}`)
        .expect(400);

      // Confirmar reserva futura sin pago debe rechazarse con 400 (cierre puente RN-05), y al registrar pago 50 % pasa a CONFIRMADA
      await request(app.getHttpServer())
        .patch(`/api/reservas/${reservaFuturaId}/confirmar`)
        .set('Authorization', `Bearer ${recepcionToken}`)
        .expect(400);

      await request(app.getHttpServer())
        .post('/api/pagos/presencial')
        .set('Authorization', `Bearer ${recepcionToken}`)
        .send({
          reservaId: reservaFuturaId,
          metodo: 'TRANSFERENCIA',
          montoBs: resFutura.body.adelantoMinimoBs,
        })
        .expect(201);

      const paseFuturo = await request(app.getHttpServer())
        .get(`/api/reservas/${reservaFuturaId}/pase-qr`)
        .set('Authorization', `Bearer ${clienteToken}`)
        .expect(200);
      expect(paseFuturo.body.qrDataUrl).toMatch(/^data:image\/png;base64,/);
      const tokenQrFuturo = paseFuturo.body.tokenQr as string;

      const validacionFutura = await request(app.getHttpServer())
        .get(`/api/reservas/qr/${tokenQrFuturo}`)
        .set('Authorization', `Bearer ${recepcionToken}`)
        .expect(200);
      expect(validacionFutura.body.puedeHacerCheckin).toBe(false);

      await request(app.getHttpServer())
        .post(`/api/reservas/qr/${tokenQrFuturo}/checkin`)
        .set('Authorization', `Bearer ${recepcionToken}`)
        .expect(400);

      // Simular que esa reserva ya finalizó hace 1 hora -> Check-in también DEBE rechazarse con 400
      const hace3h = new Date(Date.now() - 3 * 60 * 60_000);
      const hace1h = new Date(Date.now() - 1 * 60 * 60_000);
      await prisma.detalleReserva.updateMany({
        where: { reservaId: reservaFuturaId },
        data: {
          fechaInicio: hace3h,
          fechaFin: hace1h,
          fechaFinConBuffer: new Date(hace1h.getTime() + 10 * 60_000),
        },
      });
      await request(app.getHttpServer())
        .post(`/api/reservas/qr/${tokenQrFuturo}/checkin`)
        .set('Authorization', `Bearer ${recepcionToken}`)
        .expect(400);

      // B) Reserva dentro de la ventana válida de check-in [primerInicio - 2h, ultimoFin]
      const ahora = new Date();
      const infoAhora = descomponerEnLaPaz(ahora);
      const pad2 = (n: number) => String(n).padStart(2, '0');
      const minCandidato = infoAhora.minutosDelDia + 5; // 5 min en el futuro

      let inicioIsoCheckin: string;
      let finIsoCheckin: string;
      let requiereAjusteVentanaNocturna = false;

      if (minCandidato >= 6 * 60 + 10 && minCandidato <= 21 * 60 + 25) {
        // Horario diurno/vespertino: podemos reservar directamente vía POST dentro de las próximas 2 horas (<= 22:30)
        const startMin = Math.max(8 * 60, minCandidato);
        const endMin = startMin + 60; // Patio Multifuncional: duracionMinimaMin = 60 min
        const hIni = Math.floor(startMin / 60);
        const mIni = startMin % 60;
        const hFin = Math.floor(endMin / 60);
        const mFin = endMin % 60;
        inicioIsoCheckin = `${infoAhora.claveFecha}T${pad2(hIni)}:${pad2(mIni)}:00-04:00`;
        finIsoCheckin = `${infoAhora.claveFecha}T${pad2(hFin)}:${pad2(mFin)}:00-04:00`;
      } else {
        // Si la suite E2E se ejecuta fuera de horario exterior (21:26 a 06:09), creamos mañana 10:00-11:00 vía POST
        // y ajustamos el bloque en BD a [ahora + 15m, ahora + 75m] para probar la ventana real de check-in 24/7
        const manana = descomponerEnLaPaz(
          new Date(ahora.getTime() + 24 * 60 * 60_000),
        );
        inicioIsoCheckin = `${manana.claveFecha}T10:00:00-04:00`;
        finIsoCheckin = `${manana.claveFecha}T11:00:00-04:00`;
        requiereAjusteVentanaNocturna = true;
      }

      const resEnVentana = await request(app.getHttpServer())
        .post('/api/reservas')
        .set('Authorization', `Bearer ${clienteToken}`)
        .send({
          espacioId: patio.id,
          fechaInicio: inicioIsoCheckin,
          fechaFin: finIsoCheckin,
        })
        .expect(201);
      const reservaId = resEnVentana.body.id as number;
      idsLimpieza.reservas.push(reservaId);

      if (requiereAjusteVentanaNocturna) {
        const baseMinMs = Math.ceil(ahora.getTime() / 60_000) * 60_000;
        const nuevoIni = new Date(baseMinMs + 15 * 60_000);
        const nuevoFin = new Date(baseMinMs + 75 * 60_000);
        const nuevoFinBuffer = new Date(
          nuevoFin.getTime() + patio.tiempoBufferMin * 60_000,
        );
        await prisma.detalleReserva.updateMany({
          where: { reservaId },
          data: {
            fechaInicio: nuevoIni,
            fechaFin: nuevoFin,
            fechaFinConBuffer: nuevoFinBuffer,
          },
        });
      }

      // Recepción registra cobro del adelanto mínimo del 50 % -> confirma automáticamente la reserva (RN-05)
      const cobro = await request(app.getHttpServer())
        .post('/api/pagos/presencial')
        .set('Authorization', `Bearer ${recepcionToken}`)
        .send({
          reservaId,
          metodo: 'TRANSFERENCIA',
          montoBs: resEnVentana.body.adelantoMinimoBs,
        })
        .expect(201);
      expect(cobro.body.estadoReservaActual).toBe(EstadoReserva.CONFIRMADA);

      // Cliente obtiene su Pase Digital QR con imagen Base64 válida
      const pase = await request(app.getHttpServer())
        .get(`/api/reservas/${reservaId}/pase-qr`)
        .set('Authorization', `Bearer ${clienteToken}`)
        .expect(200);
      expect(pase.body.qrDataUrl).toMatch(/^data:image\/png;base64,/);
      const tokenQr = pase.body.tokenQr as string;

      // Recepción escanea / valida el tokenQr dentro de la ventana [-2h, fin]
      const validacion = await request(app.getHttpServer())
        .get(`/api/reservas/qr/${tokenQr}`)
        .set('Authorization', `Bearer ${recepcionToken}`)
        .expect(200);
      expect(validacion.body.puedeHacerCheckin).toBe(true);

      // Recepción ejecuta Check-in -> pasa a EN_CURSO
      const checkin = await request(app.getHttpServer())
        .post(`/api/reservas/qr/${tokenQr}/checkin`)
        .set('Authorization', `Bearer ${recepcionToken}`)
        .expect(200);
      expect(checkin.body.estado).toBe(EstadoReserva.EN_CURSO);
      expect(checkin.body.checkinEn).not.toBeNull();

      // Intento de doble check-in -> rechazado con 409 Conflict
      await request(app.getHttpServer())
        .post(`/api/reservas/qr/${tokenQr}/checkin`)
        .set('Authorization', `Bearer ${recepcionToken}`)
        .expect(409);
    });
  });
});
