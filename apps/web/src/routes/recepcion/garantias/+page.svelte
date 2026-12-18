<script lang="ts">
  import { onMount } from 'svelte';
  import { api, ApiError } from '$lib/api';
  import { authStore } from '$lib/stores/auth';
  import {
    MetodoPago,
    PermisoCodigo,
    type DepositoGarantiaDto,
    type ReservaDto,
  } from '@alfoncompani/shared';

  let garantias = $state<DepositoGarantiaDto[]>([]);
  let reservasPendientesGarantia = $state<ReservaDto[]>([]);
  let cargando = $state(false);
  let filtroEstado = $state('');

  // Recepción de garantía (RECEPCION / ADMIN)
  let reservaIdRecibir = $state<number>(0);
  let montoRecibidoBs = $state<number>(800);
  let metodoRecepcion = $state<string>(MetodoPago.EFECTIVO);
  let observacionRecepcion = $state('');
  let procesando = $state(false);

  // Inspección (MANTENIMIENTO / ADMIN)
  let obsInspeccion = $state<Record<number, string>>({});
  let huboDanosMap = $state<Record<number, boolean>>({});
  let descuentoSugeridoMap = $state<Record<number, number>>({});

  // Liquidación (RECEPCION / ADMIN)
  let retenidoLiquidarMap = $state<Record<number, number>>({});
  let metodoDevolucionMap = $state<Record<number, string>>({});
  let obsLiquidarMap = $state<Record<number, string>>({});

  let mensajeExito = $state<string | null>(null);
  let mensajeError = $state<string | null>(null);

  let puedeGestionar = $derived(
    Boolean(
      $authStore.usuario?.permisos?.includes(PermisoCodigo.GESTIONAR_GARANTIAS),
    ),
  );
  let puedeInspeccionar = $derived(
    Boolean(
      $authStore.usuario?.permisos?.includes(
        PermisoCodigo.INSPECCIONAR_GARANTIAS,
      ),
    ),
  );
  let tieneAcceso = $derived(puedeGestionar || puedeInspeccionar);

  async function cargarDatos() {
    const token = $authStore.token;
    if (!token || !tieneAcceso) return;
    cargando = true;
    try {
      const garData = await api.listarGarantias(
        token,
        filtroEstado || undefined,
      );
      garantias = garData;
      for (const g of garData) {
        if (retenidoLiquidarMap[g.id] === undefined) {
          retenidoLiquidarMap[g.id] = g.montoRetenidoBs;
        }
        if (!metodoDevolucionMap[g.id]) {
          metodoDevolucionMap[g.id] = MetodoPago.EFECTIVO;
        }
      }

      if (puedeGestionar) {
        const todas = await api.listarTodasReservas(token);
        const sinGarantia = todas.filter(
          (r) =>
            r.montoGarantiaBs > 0 &&
            !['CANCELADA', 'EXPIRADA', 'NO_SHOW'].includes(r.estado) &&
            (!r.garantiaResumen || r.garantiaResumen.estado === 'PENDIENTE'),
        );
        reservasPendientesGarantia = sinGarantia;
        if (
          sinGarantia.length > 0 &&
          !sinGarantia.some((r) => r.id === reservaIdRecibir)
        ) {
          reservaIdRecibir = sinGarantia[0].id;
          montoRecibidoBs = sinGarantia[0].montoGarantiaBs;
        }
      }
    } catch (err) {
      mensajeError =
        err instanceof ApiError
          ? err.message
          : 'No se pudieron cargar los depósitos de garantía.';
    } finally {
      cargando = false;
    }
  }

  async function recibirGarantia(event: SubmitEvent) {
    event.preventDefault();
    const token = $authStore.token;
    if (!token || !reservaIdRecibir || procesando) return;
    procesando = true;
    mensajeExito = null;
    mensajeError = null;
    try {
      const res = await api.registrarGarantia(
        {
          reservaId: Number(reservaIdRecibir),
          montoRecibidoBs: Number(montoRecibidoBs),
          metodo: metodoRecepcion,
          observacion: observacionRecepcion.trim() || undefined,
        },
        token,
      );
      observacionRecepcion = '';
      mensajeExito = `Depósito de garantía de ${res.montoRecibidoBs.toFixed(2)} Bs recibido para ${res.codigoReserva}.`;
      await cargarDatos();
    } catch (err) {
      mensajeError =
        err instanceof ApiError
          ? `[HTTP ${err.status}] ${err.message}`
          : 'Error al registrar la recepción de garantía.';
    } finally {
      procesando = false;
    }
  }

  async function guardarInspeccion(g: DepositoGarantiaDto) {
    const token = $authStore.token;
    if (!token || procesando) return;
    const obs = obsInspeccion[g.id]?.trim();
    if (!obs) {
      mensajeError = `Ingresa las observaciones del Acta de Inspección para ${g.codigoReserva}.`;
      return;
    }
    procesando = true;
    mensajeExito = null;
    mensajeError = null;
    try {
      const huboDanos = Boolean(huboDanosMap[g.id]);
      const montoDescontadoBs = huboDanos
        ? Number(descuentoSugeridoMap[g.id] ?? 0)
        : 0;
      await api.inspeccionarGarantia(
        g.id,
        { observaciones: obs, huboDanos, montoDescontadoBs },
        token,
      );
      mensajeExito = `Acta de Inspección registrada para ${g.codigoReserva}. Lista para liquidación en Recepción.`;
      await cargarDatos();
    } catch (err) {
      mensajeError =
        err instanceof ApiError
          ? `[HTTP ${err.status}] ${err.message}`
          : 'Error al registrar el Acta de Inspección.';
    } finally {
      procesando = false;
    }
  }

  async function ejecutarLiquidacion(g: DepositoGarantiaDto) {
    const token = $authStore.token;
    if (!token || procesando) return;
    procesando = true;
    mensajeExito = null;
    mensajeError = null;
    try {
      const res = await api.liquidarGarantia(
        g.id,
        {
          montoRetenidoBs: Number(retenidoLiquidarMap[g.id] ?? 0),
          metodoDevolucion: metodoDevolucionMap[g.id] ?? MetodoPago.EFECTIVO,
          observacion: obsLiquidarMap[g.id]?.trim() || undefined,
        },
        token,
      );
      mensajeExito = `Garantía de ${res.codigoReserva} liquidada (${res.estado}): devuelto ${res.montoDevueltoBs.toFixed(2)} Bs / retenido ${res.montoRetenidoBs.toFixed(2)} Bs.`;
      await cargarDatos();
    } catch (err) {
      mensajeError =
        err instanceof ApiError
          ? `[HTTP ${err.status}] ${err.message}`
          : 'Error al liquidar la garantía.';
    } finally {
      procesando = false;
    }
  }

  onMount(() => {
    void cargarDatos();
  });
