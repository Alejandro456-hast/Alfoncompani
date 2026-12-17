<script lang="ts">
  import { onMount } from 'svelte';
  import { api, ApiError } from '$lib/api';
  import { authStore } from '$lib/stores/auth';
  import {
    PermisoCodigo,
    RolNombre,
    type BloqueoMantenimientoDto,
    type ConflictoReservaBloqueoDto,
    type EspacioDto,
  } from '@alfoncompani/shared';

  let espacios = $state<EspacioDto[]>([]);
  let bloqueos = $state<BloqueoMantenimientoDto[]>([]);
  let cargando = $state(false);
  let soloActivos = $state(false);
  let filtroEspacioId = $state('');

  let espacioId = $state<number>(1);
  let motivo = $state('');
  let fechaInicioLocal = $state('2026-12-22T08:00');
  let fechaFinLocal = $state('2026-12-22T12:00');
  let enviando = $state(false);

  let mensajeExito = $state<string | null>(null);
  let mensajeError = $state<string | null>(null);
  let alertasConflictos = $state<ConflictoReservaBloqueoDto[]>([]);

  let puedeConsultar = $derived(
    Boolean(
      $authStore.usuario &&
        [
          RolNombre.ADMIN,
          RolNombre.MANTENIMIENTO,
          RolNombre.RECEPCION,
        ].includes($authStore.usuario.rol as RolNombre),
    ),
  );

  let puedeGestionar = $derived(
    Boolean(
      $authStore.usuario?.permisos?.includes(PermisoCodigo.GESTIONAR_BLOQUEOS),
    ),
  );

  let puedeGestionarEspacios = $derived(
    Boolean(
      $authStore.usuario?.permisos?.includes(PermisoCodigo.GESTIONAR_ESPACIOS),
    ),
  );

  let espaciosCerradosGeneral = $derived(
    espacios.filter((e) => e.estado !== 'DISPONIBLE'),
  );

  function formatearFecha(iso: string): string {
    return new Date(iso).toLocaleString('es-BO', {
      timeZone: 'America/La_Paz',
      dateStyle: 'short',
      timeStyle: 'short',
    });
  }

  async function cargarDatos() {
    const token = $authStore.token;
    if (!token || !puedeConsultar) return;

    cargando = true;
    try {
      const [espData, bloqData] = await Promise.all([
        api.listarEspacios(),
        api.listarBloqueos(token, {
          espacioId: filtroEspacioId ? Number(filtroEspacioId) : undefined,
          soloActivos,
        }),
      ]);
      espacios = espData;
      bloqueos = bloqData;
      if (espData.length > 0 && !espData.some((e) => e.id === espacioId)) {
        espacioId = espData[0].id;
      }
    } catch (err) {
      mensajeError =
        err instanceof ApiError ? err.message : 'No se pudieron cargar los bloqueos.';
    } finally {
      cargando = false;
    }
  }

  async function registrarBloqueo(event: SubmitEvent) {
    event.preventDefault();
    if (enviando) return;
    const token = $authStore.token;
    if (!token) return;

    mensajeExito = null;
    mensajeError = null;
    alertasConflictos = [];
    enviando = true;

    try {
      const res = await api.crearBloqueo(
        {
          espacioId: Number(espacioId),
          motivo,
          fechaInicio: `${fechaInicioLocal}:00-04:00`,
          fechaFin: `${fechaFinLocal}:00-04:00`,
        },
        token,
      );
      motivo = '';
      mensajeExito = res.mensaje;
      alertasConflictos = res.conflictosReservas;
      await cargarDatos();
    } catch (err) {
      mensajeError =
        err instanceof ApiError
          ? `[HTTP ${err.status}] ${err.message}`
          : 'Error al crear el bloqueo.';
    } finally {
      enviando = false;
    }
  }

  async function levantarBloqueo(id: number) {
    const token = $authStore.token;
    if (!token) return;

    mensajeExito = null;
    mensajeError = null;

    try {
      const res = await api.desactivarBloqueo(id, token);
      mensajeExito = res.mensaje;
      await cargarDatos();
    } catch (err) {
      mensajeError =
        err instanceof ApiError ? err.message : 'Error al desactivar el bloqueo.';
    }
  }

  async function rehabilitarEspacioGeneral(id: number, nombre: string) {
    const token = $authStore.token;
    if (!token) return;

    mensajeExito = null;
    mensajeError = null;

    try {
      await api.cambiarEstadoEspacio(id, 'DISPONIBLE', token);
      mensajeExito = `El espacio "${nombre}" volvió a estado DISPONIBLE en el catálogo general.`;
      await cargarDatos();
    } catch (err) {
      mensajeError =
        err instanceof ApiError
          ? err.message
          : 'No se pudo cambiar el estado general del espacio.';
    }
  }

  onMount(() => {
    void cargarDatos();
  });
