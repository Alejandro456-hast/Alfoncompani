<script lang="ts">
  import { onMount } from 'svelte';
  import { page } from '$app/stores';
  import { api, ApiError } from '$lib/api';
  import { authStore } from '$lib/stores/auth';
  import {
    MetodoPago,
    PermisoCodigo,
    type PagoDto,
    type ReservaDto,
    type TurnoCajaDto,
  } from '@alfoncompani/shared';

  let turnoAbierto = $state<TurnoCajaDto | null>(null);
  let historialTurnos = $state<TurnoCajaDto[]>([]);
  let pendientesQr = $state<PagoDto[]>([]);
  let reservasActivas = $state<ReservaDto[]>([]);
  let cargando = $state(false);

  // Formularios de Caja
  let montoInicialInput = $state<number>(500);
  let montoContadoInput = $state<number>(0);
  let observacionesCierre = $state('');
  let procesandoCaja = $state(false);

  // Validación QR
  let motivosQr = $state<Record<number, string>>({});
  let procesandoPagoId = $state<number | null>(null);

  // Cobro presencial
  let reservaIdCobro = $state<number>(0);
  let metodoCobro = $state<string>(MetodoPago.EFECTIVO);
  let montoCobroBs = $state<number>(0);
  let referenciaCobro = $state('');
  let cobrandoPresencial = $state(false);

  let mensajeExito = $state<string | null>(null);
  let mensajeError = $state<string | null>(null);

  let puedeAbrirCaja = $derived(
    Boolean($authStore.usuario?.permisos?.includes(PermisoCodigo.ABRIR_CAJA)),
  );
  let puedeCerrarCaja = $derived(
    Boolean($authStore.usuario?.permisos?.includes(PermisoCodigo.CERRAR_CAJA)),
  );
  let puedeValidarPagos = $derived(
    Boolean(
      $authStore.usuario?.permisos?.includes(PermisoCodigo.VALIDAR_PAGO_QR),
    ),
  );
  let tieneAccesoModulo = $derived(
    puedeAbrirCaja || puedeCerrarCaja || puedeValidarPagos,
  );

  let reservaCobroSeleccionada = $derived(
    reservasActivas.find((r) => r.id === Number(reservaIdCobro)) ?? null,
  );

  function formatearFechaHora(iso: string | null): string {
    if (!iso) return '—';
    return new Date(iso).toLocaleString('es-BO', {
      timeZone: 'America/La_Paz',
      dateStyle: 'short',
      timeStyle: 'short',
    });
  }

  function sugerirMontoParaReserva(res: ReservaDto | null) {
    if (!res) return;
    if (res.estado === 'HOLD') {
      const faltaMinimo = Math.max(
        0,
        Number((res.adelantoMinimoBs - res.pagadoBs).toFixed(2)),
      );
      montoCobroBs = faltaMinimo > 0 ? faltaMinimo : res.saldoPendienteBs;
    } else {
      montoCobroBs = res.saldoPendienteBs;
    }
  }

  async function cargarTodo() {
    const token = $authStore.token;
    if (!token || !tieneAccesoModulo) return;
    cargando = true;
    try {
      const promesas: Promise<unknown>[] = [];

      if (puedeAbrirCaja || puedeCerrarCaja) {
        promesas.push(
          api.consultarTurnoActual(token).then((r) => {
            turnoAbierto = r.turno;
            if (r.turno) {
              montoContadoInput = r.turno.totalEfectivoEsperado;
            }
          }),
          api.listarTurnosCaja(token).then((lista) => {
            historialTurnos = lista;
          }),
        );
      }

      if (puedeValidarPagos) {
        promesas.push(
          api.listarPagosPendientesQr(token).then((lista) => {
            pendientesQr = lista;
          }),
          api.listarTodasReservas(token).then((todas) => {
            const cobrables = todas.filter(
              (x) =>
                ['HOLD', 'CONFIRMADA', 'EN_CURSO'].includes(x.estado) &&
                x.saldoPendienteBs > 0,
            );
            reservasActivas = cobrables;
            if (
              cobrables.length > 0 &&
              !cobrables.some((x) => x.id === reservaIdCobro)
            ) {
              reservaIdCobro = cobrables[0].id;
              sugerirMontoParaReserva(cobrables[0]);
            }
          }),
        );
      }

      await Promise.all(promesas);
    } catch (err) {
      mensajeError =
        err instanceof ApiError
          ? err.message
          : 'No se pudo cargar la información financiera de caja.';
    } finally {
      cargando = false;
    }
  }

  async function ejecutarAperturaTurno(event: SubmitEvent) {
    event.preventDefault();
    const token = $authStore.token;
    if (!token || procesandoCaja) return;
    procesandoCaja = true;
    mensajeExito = null;
    mensajeError = null;
    try {
      const nuevo = await api.abrirTurnoCaja(Number(montoInicialInput), token);
      mensajeExito = `Turno de caja #${nuevo.id} abierto con fondo inicial de ${nuevo.montoInicialBs.toFixed(2)} Bs.`;
      await cargarTodo();
    } catch (err) {
      mensajeError =
        err instanceof ApiError
          ? `[HTTP ${err.status}] ${err.message}`
          : 'Error al abrir el turno de caja.';
    } finally {
      procesandoCaja = false;
    }
  }

  async function ejecutarCierreTurno(event: SubmitEvent) {
    event.preventDefault();
    const token = $authStore.token;
    if (!token || procesandoCaja) return;
    procesandoCaja = true;
    mensajeExito = null;
    mensajeError = null;
    try {
      const cerrado = await api.cerrarTurnoCaja(
        {
          montoContadoBs: Number(montoContadoInput),
          observaciones: observacionesCierre.trim() || undefined,
        },
        token,
      );
      observacionesCierre = '';
      mensajeExito = `Turno #${cerrado.id} cerrado. Esperado: ${cerrado.totalEfectivoEsperado.toFixed(2)} Bs · Declarado: ${(cerrado.totalRealDeclarado ?? 0).toFixed(2)} Bs · Diferencia: ${(cerrado.diferenciaBs ?? 0).toFixed(2)} Bs.`;
      await cargarTodo();
    } catch (err) {
      mensajeError =
        err instanceof ApiError
          ? `[HTTP ${err.status}] ${err.message}`
          : 'Error al cerrar el turno de caja.';
    } finally {
      procesandoCaja = false;
    }
  }

  async function abrirArchivoComprobante(pagoId: number) {
    const token = $authStore.token;
    if (!token) return;
    mensajeError = null;
    try {
      const blob = await api.descargarComprobantePagoBlob(pagoId, token);
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank', 'noopener,noreferrer');
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      mensajeError =
        err instanceof ApiError
          ? `[HTTP ${err.status}] ${err.message}`
          : 'No se pudo abrir el archivo del comprobante.';
    }
  }

  async function procesarComprobanteQr(pago: PagoDto, aprobar: boolean) {
    const token = $authStore.token;
    if (!token || procesandoPagoId !== null) return;
    const motivo = motivosQr[pago.id]?.trim();
    if (!aprobar && !motivo) {
      mensajeError = `Ingresa el motivo obligatorio para rechazar el comprobante de ${pago.codigoReserva}.`;
      return;
    }

    procesandoPagoId = pago.id;
    mensajeExito = null;
    mensajeError = null;
    try {
      const res = await api.validarPagoQr(
        pago.id,
        { aprobar, motivo: motivo || undefined },
        token,
      );
      mensajeExito = aprobar
        ? `Comprobante QR de ${pago.codigoReserva} aprobado (${pago.montoBs.toFixed(2)} Bs).${res.reservaConfirmadaAutomaticamente ? ' La reserva pasó automáticamente a CONFIRMADA.' : ''}`
        : `Comprobante QR de ${pago.codigoReserva} rechazado y registrado en auditoría.`;
      await cargarTodo();
    } catch (err) {
      mensajeError =
        err instanceof ApiError
          ? `[HTTP ${err.status}] ${err.message}`
          : 'Error al validar el comprobante QR.';
    } finally {
      procesandoPagoId = null;
    }
  }

  async function ejecutarCobroPresencial(event: SubmitEvent) {
    event.preventDefault();
    const token = $authStore.token;
    if (!token || cobrandoPresencial || !reservaIdCobro) return;
    cobrandoPresencial = true;
    mensajeExito = null;
    mensajeError = null;
    try {
      const res = await api.registrarPagoPresencial(
        {
          reservaId: Number(reservaIdCobro),
          metodo: metodoCobro,
          montoBs: Number(montoCobroBs),
          referencia: referenciaCobro.trim() || undefined,
        },
        token,
      );
      referenciaCobro = '';
      mensajeExito = `Cobro presencial (${metodoCobro}) de ${res.pago.montoBs.toFixed(2)} Bs registrado en ${res.pago.codigoReserva}.${res.reservaConfirmadaAutomaticamente ? ' Reserva confirmada automáticamente (Pase QR habilitado).' : ''}`;
      await cargarTodo();
    } catch (err) {
      mensajeError =
        err instanceof ApiError
          ? `[HTTP ${err.status}] ${err.message}`
          : 'No se pudo registrar el cobro presencial.';
    } finally {
      cobrandoPresencial = false;
    }
  }

  onMount(async () => {
    await cargarTodo();
    const resUrl = $page.url.searchParams.get('reservaId');
    if (resUrl && !Number.isNaN(Number(resUrl))) {
      const idBuscado = Number(resUrl);
      const encontrada = reservasActivas.find((r) => r.id === idBuscado);
      if (encontrada) {
        reservaIdCobro = encontrada.id;
        sugerirMontoParaReserva(encontrada);
      }
    }
  });
