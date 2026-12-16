# SPEC.md — Plataforma Web Integral AlfonCompani

> **Documento Maestro de Especificación Técnica para Desarrollo Asistido (Antigravity)**
> **Proyecto de Grado:** Ingeniería de Sistemas — Complejo Privado Deportivo y de Eventos **AlfonCompani** (Mallasilla, La Paz, Bolivia).
> **Regla estricta para el Agente:** Este archivo es la fuente única de verdad. NO renombres las 22 tablas, NO omitas la restricción `btree_gist` en PostgreSQL, NO agregues módulos fuera del alcance y trabaja estrictamente **Sprint por Sprint**, priorizando **lógica, base de datos y pruebas antes del diseño visual (CSS)**.

---

## 1. Resumen del Dominio y Contexto

Sistema web transaccional *Mobile-First* para la gestión híbrida de alquiler por horas y bloques de eventos en **AlfonCompani**, que administra simultáneamente:
- **Área Interior:** 3 Salones de eventos grandes (cada uno incluye 1 cocina auxiliar/*kitchenette*, espacio para sonido/música y 4 balcones privados de 6 personas = 24 plazas en balcones por salón) + 1 Cocina Principal grande (uso *catering*/almacenamiento) + baterías de baños separadas (10 varones / 10 mujeres, uso común incluido).
- **Área Exterior:** 1 Cancha de Fútbol competitiva, 1 Cancha de Básquetbol competitiva, 1 Cancha de Voleibol competitiva y 1 Patio Multifuncional (entrenamiento, calentamiento, yoga, baile).

**Zona horaria obligatoria:** `America/La_Paz` (`UTC-4`).
**Moneda oficial:** Bolivianos (`Bs`, `NUMERIC(10,2)`).
**Idioma de interfaz, API, mensajes de error y documentación:** Español.

---

## 2. Stack Tecnológico y Estructura del Monorepo

- **Gestor de paquetes:** `pnpm` (workspaces) en entorno Windows 10 / Node.js LTS.
- **Frontend (`apps/web`):** SvelteKit + TypeScript estricto + Tailwind CSS (*Mobile-First*).
- **Backend (`apps/api`):** NestJS + TypeScript estricto + Swagger (`@nestjs/swagger`) + `class-validator` + `@nestjs/schedule` + `@nestjs/throttler` + `bcrypt` + `qrcode` + `pdfkit` + Jest / Supertest.
- **Base de Datos (`apps/api/prisma`):** PostgreSQL 17 (contenedor Docker) + Prisma ORM + extensión `btree_gist`.
- **Tipos compartidos (`packages/shared`):** Enums de estados, DTOs compartidos y constantes de negocio.

