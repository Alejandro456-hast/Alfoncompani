<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { page } from '$app/stores';
  import { api, ApiError } from '$lib/api';
  import { authStore } from '$lib/stores/auth';
  import {
    PermisoCodigo,
    type ValidacionQrRecepcionDto,
  } from '@alfoncompani/shared';

  interface BarcodeDetectorResultado {
    rawValue: string;
  }

  interface BarcodeDetectorConstructor {
    new (opciones: { formats: string[] }): {
      detect(fuente: HTMLVideoElement): Promise<BarcodeDetectorResultado[]>;
    };
  }

  let tokenQrInput = $state('');
  let validando = $state(false);
  let registrandoCheckin = $state(false);
  let validacion = $state<ValidacionQrRecepcionDto | null>(null);
  let mensajeExito = $state<string | null>(null);
  let mensajeError = $state<string | null>(null);

  // Soporte opcional de cámara del navegador con BarcodeDetector nativo + fallback a campo UUID
  let camaraActiva = $state(false);
  let avisoFallbackCamara = $state<string | null>(null);
  let inputUuidElemento = $state<HTMLInputElement | null>(null);
  let videoElemento = $state<HTMLVideoElement | null>(null);
  let streamActual: MediaStream | null = null;
  let intervaloEscaneo: ReturnType<typeof setInterval> | null = null;

  let puedeRealizarCheckin = $derived(
    Boolean(
      $authStore.usuario?.permisos?.includes(PermisoCodigo.REALIZAR_CHECKIN),
    ),
  );

  function formatearFechaHora(iso: string): string {
    return new Date(iso).toLocaleString('es-BO', {
      timeZone: 'America/La_Paz',
      dateStyle: 'short',
      timeStyle: 'short',
    });
  }

  async function consultarPase(tokenUuid?: string) {
    const tokenSesion = $authStore.token;
    const objetivo = (tokenUuid ?? tokenQrInput).trim();
    if (!tokenSesion || !puedeRealizarCheckin || !objetivo) return;

    validando = true;
    mensajeError = null;
    mensajeExito = null;
    try {
      validacion = await api.validarTokenQrRecepcion(objetivo, tokenSesion);
    } catch (err) {
      validacion = null;
      mensajeError =
        err instanceof ApiError
          ? `[HTTP ${err.status}] ${err.message}`
          : 'No se pudo validar el token QR.';
    } finally {
      validando = false;
    }
  }

  async function manejarSubmitValidacion(event: SubmitEvent) {
    event.preventDefault();
    await consultarPase();
  }

  async function ejecutarCheckin() {
    const tokenSesion = $authStore.token;
    if (!tokenSesion || !validacion || registrandoCheckin) return;

    registrandoCheckin = true;
    mensajeError = null;
    mensajeExito = null;
    try {
      const actualizada = await api.registrarCheckinQr(
        validacion.tokenQr,
        tokenSesion,
      );
      mensajeExito = `Ingreso registrado con éxito: reserva ${actualizada.codigoReserva} pasó a estado EN_CURSO.`;
      await consultarPase(validacion.tokenQr);
    } catch (err) {
      mensajeError =
        err instanceof ApiError
          ? `[HTTP ${err.status}] ${err.message}`
          : 'No se pudo registrar el check-in.';
    } finally {
      registrandoCheckin = false;
    }
  }

  function detenerCamara() {
    if (intervaloEscaneo) {
      clearInterval(intervaloEscaneo);
      intervaloEscaneo = null;
    }
    if (streamActual) {
      for (const track of streamActual.getTracks()) {
        track.stop();
      }
      streamActual = null;
    }
    camaraActiva = false;
  }

  async function iniciarCamaraQr() {
    mensajeError = null;
    avisoFallbackCamara = null;

    try {
      const DetectorCtor =
        typeof window !== 'undefined'
          ? (
              window as unknown as {
                BarcodeDetector?: BarcodeDetectorConstructor;
              }
            ).BarcodeDetector
          : undefined;

      if (!DetectorCtor || !navigator.mediaDevices?.getUserMedia) {
        avisoFallbackCamara =
          'Tu navegador actual no soporta BarcodeDetector nativo para escanear por cámara. Ingresa o pega el código UUID del Pase QR (o usa un lector óptico USB) en el campo habilitado.';
        inputUuidElemento?.focus();
        return;
      }

      streamActual = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      camaraActiva = true;

      // Esperar microtarea para enlazar el elemento <video>
      await Promise.resolve();
      if (videoElemento) {
        videoElemento.srcObject = streamActual;
        await videoElemento.play();
      }

      const detector = new DetectorCtor({ formats: ['qr_code'] });
      intervaloEscaneo = setInterval(async () => {
        if (!videoElemento || validando) return;
        try {
          const codigos = await detector.detect(videoElemento);
          if (codigos.length > 0 && codigos[0].rawValue) {
            tokenQrInput = codigos[0].rawValue.trim();
            detenerCamara();
            await consultarPase(tokenQrInput);
          }
        } catch {
          // Continuar intentando en el siguiente fotograma
        }
      }, 600);
    } catch {
      detenerCamara();
      avisoFallbackCamara =
        'No se pudo acceder a la cámara del dispositivo. Utiliza directamente el campo UUID para validar el Pase QR.';
      inputUuidElemento?.focus();
    }
  }

  onMount(() => {
    const tokenUrl = $page.url.searchParams.get('token');
    if (tokenUrl) {
      tokenQrInput = tokenUrl.trim();
      void consultarPase(tokenQrInput);
    }
  });

  onDestroy(() => {
    detenerCamara();
  });
