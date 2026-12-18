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

  let puedeReservar = $derived(
    Boolean(
      $authStore.usuario?.permisos?.includes(PermisoCodigo.CREAR_RESERVA),
    ),
  );

  let puedeMisReservas = $derived(
    Boolean(
      $authStore.usuario?.permisos?.includes(
        PermisoCodigo.VER_RESERVAS_PROPIAS,
      ),
    ),
  );

  let puedeRecepcion = $derived(
    Boolean(
      $authStore.usuario?.permisos?.includes(PermisoCodigo.VER_TODAS_RESERVAS),
    ),
  );

  let puedeCheckin = $derived(
    Boolean(
      $authStore.usuario?.permisos?.includes(PermisoCodigo.REALIZAR_CHECKIN),
    ),
  );

  let puedeExtensiones = $derived(
    Boolean(
      $authStore.usuario?.permisos?.includes(
        PermisoCodigo.APROBAR_EXTENSION_0030,
      ),
    ),
  );

  let puedeCaja = $derived(
    Boolean(
      $authStore.usuario?.permisos?.some((p) =>
        [
          PermisoCodigo.ABRIR_CAJA,
          PermisoCodigo.CERRAR_CAJA,
          PermisoCodigo.VALIDAR_PAGO_QR,
        ].includes(p as PermisoCodigo),
      ),
    ),
  );

  let puedeContratos = $derived(
    Boolean(
      $authStore.usuario?.permisos?.includes(PermisoCodigo.GESTIONAR_CONTRATOS),
    ),
  );

  let puedeGarantias = $derived(
    Boolean(
      $authStore.usuario?.permisos?.some((p) =>
        [
          PermisoCodigo.GESTIONAR_GARANTIAS,
          PermisoCodigo.INSPECCIONAR_GARANTIAS,
        ].includes(p as PermisoCodigo),
      ),
    ),
  );

  let puedePromociones = $derived(
    Boolean(
      $authStore.usuario?.permisos?.some((p) =>
        [
          PermisoCodigo.GESTIONAR_PROMOCIONES,
          PermisoCodigo.REGISTRAR_PENALIZACIONES,
        ].includes(p as PermisoCodigo),
      ),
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

    {#if !$authStore.usuario || puedeReservar}
      <a
        href="/reservas/nueva"
        class="px-4 py-2.5 rounded-md bg-slate-900 text-white text-sm font-medium hover:bg-slate-800"
      >
        Calendario y Nueva Reserva
      </a>
    {/if}

    {#if puedeMisReservas}
      <a
        href="/cliente/reservas"
        class="px-4 py-2.5 rounded-md border border-emerald-300 bg-emerald-50 text-emerald-900 text-sm font-medium hover:bg-emerald-100"
      >
        Mis Reservas y Pase QR
      </a>
    {/if}

    {#if puedeRecepcion}
      <a
        href="/recepcion/reservas"
        class="px-4 py-2.5 rounded-md border border-sky-300 bg-sky-50 text-sky-900 text-sm font-medium hover:bg-sky-100"
      >
        Agenda de Recepción
      </a>
    {/if}

    {#if puedeCheckin}
      <a
        href="/recepcion/checkin"
        class="px-4 py-2.5 rounded-md border border-cyan-300 bg-cyan-50 text-cyan-900 text-sm font-medium hover:bg-cyan-100"
      >
        Validación y Check-in QR
      </a>
    {/if}

    {#if puedeCaja}
      <a
        href="/recepcion/caja"
        class="px-4 py-2.5 rounded-md border border-emerald-400 bg-emerald-50 text-emerald-950 text-sm font-medium hover:bg-emerald-100"
      >
        Caja y Pagos QR
      </a>
    {/if}

    {#if puedeContratos}
      <a
        href="/recepcion/contratos"
        class="px-4 py-2.5 rounded-md border border-indigo-300 bg-indigo-50 text-indigo-900 text-sm font-medium hover:bg-indigo-100"
      >
        Contratos PDF
      </a>
    {/if}

    {#if puedeGarantias}
      <a
        href="/recepcion/garantias"
        class="px-4 py-2.5 rounded-md border border-teal-300 bg-teal-50 text-teal-900 text-sm font-medium hover:bg-teal-100"
      >
        Garantías e Inspección
      </a>
    {/if}

    {#if puedePromociones}
      <a
        href="/admin/promociones"
        class="px-4 py-2.5 rounded-md border border-rose-300 bg-rose-50 text-rose-900 text-sm font-medium hover:bg-rose-100"
      >
        Promociones y Strikes
      </a>
    {/if}

    {#if puedeExtensiones}
      <a
        href="/admin/extensiones"
        class="px-4 py-2.5 rounded-md border border-purple-300 bg-purple-50 text-purple-900 text-sm font-medium hover:bg-purple-100"
      >
        Extensiones &gt;00:30
      </a>
    {/if}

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