</script>

<div class="space-y-6">
  <header class="space-y-1">
    <h1 class="text-xl sm:text-2xl font-bold text-slate-900">
      Depósitos de Garantía, Acta de Inspección y Liquidación (HU-16)
    </h1>
    <p class="text-xs text-slate-600">
      Flujo coordinado: Recepción registra recepción → Mantenimiento completa Acta de Inspección →
      Recepción ejecuta devolución o retención con cuadre de caja (RN-06 y RN-07).
    </p>
  </header>

  {#if !$authStore.token || !tieneAcceso}
    <div class="p-5 rounded-lg bg-amber-50 border border-amber-200 text-amber-950 text-sm">
      Acceso restringido a Recepción, Mantenimiento y Administración.
    </div>
  {:else}
    {#if mensajeExito}
      <div class="p-3.5 rounded-md bg-emerald-50 border border-emerald-300 text-emerald-950 text-xs font-semibold">
        {mensajeExito}
      </div>
    {/if}
    {#if mensajeError}
      <div role="alert" class="p-3.5 rounded-md bg-red-50 border border-red-300 text-red-900 text-xs font-semibold">
        {mensajeError}
      </div>
    {/if}

    {#if puedeGestionar}
      <section class="bg-white border border-slate-200 rounded-lg p-5 shadow-sm space-y-3">
        <h2 class="text-sm font-bold text-slate-900">
          1. Registrar Recepción de Depósito de Garantía (Pre-Check-in)
        </h2>

        {#if reservasPendientesGarantia.length === 0}
          <p class="text-xs text-slate-500">
            No existen reservas pendientes de recepción de depósito de garantía.
          </p>
        {:else}
          <form onsubmit={recibirGarantia} class="grid sm:grid-cols-12 gap-3 items-end text-xs">
            <div class="sm:col-span-4">
              <label for="gar-res" class="block font-semibold text-slate-700 mb-1">Reserva</label>
              <select
                id="gar-res"
                bind:value={reservaIdRecibir}
                onchange={() => {
                  const sel = reservasPendientesGarantia.find(
                    (x) => x.id === Number(reservaIdRecibir),
                  );
                  if (sel) montoRecibidoBs = sel.montoGarantiaBs;
                }}
                class="w-full px-3 py-2 border border-slate-300 rounded bg-white"
              >
                {#each reservasPendientesGarantia as r}
                  <option value={r.id}>
                    {r.codigoReserva} — {r.cliente.nombreCompleto} (Exigido: {r.montoGarantiaBs.toFixed(2)} Bs)
                  </option>
                {/each}
              </select>
            </div>
            <div class="sm:col-span-2">
              <label for="gar-monto" class="block font-semibold text-slate-700 mb-1">Monto (Bs)</label>
              <input
                id="gar-monto"
                type="number"
                min="0.01"
                step="0.01"
                bind:value={montoRecibidoBs}
                required
                class="w-full px-3 py-2 border border-slate-300 rounded"
              />
            </div>
            <div class="sm:col-span-2">
              <label for="gar-met" class="block font-semibold text-slate-700 mb-1">Medio</label>
              <select
                id="gar-met"
                bind:value={metodoRecepcion}
                class="w-full px-3 py-2 border border-slate-300 rounded bg-white"
              >
                <option value="EFECTIVO">EFECTIVO</option>
                <option value="QR">QR</option>
                <option value="TRANSFERENCIA">TRANSFERENCIA</option>
              </select>
            </div>
            <div class="sm:col-span-2">
              <label for="gar-obs" class="block font-semibold text-slate-700 mb-1">Observación</label>
              <input
                id="gar-obs"
                type="text"
                bind:value={observacionRecepcion}
                placeholder="Opcional..."
                class="w-full px-3 py-2 border border-slate-300 rounded"
              />
            </div>
            <div class="sm:col-span-2">
              <button
                type="submit"
                disabled={procesando}
                class="w-full py-2 px-3 rounded bg-emerald-700 text-white font-bold hover:bg-emerald-800 disabled:opacity-50"
              >
                Recibir Garantía
              </button>
            </div>
          </form>
        {/if}
      </section>
    {/if}

    <section class="space-y-3">
      <div class="flex items-center gap-2 text-xs">
        <select
          aria-label="Filtrar garantías por estado"
          bind:value={filtroEstado}
          onchange={cargarDatos}
          class="px-3 py-1.5 border border-slate-300 rounded bg-white"
        >
          <option value="">Todos los depósitos</option>
          <option value="RECIBIDA">RECIBIDA (En custodia / Por liquidar)</option>
          <option value="DEVUELTA">DEVUELTA</option>
          <option value="RETENIDA_PARCIAL">RETENIDA_PARCIAL</option>
          <option value="RETENIDA_TOTAL">RETENIDA_TOTAL</option>
        </select>
      </div>

      {#if cargando}
        <div class="p-5 bg-white border border-slate-200 rounded-lg text-xs text-slate-500">
          Cargando depósitos de garantía...
        </div>
      {:else if garantias.length === 0}
        <div class="p-5 bg-white border border-slate-200 rounded-lg text-xs text-slate-500">
          No hay depósitos de garantía registrados.
        </div>
      {:else}
        <div class="space-y-4">
          {#each garantias as g (g.id)}
            <article class="bg-white border border-slate-200 rounded-lg p-5 shadow-sm space-y-3 text-xs">
              <div class="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
                <div>
                  <span class="px-2.5 py-0.5 rounded bg-slate-900 text-white font-bold">
                    {g.estado}
                  </span>
                  <h3 class="text-sm font-bold text-slate-900 mt-1">
                    Reserva <code>{g.codigoReserva}</code> ({g.estadoReserva}) — {g.cliente.nombreCompleto}
                  </h3>
                  <p class="text-slate-600">
                    Espacios: {g.espaciosNombres.join(', ')}
                  </p>
                </div>

                <div class="text-right">
                  <div>Recibido: <strong class="text-sm">{g.montoRecibidoBs.toFixed(2)} Bs</strong></div>
                  <div>Retenido: <strong class="text-rose-700">{g.montoRetenidoBs.toFixed(2)} Bs</strong></div>
                  {#if g.estado !== 'RECIBIDA'}
                    <div>Devuelto: <strong class="text-emerald-700">{g.montoDevueltoBs.toFixed(2)} Bs</strong></div>
                  {/if}
                </div>
              </div>

              {#if g.actaInspeccion}
                <pre class="p-3 rounded bg-slate-50 border border-slate-200 whitespace-pre-wrap font-sans text-slate-700">{g.actaInspeccion}</pre>
              {/if}

              {#if g.estado === 'RECIBIDA'}
                <div class="grid md:grid-cols-2 gap-4 pt-2">
                  <!-- PANEL DE INSPECCIÓN (MANTENIMIENTO / ADMIN) -->
                  {#if puedeInspeccionar}
                    <div class="p-3.5 rounded-md bg-amber-50 border border-amber-200 space-y-2.5">
                      <div class="font-bold text-amber-950">
                        Acta de Inspección Post-Evento ({g.inspeccionadoPorId ? 'Actualizar' : 'Pendiente'})
                      </div>
                      <input
                        type="text"
                        aria-label={`Observaciones de inspección para ${g.codigoReserva}`}
                        placeholder="Estado de salón, 4 balcones, cocina auxiliar y equipos..."
                        value={obsInspeccion[g.id] ?? ''}
                        oninput={(e) => {
                          obsInspeccion[g.id] = (e.currentTarget as HTMLInputElement).value;
                        }}
                        class="w-full px-2.5 py-1.5 border border-amber-300 rounded bg-white"
                      />
                      <div class="flex flex-wrap items-center gap-3">
                        <label class="flex items-center gap-1.5 font-medium">
                          <input
                            type="checkbox"
                            checked={Boolean(huboDanosMap[g.id])}
                            onchange={(e) => {
                              huboDanosMap[g.id] = (e.currentTarget as HTMLInputElement).checked;
                            }}
                          />
                          <span>Se constataron daños</span>
                        </label>
                        {#if huboDanosMap[g.id]}
                          <input
                            type="number"
                            min="0"
                            max={g.montoRecibidoBs}
                            step="0.01"
                            aria-label="Descuento sugerido en Bs"
                            placeholder="Descuento Bs"
                            value={descuentoSugeridoMap[g.id] ?? 0}
                            oninput={(e) => {
                              descuentoSugeridoMap[g.id] = Number(
                                (e.currentTarget as HTMLInputElement).value,
                              );
                            }}
                            class="w-32 px-2.5 py-1 border border-amber-300 rounded bg-white"
                          />
                        {/if}
                      </div>
                      <button
                        type="button"
                        disabled={procesando}
                        onclick={() => guardarInspeccion(g)}
                        class="px-3.5 py-1.5 rounded bg-amber-800 text-white font-bold hover:bg-amber-900 disabled:opacity-50"
                      >
                        Guardar Acta de Inspección
                      </button>
                    </div>
                  {/if}

                  <!-- PANEL DE LIQUIDACIÓN (RECEPCION / ADMIN) -->
                  {#if puedeGestionar}
                    <div class="p-3.5 rounded-md bg-emerald-50 border border-emerald-200 space-y-2.5">
                      <div class="font-bold text-emerald-950">
                        Liquidación y Devolución de Garantía
                      </div>
                      {#if !g.inspeccionadoPorId}
                        <p class="text-amber-900 font-medium">
                          En espera de que Mantenimiento registre el Acta de Inspección antes de devolver o retener.
                        </p>
                      {:else}
                        <div class="grid grid-cols-2 gap-2">
                          <div>
                            <label for={`ret-${g.id}`} class="block font-medium mb-1">
                              Monto a retener (Bs)
                            </label>
                            <input
                              id={`ret-${g.id}`}
                              type="number"
                              min="0"
                              max={g.montoRecibidoBs}
                              step="0.01"
                              value={retenidoLiquidarMap[g.id] ?? g.montoRetenidoBs}
                              oninput={(e) => {
                                retenidoLiquidarMap[g.id] = Number(
                                  (e.currentTarget as HTMLInputElement).value,
                                );
                              }}
                              class="w-full px-2.5 py-1.5 border border-emerald-300 rounded bg-white"
                            />
                          </div>
                          <div>
                            <label for={`mdev-${g.id}`} class="block font-medium mb-1">
                              Medio devolución
                            </label>
                            <select
                              id={`mdev-${g.id}`}
                              value={metodoDevolucionMap[g.id] ?? 'EFECTIVO'}
                              onchange={(e) => {
                                metodoDevolucionMap[g.id] = (
                                  e.currentTarget as HTMLSelectElement
                                ).value;
                              }}
                              class="w-full px-2.5 py-1.5 border border-emerald-300 rounded bg-white"
                            >
                              <option value="EFECTIVO">EFECTIVO (Turno Abierto)</option>
                              <option value="TRANSFERENCIA">TRANSFERENCIA</option>
                              <option value="QR">QR</option>
                            </select>
                          </div>
                        </div>
                        <input
                          type="text"
                          aria-label={`Nota de liquidación para ${g.codigoReserva}`}
                          placeholder="Constancia de devolución opcional..."
                          value={obsLiquidarMap[g.id] ?? ''}
                          oninput={(e) => {
                            obsLiquidarMap[g.id] = (e.currentTarget as HTMLInputElement).value;
                          }}
                          class="w-full px-2.5 py-1.5 border border-emerald-300 rounded bg-white"
                        />
                        <button
                          type="button"
                          disabled={procesando}
                          onclick={() => ejecutarLiquidacion(g)}
                          class="px-4 py-1.5 rounded bg-emerald-700 text-white font-bold hover:bg-emerald-800 disabled:opacity-50"
                        >
                          Ejecutar Liquidación
                        </button>
                      {/if}
                    </div>
                  {/if}
                </div>
              {/if}
            </article>
          {/each}
        </div>
      {/if}
    </section>
  {/if}
</div>
