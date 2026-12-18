<script lang="ts">
  import { onMount } from 'svelte';
  import { api, ApiError } from '$lib/api';
  import { authStore } from '$lib/stores/auth';
  import {
    MotivoPenalizacion,
    PermisoCodigo,
    TipoDescuento,
    type PenalizacionDto,
    type PromocionDto,
    type ReservaDto,
  } from '@alfoncompani/shared';

  let pestana = $state<'PROMOCIONES' | 'PENALIZACIONES'>('PROMOCIONES');

  let promociones = $state<PromocionDto[]>([]);
  let penalizaciones = $state<PenalizacionDto[]>([]);
  let reservasRecientes = $state<ReservaDto[]>([]);
  let cargando = $state(false);
  let procesando = $state(false);

  // Formulario cupón
  let codigoCupon = $state('');
  let descripcionPromo = $state('');
  let tipoDescuento = $state<string>(TipoDescuento.PORCENTAJE);
  let valorDescuento = $state<number>(10);
  let fechaInicioPromo = $state('2026-01-01');
  let fechaFinPromo = $state('2027-12-31');
  let limiteUsos = $state<number>(50);

  // Formulario penalización
  let reservaIdPen = $state<number>(0);
  let motivoPen = $state<string>(MotivoPenalizacion.NO_SHOW);
  let puntosStrike = $state<number>(1);
  let multaBs = $state<number>(0);
  let observacionPen = $state('');
  let soloPendientes = $state(false);

  let mensajeExito = $state<string | null>(null);
  let mensajeError = $state<string | null>(null);

  let puedePromociones = $derived(
    Boolean(
      $authStore.usuario?.permisos?.includes(
        PermisoCodigo.GESTIONAR_PROMOCIONES,
      ),
    ),
  );
  let puedePenalizaciones = $derived(
    Boolean(
      $authStore.usuario?.permisos?.includes(
        PermisoCodigo.REGISTRAR_PENALIZACIONES,
      ),
    ),
  );
  let tieneAcceso = $derived(puedePromociones || puedePenalizaciones);

  async function cargarDatos() {
    const token = $authStore.token;
    if (!token || !tieneAcceso) return;
    cargando = true;
    try {
      const tareas: Promise<unknown>[] = [];
      if (puedePromociones) {
        tareas.push(
          api.listarPromociones(true).then((lista) => {
            promociones = lista;
          }),
        );
      } else if (puedePenalizaciones) {
        pestana = 'PENALIZACIONES';
      }

      if (puedePenalizaciones) {
        tareas.push(
          api.listarPenalizaciones(token, soloPendientes).then((lista) => {
            penalizaciones = lista;
          }),
          api.listarTodasReservas(token).then((todas) => {
            const aplicables = todas.filter(
              (r) =>
                !['EXPIRADA', 'HOLD', 'PEND_APROB_ADMIN'].includes(r.estado),
            );
            reservasRecientes = aplicables;
            if (
              aplicables.length > 0 &&
              !aplicables.some((r) => r.id === reservaIdPen)
            ) {
              reservaIdPen = aplicables[0].id;
            } else if (aplicables.length === 0) {
              reservaIdPen = 0;
            }
          }),
        );
      }

      await Promise.all(tareas);
    } catch (err) {
      mensajeError =
        err instanceof ApiError
          ? err.message
          : 'No se pudo cargar el módulo de promociones y penalizaciones.';
    } finally {
      cargando = false;
    }
  }

  async function crearNuevaPromocion(event: SubmitEvent) {
    event.preventDefault();
    const token = $authStore.token;
    if (!token || procesando) return;
    procesando = true;
    mensajeExito = null;
    mensajeError = null;
    try {
      const creada = await api.crearPromocion(
        {
          codigoCupon: codigoCupon.trim().toUpperCase(),
          descripcion: descripcionPromo.trim() || undefined,
          tipoDescuento,
          valor: Number(valorDescuento),
          fechaInicio: fechaInicioPromo,
          fechaFin: fechaFinPromo,
          limiteUsos: Number(limiteUsos),
          activo: true,
        },
        token,
      );
      codigoCupon = '';
      descripcionPromo = '';
      mensajeExito = `Cupón promocional "${creada.codigoCupon}" creado correctamente.`;
      await cargarDatos();
    } catch (err) {
      mensajeError =
        err instanceof ApiError
          ? `[HTTP ${err.status}] ${err.message}`
          : 'Error al crear la promoción.';
    } finally {
      procesando = false;
    }
  }

  async function alternarEstadoPromocion(p: PromocionDto) {
    const token = $authStore.token;
    if (!token || procesando) return;
    procesando = true;
    mensajeExito = null;
    mensajeError = null;
    try {
      const act = await api.actualizarPromocion(
        p.id,
        { activo: !p.activo },
        token,
      );
      mensajeExito = `Cupón "${act.codigoCupon}" ${act.activo ? 'activado' : 'desactivado'}.`;
      await cargarDatos();
    } catch (err) {
      mensajeError =
        err instanceof ApiError ? err.message : 'No se pudo actualizar el cupón.';
    } finally {
      procesando = false;
    }
  }

  async function guardarPenalizacion(event: SubmitEvent) {
    event.preventDefault();
    const token = $authStore.token;
    if (!token || !reservaIdPen || procesando) return;
    procesando = true;
    mensajeExito = null;
    mensajeError = null;
    try {
      const pen = await api.registrarPenalizacion(
        {
          reservaId: Number(reservaIdPen),
          motivo: motivoPen,
          puntosStrike: Number(puntosStrike),
          multaBs: Number(multaBs),
          observacion: observacionPen.trim() || undefined,
        },
        token,
      );
      observacionPen = '';
      mensajeExito = `Penalización registrada para ${pen.usuarioNombre}: ahora acumula ${pen.strikesAcumuladosUsuario} strike(s) activos (estado: ${pen.estadoUsuario}).`;
      await cargarDatos();
    } catch (err) {
      mensajeError =
        err instanceof ApiError
          ? `[HTTP ${err.status}] ${err.message}`
          : 'Error al registrar la penalización.';
    } finally {
      procesando = false;
    }
  }

  async function marcarResuelta(pen: PenalizacionDto) {
    const token = $authStore.token;
    if (!token || procesando) return;
    procesando = true;
    mensajeExito = null;
    mensajeError = null;
    try {
      const res = await api.resolverPenalizacion(
        pen.id,
        'Resuelta / regularizada en Recepción',
        token,
      );
      mensajeExito = `Penalización #${res.id} resuelta. Strikes activos de ${res.usuarioNombre}: ${res.strikesAcumuladosUsuario} (${res.estadoUsuario}).`;
      await cargarDatos();
    } catch (err) {
      mensajeError =
        err instanceof ApiError
          ? `[HTTP ${err.status}] ${err.message}`
          : 'Error al resolver la penalización.';
    } finally {
      procesando = false;
    }
  }

  onMount(() => {
    void cargarDatos();
  });
