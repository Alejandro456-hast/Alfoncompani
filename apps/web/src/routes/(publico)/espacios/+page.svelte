<script lang="ts">
  import { onMount } from 'svelte';
  import { api, ApiError } from '$lib/api';
  import {
    UbicacionEspacio,
    type EspacioDto,
    type PaqueteComboDto,
    type ResultadoCotizacionDto,
    type ServicioAdicionalDto,
  } from '@alfoncompani/shared';

  const DIAS_NOMBRE = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

  function obtenerFechaMananaLaPaz(): string {
    const manana = new Date(Date.now() + 24 * 60 * 60_000);
    const partes = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/La_Paz',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(manana);
    const y = partes.find((p) => p.type === 'year')?.value ?? '2026';
    const m = partes.find((p) => p.type === 'month')?.value ?? '12';
    const d = partes.find((p) => p.type === 'day')?.value ?? '21';
    return `${y}-${m}-${d}`;
  }

  const mananaLaPaz = obtenerFechaMananaLaPaz();

  let espacios = $state<EspacioDto[]>([]);
  let combos = $state<PaqueteComboDto[]>([]);
  let servicios = $state<ServicioAdicionalDto[]>([]);
  let cargandoCatalogo = $state(true);
  let errorCatalogo = $state<string | null>(null);

  // Estado del Cotizador Interactivo (inicializado mañana a las 10:00 en America/La_Paz)
  let modoCotizar = $state<'ESPACIO' | 'COMBO'>('ESPACIO');
  let espacioSeleccionadoId = $state<number>(1);
  let comboSeleccionadoId = $state<number>(1);
  let fechaInicioLocal = $state(`${mananaLaPaz}T10:00`);
  let fechaFinLocal = $state(`${mananaLaPaz}T16:00`);
  let esFeriado = $state(false);
  let cantidadesServicios = $state<Record<number, number>>({});

  let cotizando = $state(false);
  let errorCotizacion = $state<string | null>(null);
  let resultadoCotizacion = $state<ResultadoCotizacionDto | null>(null);

  let espaciosVisibles = $derived(
    espacios.filter((e) => e.estado !== 'INACTIVO'),
  );
  let espaciosInteriores = $derived(
    espaciosVisibles.filter((e) => e.ubicacion === UbicacionEspacio.INTERIOR),
  );
  let espaciosExteriores = $derived(
    espaciosVisibles.filter((e) => e.ubicacion === UbicacionEspacio.EXTERIOR),
  );

  function formatearEnLaPaz(iso: string): string {
    return new Date(iso).toLocaleString('es-BO', {
      timeZone: 'America/La_Paz',
      dateStyle: 'short',
      timeStyle: 'short',
    });
  }

  function aIsoLaPaz(datetimeLocal: string): string {
    // datetime-local viene como YYYY-MM-DDTHH:mm
    return `${datetimeLocal}:00-04:00`;
  }

  function precargarEspacioEnCotizador(espacio: EspacioDto) {
    modoCotizar = 'ESPACIO';
    espacioSeleccionadoId = espacio.id;
    resultadoCotizacion = null;
    errorCotizacion = null;

    if (espacio.duracionMinimaMin >= 240) {
      fechaInicioLocal = `${mananaLaPaz}T10:00`;
      fechaFinLocal = `${mananaLaPaz}T16:00`;
    } else {
      fechaInicioLocal = `${mananaLaPaz}T10:00`;
      fechaFinLocal = `${mananaLaPaz}T12:00`;
    }

    document
      .getElementById('seccion-cotizador')
      ?.scrollIntoView({ behavior: 'smooth' });
  }

  function precargarComboEnCotizador(combo: PaqueteComboDto) {
    modoCotizar = 'COMBO';
    comboSeleccionadoId = combo.id;
    fechaInicioLocal = `${mananaLaPaz}T10:00`;
    fechaFinLocal = `${mananaLaPaz}T16:00`;
    resultadoCotizacion = null;
    errorCotizacion = null;

    document
      .getElementById('seccion-cotizador')
      ?.scrollIntoView({ behavior: 'smooth' });
  }

  async function cargarCatalogo() {
    cargandoCatalogo = true;
    errorCatalogo = null;
    try {
      const [espData, combData, srvData] = await Promise.all([
        api.listarEspacios(),
        api.listarCombos(false),
        api.listarServicios(false),
      ]);
      espacios = espData;
      combos = combData;
      servicios = srvData;

      const primerDisponible = espData.find((e) => e.estado === 'DISPONIBLE');
      if (primerDisponible) {
        espacioSeleccionadoId = primerDisponible.id;
      } else if (espData.length > 0) {
        espacioSeleccionadoId = espData[0].id;
      }
      if (combData.length > 0) {
        comboSeleccionadoId = combData[0].id;
      }
    } catch (err) {
      errorCatalogo =
        err instanceof ApiError
          ? err.message
          : 'No se pudo cargar el catálogo de espacios.';
    } finally {
      cargandoCatalogo = false;
    }
  }

  async function ejecutarCotizacion(event: SubmitEvent) {
    event.preventDefault();
    cotizando = true;
    errorCotizacion = null;
    resultadoCotizacion = null;

    const serviciosSeleccionados = Object.entries(cantidadesServicios)
      .map(([idStr, cant]) => ({ servicioId: Number(idStr), cantidad: Number(cant) }))
      .filter((s) => s.cantidad > 0);

    try {
      resultadoCotizacion = await api.cotizar({
        ...(modoCotizar === 'ESPACIO'
          ? { espacioId: Number(espacioSeleccionadoId) }
          : { comboId: Number(comboSeleccionadoId) }),
        fechaInicio: aIsoLaPaz(fechaInicioLocal),
        fechaFin: aIsoLaPaz(fechaFinLocal),
        esFeriado,
        servicios:
          serviciosSeleccionados.length > 0 ? serviciosSeleccionados : undefined,
      });
    } catch (err) {
      errorCotizacion =
        err instanceof ApiError
          ? `[HTTP ${err.status}] ${err.message}`
          : 'Error inesperado al calcular la cotización.';
    } finally {
      cotizando = false;
    }
  }

  onMount(() => {
    void cargarCatalogo();
  });
