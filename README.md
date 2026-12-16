# Plataforma Web Integral AlfonCompani

Sistema web transaccional *Mobile-First* para la gestión integral del complejo privado deportivo y de eventos **AlfonCompani** (Mallasilla, La Paz, Bolivia).

- **Zona horaria:** `America/La_Paz` (`UTC-4`)
- **Moneda:** Bolivianos (`Bs`, `NUMERIC(10,2)`)
- **Stack:** Monorepo `pnpm` · NestJS + Prisma + PostgreSQL 17 (`btree_gist`) · SvelteKit + Tailwind CSS

## Requisitos previos

- Node.js LTS (20+)
- `pnpm`
- Docker Desktop (para PostgreSQL 17)

## Puesta en marcha local

```powershell
# 1. Instalar dependencias del monorepo
pnpm install

# 2. Levantar PostgreSQL 17 (TZ=America/La_Paz)
pnpm db:up

# 3. Aplicar migraciones (incluyendo restricciones custom de PostgreSQL) y cargar datos iniciales
pnpm db:migrate
pnpm db:seed

# 4. Compilar paquete compartido, API y Web
pnpm build

# 5. Ejecutar pruebas (unitarias + e2e)
pnpm test

# 6. Iniciar servidores en modo desarrollo
pnpm dev
```

- **Base de datos PostgreSQL 17 (Docker):** puerto por defecto `5432` (en este entorno local configurado en `.env` con `POSTGRES_PORT=5433` para convivir con `postgresql-x64-19` en `5432`)
- **Backend API:** `http://localhost:3000/api`
- **Documentación Swagger:** `http://localhost:3000/api/docs`
- **Frontend SvelteKit:** `http://localhost:5173`

## Cuentas de prueba (solo entorno local)

> Cargadas automáticamente por `apps/api/prisma/seed.ts` (contraseñas cifradas con `bcrypt`).

| Rol | Correo | Contraseña |
| :--- | :--- | :--- |
| `ADMIN` | `admin@alfoncompani.bo` | `Admin2026!` |
| `RECEPCION` | `recepcion@alfoncompani.bo` | `Recepcion2026!` |
| `MANTENIMIENTO` | `mantenimiento@alfoncompani.bo` | `Mant2026!` |
| `CLIENTE` | `cliente@alfoncompani.bo` | `Cliente2026!` |