</script>

<div class="space-y-6">
  <header class="flex flex-wrap items-center justify-between gap-3">
    <div class="space-y-1">
      <h1 class="text-xl sm:text-2xl font-bold text-slate-900">
        Cupones Promocionales y Control de Penalizaciones / Strikes (HU-17)
      </h1>
      <p class="text-xs text-slate-600">
        Regla RN-08: al acumular <strong>3 o más strikes no resueltos</strong>, el cliente pasa a
        estado <code>RESTRINGIDO</code> y se le exige pago del <strong>100 % por adelantado</strong>.
      </p>
    </div>

    <div class="inline-flex rounded-md border border-slate-300 overflow-hidden text-xs font-semibold">
      {#if puedePromociones}
        <button
          type="button"
          onclick={() => (pestana = 'PROMOCIONES')}
          class="px-3.5 py-1.5 {pestana === 'PROMOCIONES'
            ? 'bg-slate-900 text-white'
            : 'bg-white text-slate-700'}"
        >
          Cupones Promocionales ({promociones.length})
        </button>
      {/if}
      {#if puedePenalizaciones}
        <button
          type="button"
          onclick={() => (pestana = 'PENALIZACIONES')}
          class="px-3.5 py-1.5 {pestana === 'PENALIZACIONES'
            ? 'bg-slate-900 text-white'
            : 'bg-white text-slate-700'}"
        >
          Penalizaciones y Strikes ({penalizaciones.length})
        </button>
      {/if}
    </div>
  </header>

  {#if !$authStore.token || !tieneAcceso}
    <div class="p-5 rounded-lg bg-amber-50 border border-amber-200 text-amber-950 text-sm">
      Acceso restringido a personal autorizado.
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

    {#if pestana === 'PROMOCIONES' && puedePromociones}
      <form
        onsubmit={crearNuevaPromocion}
        class="bg-white border border-slate-200 rounded-lg p-5 shadow-sm space-y-3 text-xs"
      >
        <h2 class="text-sm font-bold text-slate-900">Crear Nuevo Cupón Promocional</h2>
        <div class="grid sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div>
            <label for="pr-cod" class="block font-semibold mb-1">Código Cupón</label>
            <input
              id="pr-cod"
              type="text"
              bind:value={codigoCupon}
              required
              placeholder="Ej. VERANO15"
              class="w-full px-2.5 py-1.5 border border-slate-300 rounded uppercase"
            />
          </div>
          <div>
            <label for="pr-tipo" class="block font-semibold mb-1">Tipo Descuento</label>
            <select
              id="pr-tipo"
              bind:value={tipoDescuento}
              class="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
            >
              <option value="PORCENTAJE">PORCENTAJE (%)</option>
              <option value="MONTO_FIJO">MONTO_FIJO (Bs)</option>
            </select>
          </div>
          <div>
            <label for="pr-val" class="block font-semibold mb-1">Valor</label>
            <input
              id="pr-val"
              type="number"
              min="0.01"
              step="0.01"
              bind:value={valorDescuento}
              required
              class="w-full px-2.5 py-1.5 border border-slate-300 rounded"
            />
          </div>
          <div>
            <label for="pr-ini" class="block font-semibold mb-1">Vigencia Inicio</label>
            <input
              id="pr-ini"
              type="date"
              bind:value={fechaInicioPromo}
              required
              class="w-full px-2.5 py-1.5 border border-slate-300 rounded"
            />
          </div>
          <div>
            <label for="pr-fin" class="block font-semibold mb-1">Vigencia Fin</label>
            <input
              id="pr-fin"
              type="date"
              bind:value={fechaFinPromo}
              required
              class="w-full px-2.5 py-1.5 border border-slate-300 rounded"
            />
          </div>
          <div>
            <label for="pr-lim" class="block font-semibold mb-1">Límite de Usos</label>
            <input
              id="pr-lim"
              type="number"
              min="1"
              bind:value={limiteUsos}
              required
              class="w-full px-2.5 py-1.5 border border-slate-300 rounded"
            />
          </div>
        </div>
        <div class="flex flex-wrap gap-3 items-end">
          <div class="flex-1 min-w-[240px]">
            <label for="pr-desc" class="block font-semibold mb-1">Descripción (opcional)</label>
            <input
              id="pr-desc"
              type="text"
              bind:value={descripcionPromo}
              placeholder="Ej. Promoción deportiva de temporada"
              class="w-full px-2.5 py-1.5 border border-slate-300 rounded"
            />
          </div>
          <button
            type="submit"
            disabled={procesando}
            class="px-5 py-2 rounded bg-slate-900 text-white font-bold hover:bg-slate-800 disabled:opacity-50"
          >
            Crear Cupón
          </button>
        </div>
      </form>

      <div class="bg-white border border-slate-200 rounded-lg overflow-x-auto">
        <table class="w-full text-xs text-left">
          <thead class="bg-slate-100 text-slate-700">
            <tr>
              <th class="p-3">Código</th>
              <th class="p-3">Descuento</th>
              <th class="p-3">Vigencia</th>
              <th class="p-3">Usos</th>
              <th class="p-3">Estado / Acción</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-200">
            {#if cargando}
              <tr><td colspan="5" class="p-4 text-slate-500">Cargando promociones...</td></tr>
            {:else if promociones.length === 0}
              <tr><td colspan="5" class="p-4 text-slate-500">Sin cupones registrados.</td></tr>
            {:else}
              {#each promociones as p (p.id)}
                <tr>
                  <td class="p-3">
                    <div class="font-bold"><code>{p.codigoCupon}</code></div>
                    {#if p.descripcion}<div class="text-slate-500">{p.descripcion}</div>{/if}
                  </td>
                  <td class="p-3 font-semibold">
                    {p.tipoDescuento === 'PORCENTAJE'
                      ? `${p.valor}%`
                      : `${p.valor.toFixed(2)} Bs`}
                  </td>
                  <td class="p-3">{p.fechaInicio} → {p.fechaFin}</td>
                  <td class="p-3">
                    <strong>{p.usosActuales}</strong> / {p.limiteUsos}
                  </td>
                  <td class="p-3 flex items-center gap-2">
                    <span
                      class="px-2 py-0.5 rounded font-bold {p.activo
                        ? 'bg-emerald-100 text-emerald-900'
                        : 'bg-slate-200 text-slate-700'}"
                    >
                      {p.activo ? 'ACTIVO' : 'INACTIVO'}
                    </span>
                    <button
                      type="button"
                      onclick={() => alternarEstadoPromocion(p)}
                      class="underline text-slate-800 font-medium"
                    >
                      {p.activo ? 'Desactivar' : 'Activar'}
                    </button>
                  </td>
                </tr>
              {/each}
            {/if}
          </tbody>
        </table>
      </div>
    {:else if pestana === 'PENALIZACIONES' && puedePenalizaciones}
      <form
        onsubmit={guardarPenalizacion}
        class="bg-white border border-slate-200 rounded-lg p-5 shadow-sm space-y-3 text-xs"
      >
        <h2 class="text-sm font-bold text-slate-900">
          Registrar Penalización / Strike (NO_SHOW libera horario inmediatamente)
        </h2>
        <div class="grid sm:grid-cols-12 gap-3 items-end">
          <div class="sm:col-span-4">
            <label for="pen-res" class="block font-semibold mb-1">Reserva asociada</label>
            <select
              id="pen-res"
              bind:value={reservaIdPen}
              class="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
            >
              {#if reservasRecientes.length === 0}
                <option value={0}>
                  Sin reservas aplicables (CONFIRMADA, EN_CURSO, COMPLETADA o CANCELADA)
                </option>
              {:else}
                {#each reservasRecientes as r}
                  <option value={r.id}>
                    {r.codigoReserva} [{r.estado}] — {r.cliente.nombreCompleto} (Strikes: {r.cliente.strikesAcumulados ?? 0})
                  </option>
                {/each}
              {/if}
            </select>
          </div>
          <div class="sm:col-span-3">
            <label for="pen-mot" class="block font-semibold mb-1">Motivo</label>
            <select
              id="pen-mot"
              bind:value={motivoPen}
              class="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
            >
              <option value="NO_SHOW">NO_SHOW (Inasistencia)</option>
              <option value="CANCELACION_TARDIA">CANCELACION_TARDIA</option>
              <option value="EXCESO_HORARIO">EXCESO_HORARIO</option>
              <option value="DANO">DANO</option>
            </select>
          </div>
          <div class="sm:col-span-2">
            <label for="pen-pts" class="block font-semibold mb-1">Puntos Strike</label>
            <input
              id="pen-pts"
              type="number"
              min="1"
              max="3"
              bind:value={puntosStrike}
              class="w-full px-2.5 py-1.5 border border-slate-300 rounded"
            />
          </div>
          <div class="sm:col-span-3">
            <label for="pen-multa" class="block font-semibold mb-1">Multa (Bs)</label>
            <input
              id="pen-multa"
              type="number"
              min="0"
              step="0.01"
              bind:value={multaBs}
              class="w-full px-2.5 py-1.5 border border-slate-300 rounded"
            />
          </div>
        </div>

        <div class="flex flex-wrap gap-3 items-end">
          <div class="flex-1 min-w-[240px]">
            <label for="pen-obs" class="block font-semibold mb-1">Observación (opcional)</label>
            <input
              id="pen-obs"
              type="text"
              bind:value={observacionPen}
              placeholder="Detalle de la infracción constatada..."
              class="w-full px-2.5 py-1.5 border border-slate-300 rounded"
            />
          </div>
          <button
            type="submit"
            disabled={procesando || !reservaIdPen}
            class="px-5 py-2 rounded bg-rose-700 text-white font-bold hover:bg-rose-800 disabled:opacity-50"
          >
            Registrar Penalización
          </button>
        </div>
      </form>

      <div class="space-y-2">
        <label class="inline-flex items-center gap-2 text-xs font-medium">
          <input type="checkbox" bind:checked={soloPendientes} onchange={cargarDatos} />
          <span>Mostrar solo penalizaciones activas (no resueltas)</span>
        </label>

        <div class="bg-white border border-slate-200 rounded-lg overflow-x-auto">
          <table class="w-full text-xs text-left">
            <thead class="bg-slate-100 text-slate-700">
              <tr>
                <th class="p-3">Cliente / Strikes Actuales</th>
                <th class="p-3">Reserva / Motivo</th>
                <th class="p-3">Puntos / Multa</th>
                <th class="p-3">Estado / Acción</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-200">
              {#if penalizaciones.length === 0}
                <tr><td colspan="4" class="p-4 text-slate-500">No hay penalizaciones registradas.</td></tr>
              {:else}
                {#each penalizaciones as pen (pen.id)}
                  <tr>
                    <td class="p-3">
                      <div class="font-bold">{pen.usuarioNombre} ({pen.usuarioCiNit})</div>
                      <div class="mt-0.5">
                        Strikes activos:
                        <strong class={pen.strikesAcumuladosUsuario >= 3 ? 'text-rose-700' : 'text-slate-800'}>
                          {pen.strikesAcumuladosUsuario}
                        </strong>
                        · Estado: <code>{pen.estadoUsuario}</code>
                      </div>
                    </td>
                    <td class="p-3">
                      <div><code>{pen.codigoReserva}</code></div>
                      <div class="font-semibold text-rose-800">{pen.motivo}</div>
                    </td>
                    <td class="p-3">
                      +{pen.puntosStrike} strike(s) · {pen.multaBs.toFixed(2)} Bs
                    </td>
                    <td class="p-3">
                      {#if pen.resuelta}
                        <span class="px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 font-semibold">
                          RESUELTA
                        </span>
                      {:else}
                        <div class="flex items-center gap-2">
                          <span class="px-2 py-0.5 rounded bg-rose-100 text-rose-900 font-bold">
                            ACTIVA
                          </span>
                          <button
                            type="button"
                            disabled={procesando}
                            onclick={() => marcarResuelta(pen)}
                            class="underline text-emerald-800 font-semibold"
                          >
                            Resolver / Condonar
                          </button>
                        </div>
                      {/if}
                    </td>
                  </tr>
                {/each}
              {/if}
            </tbody>
          </table>
        </div>
      </div>
    {/if}
  {/if}
</div>
