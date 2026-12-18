<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { api, ApiError } from '$lib/api';
  import { authStore } from '$lib/stores/auth';
  import {
    PermisoCodigo,
    type PaseQrDto,
    type ReservaDto,
  } from '@alfoncompani/shared';

  let reservas = $state<ReservaDto[]>([]);
  let cargando = $state(false);
  let mensajeExito = $state<string | null>(null);
  let mensajeError = $state<string | null>(null);

  // Estado del modal/panel de Pase Digital QR
  let paseActivo = $state<PaseQrDto | null>(null);
  let cargandoPaseId = $state<number | null>(null);
  let copiadoToken = $state(false);

  // Cancelación con motivo opcional
  let cancelandoId = $state<number | null>(null);
  let motivosCancelacion = $state<Record<number, string>>({});

  // Reloj en vivo para reservas en HOLD
  let ahoraMs = $state<number>(Date.now());
  let intervaloReloj: ReturnType<typeof setInterval> | null = null;

  let puedeVerPropias = $derived(
    Boolean(
      $authStore.usuario?.permisos?.includes(
        PermisoCodigo.VER_RESERVAS_PROPIAS,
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

  function calcularSegundosHold(expiraIso: string | null): number {
    if (!expiraIso) return 0;
    const diff = Math.floor((new Date(expiraIso).getTime() - ahoraMs) / 1000);
    return diff > 0 ? diff : 0;
  }

  function formatearMmSs(seg: number): string {
    const m = Math.floor(seg / 60);
    const s = seg % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function claseEstado(estado: string): string {
    switch (estado) {
      case 'HOLD':
        return 'bg-indigo-100 text-indigo-900 border-indigo-300';
      case 'PEND_APROB_ADMIN':
        return 'bg-amber-100 text-amber-950 border-amber-300';
      case 'CONFIRMADA':
        return 'bg-emerald-100 text-emerald-900 border-emerald-300';
      case 'EN_CURSO':
        return 'bg-sky-100 text-sky-900 border-sky-300';
      case 'COMPLETADA':
        return 'bg-slate-200 text-slate-800 border-slate-300';
      case 'CANCELADA':
      case 'EXPIRADA':
        return 'bg-rose-50 text-rose-800 border-rose-200';
      default:
        return 'bg-slate-100 text-slate-800 border-slate-300';
    }
  }

  async function cargarMisReservas() {
    const token = $authStore.token;
    if (!token || !puedeVerPropias) return;
    cargando = true;
    mensajeError = null;
    try {
      reservas = await api.listarMisReservas(token);
    } catch (err) {
      mensajeError =
        err instanceof ApiError
          ? err.message
          : 'No se pudieron cargar tus reservas.';
    } finally {
      cargando = false;
    }
  }

  async function abrirPaseQr(reservaId: number) {
    const token = $authStore.token;
    if (!token) return;
    cargandoPaseId = reservaId;
    mensajeError = null;
    copiadoToken = false;
    try {
      paseActivo = await api.obtenerPaseQr(reservaId, token);
    } catch (err) {
      mensajeError =
        err instanceof ApiError
          ? `[HTTP ${err.status}] ${err.message}`
          : 'No se pudo generar el Pase Digital QR.';
    } finally {
      cargandoPaseId = null;
    }
  }

  async function copiarTokenQr(uuid: string) {
    try {
      await navigator.clipboard.writeText(uuid);
      copiadoToken = true;
    } catch {
      copiadoToken = false;
    }
  }

  async function ejecutarCancelacion(reserva: ReservaDto) {
    const token = $authStore.token;
    if (!token || cancelandoId !== null) return;
    cancelandoId = reserva.id;
    mensajeExito = null;
    mensajeError = null;
    try {
      const motivo = motivosCancelacion[reserva.id]?.trim() || undefined;
      await api.cancelarReserva(reserva.id, motivo, token);
      mensajeExito = `La reserva ${reserva.codigoReserva} fue cancelada y sus horarios quedaron liberados.`;
      if (paseActivo?.reservaId === reserva.id) {
        paseActivo = null;
      }
      await cargarMisReservas();
    } catch (err) {
      mensajeError =
        err instanceof ApiError
          ? `[HTTP ${err.status}] ${err.message}`
          : 'No se pudo cancelar la reserva.';
    } finally {
      cancelandoId = null;
    }
  }

  onMount(() => {
    intervaloReloj = setInterval(() => {
      ahoraMs = Date.now();
    }, 1000);
    void cargarMisReservas();
  });

  onDestroy(() => {
    if (intervaloReloj) {
      clearInterval(intervaloReloj);
    }
  });
</script>

<div class="space-y-6">
  <header class="flex flex-wrap items-center justify-between gap-3">
    <div class="space-y-1">
      <h1 class="text-xl sm:text-2xl font-bold text-slate-900">
        Mis Reservas y Pase Digital QR
      </h1>
      <p class="text-xs text-slate-600">
        Gestiona tus reservas activas, revisa el tiempo restante de <code>HOLD</code> y descarga tu
        Pase Digital QR cuando tu reserva esté confirmada.
      </p>
    </div>

    <div class="flex gap-2">
      <button
        type="button"
        onclick={cargarMisReservas}
        class="px-3 py-2 rounded-md border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-100"
      >
        Actualizar
      </button>
      <a
        href="/reservas/nueva"
        class="px-3.5 py-2 rounded-md bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800"
      >
        + Nueva Reserva
      </a>
    </div>
  </header>

  {#if !$authStore.token || !puedeVerPropias}
    <div class="p-5 rounded-lg bg-amber-50 border border-amber-200 text-amber-950 text-sm space-y-2">
      <p class="font-semibold">Inicia sesión para consultar tus reservas.</p>
      <a href="/login" class="inline-block underline font-medium">Ir a Iniciar Sesión</a>
    </div>
  {:else}
    {#if mensajeExito}
      <div class="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-medium">
        {mensajeExito}
      </div>
    {/if}
    {#if mensajeError}
      <div class="p-3 rounded-md bg-red-50 border border-red-200 text-red-900 text-xs font-medium">
        {mensajeError}
      </div>
    {/if}

    <!-- PANEL / MODAL DE PASE DIGITAL QR (HU-12) -->
    {#if paseActivo}
      <section
        aria-label="Pase Digital QR"
        class="rounded-xl border-2 border-emerald-700 bg-white p-5 shadow-md space-y-4"
      >
        <div class="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3">
          <div>
            <span class="px-2 py-0.5 rounded bg-emerald-700 text-white text-xs font-bold">
              PASE DIGITAL DE ACCESO · {paseActivo.estado}
            </span>
            <h2 class="text-lg font-bold text-slate-900 mt-1">
              Reserva <code>{paseActivo.codigoReserva}</code>
            </h2>
            <p class="text-xs text-slate-600">
              Titular: <strong>{paseActivo.cliente.nombreCompleto}</strong> ({paseActivo.cliente.ciNit})
            </p>
          </div>
          <button
            type="button"
            onclick={() => (paseActivo = null)}
            class="px-3 py-1 rounded border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            Cerrar Pase
          </button>
        </div>

        <div class="grid md:grid-cols-12 gap-5 items-center">
          <div class="md:col-span-4 flex flex-col items-center gap-2 bg-slate-50 p-4 rounded-lg border border-slate-200">
            <img
              src={paseActivo.qrDataUrl}
              alt={`Código QR para la reserva ${paseActivo.codigoReserva}`}
              class="w-48 h-48 rounded border border-slate-200 bg-white"
            />
            <a
              href={paseActivo.qrDataUrl}
              download={`pase-qr-${paseActivo.codigoReserva}.png`}
              class="w-full py-2 px-3 rounded bg-slate-900 text-white text-xs font-semibold text-center hover:bg-slate-800"
            >
              Descargar Imagen QR (.png)
            </a>
          </div>

          <div class="md:col-span-8 space-y-3 text-xs">
            <div class="p-3 rounded bg-slate-50 border border-slate-200 space-y-1">
              <div class="text-slate-500 font-medium">Token UUID de verificación en Recepción:</div>
              <div class="flex flex-wrap items-center gap-2">
                <code class="text-xs font-mono bg-white px-2 py-1 rounded border border-slate-300 break-all">
                  {paseActivo.tokenQr}
                </code>
                <button
                  type="button"
                  onclick={() => copiarTokenQr(paseActivo!.tokenQr)}
                  class="px-2.5 py-1 rounded bg-emerald-100 text-emerald-900 font-semibold hover:bg-emerald-200"
                >
                  {copiadoToken ? 'Copiado' : 'Copiar UUID'}
                </button>
              </div>
            </div>

            {#if paseActivo.checkinEn}
              <div class="p-2.5 rounded bg-sky-50 border border-sky-200 text-sky-900 font-medium">
                Check-in registrado el: <strong>{formatearFechaHora(paseActivo.checkinEn)}</strong>
              </div>
            {/if}

            <div class="space-y-1">
              <div class="font-bold text-slate-900">Espacios y horarios autorizados:</div>
              <ul class="list-disc list-inside text-slate-700 space-y-0.5">
                {#each paseActivo.detalles as d}
                  <li>
                    <strong>{d.espacioNombre}</strong>: {formatearFechaHora(d.fechaInicio)} →
                    {formatearFechaHora(d.fechaFin)}
                  </li>
                {/each}
              </ul>
            </div>

            {#if paseActivo.servicios.length > 0}
              <div class="space-y-1">
                <div class="font-bold text-slate-900">Equipamiento adicional incluido:</div>
                <ul class="list-disc list-inside text-slate-700">
                  {#each paseActivo.servicios as s}
                    <li>{s.servicioNombre} × {s.cantidad}</li>
                  {/each}
                </ul>
              </div>
            {/if}

            <div class="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200">
              <div>
                <span class="text-slate-500 block">Total:</span>
                <strong>{paseActivo.totalBs.toFixed(2)} Bs</strong>
              </div>
              <div>
                <span class="text-slate-500 block">Pagado:</span>
                <strong class="text-emerald-700">{paseActivo.pagadoBs.toFixed(2)} Bs</strong>
              </div>
              <div>
                <span class="text-slate-500 block">Saldo pendiente:</span>
                <strong class="text-amber-800">{paseActivo.saldoPendienteBs.toFixed(2)} Bs</strong>
              </div>
            </div>
          </div>
        </div>
      </section>
    {/if}

    {#if cargando}
      <div class="p-6 bg-white border border-slate-200 rounded-lg text-xs text-slate-500">
        Cargando historial de reservas...
      </div>
    {:else if reservas.length === 0}
      <div class="p-6 bg-white border border-slate-200 rounded-lg text-sm text-slate-600 space-y-3">
        <p>Aún no tienes reservas registradas en tu cuenta.</p>
        <a
          href="/reservas/nueva"
          class="inline-block px-4 py-2 rounded-md bg-emerald-700 text-white text-xs font-semibold"
        >
          Crear mi primera reserva
        </a>
      </div>
    {:else}
      <div class="space-y-4">
        {#each reservas as res (res.id)}
          {@const segHold = res.estado === 'HOLD' ? calcularSegundosHold(res.expiraHoldEn) : 0}
          <article class="bg-white border border-slate-200 rounded-lg p-5 shadow-sm space-y-3">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div class="flex flex-wrap items-center gap-2">
                  <h2 class="text-base font-bold text-slate-900">
                    <code>{res.codigoReserva}</code>
                  </h2>
                  <span class="text-xs font-bold px-2.5 py-0.5 rounded border {claseEstado(res.estado)}">
                    {res.estado}
                  </span>
                  {#if res.esExtensionEspecial}
                    <span class="text-[11px] px-2 py-0.5 rounded bg-purple-100 text-purple-900 font-semibold">
                      Extensión &gt;00:30
                    </span>
                  {/if}
                  {#if res.comboNombre}
                    <span class="text-[11px] px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                      Combo: {res.comboNombre}
                    </span>
                  {/if}
                </div>
                <p class="text-xs text-slate-500 mt-0.5">
                  Registrada: {formatearFechaHora(res.creadoEn)}
                </p>
              </div>

              {#if res.estado === 'HOLD'}
                <div class="px-3 py-1.5 rounded bg-indigo-950 text-white text-xs font-mono font-bold">
                  HOLD: {segHold > 0 ? formatearMmSs(segHold) : 'VENCIDO (procesando)'}
                </div>
              {/if}
            </div>

            <div class="text-xs text-slate-700 space-y-1">
              {#each res.detalles as det}
                <div class="flex flex-wrap justify-between gap-2 bg-slate-50 px-3 py-1.5 rounded border border-slate-200">
                  <span>
                    <strong>{det.espacioNombre}</strong> ({det.espacioUbicacion}):
                    {formatearFechaHora(det.fechaInicio)} → {formatearFechaHora(det.fechaFin)}
                  </span>
                  <span class="font-semibold">{det.subtotalBs.toFixed(2)} Bs</span>
                </div>
              {/each}
            </div>

            {#if res.servicios.length > 0}
              <div class="text-xs text-slate-600">
                <strong>Servicios adicionales:</strong>
                {#each res.servicios as srv, i}
                  {i > 0 ? ' · ' : ' '}{srv.servicioNombre} × {srv.cantidad} ({srv.subtotalBs.toFixed(2)} Bs)
                {/each}
              </div>
            {/if}

            <div class="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 text-xs">
              <div class="flex flex-wrap gap-4">
                <span>Total: <strong class="text-slate-900">{res.totalBs.toFixed(2)} Bs</strong></span>
                <span>Adelanto 50 %: <strong class="text-emerald-800">{res.adelantoMinimoBs.toFixed(2)} Bs</strong></span>
                <span>Saldo: <strong>{res.saldoPendienteBs.toFixed(2)} Bs</strong></span>
                <span>Garantía: <strong class="text-amber-900">{res.montoGarantiaBs.toFixed(2)} Bs</strong></span>
                <span>Contrato: <strong>{res.requiereContrato ? 'Sí' : 'No'}</strong></span>
              </div>

              <div class="flex flex-wrap items-center gap-2">
                {#if res.estado === 'CONFIRMADA' || res.estado === 'EN_CURSO'}
                  <button
                    type="button"
                    disabled={cargandoPaseId === res.id}
                    onclick={() => abrirPaseQr(res.id)}
                    class="px-3.5 py-1.5 rounded bg-emerald-700 text-white font-semibold hover:bg-emerald-800 disabled:opacity-50"
                  >
                    {cargandoPaseId === res.id ? 'Generando QR...' : 'Ver Pase Digital QR'}
                  </button>
                {/if}

                {#if res.estado === 'HOLD' || res.estado === 'PEND_APROB_ADMIN' || res.estado === 'CONFIRMADA'}
                  <input
                    type="text"
                    aria-label={`Motivo de cancelación para ${res.codigoReserva}`}
                    placeholder="Motivo opcional..."
                    value={motivosCancelacion[res.id] ?? ''}
                    oninput={(e) => {
                      motivosCancelacion[res.id] = (e.currentTarget as HTMLInputElement).value;
                    }}
                    class="px-2.5 py-1 border border-slate-300 rounded text-xs w-40"
                  />
                  <button
                    type="button"
                    disabled={cancelandoId === res.id}
                    onclick={() => ejecutarCancelacion(res)}
                    class="px-3 py-1.5 rounded border border-red-300 text-red-700 font-semibold hover:bg-red-50 disabled:opacity-50"
                  >
                    {cancelandoId === res.id ? 'Cancelando...' : 'Cancelar'}
                  </button>
                {/if}
              </div>
            </div>
          </article>
        {/each}
      </div>
    {/if}
  {/if}
</div>