</script>

<div class="space-y-6">
  <header class="space-y-1">
    <h1 class="text-xl font-bold text-slate-900">
      Bloqueos Operativos por Mantenimiento
    </h1>
    <p class="text-xs text-slate-500">
      Programación de cierres preventivos o correctivos con alerta automática de solapamiento sobre
      <code>detalle_reservas.rango_efectivo</code>.
    </p>
  </header>

  {#if !$authStore.token || !puedeConsultar}
    <div class="bg-amber-50 border border-amber-200 rounded-lg p-5 text-sm text-amber-900 space-y-2">
      <p class="font-semibold">Acceso restringido a personal operativo.</p>
      <p>
        Inicia sesión con una cuenta de <code>MANTENIMIENTO</code>, <code>ADMIN</code> o
        <code>RECEPCION</code>.
      </p>
      <a href="/login" class="inline-block underline font-medium">Ir a Iniciar Sesión</a>
    </div>
  {:else}
    {#if mensajeExito}
      <div class="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm">
        {mensajeExito}
      </div>
    {/if}
    {#if mensajeError}
      <div class="p-3 rounded-md bg-red-50 border border-red-200 text-red-800 text-sm">
        {mensajeError}
      </div>
    {/if}

    {#if alertasConflictos.length > 0}
      <div
        role="alert"
        class="p-4 rounded-lg bg-amber-50 border-2 border-amber-400 text-amber-950 space-y-2 text-xs"
      >
        <div class="font-bold text-sm">
          Alerta Operativa: {alertasConflictos.length} reserva(s) activa(s) coinciden con el bloqueo
        </div>
        <ul class="space-y-1.5">
          {#each alertasConflictos as c}
            <li class="bg-white p-2.5 rounded border border-amber-200">
              <div>
                <strong>Código {c.codigoReserva}</strong> · Estado:
                <code>{c.estadoReserva}</code>
              </div>
              <div>
                Horario con buffer: {formatearFecha(c.fechaInicio)} → {formatearFecha(c.fechaFinConBuffer)}
              </div>
              <div>
                Cliente: {c.cliente.nombreCompleto} ({c.cliente.telefono} · {c.cliente.correo})
              </div>
            </li>
          {/each}
        </ul>
      </div>
    {/if}

    <!-- Estado general de espacios (MANTENIMIENTO o INACTIVO desde Infraestructura) -->
    <section class="bg-white border border-slate-200 rounded-lg p-4 space-y-3 text-xs">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 class="text-sm font-bold text-slate-900">
            1. Espacios con Cierre General Indefinido ({espaciosCerradosGeneral.length})
          </h2>
          <p class="text-slate-500 mt-0.5">
            Refleja los espacios cuyo estado general fue cambiado a <code>MANTENIMIENTO</code> (cierre
            total sin fecha fin) o <code>INACTIVO</code> (fuera de catálogo) en
            <strong>Infraestructura → Espacios</strong>.
          </p>
        </div>
      </div>

      {#if espaciosCerradosGeneral.length === 0}
        <p class="text-emerald-700 font-medium">
          Todos los espacios tienen estado general DISPONIBLE (solo aplican los bloqueos por
          fecha/hora de la tabla inferior).
        </p>
      {:else}
        <div class="grid sm:grid-cols-2 gap-2.5">
          {#each espaciosCerradosGeneral as espCerrado}
            <div class="flex items-center justify-between gap-3 p-3 rounded-md border {espCerrado.estado === 'MANTENIMIENTO'
              ? 'bg-amber-50 border-amber-300 text-amber-950'
              : 'bg-slate-100 border-slate-300 text-slate-800'}">
              <div>
                <div class="font-bold text-sm">{espCerrado.nombre}</div>
                <div class="mt-0.5">
                  Estado general:
                  <span class="font-semibold">{espCerrado.estado}</span>
                  {espCerrado.estado === 'MANTENIMIENTO'
                    ? '(Cerrado en todas las fechas)'
                    : '(Oculto del catálogo público)'}
                </div>
              </div>
              {#if puedeGestionarEspacios}
                <button
                  type="button"
                  onclick={() => rehabilitarEspacioGeneral(espCerrado.id, espCerrado.nombre)}
                  class="px-2.5 py-1.5 rounded bg-slate-900 text-white font-semibold hover:bg-slate-800 shrink-0"
                >
                  Pasar a DISPONIBLE
                </button>
              {/if}
            </div>
          {/each}
        </div>
      {/if}
    </section>

    {#if puedeGestionar}
      <form
        onsubmit={registrarBloqueo}
        class="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
      >
        <h2 class="text-sm font-bold text-slate-900">
          2. Programar Bloqueo Puntual por Fecha y Hora
        </h2>
        <div class="grid sm:grid-cols-3 gap-3 text-xs">
          <div>
            <label for="blq-espacio" class="block font-medium mb-1">Espacio</label>
            <select
              id="blq-espacio"
              bind:value={espacioId}
              class="w-full px-2.5 py-1.5 border border-slate-300 rounded"
            >
              {#each espacios as e}
                <option value={e.id}>{e.nombre}</option>
              {/each}
            </select>
          </div>
          <div>
            <label for="blq-ini" class="block font-medium mb-1">Inicio (America/La_Paz)</label>
            <input
              id="blq-ini"
              type="datetime-local"
              bind:value={fechaInicioLocal}
              required
              class="w-full px-2.5 py-1.5 border border-slate-300 rounded"
            />
          </div>
          <div>
            <label for="blq-fin" class="block font-medium mb-1">Fin (America/La_Paz)</label>
            <input
              id="blq-fin"
              type="datetime-local"
              bind:value={fechaFinLocal}
              required
              class="w-full px-2.5 py-1.5 border border-slate-300 rounded"
            />
          </div>
          <div class="sm:col-span-3">
            <label for="blq-motivo" class="block font-medium mb-1">Motivo del bloqueo</label>
            <input
              id="blq-motivo"
              type="text"
              bind:value={motivo}
              required
              maxlength="200"
              placeholder="Ej. Mantenimiento de iluminación y limpieza profunda"
              class="w-full px-2.5 py-1.5 border border-slate-300 rounded"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={enviando}
          class="px-4 py-2 rounded bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50"
        >
          {enviando ? 'Registrando...' : 'Registrar Bloqueo Operativo'}
        </button>
      </form>
    {/if}

    <section class="space-y-3">
      <div class="flex flex-wrap items-center gap-3 text-xs">
        <select
          aria-label="Filtrar bloqueos por espacio"
          bind:value={filtroEspacioId}
          onchange={cargarDatos}
          class="px-2.5 py-1.5 border border-slate-300 rounded bg-white"
        >
          <option value="">Todos los espacios</option>
          {#each espacios as e}
            <option value={String(e.id)}>{e.nombre}</option>
          {/each}
        </select>

        <label class="flex items-center gap-1.5">
          <input type="checkbox" bind:checked={soloActivos} onchange={cargarDatos} />
          <span>Solo bloqueos activos</span>
        </label>
      </div>

      <div class="bg-white border border-slate-200 rounded-lg overflow-x-auto">
        <table class="w-full text-xs text-left">
          <thead class="bg-slate-100 text-slate-700">
            <tr>
              <th class="p-3">ID</th>
              <th class="p-3">Espacio</th>
              <th class="p-3">Motivo</th>
              <th class="p-3">Inicio → Fin</th>
              <th class="p-3">Registrado por</th>
              <th class="p-3">Estado / Acción</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-200">
            {#if cargando}
              <tr>
                <td colspan="6" class="p-4 text-slate-500">Cargando bloqueos...</td>
              </tr>
            {:else if bloqueos.length === 0}
              <tr>
                <td colspan="6" class="p-4 text-slate-500">No hay bloqueos registrados.</td>
              </tr>
            {:else}
              {#each bloqueos as b}
                <tr>
                  <td class="p-3">{b.id}</td>
                  <td class="p-3 font-semibold">{b.espacioNombre ?? `#${b.espacioId}`}</td>
                  <td class="p-3">{b.motivo}</td>
                  <td class="p-3">
                    {formatearFecha(b.fechaInicio)} → {formatearFecha(b.fechaFin)}
                  </td>
                  <td class="p-3">{b.creadoPorNombre ?? `#${b.creadoPorId}`}</td>
                  <td class="p-3">
                    {#if b.activo}
                      <div class="flex items-center gap-2">
                        <span class="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-semibold">
                          BLOQUEO ACTIVO
                        </span>
                        {#if puedeGestionar}
                          <button
                            type="button"
                            onclick={() => levantarBloqueo(b.id)}
                            class="text-red-700 font-medium underline hover:text-red-900"
                          >
                            Finalizar / Levantar
                          </button>
                        {/if}
                      </div>
                    {:else}
                      <span class="px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                        LEVANTADO (HISTÓRICO)
                      </span>
                    {/if}
                  </td>
                </tr>
              {/each}
            {/if}
          </tbody>
        </table>
      </div>
    </section>
  {/if}
</div>
