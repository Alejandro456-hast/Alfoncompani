import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { EstadoUsuario, RolNombre } from '@alfoncompani/shared';
import { configurarAplicacion } from '../src/app.config';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Sprint 1 — Base de Datos, Auth JWT, RBAC, Auditoría y Swagger (E2E)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  let adminToken: string;
  let recepcionToken: string;
  let clienteToken: string;

  const correoRegistroPrueba = `cliente.e2e.${Date.now()}@alfoncompani.bo`;
  let usuarioPruebaId: number | null = null;
  let usuarioPruebaToken: string | null = null;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configurarAplicacion(app);
    await app.init();

    prisma = app.get(PrismaService);

    // Iniciar sesión una vez por rol para pruebas RBAC sin saturar el rate limit
    const resAdmin = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ correo: 'admin@alfoncompani.bo', password: 'Admin2026!' })
      .expect(200);
    adminToken = resAdmin.body.accessToken as string;

    const resRecepcion = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ correo: 'recepcion@alfoncompani.bo', password: 'Recepcion2026!' })
      .expect(200);
    recepcionToken = resRecepcion.body.accessToken as string;

    const resCliente = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ correo: 'cliente@alfoncompani.bo', password: 'Cliente2026!' })
      .expect(200);
    clienteToken = resCliente.body.accessToken as string;
  });

  afterAll(async () => {
    // Limpiar usuario creado durante pruebas E2E
    if (usuarioPruebaId) {
      await prisma.bitacoraAuditoria.deleteMany({
        where: { usuarioId: usuarioPruebaId },
      });
      await prisma.usuario.deleteMany({
        where: { id: usuarioPruebaId },
      });
    }
    await app.close();
  });

  describe('HU-01: PostgreSQL 17, 22 tablas, TZ=America/La_Paz, custom_constraints.sql y Swagger', () => {
    it('debe tener configurada la zona horaria America/La_Paz y la extensión btree_gist', async () => {
      const tzRows = await prisma.$queryRaw<Array<{ TimeZone: string }>>`
        SHOW TIMEZONE;
      `;
      expect(tzRows[0]?.TimeZone).toBe('America/La_Paz');

      const extRows = await prisma.$queryRaw<Array<{ extname: string }>>`
        SELECT extname FROM pg_extension WHERE extname = 'btree_gist';
      `;
      expect(extRows).toHaveLength(1);
    });

    it('debe contener exactamente las 22 tablas de dominio y los datos semilla reales', async () => {
      const tablas = await prisma.$queryRaw<Array<{ tablename: string }>>`
        SELECT tablename
        FROM pg_tables
        WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
        ORDER BY tablename;
      `;
      expect(tablas).toHaveLength(22);

      const [roles, espacios, tarifas, combos] = await Promise.all([
        prisma.rol.count(),
        prisma.espacio.count(),
        prisma.tarifa.count(),
        prisma.paqueteCombo.count(),
      ]);

      expect(roles).toBeGreaterThanOrEqual(4);
      expect(espacios).toBeGreaterThanOrEqual(8);
      expect(tarifas).toBeGreaterThanOrEqual(33);
      expect(combos).toBeGreaterThanOrEqual(1);
    });

    it('debe hacer cumplir no_solapamiento_espacio_activo (btree_gist, 23P01) incluyendo el margen buffer', async () => {
      const cliente = await prisma.usuario.findUniqueOrThrow({
        where: { correo: 'cliente@alfoncompani.bo' },
      });
      const salon1 = await prisma.espacio.findFirstOrThrow({
        where: { nombre: 'Salón 1' },
      });

      const reserva1 = await prisma.reserva.create({
        data: {
          clienteId: cliente.id,
          creadoPorId: cliente.id,
          codigoReserva: `TEST-GIST-1-${Date.now()}`,
          estado: 'HOLD',
          subtotalBs: 2600,
          totalBs: 2600,
        },
      });
      const reserva2 = await prisma.reserva.create({
        data: {
          clienteId: cliente.id,
          creadoPorId: cliente.id,
          codigoReserva: `TEST-GIST-2-${Date.now()}`,
          estado: 'HOLD',
          subtotalBs: 2600,
          totalBs: 2600,
        },
      });

      try {
        // Reserva 1: 10:00 a 16:00 + 60 min buffer = 17:00
        await prisma.detalleReserva.create({
          data: {
            reservaId: reserva1.id,
            espacioId: salon1.id,
            fechaInicio: new Date('2027-06-15T10:00:00-04:00'),
            fechaFin: new Date('2027-06-15T16:00:00-04:00'),
            fechaFinConBuffer: new Date('2027-06-15T17:00:00-04:00'),
            estadoBloque: 'HOLD',
            tarifaAplicadaBs: 2600,
            subtotalBs: 2600,
          },
        });

        // Intento solapado dentro de la ventana de buffer (16:30 a 22:30) -> DEBE fallar con 23P01
        let errorSolapamiento: unknown = null;
        try {
          await prisma.detalleReserva.create({
            data: {
              reservaId: reserva2.id,
              espacioId: salon1.id,
              fechaInicio: new Date('2027-06-15T16:30:00-04:00'),
              fechaFin: new Date('2027-06-15T22:30:00-04:00'),
              fechaFinConBuffer: new Date('2027-06-15T23:30:00-04:00'),
              estadoBloque: 'HOLD',
              tarifaAplicadaBs: 3200,
              subtotalBs: 3200,
            },
          });
        } catch (err) {
          errorSolapamiento = err;
        }

        expect(errorSolapamiento).not.toBeNull();
        expect(String(errorSolapamiento)).toMatch(
          /no_solapamiento_espacio_activo|23P01|exclusion/i,
        );

        // Bloque contiguo exacto (17:00 inicio, semiabierto '[)') -> DEBE permitirse
        const contiguo = await prisma.detalleReserva.create({
          data: {
            reservaId: reserva2.id,
            espacioId: salon1.id,
            fechaInicio: new Date('2027-06-15T17:00:00-04:00'),
            fechaFin: new Date('2027-06-15T23:00:00-04:00'),
            fechaFinConBuffer: new Date('2027-06-16T00:00:00-04:00'),
            estadoBloque: 'HOLD',
            tarifaAplicadaBs: 3200,
            subtotalBs: 3200,
          },
        });
        expect(contiguo.id).toBeDefined();
      } finally {
        await prisma.reserva.deleteMany({
          where: { id: { in: [reserva1.id, reserva2.id] } },
        });
      }
    });

    it('debe hacer cumplir chk_combo_item_excluyente en combo_detalle', async () => {
      const combo = await prisma.paqueteCombo.findFirstOrThrow();
      const espacio = await prisma.espacio.findFirstOrThrow();
      const servicio = await prisma.servicioAdicional.findFirstOrThrow();

      await expect(
        prisma.comboDetalle.create({
          data: {
            comboId: combo.id,
            espacioId: null,
            servicioId: null,
            cantidad: 1,
          },
        }),
      ).rejects.toThrow(/chk_combo_item_excluyente|23514/i);

      await expect(
        prisma.comboDetalle.create({
          data: {
            comboId: combo.id,
            espacioId: espacio.id,
            servicioId: servicio.id,
            cantidad: 1,
          },
        }),
      ).rejects.toThrow(/chk_combo_item_excluyente|23514/i);
    });

    it('debe hacer cumplir uq_turno_abierto_por_operador en turnos_caja', async () => {
      const recepcion = await prisma.usuario.findUniqueOrThrow({
        where: { correo: 'recepcion@alfoncompani.bo' },
      });

      const turno1 = await prisma.turnoCaja.create({
        data: {
          operadorId: recepcion.id,
          montoInicialBs: 200,
          estado: 'ABIERTO',
        },
      });

      try {
        await expect(
          prisma.turnoCaja.create({
            data: {
              operadorId: recepcion.id,
              montoInicialBs: 300,
              estado: 'ABIERTO',
            },
          }),
        ).rejects.toThrow(/uq_turno_abierto_por_operador|Unique constraint/i);
      } finally {
        await prisma.turnoCaja.delete({ where: { id: turno1.id } });
      }
    });

    it('debe exponer /api/salud y Swagger en /api/docs y /api/docs-json', async () => {
      const resSalud = await request(app.getHttpServer())
        .get('/api/salud')
        .expect(200);
      expect(resSalud.body.zonaHoraria).toBe('America/La_Paz');

      await request(app.getHttpServer()).get('/api/docs').expect(200);

      const resSwaggerJson = await request(app.getHttpServer())
        .get('/api/docs-json')
        .expect(200);
      expect(resSwaggerJson.body.info.title).toContain('AlfonCompani');
    });
  });

  describe('HU-02: Registro, Login JWT, Perfil y Protección contra Fuerza Bruta', () => {
    it('debe registrar un cliente nuevo, emitir JWT y rechazar correo duplicado o campos extra', async () => {
      // Propiedad no permitida -> 400 por forbidNonWhitelisted
      await request(app.getHttpServer())
        .post('/api/auth/register')
        .send({
          ciNit: '9911223 LP',
          nombreCompleto: 'Cliente Inválido',
          correo: correoRegistroPrueba,
          telefono: '70001122',
          password: 'ClaveValida2026',
          rolId: 1,
        })
        .expect(400);

      // Registro válido -> 201
      const resRegistro = await request(app.getHttpServer())
        .post('/api/auth/register')
        .send({
          ciNit: '9911223 LP',
          nombreCompleto: 'Cliente Prueba E2E',
          correo: correoRegistroPrueba,
          telefono: '70001122',
          password: 'ClaveValida2026',
        })
        .expect(201);

      expect(resRegistro.body.accessToken).toBeDefined();
      expect(resRegistro.body.usuario.rol).toBe(RolNombre.CLIENTE);
      expect(resRegistro.body.usuario).not.toHaveProperty('passwordHash');

      usuarioPruebaId = resRegistro.body.usuario.id as number;
      usuarioPruebaToken = resRegistro.body.accessToken as string;

      // Correo duplicado -> 409 Conflict
      await request(app.getHttpServer())
        .post('/api/auth/register')
        .send({
          ciNit: '9911223 LP',
          nombreCompleto: 'Cliente Duplicado',
          correo: correoRegistroPrueba,
          telefono: '70001122',
          password: 'ClaveValida2026',
        })
        .expect(409);
    });

    it('debe rechazar credenciales incorrectas con 401 y entregar el perfil con JWT válido', async () => {
      await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ correo: 'admin@alfoncompani.bo', password: 'ClaveIncorrecta1' })
        .expect(401);

      await request(app.getHttpServer()).get('/api/auth/perfil').expect(401);

      const resPerfil = await request(app.getHttpServer())
        .get('/api/auth/perfil')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(resPerfil.body.correo).toBe('admin@alfoncompani.bo');
      expect(resPerfil.body.rol).toBe(RolNombre.ADMIN);
      expect(Array.isArray(resPerfil.body.permisos)).toBe(true);
      expect(resPerfil.body).not.toHaveProperty('passwordHash');
    });

    it('debe registrar LOGOUT correctamente', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/auth/logout')
        .set('Authorization', `Bearer ${clienteToken}`)
        .expect(200);

      expect(res.body.mensaje).toContain('Sesión cerrada');
    });
  });

  describe('HU-03: RBAC granular (PermissionsGuard -> 403) y gestión de usuarios/roles', () => {
    it('debe permitir a ADMIN y rechazar con 403 a CLIENTE y RECEPCION en endpoints administrativos', async () => {
      const resUsuarios = await request(app.getHttpServer())
        .get('/api/usuarios')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(Array.isArray(resUsuarios.body)).toBe(true);

      await request(app.getHttpServer())
        .get('/api/usuarios')
        .set('Authorization', `Bearer ${clienteToken}`)
        .expect(403);

      await request(app.getHttpServer())
        .get('/api/roles')
        .set('Authorization', `Bearer ${recepcionToken}`)
        .expect(403);

      await request(app.getHttpServer())
        .get('/api/auditoria')
        .set('Authorization', `Bearer ${clienteToken}`)
        .expect(403);
    });

    it('debe bloquear acceso de un usuario al cambiar su estado a INACTIVO', async () => {
      expect(usuarioPruebaId).not.toBeNull();
      expect(usuarioPruebaToken).not.toBeNull();

      await request(app.getHttpServer())
        .patch(`/api/usuarios/${usuarioPruebaId}/estado`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ estado: EstadoUsuario.INACTIVO })
        .expect(200);

      // El JWT existente ya no puede acceder al perfil
      await request(app.getHttpServer())
        .get('/api/auth/perfil')
        .set('Authorization', `Bearer ${usuarioPruebaToken}`)
        .expect(403);

      // El login tampoco permite entrar mientras esté INACTIVO
      await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({
          correo: correoRegistroPrueba,
          password: 'ClaveValida2026',
        })
        .expect(403);
    });

    it('debe permitir actualizar permisos granulares de un rol y restaurarlos', async () => {
      const resRoles = await request(app.getHttpServer())
        .get('/api/roles')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      const rolMantenimiento = (
        resRoles.body as Array<{
          id: number;
          nombre: string;
          permisos: Array<{ id: number }>;
        }>
      ).find((r) => r.nombre === RolNombre.MANTENIMIENTO);

      expect(rolMantenimiento).toBeDefined();
      const idsOriginales = rolMantenimiento!.permisos.map((p) => p.id);

      const resActualizado = await request(app.getHttpServer())
        .put(`/api/roles/${rolMantenimiento!.id}/permisos`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ permisoIds: [idsOriginales[0]] })
        .expect(200);

      expect(resActualizado.body.permisos).toHaveLength(1);

      // Restaurar permisos originales
      await request(app.getHttpServer())
        .put(`/api/roles/${rolMantenimiento!.id}/permisos`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ permisoIds: idsOriginales })
        .expect(200);
    });
  });

  describe('HU-04: Auditoría inmutable y serialización BigInt -> string', () => {
    it('debe listar registros con id serializado como string y sin contraseñas', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/auditoria?limite=10')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(res.body.total).toBeGreaterThan(0);
      expect(Array.isArray(res.body.datos)).toBe(true);

      const primerRegistro = res.body.datos[0] as {
        id: unknown;
        datosNuevos: Record<string, unknown> | null;
      };
      expect(typeof primerRegistro.id).toBe('string');

      const jsonCompleto = JSON.stringify(res.body.datos);
      expect(jsonCompleto).not.toContain('Admin2026!');
      expect(jsonCompleto).not.toContain('passwordHash');

      const resDetalle = await request(app.getHttpServer())
        .get(`/api/auditoria/${primerRegistro.id as string}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(typeof resDetalle.body.id).toBe('string');
      expect(resDetalle.body.id).toBe(primerRegistro.id);
    });

    it('debe ser inmutable: no existen endpoints PUT, PATCH ni DELETE en /api/auditoria', async () => {
      await request(app.getHttpServer())
        .put('/api/auditoria/1')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ accion: 'ALTERADA' })
        .expect(404);

      await request(app.getHttpServer())
        .patch('/api/auditoria/1')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ accion: 'ALTERADA' })
        .expect(404);

      await request(app.getHttpServer())
        .delete('/api/auditoria/1')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(404);
    });
  });

  describe('HU-02 (Rate Limiting): @nestjs/throttler en /api/auth/login', () => {
    it('debe responder HTTP 429 al superar el límite de intentos en /api/auth/login', async () => {
      const moduleThrottle: TestingModule = await Test.createTestingModule({
        imports: [AppModule],
      }).compile();

      const appThrottle = moduleThrottle.createNestApplication();
      configurarAplicacion(appThrottle);
      await appThrottle.init();

      try {
        // Límite configurado en AuthController: 10 peticiones por 60s
        for (let i = 0; i < 10; i++) {
          await request(appThrottle.getHttpServer())
            .post('/api/auth/login')
            .send({
              correo: 'noexiste@alfoncompani.bo',
              password: 'ClaveIncorrecta1',
            })
            .expect(401);
        }

        // La petición 11 debe ser bloqueada con 429 Too Many Requests
        await request(appThrottle.getHttpServer())
          .post('/api/auth/login')
          .send({
            correo: 'noexiste@alfoncompani.bo',
            password: 'ClaveIncorrecta1',
          })
          .expect(429);
      } finally {
        await appThrottle.close();
      }
    });
  });
});
