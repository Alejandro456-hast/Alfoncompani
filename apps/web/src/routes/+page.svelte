<script lang="ts">
  import { authStore } from '$lib/stores/auth';
  import { PermisoCodigo, RolNombre } from '@alfoncompani/shared';

  let puedeInfra = $derived(
    Boolean(
      $authStore.usuario?.permisos?.some((p) =>
        [
          PermisoCodigo.GESTIONAR_ESPACIOS,
          PermisoCodigo.GESTIONAR_TARIFAS,
          PermisoCodigo.GESTIONAR_SERVICIOS,
          PermisoCodigo.GESTIONAR_COMBOS,
        ].includes(p as PermisoCodigo),
      ),
    ),
  );

  let puedeBloqueos = $derived(
    Boolean(
      $authStore.usuario &&
        ([
          RolNombre.ADMIN,
          RolNombre.MANTENIMIENTO,
          RolNombre.RECEPCION,
        ].includes($authStore.usuario.rol as RolNombre) ||
          $authStore.usuario.permisos?.includes(
            PermisoCodigo.GESTIONAR_BLOQUEOS,
          )),
    ),
  );
</script>

<section class="bg-white border border-slate-200 rounded-lg p-6 shadow-sm space-y-4">
  <div class="space-y-1">
    <span class="text-xs font-semibold uppercase tracking-wider text-emerald-700">
      Complejo Deportivo y de Eventos · Mallasilla
    </span>
    <h1 class="text-xl sm:text-2xl font-bold text-slate-900">
      Plataforma Web Integral AlfonCompani
    </h1>
    <p class="text-sm text-slate-600">
      Consulta nuestros 3 salones de eventos (con balcones privados y cocina auxiliar), cocina
      principal de catering, 3 canchas competitivas y patio multifuncional, y cotiza tu evento o
      entrenamiento en línea en Bolivianos (<code>Bs</code>).
    </p>
  </div>

  <div class="flex flex-wrap gap-3 pt-2">
    <a
      href="/espacios"
      class="px-4 py-2.5 rounded-md bg-emerald-700 text-white text-sm font-medium hover:bg-emerald-800"
    >
      Explorar Espacios y Cotizador
    </a>

    {#if puedeInfra}
      <a
        href="/admin/infraestructura"
        class="px-4 py-2.5 rounded-md bg-slate-900 text-white text-sm font-medium hover:bg-slate-800"
      >
        Panel Admin Infraestructura
      </a>
    {/if}

    {#if puedeBloqueos}
      <a
        href="/mantenimiento/bloqueos"
        class="px-4 py-2.5 rounded-md border border-amber-300 bg-amber-50 text-amber-900 text-sm font-medium hover:bg-amber-100"
      >
        Bloqueos de Mantenimiento
      </a>
    {/if}

    {#if !$authStore.token}
      <a
        href="/login"
        class="px-4 py-2.5 rounded-md border border-slate-300 text-slate-800 text-sm font-medium hover:bg-slate-100"
      >
        Iniciar Sesión
      </a>
      <a
        href="/registro"
        class="px-4 py-2.5 rounded-md border border-slate-300 text-slate-800 text-sm font-medium hover:bg-slate-100"
      >
        Registrar Cliente
      </a>
    {:else}
      <a
        href="/sesion"
        class="px-4 py-2.5 rounded-md border border-slate-300 text-slate-800 text-sm font-medium hover:bg-slate-100"
      >
        Mi Sesión ({$authStore.usuario?.rol ?? 'Activa'})
      </a>
    {/if}
  </div>
</section>
