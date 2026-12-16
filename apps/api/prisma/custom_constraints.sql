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