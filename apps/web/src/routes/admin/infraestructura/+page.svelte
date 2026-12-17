<script lang="ts">
  import { onMount } from 'svelte';
  import { api, ApiError } from '$lib/api';
  import { authStore } from '$lib/stores/auth';
  import {
    EstadoEspacio,
    ModalidadTarifa,
    PermisoCodigo,
    UbicacionEspacio,
    type DisponibilidadServicioDto,
    type EspacioDto,
    type PaqueteComboDto,
    type ServicioAdicionalDto,
    type TarifaDto,
    type TipoEspacioDto,
  } from '@alfoncompani/shared';

  const DIAS = [
    { valor: '', texto: 'Todos los días' },
    { valor: '1', texto: '1 — Lunes' },
    { valor: '2', texto: '2 — Martes' },
    { valor: '3', texto: '3 — Miércoles' },
    { valor: '4', texto: '4 — Jueves' },
    { valor: '5', texto: '5 — Viernes' },
    { valor: '6', texto: '6 — Sábado' },
    { valor: '0', texto: '0 — Domingo' },
  ];

  type TabInfra = 'espacios' | 'tarifas' | 'servicios' | 'combos';
  let tabActiva = $state<TabInfra>('espacios');

  let tipos = $state<TipoEspacioDto[]>([]);
  let espacios = $state<EspacioDto[]>([]);
  let tarifas = $state<TarifaDto[]>([]);
  let servicios = $state<ServicioAdicionalDto[]>([]);
  let combos = $state<PaqueteComboDto[]>([]);

  let mensajeExito = $state<string | null>(null);
  let mensajeError = $state<string | null>(null);

  // Permisos granulares
  let pEspacios = $derived(
    Boolean($authStore.usuario?.permisos?.includes(PermisoCodigo.GESTIONAR_ESPACIOS)),
  );
  let pTarifas = $derived(
    Boolean($authStore.usuario?.permisos?.includes(PermisoCodigo.GESTIONAR_TARIFAS)),
  );
  let pServicios = $derived(
    Boolean($authStore.usuario?.permisos?.includes(PermisoCodigo.GESTIONAR_SERVICIOS)),
  );
  let pCombos = $derived(
    Boolean($authStore.usuario?.permisos?.includes(PermisoCodigo.GESTIONAR_COMBOS)),
  );
  let autorizadoAlguno = $derived(pEspacios || pTarifas || pServicios || pCombos);

  // Formulario Nuevo Espacio
  let nuevoEspacio = $state({
    tipoEspacioId: 1,
    nombre: '',
    ubicacion: UbicacionEspacio.EXTERIOR as string,
    capacidad: 20,
    cantidadBalcones: 0,
    tieneCocinaAuxiliar: false,
    duracionMinimaMin: 60,
    tiempoBufferMin: 10,
    montoGarantia: 0,
  });

  // Formulario Nueva Tarifa
  let filtroTarifaEspacioId = $state<string>('');
  let nuevaTarifa = $state({
    espacioId: 1,
    modalidad: ModalidadTarifa.POR_HORA as string,
    diaSemanaTexto: '',
    esFeriado: false,
    horaInicio: '08:00',
    horaFin: '18:00',
    precioBs: 100,
  });

  // Formulario Nuevo Servicio + Consulta disponibilidad
  let nuevoServicio = $state({
    nombre: '',
    stockTotal: 5,
    precioUnitarioBs: 30,
    requiereGarantiaExtra: false,
  });
  let dispInicio = $state('2026-12-21T10:00');
  let dispFin = $state('2026-12-21T16:00');
  let disponibilidadResultado = $state<DisponibilidadServicioDto[] | null>(null);

  // Formulario Nuevo Combo (con constructor XOR espacio vs servicio)
  interface FilaComboForm {
    tipo: 'ESPACIO' | 'SERVICIO';
    espacioId: number;
    servicioId: number;
    cantidad: number;
    horasIncluidas: number;
  }
  let nuevoCombo = $state({
    nombre: '',
    descripcion: '',
    descuentoPorcentaje: 10,
    duracionHoras: 6,
    montoGarantiaBs: 1000,
  });
  let filasCombo = $state<FilaComboForm[]>([]);

  function limpiarAvisos() {
    mensajeExito = null;
    mensajeError = null;
  }

  async function cargarTodo() {
    try {
      const [tData, eData, tarData, sData, cData] = await Promise.all([
        api.listarTiposEspacio(),
        api.listarEspacios(),
        api.listarTarifas({ incluirNoVigentes: true }),
        api.listarServicios(true),
        api.listarCombos(true),
      ]);
      tipos = tData;
      espacios = eData;
      tarifas = tarData;
      servicios = sData;
      combos = cData;

      if (tData.length > 0 && !nuevoEspacio.tipoEspacioId) {
        nuevoEspacio.tipoEspacioId = tData[0].id;
      }
      if (eData.length > 0) {
        nuevaTarifa.espacioId = eData[0].id;
        if (filasCombo.length === 0) {
          filasCombo = [
            {
              tipo: 'ESPACIO',
              espacioId: eData[0].id,
              servicioId: sData[0]?.id ?? 1,
              cantidad: 1,
              horasIncluidas: 6,
            },
          ];
        }
      }
    } catch (err) {
      mensajeError =
        err instanceof ApiError ? err.message : 'Error al cargar infraestructura.';
    }
  }

  async function guardarNuevoEspacio(event: SubmitEvent) {
    event.preventDefault();
    limpiarAvisos();
    const token = $authStore.token;
    if (!token) return;

    try {
      await api.crearEspacio(nuevoEspacio, token);
      nuevoEspacio.nombre = '';
      mensajeExito = 'Espacio registrado correctamente.';
      await cargarTodo();
    } catch (err) {
      mensajeError = err instanceof ApiError ? err.message : 'Error al crear espacio.';
    }
  }

  async function cambiarEstadoDeEspacio(id: number, estado: string) {
    limpiarAvisos();
    const token = $authStore.token;
    if (!token) return;

    try {
      await api.cambiarEstadoEspacio(id, estado, token);
      mensajeExito = `Estado del espacio #${id} actualizado a ${estado}.`;
      await cargarTodo();
    } catch (err) {
      mensajeError = err instanceof ApiError ? err.message : 'Error al cambiar estado.';
    }
  }

  async function guardarNuevaTarifa(event: SubmitEvent) {
    event.preventDefault();
    limpiarAvisos();
    const token = $authStore.token;
    if (!token) return;

    try {
      await api.crearTarifa(
        {
          espacioId: Number(nuevaTarifa.espacioId),
          modalidad: nuevaTarifa.modalidad,
          diaSemana:
            nuevaTarifa.diaSemanaTexto === ''
              ? null
              : Number(nuevaTarifa.diaSemanaTexto),
          esFeriado: nuevaTarifa.esFeriado,
          horaInicio: nuevaTarifa.horaInicio,
          horaFin: nuevaTarifa.horaFin,
          precioBs: Number(nuevaTarifa.precioBs),
        },
        token,
      );
      mensajeExito = 'Tarifa creada correctamente.';
      await cargarTodo();
    } catch (err) {
      mensajeError = err instanceof ApiError ? err.message : 'Error al crear tarifa.';
    }
  }

  async function alternarVigenciaTarifa(tarifa: TarifaDto) {
    limpiarAvisos();
    const token = $authStore.token;
    if (!token) return;

    try {
      await api.actualizarTarifa(tarifa.id, { vigente: !tarifa.vigente }, token);
      mensajeExito = `Vigencia de tarifa #${tarifa.id} actualizada.`;
      await cargarTodo();
    } catch (err) {
      mensajeError =
        err instanceof ApiError ? err.message : 'Error al actualizar tarifa.';
    }
  }

  async function guardarNuevoServicio(event: SubmitEvent) {
    event.preventDefault();
    limpiarAvisos();
    const token = $authStore.token;
    if (!token) return;

    try {
      await api.crearServicio(nuevoServicio, token);
      nuevoServicio.nombre = '';
      mensajeExito = 'Servicio adicional creado correctamente.';
      await cargarTodo();
    } catch (err) {
      mensajeError = err instanceof ApiError ? err.message : 'Error al crear servicio.';
    }
  }

  async function ajustarStockServicio(srv: ServicioAdicionalDto, nuevoStock: number) {
    limpiarAvisos();
    const token = $authStore.token;
    if (!token) return;

    try {
      await api.actualizarServicio(srv.id, { stockTotal: nuevoStock }, token);
      mensajeExito = `Stock de "${srv.nombre}" actualizado a ${nuevoStock}.`;
      await cargarTodo();
    } catch (err) {
      mensajeError =
        err instanceof ApiError ? err.message : 'Error al actualizar stock.';
    }
  }

  async function verificarDisponibilidadStock(event: SubmitEvent) {
    event.preventDefault();
    limpiarAvisos();
    try {
      disponibilidadResultado = await api.consultarDisponibilidadServicios(
        `${dispInicio}:00-04:00`,
        `${dispFin}:00-04:00`,
      );
    } catch (err) {
      mensajeError =
        err instanceof ApiError ? err.message : 'Error al consultar disponibilidad.';
    }
  }

  function agregarFilaCombo() {
    filasCombo = [
      ...filasCombo,
      {
        tipo: 'ESPACIO',
        espacioId: espacios[0]?.id ?? 1,
        servicioId: servicios[0]?.id ?? 1,
        cantidad: 1,
        horasIncluidas: nuevoCombo.duracionHoras,
      },
    ];
  }

  function quitarFilaCombo(idx: number) {
    if (filasCombo.length <= 1) return;
    filasCombo = filasCombo.filter((_, i) => i !== idx);
  }

  async function guardarNuevoCombo(event: SubmitEvent) {
    event.preventDefault();
    limpiarAvisos();
    const token = $authStore.token;
    if (!token) return;

    const detalles = filasCombo.map((f) =>
      f.tipo === 'ESPACIO'
        ? {
            espacioId: Number(f.espacioId),
            cantidad: 1,
            horasIncluidas: Number(f.horasIncluidas),
          }
        : {
            servicioId: Number(f.servicioId),
            cantidad: Number(f.cantidad),
          },
    );

    try {
      await api.crearCombo(
        {
          nombre: nuevoCombo.nombre,
          descripcion: nuevoCombo.descripcion || undefined,
          descuentoPorcentaje: Number(nuevoCombo.descuentoPorcentaje),
          duracionHoras: Number(nuevoCombo.duracionHoras),
          montoGarantiaBs: Number(nuevoCombo.montoGarantiaBs),
          detalles,
        },
        token,
      );
      nuevoCombo.nombre = '';
      nuevoCombo.descripcion = '';
      mensajeExito = 'Paquete combo creado transaccionalmente.';
      await cargarTodo();
    } catch (err) {
      mensajeError = err instanceof ApiError ? err.message : 'Error al crear combo.';
    }
  }

  async function alternarActivoCombo(combo: PaqueteComboDto) {
    limpiarAvisos();
    const token = $authStore.token;
    if (!token) return;

    try {
      await api.actualizarCombo(combo.id, { activo: !combo.activo }, token);
      mensajeExito = `Estado del combo "${combo.nombre}" actualizado.`;
      await cargarTodo();
    } catch (err) {
      mensajeError =
        err instanceof ApiError ? err.message : 'Error al actualizar combo.';
    }
  }

  let tarifasFiltradas = $derived(
    filtroTarifaEspacioId === ''
      ? tarifas
      : tarifas.filter((t) => t.espacioId === Number(filtroTarifaEspacioId)),
  );

  onMount(() => {
    void cargarTodo();
  });
