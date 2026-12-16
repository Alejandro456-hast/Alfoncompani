# Reglas del Proyecto — AlfonCompani

1. **Fuente única de verdad:** Antes de escribir código, consulta siempre `SPEC.md`, `apps/api/prisma/schema.prisma` y `apps/api/prisma/custom_constraints.sql`.
2. **Base de datos intacta:** Respeta exactamente las **22 tablas** y nombres `snake_case` de `schema.prisma`. Nunca elimines `btree_gist`, `no_solapamiento_espacio_activo`, `chk_combo_item_excluyente` ni `uq_turno_abierto_por_operador`.
3. **Stack y herramientas:** Usa estrictamente `pnpm` (workspaces), TypeScript estricto, NestJS en `apps/api`, SvelteKit + Tailwind CSS en `apps/web` y PostgreSQL 17 vía Docker.
4. **Lógica primero, estilos después:** En cada Sprint implementa y prueba primero la base de datos, los servicios de NestJS, validaciones DTO, Swagger y la funcionalidad básica en SvelteKit antes de dedicar tiempo a diseño visual avanzado.
5. **Idioma y formato:** Todo texto de interfaz, respuestas de API, mensajes de validación y comentarios debe ir en español. Zona horaria `America/La_Paz` y montos en Bolivianos (`Bs`).
6. **Serialización de `BigInt`:** Al devolver registros de `bitacora_auditoria` (`id` tipo `BigInt`), serializa el `id` a `string` para evitar errores JSON en NestJS.
7. **Un Sprint a la vez:** Al terminar el Sprint actual, ejecuta migraciones, seed, pruebas y compilación (`pnpm build` / `pnpm test`), muestra un resumen de verificación y **detente** hasta recibir aprobación antes de empezar el siguiente Sprint.