</script>

<div class="space-y-8">
  <header class="space-y-1">
    <h1 class="text-xl sm:text-2xl font-bold text-slate-900">
      Catálogo de Espacios, Paquetes Combo y Cotizador en Línea
    </h1>
    <p class="text-sm text-slate-600">
      Horario operativo: Lunes a Domingo desde las <code>08:00</code> (exteriores hasta
      <code>22:30</code>; salones y cocina principal hasta <code>00:30</code> ordinario). Todos los
      montos están expresados en Bolivianos (<code>Bs</code>).
    </p>
  </header>

  {#if errorCatalogo}
    <div class="p-4 rounded-md bg-red-50 border border-red-200 text-red-800 text-sm">
      {errorCatalogo}
    </div>
  {:else if cargandoCatalogo}
    <div class="p-6 bg-white border border-slate-200 rounded-lg text-sm text-slate-500">
      Cargando espacios y tarifas vigentes...
    </div>
  {:else}
    <!-- ÁREA INTERIOR -->
    <section class="space-y-3">
      <div class="flex items-center justify-between">
        <h2 class="text-lg font-bold text-slate-900">
          Área Interior ({espaciosInteriores.length})
        </h2>
        <span class="text-xs px-2.5 py-1 rounded bg-slate-200 text-slate-800 font-medium">
          Eventos · Catering · Extensión hasta 00:30
        </span>
      </div>

      <div class="grid md:grid-cols-2 gap-4">
        {#each espaciosInteriores as esp}
          <article class="bg-white border border-slate-200 rounded-lg p-5 shadow-sm flex flex-col justify-between gap-4">
            <div class="space-y-3">
              <div class="flex items-start justify-between gap-2">
                <div>
                  <span class="text-xs font-medium text-emerald-700">
                    {esp.tipoEspacio?.nombre ?? 'Interior'}
                  </span>
                  <h3 class="text-base font-bold text-slate-900">{esp.nombre}</h3>
                </div>
                <span
                  class="text-xs font-semibold px-2 py-0.5 rounded {esp.estado === 'DISPONIBLE'
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-amber-100 text-amber-800'}"
                >
                  {esp.estado}
                </span>
              </div>

              <div class="flex flex-wrap gap-1.5 text-xs">
                <span class="px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                  Capacidad: {esp.capacidad} pers.
                </span>
                {#if esp.cantidadBalcones > 0}
                  <span class="px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200">
                    {esp.cantidadBalcones} balcones ({esp.cantidadBalcones * 6} plazas)
                  </span>
                {/if}
                {#if esp.tieneCocinaAuxiliar}
                  <span class="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                    Cocina auxiliar incluida
                  </span>
                {/if}
                <span class="px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                  Mín.: {esp.duracionMinimaMin / 60} h
                </span>
                <span class="px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                  Buffer limpieza: {esp.tiempoBufferMin} min
                </span>
                <span class="px-2 py-0.5 rounded bg-amber-50 text-amber-900 border border-amber-200">
                  Garantía base: {esp.montoGarantia.toFixed(2)} Bs
                </span>
                {#if esp.tipoEspacio?.requiereContrato}
                  <span class="px-2 py-0.5 rounded bg-slate-900 text-white">
                    Requiere Contrato
                  </span>
                {/if}
              </div>

              {#if esp.tarifas && esp.tarifas.length > 0}
                <div class="border-t border-slate-100 pt-2 space-y-1">
                  <p class="text-xs font-semibold text-slate-700">Tarifas vigentes:</p>
                  <ul class="text-xs text-slate-600 space-y-0.5">
                    {#each esp.tarifas as t}
                      <li class="flex justify-between gap-2">
                        <span>
                          <code>{t.modalidad}</code> · {t.horaInicio}–{t.horaFin}
                          {#if t.diaSemana !== null}
                            ({DIAS_NOMBRE[t.diaSemana]})
                          {/if}
                          {#if t.esFeriado}
                            (Feriado)
                          {/if}
                        </span>
                        <span class="font-semibold text-slate-900">
                          {t.precioBs.toFixed(2)} Bs{t.modalidad === 'BLOQUE_6H' ? '' : '/h'}
                        </span>
                      </li>
                    {/each}
                  </ul>
                </div>
              {/if}
            </div>

            <div class="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={esp.estado !== 'DISPONIBLE'}
                onclick={() => precargarEspacioEnCotizador(esp)}
                class="w-full py-2 px-3 rounded-md border border-slate-300 text-slate-800 text-xs font-medium hover:bg-slate-100 disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed"
              >
                {esp.estado === 'DISPONIBLE' ? 'Cotizar' : esp.estado}
              </button>
              {#if esp.estado === 'DISPONIBLE'}
                <a
                  href={`/reservas/nueva?espacioId=${esp.id}`}
                  class="w-full py-2 px-3 rounded-md bg-emerald-700 text-white text-xs font-semibold text-center hover:bg-emerald-800"
                >
                  Reservar ahora
                </a>
              {:else}
                <span class="w-full py-2 px-3 rounded-md bg-slate-200 text-slate-500 text-xs font-medium text-center cursor-not-allowed">
                  No disponible
                </span>
              {/if}
            </div>
          </article>
        {/each}
      </div>
    </section>

    <!-- ÁREA EXTERIOR -->
    <section class="space-y-3">
      <div class="flex items-center justify-between">
        <h2 class="text-lg font-bold text-slate-900">
          Área Exterior ({espaciosExteriores.length})
        </h2>
        <span class="text-xs px-2.5 py-1 rounded bg-emerald-100 text-emerald-900 font-medium">
          Deportes y Entrenamiento · 08:00 a 22:30
        </span>
      </div>

      <div class="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {#each espaciosExteriores as esp}
          <article class="bg-white border border-slate-200 rounded-lg p-4 shadow-sm flex flex-col justify-between gap-3">
            <div class="space-y-2">
              <div class="flex items-start justify-between gap-2">
                <div>
                  <span class="text-xs font-medium text-emerald-700">
                    {esp.tipoEspacio?.nombre ?? 'Exterior'}
                  </span>
                  <h3 class="text-sm font-bold text-slate-900">{esp.nombre}</h3>
                </div>
                <span
                  class="text-[11px] font-semibold px-2 py-0.5 rounded {esp.estado === 'DISPONIBLE'
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-amber-100 text-amber-800'}"
                >
                  {esp.estado}
                </span>
              </div>

              <div class="text-xs text-slate-600 space-y-0.5">
                <div>Capacidad: <strong>{esp.capacidad}</strong> pers.</div>
                <div>Mínimo: <strong>{esp.duracionMinimaMin} min</strong> · Buffer: <strong>{esp.tiempoBufferMin} min</strong></div>
              </div>

              {#if esp.tarifas && esp.tarifas.length > 0}
                <div class="border-t border-slate-100 pt-2 space-y-1">
                  {#each esp.tarifas as t}
                    <div class="flex justify-between text-xs">
                      <span class="text-slate-600">{t.horaInicio}–{t.horaFin}</span>
                      <span class="font-semibold text-slate-900">{t.precioBs.toFixed(2)} Bs/h</span>
                    </div>
                  {/each}
                </div>
              {/if}
            </div>

            <div class="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={esp.estado !== 'DISPONIBLE'}
                onclick={() => precargarEspacioEnCotizador(esp)}
                class="w-full py-1.5 px-2 rounded-md border border-slate-300 text-slate-800 text-xs font-medium hover:bg-slate-100 disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed"
              >
                Cotizar
              </button>
              {#if esp.estado === 'DISPONIBLE'}
                <a
                  href={`/reservas/nueva?espacioId=${esp.id}`}
                  class="w-full py-1.5 px-2 rounded-md bg-slate-900 text-white text-xs font-semibold text-center hover:bg-slate-800"
                >
                  Reservar
                </a>
              {:else}
                <span class="w-full py-1.5 px-2 rounded-md bg-slate-100 text-slate-400 text-xs text-center">
                  Cerrado
                </span>
              {/if}
            </div>
          </article>
        {/each}
      </div>
    </section>

    <!-- PAQUETES COMBO ACTIVOS -->
    {#if combos.length > 0}
      <section class="space-y-3">
        <h2 class="text-lg font-bold text-slate-900">
          Paquetes Combo Promocionales ({combos.length})
        </h2>
        <div class="grid md:grid-cols-2 gap-4">
          {#each combos as combo}
            <article class="bg-emerald-50/60 border border-emerald-200 rounded-lg p-5 space-y-3">
              <div class="flex items-start justify-between gap-3">
                <div>
                  <h3 class="text-base font-bold text-slate-900">{combo.nombre}</h3>
                  {#if combo.descripcion}
                    <p class="text-xs text-slate-600 mt-1">{combo.descripcion}</p>
                  {/if}
                </div>
                <span class="px-2.5 py-1 rounded bg-emerald-700 text-white text-xs font-bold shrink-0">
                  -{combo.descuentoPorcentaje}% DTO.
                </span>
              </div>

              <div class="flex flex-wrap gap-2 text-xs text-slate-700">
                <span class="px-2 py-0.5 bg-white border border-emerald-200 rounded">
                  Duración base: {combo.duracionHoras} h
                </span>
                <span class="px-2 py-0.5 bg-white border border-emerald-200 rounded">
                  Garantía: {combo.montoGarantiaBs.toFixed(2)} Bs
                </span>
                <span class="px-2 py-0.5 bg-white border border-emerald-200 rounded">
                  Contrato Privado obligatorio
                </span>
              </div>

              <ul class="text-xs text-slate-700 list-disc list-inside space-y-0.5">
                {#each combo.detalles as det}
                  {#if det.espacio}
                    <li>
                      Espacio: <strong>{det.espacio.nombre}</strong> ({det.horasIncluidas ?? combo.duracionHoras} h)
                    </li>
                  {:else if det.servicio}
                    <li>
                      Servicio: <strong>{det.servicio.nombre}</strong> × {det.cantidad}
                    </li>
                  {/if}
                {/each}
              </ul>

              <div class="flex flex-wrap gap-2">
                <button
                  type="button"
                  onclick={() => precargarComboEnCotizador(combo)}
                  class="px-4 py-2 rounded-md border border-emerald-700 text-emerald-900 bg-white text-xs font-semibold hover:bg-emerald-100"
                >
                  Cotizar Paquete Combo
                </button>
                <a
                  href={`/reservas/nueva?modo=COMBO&comboId=${combo.id}`}
                  class="px-4 py-2 rounded-md bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800"
                >
                  Reservar este Combo
                </a>
              </div>
            </article>
          {/each}
        </div>
      </section>
    {/if}

    <!-- COTIZADOR INTERACTIVO -->
    <section
      id="seccion-cotizador"
      class="bg-white border-2 border-slate-900 rounded-lg p-6 shadow-sm space-y-5"
    >
      <div class="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <h2 class="text-lg font-bold text-slate-900">
            Cotizador Interactivo en Tiempo Real
          </h2>
          <p class="text-xs text-slate-500">
            Calculado en el backend en zona horaria <code>America/La_Paz (UTC-4)</code> aplicando
            RN-01, RN-02, RN-03 y RN-06.
          </p>
        </div>

        <div class="inline-flex rounded-md border border-slate-300 overflow-hidden text-xs font-medium">
          <button
            type="button"
            onclick={() => {
              modoCotizar = 'ESPACIO';
              resultadoCotizacion = null;
            }}
            class="px-3 py-1.5 {modoCotizar === 'ESPACIO'
              ? 'bg-slate-900 text-white'
              : 'bg-white text-slate-700 hover:bg-slate-100'}"
          >
            Por Espacio Individual
          </button>
          <button
            type="button"
            onclick={() => {
              modoCotizar = 'COMBO';
              resultadoCotizacion = null;
            }}
            class="px-3 py-1.5 {modoCotizar === 'COMBO'
              ? 'bg-slate-900 text-white'
              : 'bg-white text-slate-700 hover:bg-slate-100'}"
          >
            Por Paquete Combo
          </button>
        </div>
      </div>

      <form onsubmit={ejecutarCotizacion} class="space-y-4">
        <div class="grid sm:grid-cols-3 gap-4">
          {#if modoCotizar === 'ESPACIO'}
            <div class="space-y-1">
              <label for="cot-espacio" class="block text-xs font-semibold text-slate-700">
                Espacio a cotizar
              </label>
              <select
                id="cot-espacio"
                bind:value={espacioSeleccionadoId}
                class="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
              >
                {#each espaciosVisibles as e}
                  <option value={e.id} disabled={e.estado !== 'DISPONIBLE'}>
                    {e.nombre} ({e.ubicacion}){e.estado !== 'DISPONIBLE'
                      ? ` — [${e.estado}]`
                      : ''}
                  </option>
                {/each}
              </select>
            </div>
          {:else}
            <div class="space-y-1">
              <label for="cot-combo" class="block text-xs font-semibold text-slate-700">
                Paquete Combo
              </label>
              <select
                id="cot-combo"
                bind:value={comboSeleccionadoId}
                class="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
              >
                {#each combos as c}
                  <option value={c.id}>{c.nombre} (-{c.descuentoPorcentaje}%)</option>
                {/each}
              </select>
            </div>
          {/if}

          <div class="space-y-1">
            <label for="cot-inicio" class="block text-xs font-semibold text-slate-700">
              Inicio (America/La_Paz)
            </label>
            <input
              id="cot-inicio"
              type="datetime-local"
              bind:value={fechaInicioLocal}
              required
              class="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
            />
          </div>

          <div class="space-y-1">
            <label for="cot-fin" class="block text-xs font-semibold text-slate-700">
              Fin (America/La_Paz)
            </label>
            <input
              id="cot-fin"
              type="datetime-local"
              bind:value={fechaFinLocal}
              required
              class="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
            />
          </div>
        </div>

        <div class="flex items-center gap-2">
          <input
            id="cot-feriado"
            type="checkbox"
            bind:checked={esFeriado}
            class="rounded border-slate-300"
          />
          <label for="cot-feriado" class="text-xs font-medium text-slate-700">
            La fecha seleccionada corresponde a un día feriado
          </label>
        </div>

        {#if servicios.length > 0}
          <div class="border border-slate-200 rounded-md p-3 bg-slate-50 space-y-2">
            <p class="text-xs font-semibold text-slate-700">
              Servicios y equipamiento adicional (opcional):
            </p>
            <div class="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {#each servicios as srv}
                <div class="flex items-center justify-between gap-2 bg-white p-2 rounded border border-slate-200 text-xs">
                  <div>
                    <div class="font-medium text-slate-800">{srv.nombre}</div>
                    <div class="text-slate-500">
                      {srv.precioUnitarioBs.toFixed(2)} Bs · Stock: {srv.stockTotal}
                    </div>
                  </div>
                  <input
                    type="number"
                    min="0"
                    max={srv.stockTotal}
                    aria-label={`Cantidad de ${srv.nombre}`}
                    value={cantidadesServicios[srv.id] ?? 0}
                    oninput={(e) => {
                      const val = Number((e.currentTarget as HTMLInputElement).value);
                      cantidadesServicios[srv.id] = Number.isNaN(val) ? 0 : val;
                    }}
                    class="w-16 px-2 py-1 border border-slate-300 rounded text-right"
                  />
                </div>
              {/each}
            </div>
          </div>
        {/if}

        <button
          type="submit"
          disabled={cotizando}
          class="px-5 py-2.5 rounded-md bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 disabled:opacity-50"
        >
          {cotizando ? 'Calculando cotización...' : 'Calcular Cotización en Bs'}
        </button>
      </form>

      {#if errorCotizacion}
        <div
          role="alert"
          class="p-3 rounded-md bg-red-50 border border-red-200 text-red-800 text-sm"
        >
          {errorCotizacion}
        </div>
      {/if}

      {#if resultadoCotizacion}
        <div class="border-t border-slate-200 pt-5 space-y-4">
          {#if resultadoCotizacion.requiereAprobacionAdmin}
            <div class="p-3.5 rounded-md bg-amber-50 border border-amber-300 text-amber-950 text-xs space-y-1">
              <div class="font-bold text-sm">
                Extensión Extraordinaria &gt; 00:30 detectada (RN-02)
              </div>
              <p>
                Esta solicitud supera las <code>00:30</code>. Al reservar se registrará en estado
                <code>PEND_APROB_ADMIN</code> y requerirá aprobación expresa del Administrador con
                tarifa <code>EXTRA_0030</code>.
              </p>
            </div>
          {:else if resultadoCotizacion.esExtensionOrdinaria}
            <div class="p-3 rounded-md bg-sky-50 border border-sky-200 text-sky-900 text-xs">
              <strong>Extensión ordinaria (22:30–00:30):</strong> permitida directamente sin
              requerir aprobación previa del Administrador.
            </div>
          {/if}

          <div class="grid md:grid-cols-2 gap-4">
            <div class="bg-slate-50 border border-slate-200 rounded-md p-4 space-y-2 text-xs">
              <h3 class="font-bold text-slate-900 text-sm">Detalle Técnico y Buffer (RN-03)</h3>
              {#each resultadoCotizacion.detallesEspacios as det}
                <div class="border-b border-slate-200 pb-2 last:border-b-0 space-y-1">
                  <div class="font-semibold text-slate-800">
                    {det.espacioNombre} (<code>{det.modalidadAplicada}</code>)
                  </div>
                  <div class="text-slate-600">
                    Evento: {formatearEnLaPaz(det.fechaInicio)} → {formatearEnLaPaz(det.fechaFin)}
                  </div>
                  <div class="text-slate-600">
                    Libera con buffer (+{det.tiempoBufferMin} min):
                    <strong>{formatearEnLaPaz(det.fechaFinConBuffer)}</strong>
                  </div>
                  <ul class="list-disc list-inside text-slate-700">
                    {#each det.desgloseTramos as linea}
                      <li>{linea}</li>
                    {/each}
                  </ul>
                </div>
              {/each}

              {#if resultadoCotizacion.detallesServicios.length > 0}
                <div class="pt-1 space-y-1">
                  <div class="font-semibold text-slate-800">Servicios adicionales:</div>
                  <ul class="list-disc list-inside text-slate-700">
                    {#each resultadoCotizacion.detallesServicios as srv}
                      <li>
                        {srv.nombre} × {srv.cantidad} = {srv.subtotalBs.toFixed(2)} Bs
                        {srv.incluidoEnCombo ? '(en combo)' : ''}
                      </li>
                    {/each}
                  </ul>
                </div>
              {/if}
            </div>

            <div class="bg-emerald-50/70 border border-emerald-200 rounded-md p-4 space-y-2 text-xs">
              <h3 class="font-bold text-slate-900 text-sm">Resumen Financiero (Bs)</h3>
              <div class="flex justify-between">
                <span>Subtotal espacios:</span>
                <span>{resultadoCotizacion.subtotalEspaciosBs.toFixed(2)} Bs</span>
              </div>
              {#if resultadoCotizacion.subtotalServiciosComboBs > 0}
                <div class="flex justify-between">
                  <span>Servicios incluidos en combo:</span>
                  <span>{resultadoCotizacion.subtotalServiciosComboBs.toFixed(2)} Bs</span>
                </div>
              {/if}
              {#if resultadoCotizacion.descuentoBs > 0}
                <div class="flex justify-between text-emerald-800 font-semibold">
                  <span>Descuento combo ({resultadoCotizacion.descuentoPorcentaje}%):</span>
                  <span>-{resultadoCotizacion.descuentoBs.toFixed(2)} Bs</span>
                </div>
              {/if}
              {#if resultadoCotizacion.subtotalServiciosExtraBs > 0}
                <div class="flex justify-between">
                  <span>Servicios adicionales extra:</span>
                  <span>{resultadoCotizacion.subtotalServiciosExtraBs.toFixed(2)} Bs</span>
                </div>
              {/if}
              <div class="border-t border-emerald-300 pt-2 flex justify-between text-base font-bold text-slate-900">
                <span>Total Alquiler:</span>
                <span>{resultadoCotizacion.totalBs.toFixed(2)} Bs</span>
              </div>
              <div class="flex justify-between font-semibold text-slate-800">
                <span>Adelanto mínimo para confirmar (50 % — RN-05):</span>
                <span>{resultadoCotizacion.adelantoMinimoBs.toFixed(2)} Bs</span>
              </div>
              <div class="flex justify-between font-semibold text-amber-900">
                <span>Depósito de garantía reembolsable (RN-06):</span>
                <span>{resultadoCotizacion.montoGarantiaBs.toFixed(2)} Bs</span>
              </div>
              <div class="flex justify-between">
                <span>Contrato Privado obligatorio (RN-06):</span>
                <strong>{resultadoCotizacion.requiereContrato ? 'SÍ' : 'NO'}</strong>
              </div>
              <div class="pt-3 border-t border-emerald-200">
                <a
                  href={modoCotizar === 'COMBO'
                    ? `/reservas/nueva?modo=COMBO&comboId=${comboSeleccionadoId}&inicio=${encodeURIComponent(fechaInicioLocal)}&fin=${encodeURIComponent(fechaFinLocal)}&feriado=${esFeriado ? '1' : '0'}`
                    : `/reservas/nueva?modo=SIMPLE&espacioId=${espacioSeleccionadoId}&inicio=${encodeURIComponent(fechaInicioLocal)}&fin=${encodeURIComponent(fechaFinLocal)}&feriado=${esFeriado ? '1' : '0'}`}
                  class="block w-full py-2.5 px-4 rounded-md bg-emerald-700 text-white text-xs font-bold text-center hover:bg-emerald-800"
                >
                  Continuar a Reservar este Horario →
                </a>
              </div>
            </div>
          </div>
        </div>
      {/if}
    </section>
  {/if}
</div>
