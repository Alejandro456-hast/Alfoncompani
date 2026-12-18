<script lang="ts">
  import { onMount } from 'svelte';
  import { api, ApiError } from '$lib/api';
  import { authStore } from '$lib/stores/auth';
  import { PermisoCodigo, type ReservaDto } from '@alfoncompani/shared';

  let solicitudes = $state<ReservaDto[]>([]);
  let cargando = $state(false);
  let procesandoId = $state<number | null>(null);

  let recargosExtra = $state<Record<number, number>>({});
  let notasAcuerdo = $state<Record<number, string>>({});
  let motivosRechazo = $state<Record<number, string>>({});

  let mensajeExito = $state<string | null>(null);
  let mensajeError = $state<string | null>(null);

  let puedeAprobar = $derived(
    Boolean(
      $authStore.usuario?.permisos?.includes(
        PermisoCodigo.APROBAR_EXTENSION_0030,
      ),
    ),
  );

  function formatearFechaHora(iso: string): string {
    return new Date(iso).toLocaleString('es-BO', {
      timeZone: 'America/La_Paz',
      dateStyle: 'short',
      timeStyle: 'short',
    });
  }

  async function cargarSolicitudes() {
    const token = $authStore.token;
    if (!token || !puedeAprobar) return;
    cargando = true;
    mensajeError = null;
    try {
      solicitudes = await api.listarExtensionesPendientes(token);
    } catch (err) {
      mensajeError =
        err instanceof ApiError
          ? err.message
          : 'No se pudieron cargar las solicitudes >00:30.';
    } finally {
      cargando = false;
    }
  }

  async function aprobar(sol: ReservaDto) {
    const token = $authStore.token;
    if (!token || procesandoId !== null) return;
    procesandoId = sol.id;
    mensajeExito = null;
    mensajeError = null;

    const recargo = Number(recargosExtra[sol.id] ?? 0);
    const nota = notasAcuerdo[sol.id]?.trim() || undefined;

    try {
      const aprobada = await api.aprobarExtensionReserva(
        sol.id,
        {
          recargoExtraBs: Number.isNaN(recargo) ? 0 : recargo,
          notaAcuerdo: nota,
        },
        token,
      );
      mensajeExito = `Solicitud ${aprobada.codigoReserva} aprobada con éxito (nuevo total: ${aprobada.totalBs.toFixed(2)} Bs). Pasó a HOLD por 15 minutos.`;
      await cargarSolicitudes();
    } catch (err) {
      mensajeError =
        err instanceof ApiError
          ? `[HTTP ${err.status}] ${err.message}`
          : 'Error al aprobar la extensión horaria.';
    } finally {
      procesandoId = null;
    }
  }

  async function rechazar(sol: ReservaDto) {
    const token = $authStore.token;
    if (!token || procesandoId !== null) return;

    const motivo = motivosRechazo[sol.id]?.trim();
    if (!motivo) {
      mensajeError = `Ingresa un motivo obligatorio para rechazar la solicitud ${sol.codigoReserva}.`;
      return;
    }

    procesandoId = sol.id;
    mensajeExito = null;
    mensajeError = null;

    try {
      await api.rechazarExtensionReserva(sol.id, motivo, token);
      mensajeExito = `Solicitud ${sol.codigoReserva} rechazada y registrada en auditoría sin bloquear horarios.`;
      await cargarSolicitudes();
    } catch (err) {
      mensajeError =
        err instanceof ApiError
          ? `[HTTP ${err.status}] ${err.message}`
          : 'Error al rechazar la solicitud.';
    } finally {
      procesandoId = null;
    }
  }

  onMount(() => {
    void cargarSolicitudes();
  });
</script>

