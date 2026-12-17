import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import {
  EstadoEspacio,
  ModalidadTarifa,
  UbicacionEspacio,
} from '@alfoncompani/shared';
import { configurarAplicacion } from '../src/app.config';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Sprint 2 — Infraestructura, Tarifas, Cotizador, Servicios, Combos y Bloqueos (E2E)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  let adminToken: string;
  let recepcionToken: string;
  let mantenimientoToken: string;
  let clienteToken: string;

  const idsLimpieza = {
    bloqueos: [] as number[],
    combos: [] as number[],
    servicios: [] as number[],
    tarifas: [] as number[],
    espacios: [] as number[],
    tiposEspacio: [] as number[],
    reservas: [] as number[],
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configurarAplicacion(app);
    await app.init();

    prisma = app.get(PrismaService);

    const login = async (correo: string, password: string): Promise<string> => {
      const res = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ correo, password })
        .expect(200);
      return res.body.accessToken as string;
    };

    adminToken = await login('admin@alfoncompani.bo', 'Admin2026!');
    recepcionToken = await login('recepcion@alfoncompani.bo', 'Recepcion2026!');
    mantenimientoToken = await login(
      'mantenimiento@alfoncompani.bo',
      'Mant2026!',
    );
    clienteToken = await login('cliente@alfoncompani.bo', 'Cliente2026!');
  });

  afterAll(async () => {
    if (idsLimpieza.bloqueos.length > 0) {
      await prisma.bloqueoMantenimiento.deleteMany({
        where: { id: { in: idsLimpieza.bloqueos } },
      });
    }
    if (idsLimpieza.reservas.length > 0) {
      await prisma.reserva.deleteMany({
        where: { id: { in: idsLimpieza.reservas } },
      });
    }
    if (idsLimpieza.combos.length > 0) {
      await prisma.paqueteCombo.deleteMany({
        where: { id: { in: idsLimpieza.combos } },
      });
    }
    if (idsLimpieza.servicios.length > 0) {
      await prisma.servicioAdicional.deleteMany({
        where: { id: { in: idsLimpieza.servicios } },
      });
    }
    if (idsLimpieza.tarifas.length > 0) {
      await prisma.tarifa.deleteMany({
        where: { id: { in: idsLimpieza.tarifas } },
      });
    }
    if (idsLimpieza.espacios.length > 0) {
      await prisma.espacio.deleteMany({
        where: { id: { in: idsLimpieza.espacios } },
      });
    }
    if (idsLimpieza.tiposEspacio.length > 0) {
      await prisma.tipoEspacio.deleteMany({
        where: { id: { in: idsLimpieza.tiposEspacio } },
      });
    }

    await app.close();
  });

  describe('HU-05: Tipos de Espacio y Espacios (lectura pública y gestión protegida)', () => {
    it('debe exponer públicamente los 4 tipos de espacio y los 8 espacios con tarifas vigentes', async () => {
      const resTipos = await request(app.getHttpServer())
        .get('/api/tipos-espacio')
        .expect(200);
      expect(resTipos.body.length).toBeGreaterThanOrEqual(4);

      const resEspacios = await request(app.getHttpServer())
        .get('/api/espacios')
        .expect(200);
      expect(resEspacios.body.length).toBeGreaterThanOrEqual(8);

      const salon1 = (
        resEspacios.body as Array<{
          id: number;
          nombre: string;
          cantidadBalcones: number;
          tieneCocinaAuxiliar: boolean;
          tiempoBufferMin: number;
          montoGarantia: number;
          tarifas: unknown[];
        }>
      ).find((e) => e.nombre === 'Salón 1');
      expect(salon1).toBeDefined();
      expect(salon1!.cantidadBalcones).toBe(4);
      expect(salon1!.tieneCocinaAuxiliar).toBe(true);
      expect(salon1!.tiempoBufferMin).toBe(60);
      expect(salon1!.montoGarantia).toBe(800);
      expect(salon1!.tarifas.length).toBeGreaterThan(0);

      const resDetalle = await request(app.getHttpServer())
        .get(`/api/espacios/${salon1!.id}`)
        .expect(200);
      expect(resDetalle.body.nombre).toBe('Salón 1');

      // Verificar Cancha de Voleibol diurna (08:00–18:00 = 80 Bs/h vigente) y Salón 2 Martes (diaSemana = 2)
      const canchaVoley = (
        resEspacios.body as Array<{
          nombre: string;
          tarifas: Array<{
            modalidad: string;
            horaInicio: string;
            horaFin: string;
            precioBs: number;
            vigente: boolean;
          }>;
        }>
      ).find((e) => e.nombre === 'Cancha de Voleibol');
      expect(canchaVoley).toBeDefined();
      const tarifaVoleyDiurna = canchaVoley!.tarifas.find(
        (t) =>
          t.modalidad === ModalidadTarifa.POR_HORA &&
          t.horaInicio === '08:00' &&
          t.horaFin === '18:00',
      );
      expect(tarifaVoleyDiurna).toBeDefined();
      expect(tarifaVoleyDiurna!.precioBs).toBe(80);
      expect(tarifaVoleyDiurna!.vigente).toBe(true);

      const salon2 = (
        resEspacios.body as Array<{
          nombre: string;
          tarifas: Array<{
            modalidad: string;
            diaSemana: number | null;
            horaInicio: string;
            horaFin: string;
            precioBs: number;
          }>;
        }>
      ).find((e) => e.nombre === 'Salón 2');
      expect(salon2).toBeDefined();
      const diasPorHoraSalon2 = salon2!.tarifas
        .filter(
          (t) =>
            t.modalidad === ModalidadTarifa.POR_HORA &&
            t.horaInicio === '08:00' &&
            t.horaFin === '22:30',
        )
        .map((t) => t.diaSemana)
        .sort();
      expect(diasPorHoraSalon2).toEqual([1, 2, 3, 4]);
    });

    it('debe rechazar con 403 a CLIENTE y MANTENIMIENTO al crear espacio, y permitir CRUD a ADMIN', async () => {
      await request(app.getHttpServer())
        .post('/api/espacios')
        .set('Authorization', `Bearer ${clienteToken}`)
        .send({
          tipoEspacioId: 1,
          nombre: 'Intento No Autorizado',
          ubicacion: UbicacionEspacio.EXTERIOR,
          capacidad: 20,
        })
        .expect(403);

      await request(app.getHttpServer())
        .post('/api/espacios')
        .set('Authorization', `Bearer ${mantenimientoToken}`)
        .send({
          tipoEspacioId: 1,
          nombre: 'Intento Mantenimiento',
          ubicacion: UbicacionEspacio.EXTERIOR,
          capacidad: 20,
        })
        .expect(403);

      const resTipo = await request(app.getHttpServer())
        .post('/api/tipos-espacio')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          nombre: `Tipo Temporal E2E ${Date.now()}`,
          horaCierreDefecto: '22:30',
          permiteExtension0030: false,
          bufferDefectoMin: 15,
          requiereContrato: false,
        })
        .expect(201);
      idsLimpieza.tiposEspacio.push(resTipo.body.id as number);

      const resEspacio = await request(app.getHttpServer())
        .post('/api/espacios')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          tipoEspacioId: resTipo.body.id,
          nombre: 'Cancha Auxiliar E2E',
          ubicacion: UbicacionEspacio.EXTERIOR,
          capacidad: 16,
          duracionMinimaMin: 60,
        })
        .expect(201);
      const espacioCreadoId = resEspacio.body.id as number;
      idsLimpieza.espacios.push(espacioCreadoId);
      expect(resEspacio.body.tiempoBufferMin).toBe(15);

      const resPatch = await request(app.getHttpServer())
        .patch(`/api/espacios/${espacioCreadoId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ capacidad: 20 })
        .expect(200);
      expect(resPatch.body.capacidad).toBe(20);

      const resEstado = await request(app.getHttpServer())
        .patch(`/api/espacios/${espacioCreadoId}/estado`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ estado: EstadoEspacio.MANTENIMIENTO })
        .expect(200);
      expect(resEstado.body.estado).toBe(EstadoEspacio.MANTENIMIENTO);
    });
  });

  describe('HU-06: Tarifas Dinámicas y Endpoint POST /api/tarifas/cotizar', () => {
    it('debe rechazar con 403 a MANTENIMIENTO al editar tarifas y permitir CRUD a ADMIN (con cruce de medianoche)', async () => {
      const tarifasRes = await request(app.getHttpServer())
        .get('/api/tarifas')
        .expect(200);
      expect(tarifasRes.body.length).toBeGreaterThanOrEqual(33);
      const primeraTarifa = tarifasRes.body[0] as { id: number };

      await request(app.getHttpServer())
        .patch(`/api/tarifas/${primeraTarifa.id}`)
        .set('Authorization', `Bearer ${mantenimientoToken}`)
        .send({ precioBs: 999 })
        .expect(403);

      const espacioIdPrueba = idsLimpieza.espacios[0];

      // Rechazar horaInicio === horaFin
      await request(app.getHttpServer())
        .post('/api/tarifas')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          espacioId: espacioIdPrueba,
          modalidad: ModalidadTarifa.POR_HORA,
          horaInicio: '10:00',
          horaFin: '10:00',
          precioBs: 100,
        })
        .expect(400);

      // Crear tarifa válida con cruce de medianoche y diaSemana=2 (Martes)
      const creada = await request(app.getHttpServer())
        .post('/api/tarifas')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          espacioId: espacioIdPrueba,
          modalidad: ModalidadTarifa.POR_HORA,
          diaSemana: 2,
          horaInicio: '17:00',
          horaFin: '00:30',
          precioBs: 1800,
        })
        .expect(201);
      idsLimpieza.tarifas.push(creada.body.id as number);
      expect(creada.body.diaSemana).toBe(2);

      // PATCH parcial (solo precioBs y vigente) NO debe sobrescribir diaSemana=2 a null
      const editada = await request(app.getHttpServer())
        .patch(`/api/tarifas/${creada.body.id as number}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ precioBs: 1950, vigente: false })
        .expect(200);
      expect(editada.body.precioBs).toBe(1950);
      expect(editada.body.vigente).toBe(false);
      expect(editada.body.diaSemana).toBe(2);
    });

    it('debe cotizar correctamente vía HTTP espacios individuales, >00:30 y paquetes combo', async () => {
      const cancha = await prisma.espacio.findFirstOrThrow({
        where: { nombre: 'Cancha de Fútbol' },
      });
      const salon1 = await prisma.espacio.findFirstOrThrow({
        where: { nombre: 'Salón 1' },
      });
      const estadoOriginalSalon1 = salon1.estado;
      if (estadoOriginalSalon1 !== EstadoEspacio.DISPONIBLE) {
        await prisma.espacio.update({
          where: { id: salon1.id },
          data: { estado: EstadoEspacio.DISPONIBLE },
        });
      }
      const balon = await prisma.servicioAdicional.findFirstOrThrow({
        where: { nombre: 'Balón de Fútbol' },
      });
      const combo = await prisma.paqueteCombo.findFirstOrThrow({
        where: { activo: true },
      });

      try {
        // Validación XOR espacioId vs comboId -> 400
        await request(app.getHttpServer())
          .post('/api/tarifas/cotizar')
          .send({
            espacioId: cancha.id,
            comboId: combo.id,
            fechaInicio: '2026-12-21T10:00:00-04:00',
            fechaFin: '2026-12-21T12:00:00-04:00',
          })
          .expect(400);

        // Cancha diurna 2h (300 Bs) + 2 balones (40 Bs) = 340 Bs
        const cotCancha = await request(app.getHttpServer())
          .post('/api/tarifas/cotizar')
          .send({
            espacioId: cancha.id,
            fechaInicio: '2026-12-21T10:00:00-04:00',
            fechaFin: '2026-12-21T12:00:00-04:00',
            servicios: [{ servicioId: balon.id, cantidad: 2 }],
          })
          .expect(200);
        expect(cotCancha.body.subtotalEspaciosBs).toBe(300);
        expect(cotCancha.body.subtotalServiciosExtraBs).toBe(40);
        expect(cotCancha.body.totalBs).toBe(340);

        // Salón con extensión >00:30 -> requiereAprobacionAdmin = true
        const cotExt = await request(app.getHttpServer())
          .post('/api/tarifas/cotizar')
          .send({
            espacioId: salon1.id,
            fechaInicio: '2026-12-19T18:30:00-04:00',
            fechaFin: '2026-12-20T01:30:00-04:00',
          })
          .expect(200);
        expect(cotExt.body.requiereAprobacionAdmin).toBe(true);
        expect(cotExt.body.totalBs).toBe(3800); // 3200 + 1h * 600

        // Combo ejemplo diurno 10:00-16:00 -> 3015 Bs
        const cotCombo = await request(app.getHttpServer())
          .post('/api/tarifas/cotizar')
          .send({
            comboId: combo.id,
            fechaInicio: '2026-12-19T10:00:00-04:00',
            fechaFin: '2026-12-19T16:00:00-04:00',
          })
          .expect(200);
        expect(cotCombo.body.totalBs).toBe(3015);
        expect(cotCombo.body.descuentoBs).toBe(335);
      } finally {
        if (estadoOriginalSalon1 !== EstadoEspacio.DISPONIBLE) {
          await prisma.espacio.update({
            where: { id: salon1.id },
            data: { estado: estadoOriginalSalon1 },
          });
        }
      }
    });
  });

  describe('HU-07: Servicios Adicionales con Disponibilidad de Stock y Paquetes Combo XOR', () => {
    it('debe descontar del stock disponible las reservas activas solapadas en la franja consultada', async () => {
      const cliente = await prisma.usuario.findUniqueOrThrow({
        where: { correo: 'cliente@alfoncompani.bo' },
      });
      const salon2 = await prisma.espacio.findFirstOrThrow({
        where: { nombre: 'Salón 2' },
      });

      const resSrv = await request(app.getHttpServer())
        .post('/api/servicios')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          nombre: `Proyector Láser E2E ${Date.now()}`,
          stockTotal: 4,
          precioUnitarioBs: 180,
          requiereGarantiaExtra: true,
        })
        .expect(201);
      const servicioId = resSrv.body.id as number;
      idsLimpieza.servicios.push(servicioId);

      // Crear reserva HOLD en 2027-09-15 de 10:00 a 16:00 (con buffer hasta 17:00) ocupando 3 unidades
      const reserva = await prisma.reserva.create({
        data: {
          clienteId: cliente.id,
          creadoPorId: cliente.id,
          codigoReserva: `E2E-STOCK-${Date.now()}`,
          estado: 'HOLD',
          subtotalBs: 3140,
          totalBs: 3140,
          detalles: {
            create: {
              espacioId: salon2.id,
              fechaInicio: new Date('2027-09-15T10:00:00-04:00'),
              fechaFin: new Date('2027-09-15T16:00:00-04:00'),
              fechaFinConBuffer: new Date('2027-09-15T17:00:00-04:00'),
              estadoBloque: 'HOLD',
              tarifaAplicadaBs: 2600,
              subtotalBs: 2600,
            },
          },
          servicios: {
            create: {
              servicioId,
              cantidad: 3,
              precioHistoricoBs: 180,
            },
          },
        },
      });
      idsLimpieza.reservas.push(reserva.id);

      // Franja solapada (incluyendo ventana de buffer 16:30 a 18:00) -> stockOcupado=3, stockDisponible=1
      const dispSolapada = await request(app.getHttpServer())
        .get(
          '/api/servicios/disponibilidad?fechaInicio=2027-09-15T16:30:00-04:00&fechaFin=2027-09-15T18:00:00-04:00',
        )
        .expect(200);

      const itemSolapado = (
        dispSolapada.body as Array<{
          id: number;
          stockTotal: number;
          stockOcupado: number;
          stockDisponible: number;
        }>
      ).find((s) => s.id === servicioId);
      expect(itemSolapado).toBeDefined();
      expect(itemSolapado!.stockOcupado).toBe(3);
      expect(itemSolapado!.stockDisponible).toBe(1);

      // Franja no solapada (18:00 a 20:00) -> stockDisponible=4
      const dispLibre = await request(app.getHttpServer())
        .get(
          '/api/servicios/disponibilidad?fechaInicio=2027-09-15T18:00:00-04:00&fechaFin=2027-09-15T20:00:00-04:00',
        )
        .expect(200);
      const itemLibre = (
        dispLibre.body as Array<{ id: number; stockDisponible: number }>
      ).find((s) => s.id === servicioId);
      expect(itemLibre!.stockDisponible).toBe(4);
    });

    it('debe validar estrictamente XOR en combo_detalle (400 si ambos o nulos) y crear combo transaccional', async () => {
      const salon3 = await prisma.espacio.findFirstOrThrow({
        where: { nombre: 'Salón 3' },
      });
      const sonido = await prisma.servicioAdicional.findFirstOrThrow({
        where: { nombre: 'Equipo de Sonido' },
      });

      // Ambos presentes -> 400
      await request(app.getHttpServer())
        .post('/api/combos')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          nombre: 'Combo Inválido Ambos',
          descuentoPorcentaje: 10,
          duracionHoras: 6,
          detalles: [
            { espacioId: salon3.id, servicioId: sonido.id, cantidad: 1 },
          ],
        })
        .expect(400);

      // Ambos nulos -> 400
      await request(app.getHttpServer())
        .post('/api/combos')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          nombre: 'Combo Inválido Nulos',
          descuentoPorcentaje: 10,
          duracionHoras: 6,
          detalles: [{ cantidad: 1 }],
        })
        .expect(400);

      // Creación válida con 1 espacio + 1 servicio
      const comboCreado = await request(app.getHttpServer())
        .post('/api/combos')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          nombre: `Combo E2E Salón 3 + Sonido ${Date.now()}`,
          descripcion: 'Combo de prueba E2E',
          descuentoPorcentaje: 12,
          duracionHoras: 6,
          montoGarantiaBs: 900,
          detalles: [
            { espacioId: salon3.id, cantidad: 1, horasIncluidas: 6 },
            { servicioId: sonido.id, cantidad: 1 },
          ],
        })
        .expect(201);
      idsLimpieza.combos.push(comboCreado.body.id as number);
      expect(comboCreado.body.detalles).toHaveLength(2);
      expect(comboCreado.body.montoGarantiaBs).toBe(900);

      // PATCH parcial (solo activo: false -> true) NO debe reiniciar montoGarantiaBs a 0
      const comboPausado = await request(app.getHttpServer())
        .patch(`/api/combos/${comboCreado.body.id as number}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ activo: false })
        .expect(200);
      expect(comboPausado.body.activo).toBe(false);
      expect(comboPausado.body.montoGarantiaBs).toBe(900);

      // Verificar que el paquete combo semilla conserve montoGarantiaBs = 1000 en GET /api/combos
      const resCombosPublicos = await request(app.getHttpServer())
        .get('/api/combos')
        .expect(200);
      const comboSemilla = (
        resCombosPublicos.body as Array<{
          nombre: string;
          montoGarantiaBs: number;
        }>
      ).find(
        (c) => c.nombre === 'Salón 1 + Cocina Principal + 2h Cancha de Fútbol',
      );
      expect(comboSemilla).toBeDefined();
      expect(comboSemilla!.montoGarantiaBs).toBe(1000);
    });
  });

  describe('HU-08: Bloqueos por Mantenimiento, RBAC y Alerta de Reservas Afectadas', () => {
    it('debe hacer cumplir permisos RBAC en /api/bloqueos y retornar conflictosReservas al solapar', async () => {
      const salon2 = await prisma.espacio.findFirstOrThrow({
        where: { nombre: 'Salón 2' },
      });

      // CLIENTE rechazado en lectura y escritura
      await request(app.getHttpServer())
        .get('/api/bloqueos')
        .set('Authorization', `Bearer ${clienteToken}`)
        .expect(403);

      await request(app.getHttpServer())
        .post('/api/bloqueos')
        .set('Authorization', `Bearer ${clienteToken}`)
        .send({
          espacioId: salon2.id,
          motivo: 'Intento cliente',
          fechaInicio: '2027-09-15T12:00:00-04:00',
          fechaFin: '2027-09-15T15:00:00-04:00',
        })
        .expect(403);

      // RECEPCION puede listar (200) pero NO crear (403)
      await request(app.getHttpServer())
        .get('/api/bloqueos')
        .set('Authorization', `Bearer ${recepcionToken}`)
        .expect(200);

      await request(app.getHttpServer())
        .post('/api/bloqueos')
        .set('Authorization', `Bearer ${recepcionToken}`)
        .send({
          espacioId: salon2.id,
          motivo: 'Intento recepción',
          fechaInicio: '2027-09-15T12:00:00-04:00',
          fechaFin: '2027-09-15T15:00:00-04:00',
        })
        .expect(403);

      // Fecha inválida fechaInicio >= fechaFin -> 400
      await request(app.getHttpServer())
        .post('/api/bloqueos')
        .set('Authorization', `Bearer ${mantenimientoToken}`)
        .send({
          espacioId: salon2.id,
          motivo: 'Fechas invertidas',
          fechaInicio: '2027-09-15T15:00:00-04:00',
          fechaFin: '2027-09-15T12:00:00-04:00',
        })
        .expect(400);

      // MANTENIMIENTO crea bloqueo que solapa con la reserva HOLD creada en Salón 2 (2027-09-15 10:00 a 17:00 con buffer)
      const resBloqueo = await request(app.getHttpServer())
        .post('/api/bloqueos')
        .set('Authorization', `Bearer ${mantenimientoToken}`)
        .send({
          espacioId: salon2.id,
          motivo: 'Reparación urgente de iluminación de salón',
          fechaInicio: '2027-09-15T16:15:00-04:00',
          fechaFin: '2027-09-15T19:00:00-04:00',
        })
        .expect(201);

      const bloqueoId = resBloqueo.body.bloqueo.id as number;
      idsLimpieza.bloqueos.push(bloqueoId);

      expect(resBloqueo.body.tieneConflictos).toBe(true);
      expect(resBloqueo.body.conflictosReservas.length).toBeGreaterThanOrEqual(
        1,
      );
      expect(
        resBloqueo.body.conflictosReservas[0].cliente.correo,
      ).toBe('cliente@alfoncompani.bo');

      // Intentar duplicar o solapar otro bloqueo ACTIVO en el mismo espacio y horario -> 409 Conflict
      await request(app.getHttpServer())
        .post('/api/bloqueos')
        .set('Authorization', `Bearer ${mantenimientoToken}`)
        .send({
          espacioId: salon2.id,
          motivo: 'Intento duplicado solapado',
          fechaInicio: '2027-09-15T17:00:00-04:00',
          fechaFin: '2027-09-15T18:30:00-04:00',
        })
        .expect(409);

      // MANTENIMIENTO desactiva el bloqueo -> 200
      const resDesactivado = await request(app.getHttpServer())
        .patch(`/api/bloqueos/${bloqueoId}/desactivar`)
        .set('Authorization', `Bearer ${mantenimientoToken}`)
        .expect(200);
      expect(resDesactivado.body.bloqueo.activo).toBe(false);

      // Una vez desactivado (levantado), sí permite registrar un nuevo bloqueo en esa franja -> 201
      const resNuevoPostDesactivar = await request(app.getHttpServer())
        .post('/api/bloqueos')
        .set('Authorization', `Bearer ${mantenimientoToken}`)
        .send({
          espacioId: salon2.id,
          motivo: 'Reprogramación tras levantar el anterior',
          fechaInicio: '2027-09-15T17:00:00-04:00',
          fechaFin: '2027-09-15T18:30:00-04:00',
        })
        .expect(201);
      idsLimpieza.bloqueos.push(
        resNuevoPostDesactivar.body.bloqueo.id as number,
      );
    });
  });

  describe('Auditoría Inmutable y Documentación Swagger del Sprint 2', () => {
    it('debe haber registrado las operaciones de infraestructura en bitacora_auditoria y publicado rutas en Swagger', async () => {
      const resAuditoria = await request(app.getHttpServer())
        .get('/api/auditoria?limite=50')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      const accionesRegistradas = new Set(
        (resAuditoria.body.datos as Array<{ accion: string }>).map(
          (a) => a.accion,
        ),
      );

      expect(accionesRegistradas.has('CREAR_ESPACIO')).toBe(true);
      expect(accionesRegistradas.has('CREAR_TARIFA')).toBe(true);
      expect(accionesRegistradas.has('CREAR_SERVICIO')).toBe(true);
      expect(accionesRegistradas.has('CREAR_COMBO')).toBe(true);
      expect(accionesRegistradas.has('CREAR_BLOQUEO')).toBe(true);
      expect(accionesRegistradas.has('DESACTIVAR_BLOQUEO')).toBe(true);

      const resSwagger = await request(app.getHttpServer())
        .get('/api/docs-json')
        .expect(200);
      expect(resSwagger.body.paths).toHaveProperty('/api/espacios');
      expect(resSwagger.body.paths).toHaveProperty('/api/tarifas/cotizar');
      expect(resSwagger.body.paths).toHaveProperty(
        '/api/servicios/disponibilidad',
      );
      expect(resSwagger.body.paths).toHaveProperty('/api/combos');
      expect(resSwagger.body.paths).toHaveProperty('/api/bloqueos');
    });
  });
});
