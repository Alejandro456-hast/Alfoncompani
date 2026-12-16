-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "roles" (
    "id" SERIAL NOT NULL,
    "nombre" VARCHAR(50) NOT NULL,
    "descripcion" VARCHAR(200),
    "activo" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permisos" (
    "id" SERIAL NOT NULL,
    "codigo" VARCHAR(80) NOT NULL,
    "modulo" VARCHAR(50) NOT NULL,
    "descripcion" VARCHAR(200),

    CONSTRAINT "permisos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rol_permiso" (
    "rol_id" INTEGER NOT NULL,
    "permiso_id" INTEGER NOT NULL,

    CONSTRAINT "rol_permiso_pkey" PRIMARY KEY ("rol_id","permiso_id")
);

-- CreateTable
CREATE TABLE "usuarios" (
    "id" SERIAL NOT NULL,
    "rol_id" INTEGER NOT NULL,
    "ci_nit" VARCHAR(30) NOT NULL,
    "nombre_completo" VARCHAR(150) NOT NULL,
    "correo" VARCHAR(120) NOT NULL,
    "telefono" VARCHAR(25) NOT NULL,
    "password_hash" VARCHAR(255) NOT NULL,
    "estado" VARCHAR(20) NOT NULL DEFAULT 'ACTIVO',
    "strikes_acumulados" INTEGER NOT NULL DEFAULT 0,
    "creado_en" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "usuarios_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bitacora_auditoria" (
    "id" BIGSERIAL NOT NULL,
    "usuario_id" INTEGER NOT NULL,
    "accion" VARCHAR(50) NOT NULL,
    "entidad" VARCHAR(60) NOT NULL,
    "registro_id" VARCHAR(60) NOT NULL,
    "datos_anteriores" JSONB,
    "datos_nuevos" JSONB,
    "ip_origen" VARCHAR(45),
    "creado_en" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bitacora_auditoria_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tipos_espacio" (
    "id" SERIAL NOT NULL,
    "nombre" VARCHAR(60) NOT NULL,
    "hora_cierre_defecto" TIME(0) NOT NULL,
    "permite_extension_0030" BOOLEAN NOT NULL DEFAULT false,
    "buffer_defecto_min" INTEGER NOT NULL DEFAULT 10,
    "requiere_contrato" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "tipos_espacio_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "espacios" (
    "id" SERIAL NOT NULL,
    "tipo_espacio_id" INTEGER NOT NULL,
    "nombre" VARCHAR(100) NOT NULL,
    "ubicacion" VARCHAR(20) NOT NULL,
    "capacidad" INTEGER NOT NULL,
    "cantidad_balcones" INTEGER NOT NULL DEFAULT 0,
    "tiene_cocina_auxiliar" BOOLEAN NOT NULL DEFAULT false,
    "duracion_minima_min" INTEGER NOT NULL DEFAULT 60,
    "tiempo_buffer_min" INTEGER NOT NULL DEFAULT 10,
    "monto_garantia" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "estado" VARCHAR(20) NOT NULL DEFAULT 'DISPONIBLE',

    CONSTRAINT "espacios_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tarifas" (
    "id" SERIAL NOT NULL,
    "espacio_id" INTEGER NOT NULL,
    "modalidad" VARCHAR(30) NOT NULL,
    "dia_semana" INTEGER,
    "es_feriado" BOOLEAN NOT NULL DEFAULT false,
    "hora_inicio" TIME(0) NOT NULL,
    "hora_fin" TIME(0) NOT NULL,
    "precio_bs" DECIMAL(10,2) NOT NULL,
    "vigente" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "tarifas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bloqueos_mantenimiento" (
    "id" SERIAL NOT NULL,
    "espacio_id" INTEGER NOT NULL,
    "creado_por_id" INTEGER NOT NULL,
    "motivo" VARCHAR(200) NOT NULL,
    "fecha_inicio" TIMESTAMPTZ NOT NULL,
    "fecha_fin" TIMESTAMPTZ NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "bloqueos_mantenimiento_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "servicios_adicionales" (
    "id" SERIAL NOT NULL,
    "nombre" VARCHAR(100) NOT NULL,
    "stock_total" INTEGER NOT NULL,
    "precio_unitario_bs" DECIMAL(10,2) NOT NULL,
    "requiere_garantia_extra" BOOLEAN NOT NULL DEFAULT false,
    "activo" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "servicios_adicionales_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "paquetes_combo" (
    "id" SERIAL NOT NULL,
    "nombre" VARCHAR(120) NOT NULL,
    "descripcion" TEXT,
    "descuento_porcentaje" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "duracion_horas" INTEGER NOT NULL,
    "monto_garantia_bs" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "activo" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "paquetes_combo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "combo_detalle" (
    "id" SERIAL NOT NULL,
    "combo_id" INTEGER NOT NULL,
    "espacio_id" INTEGER,
    "servicio_id" INTEGER,
    "cantidad" INTEGER NOT NULL DEFAULT 1,
    "horas_incluidas" INTEGER,

    CONSTRAINT "combo_detalle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reservas" (
    "id" SERIAL NOT NULL,
    "cliente_id" INTEGER NOT NULL,
    "creado_por_id" INTEGER NOT NULL,
    "combo_id" INTEGER,
    "promocion_id" INTEGER,
    "aprobado_por_id" INTEGER,
    "codigo_reserva" VARCHAR(30) NOT NULL,
    "token_qr" UUID NOT NULL,
    "estado" VARCHAR(30) NOT NULL,
    "expira_hold_en" TIMESTAMPTZ,
    "es_extension_especial" BOOLEAN NOT NULL DEFAULT false,
    "subtotal_bs" DECIMAL(10,2) NOT NULL,
    "descuento_bs" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "total_bs" DECIMAL(10,2) NOT NULL,
    "checkin_en" TIMESTAMPTZ,
    "creado_en" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reservas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "detalle_reservas" (
    "id" SERIAL NOT NULL,
    "reserva_id" INTEGER NOT NULL,
    "espacio_id" INTEGER NOT NULL,
    "fecha_inicio" TIMESTAMPTZ NOT NULL,
    "fecha_fin" TIMESTAMPTZ NOT NULL,
    "fecha_fin_con_buffer" TIMESTAMPTZ NOT NULL,
    "rango_efectivo" tstzrange,
    "estado_bloque" VARCHAR(25) NOT NULL,
    "tarifa_aplicada_bs" DECIMAL(10,2) NOT NULL,
    "subtotal_bs" DECIMAL(10,2) NOT NULL,

    CONSTRAINT "detalle_reservas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reserva_servicios" (
    "id" SERIAL NOT NULL,
    "reserva_id" INTEGER NOT NULL,
    "servicio_id" INTEGER NOT NULL,
    "cantidad" INTEGER NOT NULL,
    "precio_historico_bs" DECIMAL(10,2) NOT NULL,
    "estado_devolucion" VARCHAR(25) NOT NULL DEFAULT 'PENDIENTE',

    CONSTRAINT "reserva_servicios_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contratos" (
    "id" SERIAL NOT NULL,
    "reserva_id" INTEGER NOT NULL,
    "emitido_por_id" INTEGER NOT NULL,
    "numero_contrato" VARCHAR(40) NOT NULL,
    "hora_cierre_pactada" TIME(0) NOT NULL,
    "clausulas_especiales" TEXT,
    "url_pdf" VARCHAR(255) NOT NULL,
    "estado_firma" VARCHAR(25) NOT NULL DEFAULT 'PENDIENTE',
    "fecha_firma" TIMESTAMPTZ,

    CONSTRAINT "contratos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "turnos_caja" (
    "id" SERIAL NOT NULL,
    "operador_id" INTEGER NOT NULL,
    "fecha_apertura" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fecha_cierre" TIMESTAMPTZ,
    "monto_inicial_bs" DECIMAL(10,2) NOT NULL,
    "total_efectivo_esperado" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "total_qr_esperado" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "total_real_declarado" DECIMAL(10,2),
    "diferencia_bs" DECIMAL(10,2),
    "estado" VARCHAR(20) NOT NULL DEFAULT 'ABIERTO',

    CONSTRAINT "turnos_caja_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pagos" (
    "id" SERIAL NOT NULL,
    "reserva_id" INTEGER NOT NULL,
    "turno_caja_id" INTEGER,
    "validado_por_id" INTEGER,
    "tipo_pago" VARCHAR(25) NOT NULL,
    "metodo" VARCHAR(25) NOT NULL,
    "monto_bs" DECIMAL(10,2) NOT NULL,
    "comprobante_url" VARCHAR(255),
    "estado" VARCHAR(25) NOT NULL DEFAULT 'PENDIENTE',
    "fecha_pago" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pagos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "depositos_garantia" (
    "id" SERIAL NOT NULL,
    "reserva_id" INTEGER NOT NULL,
    "turno_caja_id" INTEGER,
    "inspeccionado_por_id" INTEGER,
    "monto_recibido_bs" DECIMAL(10,2) NOT NULL,
    "estado" VARCHAR(30) NOT NULL DEFAULT 'PENDIENTE',
    "monto_retenido_bs" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "acta_inspeccion" TEXT,
    "fecha_resolucion" TIMESTAMPTZ,

    CONSTRAINT "depositos_garantia_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promociones" (
    "id" SERIAL NOT NULL,
    "codigo_cupon" VARCHAR(40) NOT NULL,
    "descripcion" VARCHAR(200),
    "tipo_descuento" VARCHAR(20) NOT NULL,
    "valor" DECIMAL(10,2) NOT NULL,
    "fecha_inicio" DATE NOT NULL,
    "fecha_fin" DATE NOT NULL,
    "limite_usos" INTEGER NOT NULL,
    "usos_actuales" INTEGER NOT NULL DEFAULT 0,
    "activo" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "promociones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "penalizaciones" (
    "id" SERIAL NOT NULL,
    "usuario_id" INTEGER NOT NULL,
    "reserva_id" INTEGER NOT NULL,
    "registrado_por_id" INTEGER NOT NULL,
    "motivo" VARCHAR(40) NOT NULL,
    "puntos_strike" INTEGER NOT NULL DEFAULT 1,
    "multa_bs" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "resuelta" BOOLEAN NOT NULL DEFAULT false,
    "fecha_registro" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "penalizaciones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notificaciones" (
    "id" SERIAL NOT NULL,
    "usuario_id" INTEGER NOT NULL,
    "reserva_id" INTEGER,
    "canal" VARCHAR(25) NOT NULL,
    "tipo" VARCHAR(35) NOT NULL,
    "mensaje" TEXT NOT NULL,
    "programada_para" TIMESTAMPTZ NOT NULL,
    "estado_envio" VARCHAR(25) NOT NULL DEFAULT 'PENDIENTE',
    "enviada_en" TIMESTAMPTZ,

    CONSTRAINT "notificaciones_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "roles_nombre_key" ON "roles"("nombre");

-- CreateIndex
CREATE UNIQUE INDEX "permisos_codigo_key" ON "permisos"("codigo");

-- CreateIndex
CREATE UNIQUE INDEX "usuarios_correo_key" ON "usuarios"("correo");

-- CreateIndex
CREATE INDEX "usuarios_rol_id_idx" ON "usuarios"("rol_id");

-- CreateIndex
CREATE INDEX "bitacora_auditoria_entidad_registro_id_idx" ON "bitacora_auditoria"("entidad", "registro_id");

-- CreateIndex
CREATE INDEX "bitacora_auditoria_creado_en_idx" ON "bitacora_auditoria"("creado_en");

-- CreateIndex
CREATE UNIQUE INDEX "tipos_espacio_nombre_key" ON "tipos_espacio"("nombre");

-- CreateIndex
CREATE INDEX "espacios_tipo_espacio_id_idx" ON "espacios"("tipo_espacio_id");

-- CreateIndex
CREATE INDEX "tarifas_espacio_id_vigente_idx" ON "tarifas"("espacio_id", "vigente");

-- CreateIndex
CREATE INDEX "bloqueos_mantenimiento_espacio_id_fecha_inicio_fecha_fin_idx" ON "bloqueos_mantenimiento"("espacio_id", "fecha_inicio", "fecha_fin");

-- CreateIndex
CREATE INDEX "combo_detalle_combo_id_idx" ON "combo_detalle"("combo_id");

-- CreateIndex
CREATE UNIQUE INDEX "reservas_codigo_reserva_key" ON "reservas"("codigo_reserva");

-- CreateIndex
CREATE UNIQUE INDEX "reservas_token_qr_key" ON "reservas"("token_qr");

-- CreateIndex
CREATE INDEX "reservas_estado_expira_hold_en_idx" ON "reservas"("estado", "expira_hold_en");

-- CreateIndex
CREATE INDEX "reservas_cliente_id_idx" ON "reservas"("cliente_id");

-- CreateIndex
CREATE INDEX "detalle_reservas_reserva_id_idx" ON "detalle_reservas"("reserva_id");

-- CreateIndex
CREATE INDEX "detalle_reservas_espacio_id_estado_bloque_idx" ON "detalle_reservas"("espacio_id", "estado_bloque");

-- CreateIndex
CREATE INDEX "reserva_servicios_reserva_id_idx" ON "reserva_servicios"("reserva_id");

-- CreateIndex
CREATE UNIQUE INDEX "contratos_reserva_id_key" ON "contratos"("reserva_id");

-- CreateIndex
CREATE UNIQUE INDEX "contratos_numero_contrato_key" ON "contratos"("numero_contrato");

-- CreateIndex
CREATE INDEX "turnos_caja_operador_id_estado_idx" ON "turnos_caja"("operador_id", "estado");

-- CreateIndex
CREATE INDEX "pagos_reserva_id_idx" ON "pagos"("reserva_id");

-- CreateIndex
CREATE INDEX "pagos_turno_caja_id_idx" ON "pagos"("turno_caja_id");

-- CreateIndex
CREATE UNIQUE INDEX "depositos_garantia_reserva_id_key" ON "depositos_garantia"("reserva_id");

-- CreateIndex
CREATE UNIQUE INDEX "promociones_codigo_cupon_key" ON "promociones"("codigo_cupon");

-- CreateIndex
CREATE INDEX "penalizaciones_usuario_id_resuelta_idx" ON "penalizaciones"("usuario_id", "resuelta");

-- CreateIndex
CREATE INDEX "notificaciones_estado_envio_programada_para_idx" ON "notificaciones"("estado_envio", "programada_para");

-- AddForeignKey
ALTER TABLE "rol_permiso" ADD CONSTRAINT "rol_permiso_rol_id_fkey" FOREIGN KEY ("rol_id") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rol_permiso" ADD CONSTRAINT "rol_permiso_permiso_id_fkey" FOREIGN KEY ("permiso_id") REFERENCES "permisos"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usuarios" ADD CONSTRAINT "usuarios_rol_id_fkey" FOREIGN KEY ("rol_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bitacora_auditoria" ADD CONSTRAINT "bitacora_auditoria_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "espacios" ADD CONSTRAINT "espacios_tipo_espacio_id_fkey" FOREIGN KEY ("tipo_espacio_id") REFERENCES "tipos_espacio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tarifas" ADD CONSTRAINT "tarifas_espacio_id_fkey" FOREIGN KEY ("espacio_id") REFERENCES "espacios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bloqueos_mantenimiento" ADD CONSTRAINT "bloqueos_mantenimiento_espacio_id_fkey" FOREIGN KEY ("espacio_id") REFERENCES "espacios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bloqueos_mantenimiento" ADD CONSTRAINT "bloqueos_mantenimiento_creado_por_id_fkey" FOREIGN KEY ("creado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "combo_detalle" ADD CONSTRAINT "combo_detalle_combo_id_fkey" FOREIGN KEY ("combo_id") REFERENCES "paquetes_combo"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "combo_detalle" ADD CONSTRAINT "combo_detalle_espacio_id_fkey" FOREIGN KEY ("espacio_id") REFERENCES "espacios"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "combo_detalle" ADD CONSTRAINT "combo_detalle_servicio_id_fkey" FOREIGN KEY ("servicio_id") REFERENCES "servicios_adicionales"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reservas" ADD CONSTRAINT "reservas_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reservas" ADD CONSTRAINT "reservas_creado_por_id_fkey" FOREIGN KEY ("creado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reservas" ADD CONSTRAINT "reservas_aprobado_por_id_fkey" FOREIGN KEY ("aprobado_por_id") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reservas" ADD CONSTRAINT "reservas_combo_id_fkey" FOREIGN KEY ("combo_id") REFERENCES "paquetes_combo"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reservas" ADD CONSTRAINT "reservas_promocion_id_fkey" FOREIGN KEY ("promocion_id") REFERENCES "promociones"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "detalle_reservas" ADD CONSTRAINT "detalle_reservas_reserva_id_fkey" FOREIGN KEY ("reserva_id") REFERENCES "reservas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "detalle_reservas" ADD CONSTRAINT "detalle_reservas_espacio_id_fkey" FOREIGN KEY ("espacio_id") REFERENCES "espacios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reserva_servicios" ADD CONSTRAINT "reserva_servicios_reserva_id_fkey" FOREIGN KEY ("reserva_id") REFERENCES "reservas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reserva_servicios" ADD CONSTRAINT "reserva_servicios_servicio_id_fkey" FOREIGN KEY ("servicio_id") REFERENCES "servicios_adicionales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contratos" ADD CONSTRAINT "contratos_reserva_id_fkey" FOREIGN KEY ("reserva_id") REFERENCES "reservas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contratos" ADD CONSTRAINT "contratos_emitido_por_id_fkey" FOREIGN KEY ("emitido_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "turnos_caja" ADD CONSTRAINT "turnos_caja_operador_id_fkey" FOREIGN KEY ("operador_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pagos" ADD CONSTRAINT "pagos_reserva_id_fkey" FOREIGN KEY ("reserva_id") REFERENCES "reservas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pagos" ADD CONSTRAINT "pagos_turno_caja_id_fkey" FOREIGN KEY ("turno_caja_id") REFERENCES "turnos_caja"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pagos" ADD CONSTRAINT "pagos_validado_por_id_fkey" FOREIGN KEY ("validado_por_id") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "depositos_garantia" ADD CONSTRAINT "depositos_garantia_reserva_id_fkey" FOREIGN KEY ("reserva_id") REFERENCES "reservas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "depositos_garantia" ADD CONSTRAINT "depositos_garantia_turno_caja_id_fkey" FOREIGN KEY ("turno_caja_id") REFERENCES "turnos_caja"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "depositos_garantia" ADD CONSTRAINT "depositos_garantia_inspeccionado_por_id_fkey" FOREIGN KEY ("inspeccionado_por_id") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "penalizaciones" ADD CONSTRAINT "penalizaciones_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "penalizaciones" ADD CONSTRAINT "penalizaciones_reserva_id_fkey" FOREIGN KEY ("reserva_id") REFERENCES "reservas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "penalizaciones" ADD CONSTRAINT "penalizaciones_registrado_por_id_fkey" FOREIGN KEY ("registrado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notificaciones" ADD CONSTRAINT "notificaciones_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notificaciones" ADD CONSTRAINT "notificaciones_reserva_id_fkey" FOREIGN KEY ("reserva_id") REFERENCES "reservas"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- =========================================================================
-- RESTRICCIONES AVANZADAS POSTGRESQL 17 — ALFONCOMPANI
-- Agregar al final de la migración inicial de Prisma antes de aplicarla.
-- =========================================================================

-- 1. Extensión requerida para combinar igualdad (=) y solapamiento (&&) en índices GiST
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- 2. Convertir rango_efectivo en columna generada automáticamente (STORED)
--    Así Prisma puede usar .create() normal sin SQL crudo y PostgreSQL calcula el rango siempre.
ALTER TABLE detalle_reservas
  DROP COLUMN IF EXISTS rango_efectivo;

ALTER TABLE detalle_reservas
  ADD COLUMN rango_efectivo tstzrange
  GENERATED ALWAYS AS (tstzrange(fecha_inicio, fecha_fin_con_buffer, '[)')) STORED NOT NULL;

-- 3. RNF-01: Imposibilidad estructural de reservas solapadas (incluyendo margen buffer)
ALTER TABLE detalle_reservas
  ADD CONSTRAINT no_solapamiento_espacio_activo
  EXCLUDE USING gist (
    espacio_id WITH =,
    rango_efectivo WITH &&
  )
  WHERE (estado_bloque IN ('HOLD', 'CONFIRMADA', 'EN_CURSO'));

-- 4. Integridad excluyente en combo_detalle (cada ítem apunta a un espacio O a un servicio)
ALTER TABLE combo_detalle
  ADD CONSTRAINT chk_combo_item_excluyente
  CHECK ((espacio_id IS NOT NULL) <> (servicio_id IS NOT NULL));

-- 5. RN-07: Garantizar a nivel de motor que un operador solo tenga 1 turno de caja ABIERTO
CREATE UNIQUE INDEX uq_turno_abierto_por_operador
  ON turnos_caja (operador_id)
  WHERE (estado = 'ABIERTO');