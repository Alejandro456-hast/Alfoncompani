<script lang="ts">
  import { onMount } from 'svelte';
  import { api, ApiError } from '$lib/api';
  import { authStore } from '$lib/stores/auth';
  import {
    PermisoCodigo,
    type ContratoDto,
    type ReservaDto,
  } from '@alfoncompani/shared';

  let contratos = $state<ContratoDto[]>([]);
  let reservasConContrato = $state<ReservaDto[]>([]);
  let cargando = $state(false);

  let filtroEstado = $state('');
  let filtroTexto = $state('');

  let reservaIdSeleccionada = $state<number>(0);
  let clausulasEspeciales = $state('');
  let procesando = $state(false);
  let notasFirma = $state<Record<number, string>>({});

  let mensajeExito = $state<string | null>(null);
  let mensajeError = $state<string | null>(null);

  let puedeGestionar = $derived(
    Boolean(
      $authStore.usuario?.permisos?.includes(PermisoCodigo.GESTIONAR_CONTRATOS),
    ),
  );

  function formatearFechaHora(iso: string | null): string {
    if (!iso) return '—';
    return new Date(iso).toLocaleString('es-BO', {
      timeZone: 'America/La_Paz',
      dateStyle: 'short',
      timeStyle: 'short',
    });
  }

  async function cargarDatos() {
    const token = $authStore.token;
    if (!token || !puedeGestionar) return;
    cargando = true;
    try {
      const [ctrData, resData] = await Promise.all([
        api.listarContratos(token, {
          estadoFirma: filtroEstado || undefined,
          q: filtroTexto || undefined,
        }),
        api.listarTodasReservas(token),
      ]);
      contratos = ctrData;
      const elegibles = resData.filter(
        (r) =>
          r.requiereContrato &&
          !['CANCELADA', 'EXPIRADA', 'NO_SHOW'].includes(r.estado),
      );
      reservasConContrato = elegibles;
      if (
        elegibles.length > 0 &&
        !elegibles.some((r) => r.id === reservaIdSeleccionada)
      ) {
        reservaIdSeleccionada = elegibles[0].id;
      }
    } catch (err) {
      mensajeError =
        err instanceof ApiError
          ? err.message
          : 'No se pudieron cargar los contratos.';
    } finally {
      cargando = false;
    }
  }

  async function emitirContrato(event: SubmitEvent) {
    event.preventDefault();
    const token = $authStore.token;
    if (!token || !reservaIdSeleccionada || procesando) return;
    procesando = true;
    mensajeExito = null;
    mensajeError = null;
    try {
      const creado = await api.generarContrato(
        Number(reservaIdSeleccionada),
        { clausulasEspeciales: clausulasEspeciales.trim() || undefined },
        token,
      );
      clausulasEspeciales = '';
      mensajeExito = `Contrato PDF ${creado.numeroContrato} generado correctamente para la reserva ${creado.codigoReserva}.`;
      await cargarDatos();
    } catch (err) {
      mensajeError =
        err instanceof ApiError
          ? `[HTTP ${err.status}] ${err.message}`
          : 'Error al generar el contrato PDF.';
    } finally {
      procesando = false;
    }
  }

  async function abrirPdfContrato(c: ContratoDto) {
    const token = $authStore.token;
    if (!token) return;
    mensajeError = null;
    try {
      const blob = await api.descargarContratoPdfBlob(c.id, token);
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank', 'noopener,noreferrer');
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      mensajeError =
        err instanceof ApiError
          ? `[HTTP ${err.status}] ${err.message}`
          : 'No se pudo descargar el PDF del contrato.';
    }
  }

  async function registrarFirma(c: ContratoDto) {
    const token = $authStore.token;
    if (!token || procesando) return;
    procesando = true;
    mensajeExito = null;
    mensajeError = null;
    try {
      const nota = notasFirma[c.id]?.trim() || undefined;
      await api.firmarContrato(c.id, nota, token);
      mensajeExito = `Firma formal registrada en el contrato ${c.numeroContrato} (habilitado para check-in según RN-06).`;
      await cargarDatos();
    } catch (err) {
      mensajeError =
        err instanceof ApiError
          ? `[HTTP ${err.status}] ${err.message}`
          : 'No se pudo registrar la firma.';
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
      Gestión de Contratos Privados en PDF (HU-13 — RN-06)
    </h1>
    <p class="text-xs text-slate-600">
      Emisión con PDFKit, descarga segura y constancia de firma obligatoria antes del check-in en
      Salones, Cocina Principal, Paquetes Combo y extensiones <code>&gt;00:30</code>.
    </p>
  </header>

  {#if !$authStore.token || !puedeGestionar}
    <div class="p-5 rounded-lg bg-amber-50 border border-amber-200 text-amber-950 text-sm">
      Acceso restringido a personal con permiso <code>gestionar_contratos</code>.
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

    <section class="bg-white border border-slate-200 rounded-lg p-5 shadow-sm space-y-3">
      <h2 class="text-sm font-bold text-slate-900">
        1. Emitir o Regenerar Contrato Privado PDF
      </h2>

      {#if reservasConContrato.length === 0}
        <p class="text-xs text-slate-500">
          No hay reservas activas de salones, cocina o combo pendientes de contrato.
        </p>
      {:else}
        <form onsubmit={emitirContrato} class="grid sm:grid-cols-12 gap-3 items-end text-xs">
          <div class="sm:col-span-5">
            <label for="ctr-res" class="block font-semibold text-slate-700 mb-1">
              Reserva que requiere contrato
            </label>
            <select
              id="ctr-res"
              bind:value={reservaIdSeleccionada}
              class="w-full px-3 py-2 border border-slate-300 rounded bg-white"
            >
              {#each reservasConContrato as r}
                <option value={r.id}>
                  {r.codigoReserva} — {r.cliente.nombreCompleto} ({r.totalBs.toFixed(2)} Bs · {r.contratoResumen ? `Contrato: ${r.contratoResumen.estadoFirma}` : 'Sin emitir'})
                </option>
              {/each}
            </select>
          </div>
          <div class="sm:col-span-5">
            <label for="ctr-clausulas" class="block font-semibold text-slate-700 mb-1">
              Cláusulas especiales (opcional)
            </label>
            <input
              id="ctr-clausulas"
              type="text"
              bind:value={clausulasEspeciales}
              placeholder="Ej. Sin humo artificial ni pirotecnia en balcones"
              class="w-full px-3 py-2 border border-slate-300 rounded"
            />
          </div>
          <div class="sm:col-span-2">
            <button
              type="submit"
              disabled={procesando}
              class="w-full py-2 px-3 rounded bg-slate-900 text-white font-bold hover:bg-slate-800 disabled:opacity-50"
            >
              Generar PDF
            </button>
          </div>
        </form>
      {/if}
    </section>

    <section class="space-y-3">
      <div class="flex flex-wrap gap-2 text-xs">
        <select
          aria-label="Filtrar contratos por estado de firma"
          bind:value={filtroEstado}
          onchange={cargarDatos}
          class="px-3 py-1.5 border border-slate-300 rounded bg-white"
        >
          <option value="">Todos los estados</option>
          <option value="PENDIENTE">PENDIENTE</option>
          <option value="FIRMADO">FIRMADO</option>
          <option value="ANULADO">ANULADO</option>
        </select>
        <input
          type="text"
          aria-label="Buscar contrato por código o cliente"
          bind:value={filtroTexto}
          placeholder="Buscar por N° contrato, reserva o cliente..."
          class="px-3 py-1.5 border border-slate-300 rounded bg-white min-w-[240px]"
        />
        <button
          type="button"
          onclick={cargarDatos}
          class="px-3.5 py-1.5 rounded bg-slate-900 text-white font-semibold"
        >
          Buscar
        </button>
      </div>

      <div class="bg-white border border-slate-200 rounded-lg overflow-x-auto">
        <table class="w-full text-xs text-left">
          <thead class="bg-slate-100 text-slate-700">
            <tr>
              <th class="p-3">Contrato / Reserva</th>
              <th class="p-3">Cliente Titular</th>
              <th class="p-3">Cierre / Garantía</th>
              <th class="p-3">Estado Firma</th>
              <th class="p-3">Acciones</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-200">
            {#if cargando}
              <tr><td colspan="5" class="p-4 text-slate-500">Cargando contratos...</td></tr>
            {:else if contratos.length === 0}
              <tr><td colspan="5" class="p-4 text-slate-500">No hay contratos emitidos.</td></tr>
            {:else}
              {#each contratos as c (c.id)}
                <tr>
                  <td class="p-3">
                    <div class="font-bold text-slate-900"><code>{c.numeroContrato}</code></div>
                    <div class="text-slate-600">Reserva: <code>{c.codigoReserva}</code> ({c.estadoReserva})</div>
                  </td>
                  <td class="p-3">
                    <div class="font-semibold">{c.cliente.nombreCompleto}</div>
                    <div class="text-slate-500">{c.cliente.ciNit} · {c.cliente.telefono}</div>
                  </td>
                  <td class="p-3">
                    <div>Cierre pactado: <strong>{c.horaCierrePactada}</strong></div>
                    <div>Garantía: <strong>{c.montoGarantiaBs.toFixed(2)} Bs</strong></div>
                  </td>
                  <td class="p-3">
                    <span
                      class="px-2 py-0.5 rounded font-bold {c.estadoFirma === 'FIRMADO'
                        ? 'bg-emerald-100 text-emerald-900'
                        : 'bg-amber-100 text-amber-900'}"
                    >
                      {c.estadoFirma}
                    </span>
                    {#if c.fechaFirma}
                      <div class="text-slate-500 mt-0.5">{formatearFechaHora(c.fechaFirma)}</div>
                    {/if}
                  </td>
                  <td class="p-3">
                    <div class="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onclick={() => abrirPdfContrato(c)}
                        class="px-3 py-1 rounded bg-indigo-700 text-white font-semibold hover:bg-indigo-800"
                      >
                        Ver / Descargar PDF
                      </button>

                      {#if c.estadoFirma === 'PENDIENTE'}
                        <input
                          type="text"
                          aria-label={`Nota de firma para ${c.numeroContrato}`}
                          placeholder="Nota firma opcional..."
                          value={notasFirma[c.id] ?? ''}
                          oninput={(e) => {
                            notasFirma[c.id] = (e.currentTarget as HTMLInputElement).value;
                          }}
                          class="px-2 py-1 border border-slate-300 rounded w-36"
                        />
                        <button
                          type="button"
                          disabled={procesando}
                          onclick={() => registrarFirma(c)}
                          class="px-3 py-1 rounded bg-emerald-700 text-white font-bold hover:bg-emerald-800 disabled:opacity-50"
                        >
                          Registrar Firma
                        </button>
                      {/if}
                    </div>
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