</script>

<div class="space-y-6">
  <header class="flex flex-wrap items-center justify-between gap-3">
    <div class="space-y-1">
      <h1 class="text-xl sm:text-2xl font-bold text-slate-900">
        Validación de Pase Digital QR y Check-in Presencial
      </h1>
      <p class="text-xs text-slate-600">
        Escanea o ingresa el token UUID del Pase Digital QR para verificar titularidad, saldo
        pendiente y autorizar el ingreso (<code>EN_CURSO</code>).
      </p>
    </div>

    <a
      href="/recepcion/reservas"
      class="px-3.5 py-2 rounded-md border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-100"
    >
      ← Volver a Agenda de Recepción
    </a>
  </header>

  {#if !$authStore.token || !puedeRealizarCheckin}
    <div class="p-5 rounded-lg bg-amber-50 border border-amber-200 text-amber-950 text-sm space-y-2">
      <p class="font-semibold">
        Acceso restringido a personal con permiso <code>realizar_checkin</code>.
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

    <section class="bg-white border border-slate-200 rounded-lg p-5 shadow-sm space-y-4">
      <form onsubmit={manejarSubmitValidacion} class="space-y-3">
        <label for="qr-uuid" class="block text-xs font-bold text-slate-800">
          Token UUID del Pase Digital QR
        </label>
        <div class="flex flex-wrap gap-2">
          <input
            id="qr-uuid"
            type="text"
            bind:this={inputUuidElemento}
            bind:value={tokenQrInput}
            required
            placeholder="Ej. 550e8400-e29b-41d4-a716-446655440000"
            class="flex-1 min-w-[260px] px-3 py-2 border border-slate-300 rounded-md text-sm font-mono"
          />
          <button
            type="submit"
            disabled={validando}
            class="px-5 py-2 rounded-md bg-slate-900 text-white text-xs sm:text-sm font-semibold hover:bg-slate-800 disabled:opacity-50"
          >
            {validando ? 'Verificando...' : 'Validar Pase QR'}
          </button>

          {#if !camaraActiva}
            <button
              type="button"
              onclick={iniciarCamaraQr}
              class="px-4 py-2 rounded-md border border-emerald-700 text-emerald-900 bg-emerald-50 text-xs sm:text-sm font-semibold hover:bg-emerald-100"
            >
              Escanear con cámara
            </button>
          {:else}
            <button
              type="button"
              onclick={detenerCamara}
              class="px-4 py-2 rounded-md border border-red-300 text-red-700 bg-red-50 text-xs sm:text-sm font-semibold"
            >
              Detener cámara
            </button>
          {/if}
        </div>
      </form>

      {#if avisoFallbackCamara}
        <div
          role="status"
          class="p-3 rounded-md bg-amber-50 border border-amber-300 text-amber-950 text-xs font-medium"
        >
          {avisoFallbackCamara}
        </div>
      {/if}

      {#if camaraActiva}
        <div class="p-3 rounded-lg bg-slate-900 text-white space-y-2 flex flex-col items-center">
          <p class="text-xs text-emerald-300">
            Apunta la cámara hacia el código QR del cliente...
          </p>
          <video
            bind:this={videoElemento}
            muted
            playsinline
            class="w-full max-w-sm rounded border border-slate-700"
          ></video>
        </div>
      {/if}
    </section>

    {#if validacion}
      <section class="bg-white border-2 border-slate-900 rounded-lg p-5 shadow-sm space-y-4">
        <div class="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3">
          <div>
            <span
              class="inline-block px-2.5 py-0.5 rounded text-xs font-bold {validacion.puedeHacerCheckin
                ? 'bg-emerald-700 text-white'
                : validacion.estado === 'EN_CURSO'
                  ? 'bg-sky-700 text-white'
                  : 'bg-amber-200 text-amber-950'}"
            >
              ESTADO: {validacion.estado}
            </span>
            <h2 class="text-lg font-bold text-slate-900 mt-1">
              Reserva <code>{validacion.codigoReserva}</code>
            </h2>
            <p class="text-xs text-slate-600">{validacion.motivoEstado}</p>
          </div>

          {#if validacion.checkinEn}
            <div class="px-3 py-2 rounded bg-sky-50 border border-sky-200 text-xs text-sky-950">
              <strong>Check-in realizado:</strong>
              {formatearFechaHora(validacion.checkinEn)}
            </div>
          {/if}
        </div>

        <div class="grid md:grid-cols-2 gap-4 text-xs">
          <div class="p-3.5 rounded-md bg-slate-50 border border-slate-200 space-y-2">
            <h3 class="font-bold text-slate-900 text-sm">Cliente y Espacios</h3>
            <div>
              <strong>Titular:</strong> {validacion.cliente.nombreCompleto} ({validacion.cliente.ciNit})
            </div>
            <div>
              <strong>Contacto:</strong> {validacion.cliente.telefono} · {validacion.cliente.correo}
            </div>
            <div class="pt-1 space-y-1">
              <div class="font-semibold text-slate-800">Horarios autorizados:</div>
              <ul class="list-disc list-inside space-y-0.5">
                {#each validacion.detalles as det}
                  <li>
                    <strong>{det.espacioNombre}</strong>:
                    {formatearFechaHora(det.fechaInicio)} → {formatearFechaHora(det.fechaFin)}
                  </li>
                {/each}
              </ul>
            </div>
            {#if validacion.servicios.length > 0}
              <div class="pt-1">
                <strong>Equipamiento / Servicios:</strong>
                <ul class="list-disc list-inside">
                  {#each validacion.servicios as s}
                    <li>{s.servicioNombre} × {s.cantidad}</li>
                  {/each}
                </ul>
              </div>
            {/if}
          </div>

          <div class="p-3.5 rounded-md bg-emerald-50/60 border border-emerald-200 space-y-2">
            <h3 class="font-bold text-slate-900 text-sm">Resumen Financiero en Recepción</h3>
            <div class="flex justify-between">
              <span>Subtotal bruto:</span>
              <span>{validacion.resumenFinanciero.subtotalBs.toFixed(2)} Bs</span>
            </div>
            {#if validacion.resumenFinanciero.descuentoBs > 0}
              <div class="flex justify-between text-emerald-800">
                <span>Descuento combo:</span>
                <span>-{validacion.resumenFinanciero.descuentoBs.toFixed(2)} Bs</span>
              </div>
            {/if}
            <div class="flex justify-between font-bold text-slate-900 border-t border-emerald-200 pt-1.5">
              <span>Total Reserva:</span>
              <span>{validacion.resumenFinanciero.totalBs.toFixed(2)} Bs</span>
            </div>
            <div class="flex justify-between text-emerald-800 font-semibold">
              <span>Monto Pagado:</span>
              <span>{validacion.resumenFinanciero.pagadoBs.toFixed(2)} Bs</span>
            </div>
            <div
              class="flex justify-between p-2 rounded font-bold {validacion.resumenFinanciero
                .saldoPendienteBs > 0
                ? 'bg-amber-100 text-amber-950 border border-amber-300'
                : 'bg-emerald-100 text-emerald-900'}"
            >
              <span>Saldo Pendiente por Cobrar:</span>
              <span>{validacion.resumenFinanciero.saldoPendienteBs.toFixed(2)} Bs</span>
            </div>
            <div class="flex justify-between pt-1.5 border-t border-emerald-200/70">
              <span>Requiere Contrato Privado:</span>
              <strong>{validacion.requiereContrato ? 'SÍ' : 'NO'}</strong>
            </div>
            {#if validacion.requiereContrato}
              <div class="flex justify-between">
                <span>Estado del Contrato:</span>
                <strong
                  class={validacion.contratoResumen?.estadoFirma === 'FIRMADO'
                    ? 'text-emerald-800'
                    : 'text-amber-900'}
                >
                  {validacion.contratoResumen
                    ? `${validacion.contratoResumen.estadoFirma} (${validacion.contratoResumen.numeroContrato})`
                    : 'SIN EMITIR'}
                </strong>
              </div>
            {/if}
            {#if (validacion.montoGarantiaBs ?? 0) > 0 || validacion.garantiaResumen}
              <div class="flex justify-between">
                <span>
                  Depósito de Garantía ({Number(validacion.montoGarantiaBs ?? 0).toFixed(2)} Bs):
                </span>
                <strong
                  class={validacion.garantiaResumen?.estado === 'RECIBIDA'
                    ? 'text-emerald-800'
                    : 'text-amber-900'}
                >
                  {validacion.garantiaResumen
                    ? `${validacion.garantiaResumen.estado} (${Number(validacion.garantiaResumen.montoRecibidoBs).toFixed(2)} Bs)`
                    : 'PENDIENTE DE RECEPCIÓN'}
                </strong>
              </div>
            {/if}
          </div>
        </div>

        <div class="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <p class="text-xs text-slate-500">
            Al registrar el ingreso, todos los bloques de la reserva pasan a estado
            <code>EN_CURSO</code> y queda auditado en <code>bitacora_auditoria</code>.
          </p>
          <button
            type="button"
            disabled={!validacion.puedeHacerCheckin || registrandoCheckin}
            onclick={ejecutarCheckin}
            class="px-5 py-2.5 rounded-md bg-emerald-700 text-white text-xs sm:text-sm font-bold hover:bg-emerald-800 disabled:bg-slate-300 disabled:text-slate-600 disabled:cursor-not-allowed"
          >
            {registrandoCheckin
              ? 'Registrando ingreso...'
              : validacion.puedeHacerCheckin
                ? 'Registrar Ingreso / Check-in (Pasar a EN_CURSO)'
                : `Check-in no disponible (${validacion.estado})`}
          </button>
        </div>
      </section>
    {/if}
  {/if}
</div>
