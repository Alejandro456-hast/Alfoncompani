<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { api, ApiError } from '$lib/api';
  import { authStore } from '$lib/stores/auth';
  import {
    EstadoReserva,
    PermisoCodigo,
    type EspacioDto,
    type PaseQrDto,
    type ReservaDto,
  } from '@alfoncompani/shared';

  let espacios = $state<EspacioDto[]>([]);
  let reservas = $state<ReservaDto[]>([]);
  let cargando = $state(false);

  // Filtros de agenda operativa
  let filtroFecha = $state('');
  let filtroEstado = $state('');
  let filtroEspacioId = $state('');
  let filtroCodigo = $state('');

  let procesandoId = $state<number | null>(null);
  let paseSeleccionado = $state<PaseQrDto | null>(null);
  let mensajeExito = $state<string | null>(null);
  let mensajeError = $state<string | null>(null);

  let ahoraMs = $state<number>(Date.now());
  let intervaloReloj: ReturnType<typeof setInterval> | null = null;

  let puedeVerTodas = $derived(
    Boolean(
      $authStore.usuario?.permisos?.includes(PermisoCodigo.VER_TODAS_RESERVAS),
    ),
  );

  let puedeConfirmarPuente = $derived(
    Boolean(
      $authStore.usuario?.permisos?.includes(PermisoCodigo.VALIDAR_PAGO_QR),
    ),
  );

  let puedeCheckin = $derived(
    Boolean(
      $authStore.usuario?.permisos?.includes(PermisoCodigo.REALIZAR_CHECKIN),
    ),
  );

  const ESTADOS_FILTRO = [
    EstadoReserva.HOLD,
    EstadoReserva.PEND_APROB_ADMIN,
    EstadoReserva.CONFIRMADA,
    EstadoReserva.EN_CURSO,
    EstadoReserva.COMPLETADA,
    EstadoReserva.CANCELADA,
    EstadoReserva.EXPIRADA,
    EstadoReserva.NO_SHOW,
  ];

  function formatearFechaHora(iso: string): string {
    return new Date(iso).toLocaleString('es-BO', {
      timeZone: 'America/La_Paz',
      dateStyle: 'short',
      timeStyle: 'short',
    });
  }

  function segundosHold(expiraIso: string | null): number {
    if (!expiraIso) return 0;
    const diff = Math.floor((new Date(expiraIso).getTime() - ahoraMs) / 1000);
    return diff > 0 ? diff : 0;
  }

  function formatearMmSs(seg: number): string {
    const m = Math.floor(seg / 60);
    const s = seg % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  async function cargarAgenda() {
    const token = $authStore.token;
    if (!token || !puedeVerTodas) return;
    cargando = true;
    mensajeError = null;
    try {
      const [espData, resData] = await Promise.all([
        espacios.length > 0 ? Promise.resolve(espacios) : api.listarEspacios(),
        api.listarTodasReservas(token, {
          fecha: filtroFecha || undefined,
          estado: filtroEstado || undefined,
          espacioId: filtroEspacioId ? Number(filtroEspacioId) : undefined,
          codigoReserva: filtroCodigo || undefined,
        }),
      ]);
      espacios = espData;
      reservas = resData;
    } catch (err) {
      mensajeError =
        err instanceof ApiError
          ? err.message
          : 'No se pudo cargar la agenda de recepción.';
    } finally {
      cargando = false;
    }
  }

  async function confirmarHoldOperativo(res: ReservaDto) {
    const token = $authStore.token;
    if (!token || procesandoId !== null) return;
    procesandoId = res.id;
    mensajeExito = null;
    mensajeError = null;
    try {
      await api.confirmarReservaPuente(res.id, token);
      mensajeExito = `Reserva ${res.codigoReserva} confirmada correctamente. Su Pase Digital QR ya está habilitado.`;
      await cargarAgenda();
    } catch (err) {
      mensajeError =
        err instanceof ApiError
          ? `[HTTP ${err.status}] ${err.message}`
          : 'Error al confirmar la reserva.';
    } finally {
      procesandoId = null;
    }
  }

  async function cancelarDesdeRecepcion(res: ReservaDto) {
    const token = $authStore.token;
    if (!token || procesandoId !== null) return;
    procesandoId = res.id;
    mensajeExito = null;
    mensajeError = null;
    try {
      await api.cancelarReserva(
        res.id,
        'Cancelación operativa desde Recepción',
        token,
      );
      mensajeExito = `Reserva ${res.codigoReserva} cancelada y horario liberado.`;
      await cargarAgenda();
    } catch (err) {
      mensajeError =
        err instanceof ApiError
          ? `[HTTP ${err.status}] ${err.message}`
          : 'No se pudo cancelar la reserva.';
    } finally {
      procesandoId = null;
    }
  }

  async function inspeccionarPaseQr(res: ReservaDto) {
    const token = $authStore.token;
    if (!token) return;
    procesandoId = res.id;
    mensajeError = null;
    try {
      paseSeleccionado = await api.obtenerPaseQr(res.id, token);
    } catch (err) {
      mensajeError =
        err instanceof ApiError
          ? `[HTTP ${err.status}] ${err.message}`
          : 'No se pudo obtener el Pase QR.';
    } finally {
      procesandoId = null;
    }
  }

  onMount(() => {
    intervaloReloj = setInterval(() => {
      ahoraMs = Date.now();
    }, 1000);
    void cargarAgenda();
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
        Agenda Operativa de Recepción
      </h1>
      <p class="text-xs text-slate-600">
        Control diario de reservas, registro presencial a nombre de clientes, enlace directo a Caja /
        Pagos (RN-05) y Validación Check-in QR (RN-06).
      </p>
    </div>

    <div class="flex flex-wrap gap-2">
      <a
        href="/reservas/nueva?presencial=1"
        class="px-3.5 py-2 rounded-md bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800"
      >
        + Reserva Presencial
      </a>
      {#if puedeConfirmarPuente}
        <a
          href="/recepcion/caja"
          class="px-3.5 py-2 rounded-md border border-emerald-700 text-emerald-900 bg-emerald-50 text-xs font-semibold hover:bg-emerald-100"
        >
          Caja y Pagos →
        </a>
      {/if}
      {#if puedeCheckin}
        <a
          href="/recepcion/checkin"
          class="px-3.5 py-2 rounded-md bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
        >
          Validación y Check-in QR →
        </a>
      {/if}
    </div>
  </header>

  {#if !$authStore.token || !puedeVerTodas}
    <div class="p-5 rounded-lg bg-amber-50 border border-amber-200 text-amber-950 text-sm space-y-2">
      <p class="font-semibold">Acceso restringido a Recepción y Administración.</p>
      <a href="/login" class="inline-block underline font-medium">Iniciar Sesión</a>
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

    <!-- FILTROS -->
    <section class="bg-white border border-slate-200 rounded-lg p-4 grid sm:grid-cols-5 gap-3 items-end text-xs">
      <div>
        <label for="f-fecha" class="block font-semibold text-slate-700 mb-1">Fecha</label>
        <input
          id="f-fecha"
          type="date"
          bind:value={filtroFecha}
          onchange={cargarAgenda}
          class="w-full px-2.5 py-1.5 border border-slate-300 rounded"
        />
      </div>
      <div>
        <label for="f-estado" class="block font-semibold text-slate-700 mb-1">Estado</label>
        <select
          id="f-estado"
          bind:value={filtroEstado}
          onchange={cargarAgenda}
          class="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
        >
          <option value="">Todos los estados</option>
          {#each ESTADOS_FILTRO as est}
            <option value={est}>{est}</option>
          {/each}
        </select>
      </div>
      <div>
        <label for="f-espacio" class="block font-semibold text-slate-700 mb-1">Espacio</label>
        <select
          id="f-espacio"
          bind:value={filtroEspacioId}
          onchange={cargarAgenda}
          class="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
        >
          <option value="">Todos los espacios</option>
          {#each espacios as esp}
            <option value={String(esp.id)}>{esp.nombre}</option>
          {/each}
        </select>
      </div>
      <div>
        <label for="f-codigo" class="block font-semibold text-slate-700 mb-1">Código Reserva</label>
        <input
          id="f-codigo"
          type="text"
          bind:value={filtroCodigo}
          placeholder="Ej. AC-2026-"
          class="w-full px-2.5 py-1.5 border border-slate-300 rounded"
        />
      </div>
      <div class="flex gap-2">
        <button
          type="button"
          onclick={cargarAgenda}
          class="flex-1 py-1.5 px-3 rounded bg-slate-900 text-white font-semibold hover:bg-slate-800"
        >
          Filtrar
        </button>
        <button
          type="button"
          onclick={() => {
            filtroFecha = '';
            filtroEstado = '';
            filtroEspacioId = '';
            filtroCodigo = '';
            void cargarAgenda();
          }}
          class="py-1.5 px-2.5 rounded border border-slate-300 text-slate-700 hover:bg-slate-100"
        >
          Limpiar
        </button>
      </div>
    </section>

    {#if paseSeleccionado}
      <section class="rounded-lg border-2 border-sky-600 bg-sky-50 p-4 space-y-3 text-xs">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="space-y-0.5">
            <div>
              <strong>Pase Digital QR de <code>{paseSeleccionado.codigoReserva}</code></strong> —
              UUID: <code class="bg-white px-2 py-0.5 rounded border border-sky-200">{paseSeleccionado.tokenQr}</code>
            </div>
            <div class="text-slate-700">
              Total: <strong>{Number(paseSeleccionado.totalBs).toFixed(2)} Bs</strong> ·
              Pagado: <strong class="text-emerald-800">{Number(paseSeleccionado.pagadoBs).toFixed(2)} Bs</strong> ·
              Saldo: <strong>{Number(paseSeleccionado.saldoPendienteBs).toFixed(2)} Bs</strong>
            </div>
          </div>
          <div class="flex gap-2">
            {#if puedeCheckin}
              <a
                href={`/recepcion/checkin?token=${encodeURIComponent(paseSeleccionado.tokenQr)}`}
                class="px-3 py-1 rounded bg-sky-800 text-white font-semibold hover:bg-sky-900"
              >
                Abrir en Check-in QR →
              </a>
            {/if}
            <button
              type="button"
              onclick={() => (paseSeleccionado = null)}
              class="px-2.5 py-1 rounded border border-slate-300 bg-white text-slate-700"
            >
              Cerrar
            </button>
          </div>
        </div>
      </section>
    {/if}

    <!-- LISTADO -->
    <div class="bg-white border border-slate-200 rounded-lg overflow-x-auto">
      <table class="w-full text-xs text-left">
        <thead class="bg-slate-100 text-slate-700">
          <tr>
            <th class="p-3">Código / Estado</th>
            <th class="p-3">Cliente Titular</th>
            <th class="p-3">Bloques y Horarios (America/La_Paz)</th>
            <th class="p-3">Total / Saldo</th>
            <th class="p-3">Acciones Operativas</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-200">
          {#if cargando}
            <tr>
              <td colspan="5" class="p-4 text-slate-500">Consultando agenda de reservas...</td>
            </tr>
          {:else if reservas.length === 0}
            <tr>
              <td colspan="5" class="p-4 text-slate-500">
                No se encontraron reservas con los criterios seleccionados.
              </td>
            </tr>
          {:else}
            {#each reservas as res (res.id)}
              {@const seg = res.estado === 'HOLD' ? segundosHold(res.expiraHoldEn) : 0}
              <tr>
                <td class="p-3 space-y-1 align-top">
                  <div class="font-bold text-slate-900"><code>{res.codigoReserva}</code></div>
                  <div>
                    <span class="px-2 py-0.5 rounded bg-slate-200 text-slate-900 font-semibold">
                      {res.estado}
                    </span>
                  </div>
                  {#if res.estado === 'HOLD'}
                    <div class="text-[11px] font-mono text-indigo-800 font-bold">
                      Expira: {seg > 0 ? formatearMmSs(seg) : 'VENCIDO'}
                    </div>
                  {/if}
                </td>
                <td class="p-3 align-top">
                  <div class="font-semibold text-slate-900">{res.cliente.nombreCompleto}</div>
                  <div class="text-slate-600">{res.cliente.ciNit} · {res.cliente.telefono}</div>
                  <div class="text-slate-500">{res.cliente.correo}</div>
                </td>
                <td class="p-3 align-top space-y-1">
                  {#each res.detalles as det}
                    <div>
                      <strong>{det.espacioNombre}</strong>:
                      {formatearFechaHora(det.fechaInicio)} → {formatearFechaHora(det.fechaFin)}
                      <span class="text-slate-500">({Number(det.subtotalBs).toFixed(2)} Bs)</span>
                    </div>
                  {/each}
                  {#if res.servicios.length > 0}
                    <div class="text-slate-500">
                      Servicios: {res.servicios.map((s) => `${s.servicioNombre}×${s.cantidad} (${Number(s.subtotalBs).toFixed(2)} Bs)`).join(', ')}
                    </div>
                  {/if}
                </td>
                <td class="p-3 align-top space-y-0.5">
                  <div class="font-bold text-slate-900">Total: {Number(res.totalBs).toFixed(2)} Bs</div>
                  <div class="text-emerald-700">Pagado: {Number(res.pagadoBs).toFixed(2)} Bs</div>
                  <div class="text-slate-600">Saldo: {Number(res.saldoPendienteBs).toFixed(2)} Bs</div>
                  {#if res.requiereContrato}
                    <div class="text-[11px] text-indigo-800">
                      Contrato: <strong>{res.contratoResumen?.estadoFirma ?? 'SIN EMITIR'}</strong>
                    </div>
                  {/if}
                  {#if Number(res.montoGarantiaBs) > 0}
                    <div class="text-[11px] text-amber-900">
                      Garantía ({Number(res.montoGarantiaBs).toFixed(2)} Bs):
                      <strong>{res.garantiaResumen?.estado ?? 'PENDIENTE'}</strong>
                    </div>
                  {/if}
                </td>
                <td class="p-3 align-top space-y-1.5">
                  <div class="flex flex-wrap gap-1.5">
                    {#if ['HOLD', 'CONFIRMADA', 'EN_CURSO'].includes(res.estado) && res.saldoPendienteBs > 0 && puedeConfirmarPuente}
                      <a
                        href={`/recepcion/caja?reservaId=${res.id}`}
                        class="px-2.5 py-1 rounded bg-emerald-700 text-white font-semibold hover:bg-emerald-800"
                      >
                        Cobrar en Caja
                      </a>
                    {/if}

                    {#if res.estado === 'HOLD' && puedeConfirmarPuente && seg > 0 && res.pagadoBs >= res.adelantoMinimoBs}
                      <button
                        type="button"
                        disabled={procesandoId === res.id}
                        onclick={() => confirmarHoldOperativo(res)}
                        class="px-2.5 py-1 rounded bg-slate-900 text-white font-semibold hover:bg-slate-800 disabled:opacity-50"
                      >
                        Confirmar
                      </button>
                    {/if}

                    {#if res.estado === 'CONFIRMADA' || res.estado === 'EN_CURSO'}
                      <button
                        type="button"
                        disabled={procesandoId === res.id}
                        onclick={() => inspeccionarPaseQr(res)}
                        class="px-2.5 py-1 rounded bg-sky-700 text-white font-semibold hover:bg-sky-800 disabled:opacity-50"
                      >
                        Pase / Check-in QR
                      </button>
                    {/if}

                    {#if res.estado === 'HOLD' || res.estado === 'PEND_APROB_ADMIN' || res.estado === 'CONFIRMADA'}
                      <button
                        type="button"
                        disabled={procesandoId === res.id}
                        onclick={() => cancelarDesdeRecepcion(res)}
                        class="px-2.5 py-1 rounded border border-red-300 text-red-700 font-semibold hover:bg-red-50 disabled:opacity-50"
                      >
                        Cancelar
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
  {/if}
</div>