<div class="space-y-6">
  <header class="flex flex-wrap items-center justify-between gap-3">
    <div class="space-y-1">
      <h1 class="text-xl sm:text-2xl font-bold text-slate-900">
        Bandeja Administrativa de Extensiones Extraordinarias (&gt;00:30)
      </h1>
      <p class="text-xs text-slate-600">
        Regla RN-02 (HU-11): las solicitudes en <code>PEND_APROB_ADMIN</code> no bloquean el
        calendario hasta que Administración confirme el acuerdo y las habilite en <code>HOLD</code>
        por 15 minutos.
      </p>
    </div>

    <button
      type="button"
      onclick={cargarSolicitudes}
      class="px-3.5 py-2 rounded-md border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-100"
    >
      Actualizar Bandeja
    </button>
  </header>

  {#if !$authStore.token || !puedeAprobar}
    <div class="p-5 rounded-lg bg-amber-50 border border-amber-200 text-amber-950 text-sm space-y-2">
      <p class="font-semibold">
        Acceso exclusivo para Administración (<code>aprobar_extension_0030</code>).
      </p>
      <a href="/login" class="inline-block underline font-medium">Iniciar Sesión</a>
    </div>
  {:else}
    {#if mensajeExito}
      <div class="p-3.5 rounded-md bg-emerald-50 border border-emerald-300 text-emerald-950 text-xs font-semibold">
        {mensajeExito}
      </div>
    {/if}
    {#if mensajeError}
      <div
        role="alert"
        class="p-3.5 rounded-md bg-red-50 border border-red-300 text-red-900 text-xs font-semibold"
      >
        {mensajeError}
      </div>
    {/if}

    {#if cargando}
      <div class="p-6 bg-white border border-slate-200 rounded-lg text-xs text-slate-500">
        Consultando solicitudes pendientes...
      </div>
    {:else if solicitudes.length === 0}
      <div class="p-6 bg-white border border-slate-200 rounded-lg text-sm text-slate-600">
        No existen solicitudes de extensión <code>&gt;00:30</code> pendientes de aprobación en este
        momento.
      </div>
    {:else}
      <div class="space-y-4">
        {#each solicitudes as sol (sol.id)}
          <article class="bg-white border-2 border-amber-300 rounded-lg p-5 shadow-sm space-y-4">
            <div class="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3">
              <div>
                <span class="px-2 py-0.5 rounded bg-amber-200 text-amber-950 text-xs font-bold">
                  PEND_APROB_ADMIN · EXTENSIÓN &gt;00:30
                </span>
                <h2 class="text-base font-bold text-slate-900 mt-1">
                  Código <code>{sol.codigoReserva}</code> — {sol.cliente.nombreCompleto}
                </h2>
                <p class="text-xs text-slate-600">
                  CI/NIT: {sol.cliente.ciNit} · Tel.: {sol.cliente.telefono} · {sol.cliente.correo}
                </p>
              </div>

              <div class="text-right text-xs">
                <span class="text-slate-500 block">Total cotizado (incluye EXTRA_0030):</span>
                <strong class="text-lg text-slate-900">{sol.totalBs.toFixed(2)} Bs</strong>
              </div>
            </div>

            <div class="space-y-1 text-xs text-slate-700">
              <div class="font-bold text-slate-900">Bloques solicitados:</div>
              <ul class="list-disc list-inside">
                {#each sol.detalles as det}
                  <li>
                    <strong>{det.espacioNombre}</strong>:
                    {formatearFechaHora(det.fechaInicio)} → {formatearFechaHora(det.fechaFin)}
                    (con buffer hasta {formatearFechaHora(det.fechaFinConBuffer)}) —
                    {det.subtotalBs.toFixed(2)} Bs
                  </li>
                {/each}
              </ul>
            </div>

            <div class="grid md:grid-cols-2 gap-4 pt-2 border-t border-slate-100 text-xs">
              <!-- APROBAR -->
              <div class="p-3.5 rounded-md bg-emerald-50 border border-emerald-200 space-y-2.5">
                <div class="font-bold text-emerald-950">
                  Opción A: Aprobar Extensión y Activar HOLD (15 min)
                </div>
                <div class="grid sm:grid-cols-2 gap-2">
                  <div>
                    <label for={`rec-${sol.id}`} class="block font-medium mb-1">
                      Recargo adicional pactado (Bs)
                    </label>
                    <input
                      id={`rec-${sol.id}`}
                      type="number"
                      min="0"
                      step="0.01"
                      value={recargosExtra[sol.id] ?? 0}
                      oninput={(e) => {
                        const v = Number((e.currentTarget as HTMLInputElement).value);
                        recargosExtra[sol.id] = Number.isNaN(v) ? 0 : v;
                      }}
                      class="w-full px-2.5 py-1.5 border border-emerald-300 rounded bg-white"
                    />
                  </div>
                  <div>
                    <label for={`nota-${sol.id}`} class="block font-medium mb-1">
                      Nota del acuerdo (opcional)
                    </label>
                    <input
                      id={`nota-${sol.id}`}
                      type="text"
                      placeholder="Ej. Seguridad nocturna incluida"
                      value={notasAcuerdo[sol.id] ?? ''}
                      oninput={(e) => {
                        notasAcuerdo[sol.id] = (e.currentTarget as HTMLInputElement).value;
                      }}
                      class="w-full px-2.5 py-1.5 border border-emerald-300 rounded bg-white"
                    />
                  </div>
                </div>
                <button
                  type="button"
                  disabled={procesandoId === sol.id}
                  onclick={() => aprobar(sol)}
                  class="px-4 py-2 rounded bg-emerald-700 text-white font-bold hover:bg-emerald-800 disabled:opacity-50"
                >
                  {procesandoId === sol.id ? 'Aprobando...' : 'Aprobar y Habilitar HOLD'}
                </button>
              </div>

              <!-- RECHAZAR -->
              <div class="p-3.5 rounded-md bg-rose-50 border border-rose-200 space-y-2.5">
                <div class="font-bold text-rose-950">
                  Opción B: Rechazar Solicitud (con motivo obligatorio)
                </div>
                <div>
                  <label for={`mot-${sol.id}`} class="block font-medium mb-1">
                    Motivo del rechazo
                  </label>
                  <input
                    id={`mot-${sol.id}`}
                    type="text"
                    placeholder="Ej. Sin personal operativo de madrugada disponible"
                    value={motivosRechazo[sol.id] ?? ''}
                    oninput={(e) => {
                      motivosRechazo[sol.id] = (e.currentTarget as HTMLInputElement).value;
                    }}
                    class="w-full px-2.5 py-1.5 border border-rose-300 rounded bg-white"
                  />
                </div>
                <button
                  type="button"
                  disabled={procesandoId === sol.id}
                  onclick={() => rechazar(sol)}
                  class="px-4 py-2 rounded bg-rose-700 text-white font-bold hover:bg-rose-800 disabled:opacity-50"
                >
                  {procesandoId === sol.id ? 'Rechazando...' : 'Rechazar Solicitud'}
                </button>
              </div>
            </div>
          </article>
        {/each}
      </div>
    {/if}
  {/if}
</div>