</script>

<div class="space-y-6">
  <header class="space-y-1">
    <h1 class="text-xl font-bold text-slate-900">
      Administración de Infraestructura, Tarifas y Recursos
    </h1>
    <p class="text-xs text-slate-500">
      Gestión protegida con permisos granulares RBAC y trazabilidad automática en
      <code>bitacora_auditoria</code>.
    </p>
  </header>

  {#if !$authStore.token || !autorizadoAlguno}
    <div class="bg-amber-50 border border-amber-200 rounded-lg p-5 text-sm text-amber-900 space-y-2">
      <p class="font-semibold">Acceso restringido por permisos RBAC.</p>
      <p>
        Inicia sesión con una cuenta que cuente con permisos de gestión de infraestructura
        (<code>ADMIN</code>).
      </p>
      <a href="/login" class="inline-block underline font-medium">Ir a Iniciar Sesión</a>
    </div>
  {:else}
    {#if mensajeExito}
      <div class="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm">
        {mensajeExito}
      </div>
    {/if}
    {#if mensajeError}
      <div class="p-3 rounded-md bg-red-50 border border-red-200 text-red-800 text-sm">
        {mensajeError}
      </div>
    {/if}

    <!-- Pestañas -->
    <div class="flex flex-wrap gap-2 border-b border-slate-200 pb-2 text-xs sm:text-sm font-medium">
      <button
        type="button"
        onclick={() => (tabActiva = 'espacios')}
        class="px-3 py-1.5 rounded-md {tabActiva === 'espacios'
          ? 'bg-slate-900 text-white'
          : 'bg-white border border-slate-300 text-slate-700'}"
      >
        Espacios ({espacios.length})
      </button>
      <button
        type="button"
        onclick={() => (tabActiva = 'tarifas')}
        class="px-3 py-1.5 rounded-md {tabActiva === 'tarifas'
          ? 'bg-slate-900 text-white'
          : 'bg-white border border-slate-300 text-slate-700'}"
      >
        Tarifas Dinámicas ({tarifas.length})
      </button>
      <button
        type="button"
        onclick={() => (tabActiva = 'servicios')}
        class="px-3 py-1.5 rounded-md {tabActiva === 'servicios'
          ? 'bg-slate-900 text-white'
          : 'bg-white border border-slate-300 text-slate-700'}"
      >
        Servicios y Stock ({servicios.length})
      </button>
      <button
        type="button"
        onclick={() => (tabActiva = 'combos')}
        class="px-3 py-1.5 rounded-md {tabActiva === 'combos'
          ? 'bg-slate-900 text-white'
          : 'bg-white border border-slate-300 text-slate-700'}"
      >
        Paquetes Combo ({combos.length})
      </button>
    </div>

    <!-- TAB 1: ESPACIOS -->
    {#if tabActiva === 'espacios'}
      <div class="space-y-6">
        {#if pEspacios}
          <form
            onsubmit={guardarNuevoEspacio}
            class="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
          >
            <h2 class="text-sm font-bold text-slate-900">Registrar Nuevo Espacio</h2>
            <div class="grid sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label for="esp-nombre" class="block font-medium mb-1">Nombre</label>
                <input
                  id="esp-nombre"
                  type="text"
                  bind:value={nuevoEspacio.nombre}
                  required
                  placeholder="Ej. Cancha Auxiliar 2"
                  class="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                />
              </div>
              <div>
                <label for="esp-tipo" class="block font-medium mb-1">Tipo de espacio</label>
                <select
                  id="esp-tipo"
                  bind:value={nuevoEspacio.tipoEspacioId}
                  class="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                >
                  {#each tipos as t}
                    <option value={t.id}>{t.nombre}</option>
                  {/each}
                </select>
              </div>
              <div>
                <label for="esp-ubicacion" class="block font-medium mb-1">Ubicación</label>
                <select
                  id="esp-ubicacion"
                  bind:value={nuevoEspacio.ubicacion}
                  class="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                >
                  <option value="INTERIOR">INTERIOR</option>
                  <option value="EXTERIOR">EXTERIOR</option>
                </select>
              </div>
              <div>
                <label for="esp-cap" class="block font-medium mb-1">Capacidad (pers.)</label>
                <input
                  id="esp-cap"
                  type="number"
                  min="1"
                  bind:value={nuevoEspacio.capacidad}
                  class="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                />
              </div>
              <div>
                <label for="esp-buf" class="block font-medium mb-1">Buffer limpieza (min)</label>
                <input
                  id="esp-buf"
                  type="number"
                  min="0"
                  bind:value={nuevoEspacio.tiempoBufferMin}
                  class="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                />
              </div>
              <div>
                <label for="esp-gar" class="block font-medium mb-1">Garantía (Bs)</label>
                <input
                  id="esp-gar"
                  type="number"
                  min="0"
                  step="0.01"
                  bind:value={nuevoEspacio.montoGarantia}
                  class="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                />
              </div>
            </div>
            <button
              type="submit"
              class="px-4 py-2 rounded bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
            >
              Crear Espacio
            </button>
          </form>
        {/if}

        <div class="p-3.5 rounded-lg bg-slate-100 border border-slate-200 text-xs text-slate-700 space-y-1">
          <div class="font-semibold text-slate-900">
            ¿Qué hace el Estado Operativo general de un espacio?
          </div>
          <p>
            • <strong>DISPONIBLE:</strong> visible en el catálogo público y habilitado para cotizar/reservar.<br />
            • <strong>MANTENIMIENTO:</strong> cierre general e indefinido de todo el espacio (aparece en
            <a href="/mantenimiento/bloqueos" class="underline font-semibold">Bloqueos</a> y bloquea cualquier fecha). Para cerrar solo unas horas o días concretos, déjalo en <code>DISPONIBLE</code> y programa un horario en
            <a href="/mantenimiento/bloqueos" class="underline font-semibold">Bloqueos</a>.<br />
            • <strong>INACTIVO:</strong> oculta el espacio del catálogo público comercial sin borrar su historial.
          </p>
        </div>

        <div class="bg-white border border-slate-200 rounded-lg overflow-x-auto">
          <table class="w-full text-xs text-left">
            <thead class="bg-slate-100 text-slate-700">
              <tr>
                <th class="p-3">ID</th>
                <th class="p-3">Espacio</th>
                <th class="p-3">Ubicación</th>
                <th class="p-3">Capacidad</th>
                <th class="p-3">Mín / Buffer</th>
                <th class="p-3">Garantía</th>
                <th class="p-3">Estado Operativo</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-200">
              {#each espacios as e}
                <tr>
                  <td class="p-3">{e.id}</td>
                  <td class="p-3 font-semibold">{e.nombre}</td>
                  <td class="p-3">{e.ubicacion}</td>
                  <td class="p-3">{e.capacidad}</td>
                  <td class="p-3">{e.duracionMinimaMin}m / +{e.tiempoBufferMin}m</td>
                  <td class="p-3">{e.montoGarantia.toFixed(2)} Bs</td>
                  <td class="p-3">
                    <select
                      aria-label={`Estado de ${e.nombre}`}
                      value={e.estado}
                      disabled={!pEspacios}
                      onchange={(ev) =>
                        cambiarEstadoDeEspacio(
                          e.id,
                          (ev.currentTarget as HTMLSelectElement).value,
                        )}
                      class="px-2.5 py-1 border rounded text-xs font-semibold {e.estado ===
                      EstadoEspacio.DISPONIBLE
                        ? 'bg-emerald-50 border-emerald-400 text-emerald-900'
                        : e.estado === EstadoEspacio.MANTENIMIENTO
                          ? 'bg-amber-50 border-amber-400 text-amber-900'
                          : 'bg-slate-200 border-slate-400 text-slate-700'}"
                    >
                      <option value={EstadoEspacio.DISPONIBLE}>DISPONIBLE</option>
                      <option value={EstadoEspacio.MANTENIMIENTO}>MANTENIMIENTO</option>
                      <option value={EstadoEspacio.INACTIVO}>INACTIVO</option>
                    </select>
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      </div>
    {/if}

    <!-- TAB 2: TARIFAS -->
    {#if tabActiva === 'tarifas'}
      <div class="space-y-6">
        {#if pTarifas}
          <form
            onsubmit={guardarNuevaTarifa}
            class="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
          >
            <h2 class="text-sm font-bold text-slate-900">Nueva Tarifa Dinámica (Bs)</h2>
            <div class="grid sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label for="tar-espacio" class="block font-medium mb-1">Espacio</label>
                <select
                  id="tar-espacio"
                  bind:value={nuevaTarifa.espacioId}
                  class="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                >
                  {#each espacios as e}
                    <option value={e.id}>{e.nombre}</option>
                  {/each}
                </select>
              </div>
              <div>
                <label for="tar-mod" class="block font-medium mb-1">Modalidad</label>
                <select
                  id="tar-mod"
                  bind:value={nuevaTarifa.modalidad}
                  class="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                >
                  <option value={ModalidadTarifa.POR_HORA}>POR_HORA</option>
                  <option value={ModalidadTarifa.BLOQUE_6H}>BLOQUE_6H</option>
                  <option value={ModalidadTarifa.EXTRA_0030}>EXTRA_0030</option>
                </select>
              </div>
              <div>
                <label for="tar-dia" class="block font-medium mb-1">Día de semana</label>
                <select
                  id="tar-dia"
                  bind:value={nuevaTarifa.diaSemanaTexto}
                  class="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                >
                  {#each DIAS as d}
                    <option value={d.valor}>{d.texto}</option>
                  {/each}
                </select>
              </div>
              <div>
                <label for="tar-ini" class="block font-medium mb-1">Hora inicio (HH:mm)</label>
                <input
                  id="tar-ini"
                  type="time"
                  bind:value={nuevaTarifa.horaInicio}
                  required
                  class="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                />
              </div>
              <div>
                <label for="tar-fin" class="block font-medium mb-1">Hora fin (HH:mm)</label>
                <input
                  id="tar-fin"
                  type="time"
                  bind:value={nuevaTarifa.horaFin}
                  required
                  class="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                />
              </div>
              <div>
                <label for="tar-precio" class="block font-medium mb-1">Precio (Bs)</label>
                <input
                  id="tar-precio"
                  type="number"
                  min="1"
                  step="0.01"
                  bind:value={nuevaTarifa.precioBs}
                  required
                  class="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                />
              </div>
            </div>
            <div class="flex items-center gap-2 text-xs">
              <input id="tar-feriado" type="checkbox" bind:checked={nuevaTarifa.esFeriado} />
              <label for="tar-feriado">Tarifa exclusiva para feriados</label>
            </div>
            <button
              type="submit"
              class="px-4 py-2 rounded bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
            >
              Guardar Tarifa
            </button>
          </form>
        {/if}

        <div class="space-y-2">
          <div class="flex items-center gap-2 text-xs">
            <label for="filtro-tar-esp" class="font-medium">Filtrar por espacio:</label>
            <select
              id="filtro-tar-esp"
              bind:value={filtroTarifaEspacioId}
              class="px-2.5 py-1 border border-slate-300 rounded"
            >
              <option value="">Todos ({tarifas.length})</option>
              {#each espacios as e}
                <option value={String(e.id)}>{e.nombre}</option>
              {/each}
            </select>
          </div>

          <div class="bg-white border border-slate-200 rounded-lg overflow-x-auto">
            <table class="w-full text-xs text-left">
              <thead class="bg-slate-100 text-slate-700">
                <tr>
                  <th class="p-3">Espacio</th>
                  <th class="p-3">Modalidad</th>
                  <th class="p-3">Día / Feriado</th>
                  <th class="p-3">Horario</th>
                  <th class="p-3">Precio (Bs)</th>
                  <th class="p-3">Vigente</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-200">
                {#each tarifasFiltradas as t}
                  <tr>
                    <td class="p-3 font-medium">{t.espacioNombre ?? `#${t.espacioId}`}</td>
                    <td class="p-3"><code>{t.modalidad}</code></td>
                    <td class="p-3">
                      {t.diaSemana === null ? 'Todos' : `Día ${t.diaSemana}`}
                      {t.esFeriado ? ' · Feriado' : ''}
                    </td>
                    <td class="p-3">{t.horaInicio} – {t.horaFin}</td>
                    <td class="p-3 font-semibold">{t.precioBs.toFixed(2)} Bs</td>
                    <td class="p-3">
                      <button
                        type="button"
                        disabled={!pTarifas}
                        onclick={() => alternarVigenciaTarifa(t)}
                        class="px-2 py-0.5 rounded text-xs font-medium {t.vigente
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-slate-200 text-slate-600'}"
                      >
                        {t.vigente ? 'Vigente' : 'Inactiva'}
                      </button>
                    </td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    {/if}

    <!-- TAB 3: SERVICIOS Y STOCK -->
    {#if tabActiva === 'servicios'}
      <div class="space-y-6">
        {#if pServicios}
          <form
            onsubmit={guardarNuevoServicio}
            class="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
          >
            <h2 class="text-sm font-bold text-slate-900">Registrar Servicio Adicional</h2>
            <div class="grid sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label for="srv-nombre" class="block font-medium mb-1">Nombre</label>
                <input
                  id="srv-nombre"
                  type="text"
                  bind:value={nuevoServicio.nombre}
                  required
                  placeholder="Ej. Juego de Mantelería"
                  class="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                />
              </div>
              <div>
                <label for="srv-stock" class="block font-medium mb-1">Stock total</label>
                <input
                  id="srv-stock"
                  type="number"
                  min="0"
                  bind:value={nuevoServicio.stockTotal}
                  class="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                />
              </div>
              <div>
                <label for="srv-precio" class="block font-medium mb-1">Precio unitario (Bs)</label>
                <input
                  id="srv-precio"
                  type="number"
                  min="0"
                  step="0.01"
                  bind:value={nuevoServicio.precioUnitarioBs}
                  class="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                />
              </div>
            </div>
            <div class="flex items-center gap-2 text-xs">
              <input
                id="srv-gar"
                type="checkbox"
                bind:checked={nuevoServicio.requiereGarantiaExtra}
              />
              <label for="srv-gar">Requiere garantía extra</label>
            </div>
            <button
              type="submit"
              class="px-4 py-2 rounded bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
            >
              Crear Servicio
            </button>
          </form>
        {/if}

        <div class="bg-white border border-slate-200 rounded-lg overflow-x-auto">
          <table class="w-full text-xs text-left">
            <thead class="bg-slate-100 text-slate-700">
              <tr>
                <th class="p-3">Servicio</th>
                <th class="p-3">Precio Unit.</th>
                <th class="p-3">Garantía Extra</th>
                <th class="p-3">Stock Físico</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-200">
              {#each servicios as s}
                <tr>
                  <td class="p-3 font-medium">{s.nombre}</td>
                  <td class="p-3">{s.precioUnitarioBs.toFixed(2)} Bs</td>
                  <td class="p-3">{s.requiereGarantiaExtra ? 'Sí' : 'No'}</td>
                  <td class="p-3 flex items-center gap-2">
                    <span class="font-bold">{s.stockTotal}</span>
                    {#if pServicios}
                      <button
                        type="button"
                        onclick={() => ajustarStockServicio(s, s.stockTotal + 1)}
                        class="px-2 py-0.5 border border-slate-300 rounded hover:bg-slate-100"
                      >
                        +1
                      </button>
                      {#if s.stockTotal > 0}
                        <button
                          type="button"
                          onclick={() => ajustarStockServicio(s, s.stockTotal - 1)}
                          class="px-2 py-0.5 border border-slate-300 rounded hover:bg-slate-100"
                        >
                          -1
                        </button>
                      {/if}
                    {/if}
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>

        <!-- Verificador de disponibilidad por franja -->
        <form
          onsubmit={verificarDisponibilidadStock}
          class="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-3"
        >
          <h3 class="text-xs font-bold text-slate-900">
            Consultar Stock Disponible en Franja Horaria (restando reservas activas)
          </h3>
          <div class="flex flex-wrap items-end gap-3 text-xs">
            <div>
              <label for="disp-ini" class="block font-medium mb-1">Inicio</label>
              <input
                id="disp-ini"
                type="datetime-local"
                bind:value={dispInicio}
                class="px-2.5 py-1.5 border border-slate-300 rounded bg-white"
              />
            </div>
            <div>
              <label for="disp-fin" class="block font-medium mb-1">Fin</label>
              <input
                id="disp-fin"
                type="datetime-local"
                bind:value={dispFin}
                class="px-2.5 py-1.5 border border-slate-300 rounded bg-white"
              />
            </div>
            <button
              type="submit"
              class="px-3 py-1.5 rounded bg-slate-900 text-white font-medium"
            >
              Consultar Disponibilidad
            </button>
          </div>

          {#if disponibilidadResultado}
            <div class="grid sm:grid-cols-3 gap-2 pt-2 text-xs">
              {#each disponibilidadResultado as d}
                <div class="bg-white border border-slate-200 rounded p-2.5">
                  <div class="font-semibold">{d.nombre}</div>
                  <div class="text-slate-600">
                    Total: {d.stockTotal} · Ocupado: {d.stockOcupado} ·
                    <strong class="text-emerald-700">Disponible: {d.stockDisponible}</strong>
                  </div>
                </div>
              {/each}
            </div>
          {/if}
        </form>
      </div>
    {/if}

    <!-- TAB 4: PAQUETES COMBO -->
    {#if tabActiva === 'combos'}
      <div class="space-y-6">
        {#if pCombos}
          <form
            onsubmit={guardarNuevoCombo}
            class="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
          >
            <h2 class="text-sm font-bold text-slate-900">
              Crear Paquete Combo (Transaccional · Ítems XOR Espacio/Servicio)
            </h2>
            <div class="grid sm:grid-cols-4 gap-3 text-xs">
              <div class="sm:col-span-2">
                <label for="cmb-nombre" class="block font-medium mb-1">Nombre del combo</label>
                <input
                  id="cmb-nombre"
                  type="text"
                  bind:value={nuevoCombo.nombre}
                  required
                  placeholder="Ej. Combo Evento + Sonido"
                  class="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                />
              </div>
              <div>
                <label for="cmb-dto" class="block font-medium mb-1">Descuento (%)</label>
                <input
                  id="cmb-dto"
                  type="number"
                  min="0"
                  max="90"
                  step="0.5"
                  bind:value={nuevoCombo.descuentoPorcentaje}
                  class="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                />
              </div>
              <div>
                <label for="cmb-dur" class="block font-medium mb-1">Duración base (h)</label>
                <input
                  id="cmb-dur"
                  type="number"
                  min="1"
                  max="18"
                  bind:value={nuevoCombo.duracionHoras}
                  class="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                />
              </div>
              <div>
                <label for="cmb-gar" class="block font-medium mb-1">Garantía (Bs)</label>
                <input
                  id="cmb-gar"
                  type="number"
                  min="0"
                  step="0.01"
                  bind:value={nuevoCombo.montoGarantiaBs}
                  class="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                />
              </div>
              <div class="sm:col-span-3">
                <label for="cmb-desc" class="block font-medium mb-1">Descripción</label>
                <input
                  id="cmb-desc"
                  type="text"
                  bind:value={nuevoCombo.descripcion}
                  placeholder="Descripción opcional"
                  class="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                />
              </div>
            </div>

            <div class="space-y-2 border-t border-slate-200 pt-3">
              <div class="flex items-center justify-between">
                <span class="text-xs font-semibold text-slate-700">
                  Ítems incluidos (<code>combo_detalle</code>):
                </span>
                <button
                  type="button"
                  onclick={agregarFilaCombo}
                  class="px-2.5 py-1 text-xs border border-slate-300 rounded hover:bg-slate-100"
                >
                  + Agregar ítem
                </button>
              </div>

              {#each filasCombo as fila, idx}
                <div class="flex flex-wrap items-center gap-2 bg-slate-50 p-2 rounded border border-slate-200 text-xs">
                  <select
                    aria-label="Tipo de ítem del combo"
                    bind:value={fila.tipo}
                    class="px-2 py-1 border border-slate-300 rounded bg-white"
                  >
                    <option value="ESPACIO">Espacio</option>
                    <option value="SERVICIO">Servicio</option>
                  </select>

                  {#if fila.tipo === 'ESPACIO'}
                    <select
                      aria-label="Espacio del combo"
                      bind:value={fila.espacioId}
                      class="px-2 py-1 border border-slate-300 rounded bg-white"
                    >
                      {#each espacios as e}
                        <option value={e.id}>{e.nombre}</option>
                      {/each}
                    </select>
                    <label class="flex items-center gap-1">
                      <span>Horas:</span>
                      <input
                        type="number"
                        min="1"
                        max="18"
                        bind:value={fila.horasIncluidas}
                        class="w-16 px-2 py-1 border border-slate-300 rounded bg-white"
                      />
                    </label>
                  {:else}
                    <select
                      aria-label="Servicio del combo"
                      bind:value={fila.servicioId}
                      class="px-2 py-1 border border-slate-300 rounded bg-white"
                    >
                      {#each servicios as s}
                        <option value={s.id}>{s.nombre}</option>
                      {/each}
                    </select>
                    <label class="flex items-center gap-1">
                      <span>Cantidad:</span>
                      <input
                        type="number"
                        min="1"
                        bind:value={fila.cantidad}
                        class="w-16 px-2 py-1 border border-slate-300 rounded bg-white"
                      />
                    </label>
                  {/if}

                  {#if filasCombo.length > 1}
                    <button
                      type="button"
                      onclick={() => quitarFilaCombo(idx)}
                      class="px-2 py-1 text-red-700 hover:underline"
                    >
                      Quitar
                    </button>
                  {/if}
                </div>
              {/each}
            </div>

            <button
              type="submit"
              class="px-4 py-2 rounded bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
            >
              Guardar Paquete Combo
            </button>
          </form>
        {/if}

        <div class="grid md:grid-cols-2 gap-4">
          {#each combos as c}
            <div class="bg-white border border-slate-200 rounded-lg p-4 space-y-2 text-xs">
              <div class="flex items-start justify-between gap-2">
                <div>
                  <h3 class="font-bold text-sm text-slate-900">{c.nombre}</h3>
                  <p class="text-slate-500">
                    -{c.descuentoPorcentaje}% · {c.duracionHoras} h · Garantía: {c.montoGarantiaBs.toFixed(2)} Bs
                  </p>
                </div>
                <button
                  type="button"
                  disabled={!pCombos}
                  onclick={() => alternarActivoCombo(c)}
                  class="px-2 py-0.5 rounded font-medium {c.activo
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-slate-200 text-slate-600'}"
                >
                  {c.activo ? 'Activo' : 'Inactivo'}
                </button>
              </div>
              <ul class="list-disc list-inside text-slate-700">
                {#each c.detalles as d}
                  {#if d.espacio}
                    <li>Espacio: {d.espacio.nombre} ({d.horasIncluidas} h)</li>
                  {:else if d.servicio}
                    <li>Servicio: {d.servicio.nombre} × {d.cantidad}</li>
                  {/if}
                {/each}
              </ul>
            </div>
          {/each}
        </div>
      </div>
    {/if}
  {/if}
</div>
