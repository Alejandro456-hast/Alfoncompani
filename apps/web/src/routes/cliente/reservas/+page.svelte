<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { api, ApiError } from '$lib/api';
  import { authStore } from '$lib/stores/auth';
  import {
    PermisoCodigo,
    type InstruccionesQrReservaDto,
    type PagoDto,
    type PaseQrDto,
    type PenalizacionDto,
    type ReservaDto,
  } from '@alfoncompani/shared';

  let reservas = $state<ReservaDto[]>([]);
  let misPenalizaciones = $state<PenalizacionDto[]>([]);
  let cargando = $state(false);
  let mensajeExito = $state<string | null>(null);
  let mensajeError = $state<string | null>(null);

  // Pase Digital QR
  let paseActivo = $state<PaseQrDto | null>(null);
  let cargandoPaseId = $state<number | null>(null);
  let copiadoToken = $state(false);

  // Panel de Pago por QR + Historial de pagos de la reserva seleccionada
  let instruccionesQrActivas = $state<InstruccionesQrReservaDto | null>(null);
  let pagosReservaActiva = $state<PagoDto[]>([]);
  let montoQrInput = $state<number>(0);
  let referenciaQrInput = $state('');
  let archivoComprobante = $state<File | null>(null);
  let subiendoPagoQr = $state(false);
  let cargandoPanelPagoId = $state<number | null>(null);

  // Contratos PDF
  let procesandoContratoId = $state<number | null>(null);

  // Cancelación
  let cancelandoId = $state<number | null>(null);
  let motivosCancelacion = $state<Record<number, string>>({});

  // Reloj en vivo para HOLD
  let ahoraMs = $state<number>(Date.now());
  let intervaloReloj: ReturnType<typeof setInterval> | null = null;

  let puedeVerPropias = $derived(
    Boolean(
      $authStore.usuario?.permisos?.includes(
        PermisoCodigo.VER_RESERVAS_PROPIAS,
      ),
    ),
  );

  let puedeRegistrarPago = $derived(
    Boolean(
      $authStore.usuario?.permisos?.includes(PermisoCodigo.REGISTRAR_PAGO),
    ),
  );

  let strikesActivosTotales = $derived(
    misPenalizaciones
      .filter((p) => !p.resuelta)
      .reduce((acc, p) => acc + p.puntosStrike, 0),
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
      case 'NO_SHOW':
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
      const [resData, penData] = await Promise.all([
        api.listarMisReservas(token),
        api.listarMisPenalizaciones(token),
      ]);
      reservas = resData;
      misPenalizaciones = penData;
    } catch (err) {
      mensajeError =
        err instanceof ApiError
          ? err.message
          : 'No se pudieron cargar tus reservas.';
    } finally {
      cargando = false;
    }
  }

  async function abrirPanelPagoQr(reserva: ReservaDto) {
    const token = $authStore.token;
    if (!token) return;
    cargandoPanelPagoId = reserva.id;
    mensajeError = null;
    try {
      const [instr, pagos] = await Promise.all([
        api.obtenerInstruccionesQr(reserva.id, token),
        api.listarPagosPorReserva(reserva.id, token),
      ]);
      instruccionesQrActivas = instr;
      pagosReservaActiva = pagos;
      montoQrInput =
        instr.faltaParaConfirmarBs > 0
          ? instr.faltaParaConfirmarBs
          : instr.saldoTotalPendienteBs;
      referenciaQrInput = '';
      archivoComprobante = null;
    } catch (err) {
      mensajeError =
        err instanceof ApiError
          ? `[HTTP ${err.status}] ${err.message}`
          : 'No se pudieron cargar las instrucciones de pago QR.';
    } finally {
      cargandoPanelPagoId = null;
    }
  }

  async function enviarComprobanteQr(event: SubmitEvent) {
    event.preventDefault();
    const token = $authStore.token;
    if (!token || !instruccionesQrActivas || subiendoPagoQr) return;
    if (!archivoComprobante) {
      mensajeError =
        'Selecciona una imagen (PNG, JPG, WEBP) o PDF con tu comprobante de pago QR.';
      return;
    }

    subiendoPagoQr = true;
    mensajeExito = null;
    mensajeError = null;
    try {
      const pago = await api.subirComprobanteQr(
        {
          reservaId: instruccionesQrActivas.reservaId,
          montoBs: Number(montoQrInput),
          referencia: referenciaQrInput.trim(),
          archivo: archivoComprobante,
        },
        token,
      );
      mensajeExito = `Comprobante QR enviado (${pago.montoBs.toFixed(2)} Bs · Ref. ${pago.referencia}). Recepción verificará tu abono para habilitar el Pase QR.`;
      const resActual = reservas.find(
        (r) => r.id === instruccionesQrActivas!.reservaId,
      );
      await cargarMisReservas();
      if (resActual) {
        await abrirPanelPagoQr(resActual);
      }
    } catch (err) {
      mensajeError =
        err instanceof ApiError
          ? `[HTTP ${err.status}] ${err.message}`
          : 'Error al subir el comprobante QR.';
    } finally {
      subiendoPagoQr = false;
    }
  }

  async function generarODescargarContratoPdf(res: ReservaDto) {
    const token = $authStore.token;
    if (!token || procesandoContratoId !== null) return;
    procesandoContratoId = res.id;
    mensajeError = null;
    try {
      let contratoId = res.contratoResumen?.id;
      if (!contratoId) {
        const generado = await api.generarContrato(res.id, {}, token);
        contratoId = generado.id;
        await cargarMisReservas();
      }
      const blob = await api.descargarContratoPdfBlob(contratoId, token);
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank', 'noopener,noreferrer');
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      mensajeError =
        err instanceof ApiError
          ? `[HTTP ${err.status}] ${err.message}`
          : 'No se pudo generar o descargar el Contrato Privado en PDF.';
    } finally {
      procesandoContratoId = null;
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
      if (instruccionesQrActivas?.reservaId === reserva.id) {
        instruccionesQrActivas = null;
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
        Mis Reservas, Pagos QR, Contratos PDF y Pase Digital
      </h1>
      <p class="text-xs text-slate-600">
        Sube tu comprobante de pago por QR para confirmar tus reservas en <code>HOLD</code>,
        descarga tu Contrato Privado en PDF y obtén tu Pase Digital QR de ingreso.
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
      <div class="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold">
        {mensajeExito}
      </div>
    {/if}
    {#if mensajeError}
      <div role="alert" class="p-3 rounded-md bg-red-50 border border-red-200 text-red-900 text-xs font-semibold">
        {mensajeError}
      </div>
    {/if}

    <!-- ALERTA DE STRIKES / PENALIZACIONES PROPIAS (RN-08) -->
    {#if misPenalizaciones.length > 0}
      <section
        class="rounded-lg border p-4 text-xs space-y-2 {strikesActivosTotales >= 3
          ? 'bg-rose-50 border-rose-400 text-rose-950'
          : 'bg-amber-50 border-amber-300 text-amber-950'}"
      >
        <div class="font-bold text-sm">
          {#if strikesActivosTotales >= 3}
            Restricción RN-08 Activa ({strikesActivosTotales} strikes no resueltos): Tus reservas exigen pago del 100 % por adelantado.
          {:else}
            Historial de Penalizaciones (Strikes activos: {strikesActivosTotales} / 3)
          {/if}
        </div>
        <ul class="space-y-1">
          {#each misPenalizaciones as pen (pen.id)}
            <li>
              Reserva <code>{pen.codigoReserva}</code> · <strong>{pen.motivo}</strong> (+{pen.puntosStrike}
              strike{pen.multaBs > 0 ? ` · Multa ${pen.multaBs.toFixed(2)} Bs` : ''}) —
              <span class="font-semibold">{pen.resuelta ? 'RESUELTA' : 'ACTIVA'}</span>
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    <!-- PANEL DE PAGO POR QR Y SUBIDA DE COMPROBANTE (HU-14) -->
    {#if instruccionesQrActivas}
      <section class="rounded-xl border-2 border-indigo-700 bg-white p-5 shadow-md space-y-4 text-xs">
        <div class="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3">
          <div>
            <span class="px-2.5 py-0.5 rounded bg-indigo-700 text-white font-bold">
              PAGO POR QR Y ENVÍO DE COMPROBANTE
            </span>
            <h2 class="text-base font-bold text-slate-900 mt-1">
              Reserva <code>{instruccionesQrActivas.codigoReserva}</code> ({instruccionesQrActivas.estadoReserva})
            </h2>
            <p class="text-slate-600">
              {instruccionesQrActivas.bancoSimulado} · Titular: {instruccionesQrActivas.titularCuenta}
            </p>
          </div>
          <button
            type="button"
            onclick={() => (instruccionesQrActivas = null)}
            class="px-3 py-1 rounded border border-slate-300 font-semibold text-slate-700 hover:bg-slate-100"
          >
            Cerrar Panel Pagos
          </button>
        </div>

        {#if instruccionesQrActivas.restringidoPorStrikes}
          <div class="p-3 rounded bg-rose-50 border border-rose-300 text-rose-950 font-bold">
            Atención (RN-08): Por contar con {instruccionesQrActivas.strikesCliente} strikes activos, se requiere abonar el 100 % ({instruccionesQrActivas.adelantoMinimoRequeridoBs.toFixed(2)} Bs) para confirmar esta reserva.
          </div>
        {/if}

        <div class="grid md:grid-cols-12 gap-5 items-start">
          <div class="md:col-span-4 flex flex-col items-center gap-2 bg-slate-50 p-4 rounded-lg border border-slate-200">
            <img
              src={instruccionesQrActivas.qrPagoDataUrl}
              alt={`QR de pago para ${instruccionesQrActivas.codigoReserva}`}
              class="w-44 h-44 rounded bg-white border border-slate-200"
            />
            <div class="text-center space-y-0.5">
              <div class="font-bold text-slate-900">
                Glosa: <code>{instruccionesQrActivas.glosaSugerida}</code>
              </div>
              <div class="text-slate-600">
                Adelanto requerido ({instruccionesQrActivas.porcentajeAdelantoRequerido} %):
                <strong class="text-emerald-800">
                  {instruccionesQrActivas.adelantoMinimoRequeridoBs.toFixed(2)} Bs
                </strong>
              </div>
            </div>
          </div>

          <div class="md:col-span-8 space-y-4">
            <div class="grid grid-cols-3 gap-2 p-3 rounded bg-slate-50 border border-slate-200">
              <div>
                <span class="text-slate-500 block">Total Reserva:</span>
                <strong>{instruccionesQrActivas.totalBs.toFixed(2)} Bs</strong>
              </div>
              <div>
                <span class="text-slate-500 block">Verificado / En revisión:</span>
                <strong class="text-emerald-800">
                  {instruccionesQrActivas.pagadoVerificadoBs.toFixed(2)} Bs
                </strong>
                {#if instruccionesQrActivas.pagadoPendienteBs > 0}
                  <span class="text-amber-800">
                    (+{instruccionesQrActivas.pagadoPendienteBs.toFixed(2)} Bs pend.)
                  </span>
                {/if}
              </div>
              <div>
                <span class="text-slate-500 block">Saldo pendiente:</span>
                <strong>{instruccionesQrActivas.saldoTotalPendienteBs.toFixed(2)} Bs</strong>
              </div>
            </div>

            {#if puedeRegistrarPago && instruccionesQrActivas.saldoTotalPendienteBs > 0}
              <form onsubmit={enviarComprobanteQr} class="p-3.5 rounded-lg border border-indigo-200 bg-indigo-50/40 space-y-3">
                <div class="font-bold text-slate-900">
                  Subir Comprobante de Pago QR (PNG, JPG, WEBP o PDF · máx. 5 MB)
                </div>
                <div class="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label for="qr-monto" class="block font-semibold mb-1">Monto abonado (Bs)</label>
                    <input
                      id="qr-monto"
                      type="number"
                      min="0.01"
                      max={instruccionesQrActivas.saldoTotalPendienteBs}
                      step="0.01"
                      bind:value={montoQrInput}
                      required
                      class="w-full px-3 py-1.5 border border-slate-300 rounded bg-white"
                    />
                  </div>
                  <div>
                    <label for="qr-ref" class="block font-semibold mb-1">
                      N° de operación / referencia bancaria
                    </label>
                    <input
                      id="qr-ref"
                      type="text"
                      bind:value={referenciaQrInput}
                      required
                      placeholder="Ej. BNB-9843120"
                      class="w-full px-3 py-1.5 border border-slate-300 rounded bg-white"
                    />
                  </div>
                </div>
                <div>
                  <label for="qr-file" class="block font-semibold mb-1">
                    Archivo del comprobante
                  </label>
                  <input
                    id="qr-file"
                    type="file"
                    accept=".png,.jpg,.jpeg,.webp,.pdf,image/png,image/jpeg,image/webp,application/pdf"
                    required
                    onchange={(e) => {
                      const files = (e.currentTarget as HTMLInputElement).files;
                      archivoComprobante = files && files.length > 0 ? files[0] : null;
                    }}
                    class="w-full text-xs"
                  />
                </div>
                <button
                  type="submit"
                  disabled={subiendoPagoQr}
                  class="px-4 py-2 rounded bg-indigo-700 text-white font-bold hover:bg-indigo-800 disabled:opacity-50"
                >
                  {subiendoPagoQr ? 'Enviando comprobante...' : 'Enviar Comprobante para Validación'}
                </button>
              </form>
            {/if}

            {#if pagosReservaActiva.length > 0}
              <div class="space-y-1.5">
                <div class="font-bold text-slate-900">
                  Historial de pagos de esta reserva ({pagosReservaActiva.length}):
                </div>
                <ul class="space-y-1">
                  {#each pagosReservaActiva as pg (pg.id)}
                    <li class="flex flex-wrap items-center justify-between gap-2 p-2 rounded bg-slate-50 border border-slate-200">
                      <span>
                        <strong>{pg.metodo}</strong> · {pg.montoBs.toFixed(2)} Bs
                        {#if pg.referencia}
                          (Ref: <code>{pg.referencia}</code>)
                        {/if}
                      </span>
                      <span
                        class="px-2 py-0.5 rounded font-bold {pg.estado === 'VERIFICADO'
                          ? 'bg-emerald-100 text-emerald-900'
                          : pg.estado === 'PENDIENTE'
                            ? 'bg-amber-100 text-amber-900'
                            : 'bg-rose-100 text-rose-900'}"
                      >
                        {pg.estado}
                      </span>
                    </li>
                  {/each}
                </ul>
              </div>
            {/if}
          </div>
        </div>
      </section>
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
                    {formatearFechaHora(d.fechaFin)} ({Number(d.subtotalBs).toFixed(2)} Bs)
                  </li>
                {/each}
              </ul>
            </div>

            {#if paseActivo.servicios.length > 0}
              <div class="space-y-1">
                <div class="font-bold text-slate-900">Servicios adicionales:</div>
                <ul class="list-disc list-inside text-slate-700 space-y-0.5">
                  {#each paseActivo.servicios as srv}
                    <li>
                      {srv.servicioNombre} × {srv.cantidad} ({Number(srv.subtotalBs).toFixed(2)} Bs)
                    </li>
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
                  {#if res.codigoPromocion}
                    <span class="text-[11px] px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 font-semibold">
                      Cupón: {res.codigoPromocion}
                    </span>
                  {/if}
                  {#if res.contratoResumen}
                    <span class="text-[11px] px-2 py-0.5 rounded bg-indigo-50 text-indigo-900 border border-indigo-200">
                      Contrato: {res.contratoResumen.estadoFirma}
                    </span>
                  {/if}
                  {#if res.garantiaResumen}
                    <span class="text-[11px] px-2 py-0.5 rounded bg-amber-50 text-amber-900 border border-amber-200">
                      Garantía: {res.garantiaResumen.estado}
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
                  <span class="font-semibold">{Number(det.subtotalBs).toFixed(2)} Bs</span>
                </div>
              {/each}
            </div>

            {#if res.servicios.length > 0}
              <div class="text-xs text-slate-700 bg-slate-50/70 px-3 py-1.5 rounded border border-slate-200">
                <strong>Servicios adicionales:</strong>
                {#each res.servicios as srv, i}
                  {i > 0 ? ' · ' : ' '}{srv.servicioNombre} × {srv.cantidad} ({Number(srv.subtotalBs).toFixed(2)} Bs)
                {/each}
              </div>
            {/if}

            <div class="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 text-xs">
              <div class="flex flex-wrap gap-3">
                <span>Total: <strong class="text-slate-900">{res.totalBs.toFixed(2)} Bs</strong></span>
                <span>
                  Adelanto {res.porcentajeAdelantoRequerido ?? 50} %:
                  <strong class="text-emerald-800">{res.adelantoMinimoBs.toFixed(2)} Bs</strong>
                </span>
                <span>Pagado: <strong class="text-emerald-700">{res.pagadoBs.toFixed(2)} Bs</strong></span>
                <span>Saldo: <strong>{res.saldoPendienteBs.toFixed(2)} Bs</strong></span>
                <span>Garantía: <strong class="text-amber-900">{res.montoGarantiaBs.toFixed(2)} Bs</strong></span>
              </div>

              <div class="flex flex-wrap items-center gap-2">
                {#if ['HOLD', 'CONFIRMADA', 'EN_CURSO'].includes(res.estado)}
                  <button
                    type="button"
                    disabled={cargandoPanelPagoId === res.id}
                    onclick={() => abrirPanelPagoQr(res)}
                    class="px-3 py-1.5 rounded bg-indigo-700 text-white font-semibold hover:bg-indigo-800 disabled:opacity-50"
                  >
                    {cargandoPanelPagoId === res.id
                      ? 'Abriendo...'
                      : res.saldoPendienteBs > 0
                        ? 'Pagar por QR / Subir Comprobante'
                        : 'Ver Pagos'}
                  </button>
                {/if}

                {#if res.requiereContrato && !['CANCELADA', 'EXPIRADA', 'NO_SHOW'].includes(res.estado)}
                  <button
                    type="button"
                    disabled={procesandoContratoId === res.id}
                    onclick={() => generarODescargarContratoPdf(res)}
                    class="px-3 py-1.5 rounded border border-indigo-700 text-indigo-900 bg-indigo-50 font-semibold hover:bg-indigo-100 disabled:opacity-50"
                  >
                    {procesandoContratoId === res.id
                      ? 'Generando PDF...'
                      : 'Contrato Privado PDF'}
                  </button>
                {/if}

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
                    class="px-2.5 py-1 border border-slate-300 rounded text-xs w-36"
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