</script>

<div class="space-y-6">
  <header class="flex flex-wrap items-center justify-between gap-3">
    <div class="space-y-1">
      <h1 class="text-xl sm:text-2xl font-bold text-slate-900">
        Turnos de Caja, Validación de Pagos QR y Cobros Presenciales
      </h1>
      <p class="text-xs text-slate-600">
        Integridad financiera RN-05, RN-07 y RN-08: máximo 1 turno <code>ABIERTO</code> por operador
        y confirmación automática al completar el adelanto requerido (50 % o 100 % por strikes).
      </p>
    </div>

    <button
      type="button"
      onclick={cargarTodo}
      disabled={cargando}
      class="px-3.5 py-2 rounded-md border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-100"
    >
      {cargando ? 'Actualizando...' : 'Actualizar Panel'}
    </button>
  </header>

  {#if !$authStore.token || !tieneAccesoModulo}
    <div class="p-5 rounded-lg bg-amber-50 border border-amber-200 text-amber-950 text-sm space-y-2">
      <p class="font-semibold">Acceso restringido a Recepción y Administración.</p>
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

    <!-- 1. CONTROL DE TURNO DE CAJA Y ARQUEO EN VIVO (HU-15) -->
    <section class="bg-white border-2 border-slate-900 rounded-lg p-5 shadow-sm space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
        <div>
          <h2 class="text-base font-bold text-slate-900">
            1. Mi Turno de Caja Actual ({$authStore.usuario?.nombreCompleto})
          </h2>
          <p class="text-xs text-slate-500">
            Todo movimiento en <code>EFECTIVO</code> (cobros, garantías recibidas o devoluciones) exige turno <code>ABIERTO</code>.
          </p>
        </div>

        {#if turnoAbierto}
          <span class="px-3 py-1 rounded bg-emerald-700 text-white text-xs font-bold">
            TURNO #{turnoAbierto.id} · ABIERTO
          </span>
        {:else}
          <span class="px-3 py-1 rounded bg-slate-200 text-slate-800 text-xs font-bold">
            SIN TURNO ABIERTO
          </span>
        {/if}
      </div>

      {#if !turnoAbierto}
        {#if puedeAbrirCaja}
          <form onsubmit={ejecutarAperturaTurno} class="flex flex-wrap items-end gap-3 text-xs">
            <div>
              <label for="caja-ini" class="block font-semibold text-slate-700 mb-1">
                Fondo inicial en efectivo (Bs)
              </label>
              <input
                id="caja-ini"
                type="number"
                min="0"
                step="0.01"
                bind:value={montoInicialInput}
                required
                class="w-44 px-3 py-2 border border-slate-300 rounded-md text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={procesandoCaja}
              class="px-5 py-2 rounded-md bg-emerald-700 text-white text-sm font-bold hover:bg-emerald-800 disabled:opacity-50"
            >
              {procesandoCaja ? 'Abriendo turno...' : 'Abrir Turno de Caja'}
            </button>
          </form>
        {/if}
      {:else}
        <div class="grid sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
          <div class="p-3 rounded bg-slate-50 border border-slate-200">
            <span class="text-slate-500 block">Fondo Inicial:</span>
            <strong class="text-sm text-slate-900">{turnoAbierto.montoInicialBs.toFixed(2)} Bs</strong>
          </div>
          <div class="p-3 rounded bg-slate-50 border border-slate-200">
            <span class="text-slate-500 block">+ Cobros Efectivo:</span>
            <strong class="text-sm text-emerald-800">+{turnoAbierto.cobrosEfectivoBs.toFixed(2)} Bs</strong>
          </div>
          <div class="p-3 rounded bg-slate-50 border border-slate-200">
            <span class="text-slate-500 block">+ Garantías Efectivo:</span>
            <strong class="text-sm text-emerald-800">+{turnoAbierto.garantiasEfectivoRecibidasBs.toFixed(2)} Bs</strong>
          </div>
          <div class="p-3 rounded bg-slate-50 border border-slate-200">
            <span class="text-slate-500 block">− Devoluc. Garantía Ef.:</span>
            <strong class="text-sm text-rose-800">−{turnoAbierto.devolucionesGarantiaEfectivoBs.toFixed(2)} Bs</strong>
          </div>
          <div class="p-3 rounded bg-emerald-50 border-2 border-emerald-500">
            <span class="text-emerald-950 font-semibold block">Efectivo Esperado:</span>
            <strong class="text-base text-emerald-950">{turnoAbierto.totalEfectivoEsperado.toFixed(2)} Bs</strong>
          </div>
          <div class="p-3 rounded bg-sky-50 border border-sky-200">
            <span class="text-sky-900 block">QR / Transferencias:</span>
            <strong class="text-sm text-sky-950">{turnoAbierto.totalQrEsperado.toFixed(2)} Bs</strong>
          </div>
        </div>

        {#if puedeCerrarCaja}
          <form
            onsubmit={ejecutarCierreTurno}
            class="pt-3 border-t border-slate-200 grid sm:grid-cols-12 gap-3 items-end text-xs"
          >
            <div class="sm:col-span-3">
              <label for="caja-contado" class="block font-semibold text-slate-700 mb-1">
                Efectivo físico contado (Bs)
              </label>
              <input
                id="caja-contado"
                type="number"
                min="0"
                step="0.01"
                bind:value={montoContadoInput}
                required
                class="w-full px-3 py-1.5 border border-slate-300 rounded text-sm"
              />
            </div>
            <div class="sm:col-span-6">
              <label for="caja-obs" class="block font-semibold text-slate-700 mb-1">
                Observaciones de arqueo (opcional)
              </label>
              <input
                id="caja-obs"
                type="text"
                bind:value={observacionesCierre}
                placeholder="Ej. Cuadre conforme al finalizar jornada"
                class="w-full px-3 py-1.5 border border-slate-300 rounded text-sm"
              />
            </div>
            <div class="sm:col-span-3">
              <button
                type="submit"
                disabled={procesandoCaja}
                class="w-full py-2 px-3 rounded bg-slate-900 text-white font-bold hover:bg-slate-800 disabled:opacity-50"
              >
                {procesandoCaja ? 'Cerrando...' : 'Cerrar Turno y Arquear'}
              </button>
            </div>
          </form>
        {/if}
      {/if}
    </section>

    {#if puedeValidarPagos}
      <!-- 2. BANDEJA DE COMPROBANTES QR PENDIENTES (HU-14) -->
      <section class="bg-white border border-slate-200 rounded-lg p-5 shadow-sm space-y-4">
        <h2 class="text-base font-bold text-slate-900">
          2. Bandeja de Comprobantes QR Pendientes ({pendientesQr.length})
        </h2>

        {#if pendientesQr.length === 0}
          <p class="text-xs text-slate-500">
            No existen comprobantes QR pendientes de verificación en este momento.
          </p>
        {:else}
          <div class="space-y-3">
            {#each pendientesQr as p (p.id)}
              <div class="p-4 rounded-lg bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-4 text-xs">
                <div class="space-y-1">
                  <div class="font-bold text-sm text-slate-900">
                    Reserva <code>{p.codigoReserva}</code> ({p.estadoReserva}) —
                    <span class="text-emerald-800">{p.montoBs.toFixed(2)} Bs</span>
                  </div>
                  <div class="text-slate-700">
                    Cliente: <strong>{p.clienteNombre}</strong> ({p.clienteCiNit}) · Ref.:
                    <code>{p.referencia ?? 'Sin referencia'}</code>
                  </div>
                  <div class="text-slate-500">Enviado: {formatearFechaHora(p.fechaPago)}</div>
                </div>

                <div class="flex flex-wrap items-center gap-2">
                  {#if p.tieneComprobante}
                    <button
                      type="button"
                      onclick={() => abrirArchivoComprobante(p.id)}
                      class="px-3 py-1.5 rounded border border-sky-600 text-sky-900 bg-sky-50 font-semibold hover:bg-sky-100"
                    >
                      Ver Comprobante
                    </button>
                  {/if}
                  <input
                    type="text"
                    aria-label={`Observación o motivo para pago ${p.id}`}
                    placeholder="Nota / Motivo rechazo..."
                    value={motivosQr[p.id] ?? ''}
                    oninput={(e) => {
                      motivosQr[p.id] = (e.currentTarget as HTMLInputElement).value;
                    }}
                    class="px-2.5 py-1.5 border border-slate-300 rounded bg-white w-48"
                  />
                  <button
                    type="button"
                    disabled={procesandoPagoId === p.id}
                    onclick={() => procesarComprobanteQr(p, true)}
                    class="px-3 py-1.5 rounded bg-emerald-700 text-white font-bold hover:bg-emerald-800 disabled:opacity-50"
                  >
                    Aprobar
                  </button>
                  <button
                    type="button"
                    disabled={procesandoPagoId === p.id}
                    onclick={() => procesarComprobanteQr(p, false)}
                    class="px-3 py-1.5 rounded bg-rose-700 text-white font-bold hover:bg-rose-800 disabled:opacity-50"
                  >
                    Rechazar
                  </button>
                </div>
              </div>
            {/each}
          </div>
        {/if}
      </section>

      <!-- 3. COBRO PRESENCIAL DE ADELANTO O SALDO -->
      <section class="bg-white border border-slate-200 rounded-lg p-5 shadow-sm space-y-4">
        <h2 class="text-base font-bold text-slate-900">
          3. Registrar Cobro Presencial (Adelanto o Saldo)
        </h2>

        {#if reservasActivas.length === 0}
          <p class="text-xs text-slate-500">
            No hay reservas activas con saldo pendiente por cobrar.
          </p>
        {:else}
          <form onsubmit={ejecutarCobroPresencial} class="space-y-3 text-xs">
            <div class="grid sm:grid-cols-4 gap-3">
              <div class="sm:col-span-2">
                <label for="cob-res" class="block font-semibold text-slate-700 mb-1">
                  Reserva con saldo pendiente
                </label>
                <select
                  id="cob-res"
                  bind:value={reservaIdCobro}
                  onchange={() => sugerirMontoParaReserva(reservaCobroSeleccionada)}
                  class="w-full px-3 py-2 border border-slate-300 rounded bg-white"
                >
                  {#each reservasActivas as r}
                    <option value={r.id}>
                      {r.codigoReserva} [{r.estado}] — {r.cliente.nombreCompleto} (Saldo: {r.saldoPendienteBs.toFixed(2)} Bs)
                    </option>
                  {/each}
                </select>
              </div>

              <div>
                <label for="cob-metodo" class="block font-semibold text-slate-700 mb-1">
                  Método de pago
                </label>
                <select
                  id="cob-metodo"
                  bind:value={metodoCobro}
                  class="w-full px-3 py-2 border border-slate-300 rounded bg-white"
                >
                  <option value="EFECTIVO">EFECTIVO (Exige Turno Abierto)</option>
                  <option value="QR">QR Presencial</option>
                  <option value="TRANSFERENCIA">TRANSFERENCIA</option>
                </select>
              </div>

              <div>
                <label for="cob-monto" class="block font-semibold text-slate-700 mb-1">
                  Monto a cobrar (Bs)
                </label>
                <input
                  id="cob-monto"
                  type="number"
                  min="0.01"
                  step="0.01"
                  bind:value={montoCobroBs}
                  required
                  class="w-full px-3 py-2 border border-slate-300 rounded"
                />
              </div>
            </div>

            {#if reservaCobroSeleccionada}
              <div class="p-3 rounded bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div>
                  Total: <strong>{reservaCobroSeleccionada.totalBs.toFixed(2)} Bs</strong> · Pagado:
                  <strong>{reservaCobroSeleccionada.pagadoBs.toFixed(2)} Bs</strong> · Adelanto exigido
                  ({reservaCobroSeleccionada.porcentajeAdelantoRequerido ?? 50} %):
                  <strong class="text-emerald-800">
                    {reservaCobroSeleccionada.adelantoMinimoBs.toFixed(2)} Bs
                  </strong>
                  {#if (reservaCobroSeleccionada.porcentajeAdelantoRequerido ?? 50) === 100}
                    <span class="ml-1 px-2 py-0.5 rounded bg-rose-100 text-rose-900 font-bold">
                      RN-08: 100 % por 3+ strikes
                    </span>
                  {/if}
                </div>
                <div class="flex gap-2">
                  <button
                    type="button"
                    onclick={() => (montoCobroBs = reservaCobroSeleccionada!.adelantoMinimoBs)}
                    class="underline text-emerald-800 font-semibold"
                  >
                    Cargar adelanto mínimo
                  </button>
                  <button
                    type="button"
                    onclick={() => (montoCobroBs = reservaCobroSeleccionada!.saldoPendienteBs)}
                    class="underline text-slate-800 font-semibold"
                  >
                    Cargar saldo total
                  </button>
                </div>
              </div>
            {/if}

            <div class="flex flex-wrap items-end gap-3">
              <div class="flex-1 min-w-[220px]">
                <label for="cob-ref" class="block font-semibold text-slate-700 mb-1">
                  Referencia / N° Recibo (opcional)
                </label>
                <input
                  id="cob-ref"
                  type="text"
                  bind:value={referenciaCobro}
                  placeholder="Ej. REC-00124 o N° operación bancaria"
                  class="w-full px-3 py-1.5 border border-slate-300 rounded"
                />
              </div>
              <button
                type="submit"
                disabled={cobrandoPresencial}
                class="px-5 py-2 rounded bg-emerald-700 text-white font-bold hover:bg-emerald-800 disabled:opacity-50"
              >
                {cobrandoPresencial ? 'Registrando cobro...' : 'Registrar Cobro Verificado'}
              </button>
            </div>
          </form>
        {/if}
      </section>
    {/if}

    <!-- 4. HISTORIAL DE CIERRES Y TURNOS -->
    {#if historialTurnos.length > 0}
      <section class="bg-white border border-slate-200 rounded-lg overflow-x-auto">
        <div class="p-4 border-b border-slate-200">
          <h2 class="text-sm font-bold text-slate-900">
            4. Historial de Turnos y Arqueos de Caja ({historialTurnos.length})
          </h2>
        </div>
        <table class="w-full text-xs text-left">
          <thead class="bg-slate-100 text-slate-700">
            <tr>
              <th class="p-3">Turno / Operador</th>
              <th class="p-3">Apertura → Cierre</th>
              <th class="p-3">Inicial / Movimientos Ef.</th>
              <th class="p-3">Esperado vs. Contado</th>
              <th class="p-3">Diferencia / Estado</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-200">
            {#each historialTurnos as t (t.id)}
              <tr>
                <td class="p-3">
                  <div class="font-bold">#{t.id} · {t.operadorNombre}</div>
                </td>
                <td class="p-3">
                  {formatearFechaHora(t.fechaApertura)} → {formatearFechaHora(t.fechaCierre)}
                </td>
                <td class="p-3">
                  Ini: {t.montoInicialBs.toFixed(2)} · Cob: +{t.cobrosEfectivoBs.toFixed(2)} · Gar: +{t.garantiasEfectivoRecibidasBs.toFixed(2)} / −{t.devolucionesGarantiaEfectivoBs.toFixed(2)}
                </td>
                <td class="p-3">
                  <div>Esperado: <strong>{t.totalEfectivoEsperado.toFixed(2)} Bs</strong></div>
                  <div>
                    Contado:
                    <strong>
                      {t.totalRealDeclarado !== null ? `${t.totalRealDeclarado.toFixed(2)} Bs` : '—'}
                    </strong>
                  </div>
                </td>
                <td class="p-3">
                  <span
                    class="px-2 py-0.5 rounded font-bold {t.estado === 'ABIERTO'
                      ? 'bg-emerald-100 text-emerald-900'
                      : 'bg-slate-200 text-slate-800'}"
                  >
                    {t.estado}
                  </span>
                  {#if t.diferenciaBs !== null}
                    <div
                      class="mt-1 font-bold {t.diferenciaBs === 0
                        ? 'text-emerald-700'
                        : 'text-rose-700'}"
                    >
                      Dif.: {t.diferenciaBs > 0 ? '+' : ''}{t.diferenciaBs.toFixed(2)} Bs
                    </div>
                  {/if}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </section>
    {/if}
  {/if}
</div>