```text
alfoncompani-web/
├── .agents/rules/               # Reglas persistentes para Antigravity
├── SPEC.md                      # Este documento maestro
├── docker-compose.yml           # PostgreSQL 17 (puerto 5432, TZ=America/La_Paz)
├── package.json                 # Scripts raíz pnpm
├── pnpm-workspace.yaml
├── packages/
│   └── shared/                  # Enums (estados de reserva, pago, garantía, roles)
└── apps/
    ├── api/                     # Backend NestJS + Prisma (7 módulos)
    │   ├── prisma/
    │   │   ├── schema.prisma    # 22 tablas exactas
    │   │   ├── migrations/      # Incluye migración SQL custom para btree_gist y CHECKs
    │   │   └── seed.ts          # Datos reales iniciales de AlfonCompani
    │   └── src/
    │       ├── auth/            # AuthModule (JWT, RBAC Guards, Throttler)
    │       ├── auditoria/       # AuditoriaModule (interceptor inmutable)
    │       ├── infraestructura/ # InfraestructuraModule (espacios, tarifas, combos, mant.)
    │       ├── reservas/        # ReservasModule (motor ACID, hold, cron, QR, >00:30)
    │       ├── contratos/       # ContratosModule (PDF contrato privado)
    │       ├── finanzas/        # FinanzasModule (pagos QR, caja, garantías, promos, multas)
    │       └── reportes/        # ReportesNotifModule (KPIs, PDF gerencial, recordatorios)
    └── web/                     # Frontend SvelteKit + TypeScript + Tailwind CSS
        └── src/routes/
            ├── (publico)/       # Catálogo, calendario de disponibilidad, login/registro
            ├── cliente/         # Mis reservas, subida de comprobante QR, pase QR, contratos
            ├── recepcion/       # Turnos de caja, cobros, validación QR, escáner check-in
            ├── mantenimiento/   # Bloqueos operativos, actas de inspección de garantía
            └── admin/           # RBAC, espacios/tarifas/combos, aprobación >00:30, auditoría, reportes

---

## 3. Reglas de Negocio Obligatorias (RN-01 a RN-08)

Todas estas reglas deben validarse en el backend (NestJS + PostgreSQL), nunca solo en el frontend:

1. **RN-01 (Horarios de operación):** Lunes a domingo desde `08:00`.
   - Espacios exteriores (3 canchas y patio): límite máximo `22:30`.
   - Salones de eventos y cocina principal: horario ordinario hasta `22:30`, con extensión ordinaria permitida hasta el límite obligatorio `00:30` (del día siguiente).
2. **RN-02 (Excepción de larga duración >00:30):**
   - Si una reserva de salón/cocina solicita terminar después de las `00:30`, NO puede confirmarse ni pasar a `HOLD` automáticamente.
   - Se guarda con `es_extension_especial = true` y estado `PEND_APROB_ADMIN`.
   - No bloquea el espacio en la restricción `btree_gist` hasta que el Administrador la apruebe explícitamente definiendo el recargo pactado (`EXTRA_0030`). Al aprobarse, transiciona a `HOLD` (15 min) y PostgreSQL valida atómicamente la ausencia de solapamientos.
3. **RN-03 (Margen de limpieza / buffer):**
   - `fecha_fin_con_buffer = fecha_fin + tiempo_buffer_min` (Salones: `60 min`, Cocina Principal: `45 min`, Canchas y Patio: `10 min`).
   - El rango efectivo almacenado en PostgreSQL es semiabierto: `rango_efectivo = tstzrange(fecha_inicio, fecha_fin_con_buffer, '[)')`.
4. **RN-04 (Bloqueo temporal hold y liberación automática):**
   - Al crear una reserva ordinaria en línea, entra en estado `HOLD` con `expira_hold_en = NOW() + 15 minutes`.
   - Un cron job (`@nestjs/schedule`) ejecutado cada 1 minuto cambia a `EXPIRADA` todas las reservas en `HOLD` vencidas (y actualiza `detalle_reservas.estado_bloque = 'EXPIRADA'`), liberando el horario de inmediato.
5. **RN-05 (Condición de confirmación):**
   - Una reserva pasa a `CONFIRMADA` únicamente cuando: (a) Recepción/Admin valida un adelanto verificado de al menos 50 % del `total_bs` (subido por QR), o (b) un operador registra el cobro presencial con un turno de caja `ABIERTO`.
   - Al confirmarse, se habilita el pase digital con `token_qr` (UUID v4) escaneable en recepción para registrar `checkin_en` y pasar la reserva a `EN_CURSO`.
6. **RN-06 (Obligatoriedad de contrato y garantía):**
   - Toda reserva que incluya al menos un Salón, la Cocina Principal, un Paquete Combo o una extensión `>00:30` exige obligatoriamente registro en `contratos` (con PDF generado) y registro en `depositos_garantia` antes de iniciar el evento.
7. **RN-07 (Integridad de caja):**
   - Ningún pago presencial en efectivo ni devolución de garantía en efectivo puede registrarse sin un `turnos_caja` en estado `ABIERTO` perteneciente al operador autenticado. Un operador solo puede tener un turno `ABIERTO` a la vez.
8. **RN-08 (Penalizaciones y no-shows):**
   - Cancelaciones fuera de plazo o inasistencias (`NO_SHOW`) crean un registro en `penalizaciones` e incrementan `usuarios.strikes_acumulados`. Al alcanzar 3 strikes no resueltos, el cliente queda restringido a pago del 100 % por adelantado.

---

## 4. Base de Datos Relacional (22 Tablas en 3FN — PostgreSQL 17)

El esquema exacto está definido en `apps/api/prisma/schema.prisma` (22 tablas con nombres `snake_case` vía `@@map`) distribuidas en 5 dominios:

- **Dominio 1 — Seguridad y Auditoría (5):** `roles`, `permisos`, `rol_permiso`, `usuarios`, `bitacora_auditoria`.
- **Dominio 2 — Infraestructura, Tarifas y Recursos (7):** `tipos_espacio`, `espacios`, `tarifas`, `bloqueos_mantenimiento`, `servicios_adicionales`, `paquetes_combo`, `combo_detalle`.
- **Dominio 3 — Reservas y Contratos (4):** `reservas`, `detalle_reservas`, `reserva_servicios`, `contratos`.
- **Dominio 4 — Finanzas, Caja y Garantías (4):** `turnos_caja`, `pagos`, `depositos_garantia`, `promociones`.
- **Dominio 5 — Control y Comunicación (2):** `penalizaciones`, `notificaciones`.

### Restricciones SQL Obligatorias (Migración Custom)

Aplicar íntegramente el contenido de `apps/api/prisma/custom_constraints.sql` al final de la migración inicial de Prisma:
- Extensión `btree_gist` y columna generada `rango_efectivo` (`GENERATED ALWAYS AS (tstzrange(fecha_inicio, fecha_fin_con_buffer, '[)')) STORED NOT NULL`).
- Restricción `no_solapamiento_espacio_activo` (`EXCLUDE USING gist`) filtrada por `estado_bloque IN ('HOLD', 'CONFIRMADA', 'EN_CURSO')`.
- Restricción `chk_combo_item_excluyente` en `combo_detalle`.
- Índice único parcial `uq_turno_abierto_por_operador` en `turnos_caja`.
- **Manejo de error `23P01`:** NestJS debe capturar el error PostgreSQL `23P01` y responder `HTTP 409 Conflict` en español.

---

## 5. Datos Iniciales Reales (`prisma/seed.ts`)

El script de inicialización debe cargar exactamente estos datos (idempotente con `upsert`):

1. **Roles (4):** `ADMIN`, `RECEPCION`, `MANTENIMIENTO`, `CLIENTE` + permisos granulares en `permisos` y `rol_permiso`.
2. **Usuarios de prueba (4):** 1 por cada rol (contraseñas cifradas con `bcrypt`, documentadas en `README.md` solo para entorno local).
3. **Tipos de espacio (4):**
   - `Salón de Eventos` (cierre defecto `22:30`, permite `00:30` = true, buffer `60`, contrato = true)
   - `Cocina Principal` (cierre defecto `22:30`, permite `00:30` = true, buffer `45`, contrato = true)
   - `Cancha Competitiva` (cierre defecto `22:30`, permite `00:30` = false, buffer `10`, contrato = false)
   - `Patio Multifuncional` (cierre defecto `22:30`, permite `00:30` = false, buffer `10`, contrato = false)
4. **Espacios físicos (8):**
   - `Salón 1`, `Salón 2`, `Salón 3` (INTERIOR, capacidad `120`, `cantidad_balcones = 4`, `tiene_cocina_auxiliar = true`, `duracion_minima_min = 240`, `tiempo_buffer_min = 60`, `monto_garantia = 800`)
   - `Cocina Principal` (INTERIOR, capacidad `15`, `duracion_minima_min = 240`, `tiempo_buffer_min = 45`, `monto_garantia = 300`)
   - `Cancha de Fútbol` (EXTERIOR, capacidad `22`, `duracion_minima_min = 60`, `tiempo_buffer_min = 10`, `monto_garantia = 0`)
   - `Cancha de Básquetbol` (EXTERIOR, capacidad `14`, `duracion_minima_min = 60`, `tiempo_buffer_min = 10`, `monto_garantia = 0`)
   - `Cancha de Voleibol` (EXTERIOR, capacidad `14`, `duracion_minima_min = 60`, `tiempo_buffer_min = 10`, `monto_garantia = 0`)
   - `Patio Multifuncional` (EXTERIOR, capacidad `40`, `duracion_minima_min = 60`, `tiempo_buffer_min = 10`, `monto_garantia = 0`)
5. **Tarifas referenciales exactas (Bs):**
   - **Salones 1, 2 y 3 (c/u):** Bloque diurno 6h (`08:00–17:00`, `BLOQUE_6H`) = `2600 Bs` (garantía `800`); Bloque nocturno 6h (`17:00–00:30`, `BLOQUE_6H`) = `3200 Bs` (garantía `1000`); Por hora lun–jue mín. 4h (`POR_HORA`) = `500 Bs/h` (garantía `600`); Extensión ordinaria `22:30–00:30` (`POR_HORA`) = `450 Bs/h`; Extensión extraordinaria `>00:30` (`EXTRA_0030`) = `600 Bs/h`.
   - **Cocina Principal:** `450 Bs` por jornada de evento (`BLOQUE_6H`).
   - **Cancha de Fútbol:** `150 Bs/h` diurno (`08:00–18:00`), `190 Bs/h` nocturno (`18:00–22:30`).
   - **Cancha de Básquetbol:** `90 Bs/h` diurno (`08:00–18:00`), `120 Bs/h` nocturno (`18:00–22:30`).
   - **Cancha de Voleibol:** `80 Bs/h` diurno (`08:00–18:00`), `110 Bs/h` nocturno (`18:00–22:30`).
   - **Patio Multifuncional:** `70 Bs/h` diurno (`08:00–18:00`), `95 Bs/h` nocturno (`18:00–22:30`).
6. **Servicios adicionales y Combo ejemplo:** Balones (fútbol, básquet, vóley), juegos de chalecos, equipo de sonido, mesas/sillas adicionales (con `stock_total` y `precio_unitario_bs`), y 1 combo ejemplo (`Salón 1 + Cocina Principal + 2h Cancha de Fútbol` con `10 %` descuento y garantía `1000 Bs`).

---

## 6. Seguridad y Calidad (OWASP Top 10:2025 & ISO/IEC 25010:2023)

- **A01:2025 (Control de Acceso):** `JwtAuthGuard` + `PermissionsGuard` en todos los endpoints protegidos; validar propiedad del recurso para rol `CLIENTE`.
- **A02:2025 (Configuración):** Variables sensibles solo en `.env`; `helmet` y CORS restringido al origen de SvelteKit.
- **A04:2025 (Criptografía):** Contraseñas con `bcrypt` (cost >= 10); JWT firmado con expiración controlada.
- **A05:2025 (Inyección):** `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })` global; consultas parametrizadas vía Prisma.
- **A07:2025 (Autenticación):** `@nestjs/throttler` en `/auth/login` y `/auth/register`.
- **A09:2025 (Auditoría):** Todo evento crítico escribe en `bitacora_auditoria` sin exponer endpoints `PUT`/`DELETE` sobre esa tabla.

---

## 7. Límites Explícitos (FUERA DE ALCANCE — NO IMPLEMENTAR)

- Facturación electrónica tributaria (SIN).
- Integración bancaria productiva en tiempo real (pagos QR usan carga/validación de comprobante o QR simulado).
- Apps móviles nativas (Android/iOS).
- Contabilidad general, planillas de sueldos o punto de venta de cafetería/snacks.
- Integración IoT (cerraduras, molinetes, tableros de luces).

---

## 8. Plan de Ejecución por Sprints (Scrum — 20 Historias de Usuario)

Implementa **un Sprint a la vez**. Al finalizar cada Sprint, ejecuta migraciones, pruebas y compilación (`pnpm build` / `pnpm test`) y detente para revisión antes del siguiente:

- **Sprint 1 — Base, Seguridad y Auditoría (`HU-01` a `HU-04`):**
  - `HU-01`: Monorepo `pnpm`, Docker PostgreSQL 17 (`TZ=America/La_Paz`), `schema.prisma` (22 tablas) + `custom_constraints.sql` + `seed.ts`, Swagger activo en `/api/docs`.
  - `HU-02`: Registro e inicio de sesión seguro (`bcrypt`, JWT, `@nestjs/throttler`) + vista funcional básica de login/sesión en SvelteKit.
  - `HU-03`: Gestión de roles y permisos granulares RBAC (`PermissionsGuard` rechazando con HTTP 403).
  - `HU-04`: `AuditoriaModule` inmutable (registro automático de acciones críticas y serialización `BigInt` a `string`).
- **Sprint 2 — Infraestructura, Tarifas y Recursos (`HU-05` a `HU-08`):** CRUD de espacios, tarifas dinámicas y cotizador, servicios adicionales con stock, paquetes combo y bloqueos por mantenimiento.
- **Sprint 3 — Motor de Reservas Concurrentes, Regla >00:30 y Pase QR (`HU-09` a `HU-12`):** Calendario en tiempo real con buffer, reservas ACID con `tstzrange` y manejo `23P01 -> 409`, flujo `PEND_APROB_ADMIN` para `>00:30`, cron de expiración de `HOLD` cada 1 min, pase QR y check-in en recepción.
- **Sprint 4 — Contratos PDF, Caja, Pagos QR, Garantías y Control (`HU-13` a `HU-17`):** Contrato Privado en PDF, validación de adelanto 50 % por QR y saldo, apertura/cierre y arqueo en `turnos_caja`, depósitos de garantía con acta de inspección, cupones y penalizaciones (`strikes`).
- **Sprint 5 — Reportes, Notificaciones, Pruebas y Pulido Final (`HU-18` a `HU-20`):** Recordatorios en `notificaciones`, dashboard gerencial con exportación PDF, suite Jest/Supertest (incluyendo prueba de concurrencia real), verificación OWASP Top 10:2025 y pulido visual *Mobile-First* en Tailwind CSS.