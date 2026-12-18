<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { page } from '$app/stores';
  import { api, ApiError } from '$lib/api';
  import { authStore } from '$lib/stores/auth';
  import {
    PermisoCodigo,
    type ClienteBusquedaDto,
    type DisponibilidadEspacioDiaDto,
    type DisponibilidadServicioDto,
    type EspacioDto,
    type PaqueteComboDto,
    type ReservaDto,
    type ResultadoCotizacionDto,
  } from '@alfoncompani/shared';

  type ModoReservaUi = 'SIMPLE' | 'MULTIPLE' | 'RECURRENTE' | 'COMBO';

  interface BloqueEditableUi {
    uid: number;
    espacioId: number;
    fechaInicioLocal: string;
    fechaFinLocal: string;
  }

  interface ResumenPreCotizacionUi {
    bloquesCount: number;
    detallesEspacios: ResultadoCotizacionDto['detallesEspacios'];
    detallesServicios: ResultadoCotizacionDto['detallesServicios'];
    subtotalEspaciosBs: number;
    subtotalServiciosBs: number;
    descuentoBs: number;
    totalBs: number;
    adelantoMinimoBs: number;
    porcentajeAdelantoRequerido: number;
    codigoPromocion: string | null;
    montoGarantiaBs: number;
    requiereContrato: boolean;
    requiereAprobacionAdmin: boolean;
    esExtensionOrdinaria: boolean;
  }

  function obtenerFechaLaPazConDesfaseDias(diasDesfase = 0): string {
    const fecha = new Date(Date.now() + diasDesfase * 24 * 60 * 60_000);
    const partes = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/La_Paz',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(fecha);
    const y = partes.find((p) => p.type === 'year')?.value ?? '2026';
    const m = partes.find((p) => p.type === 'month')?.value ?? '12';
    const d = partes.find((p) => p.type === 'day')?.value ?? '21';
    return `${y}-${m}-${d}`;
  }

  function aIsoLaPaz(datetimeLocal: string): string {
    return `${datetimeLocal}:00-04:00`;
  }

  function formatearFechaHoraLaPaz(iso: string): string {
    return new Date(iso).toLocaleString('es-BO', {
      timeZone: 'America/La_Paz',
      dateStyle: 'short',
      timeStyle: 'short',
    });
  }

  function formatearHoraLaPaz(iso: string): string {
    return new Date(iso).toLocaleTimeString('es-BO', {
      timeZone: 'America/La_Paz',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  }

  const mananaLaPaz = obtenerFechaLaPazConDesfaseDias(1);

  // Catálogo base y calendario de disponibilidad (HU-09)
  let espacios = $state<EspacioDto[]>([]);
  let combos = $state<PaqueteComboDto[]>([]);
  let fechaCalendario = $state<string>(mananaLaPaz);
  let filtroEspacioCalendario = $state<string>('');
  let disponibilidadDia = $state<DisponibilidadEspacioDiaDto[]>([]);
  let cargandoDisponibilidad = $state(false);
  let errorDisponibilidad = $state<string | null>(null);

  // Estado del formulario de reserva (HU-10 / HU-11) — inicializado en horario futuro válido (mañana 10:00)
  let modo = $state<ModoReservaUi>('SIMPLE');
  let espacioIdSimple = $state<number>(5);
  let comboId = $state<number>(1);
  let fechaInicioLocal = $state<string>(`${mananaLaPaz}T10:00`);
  let fechaFinLocal = $state<string>(`${mananaLaPaz}T12:00`);
  let semanasRecurrente = $state<number>(2);
  let esFeriado = $state(false);

  let uidCounter = 2;
  let bloquesMultiples = $state<BloqueEditableUi[]>([
    {
      uid: 1,
      espacioId: 5,
      fechaInicioLocal: `${mananaLaPaz}T10:00`,
      fechaFinLocal: `${mananaLaPaz}T12:00`,
    },
  ]);

  // Servicios adicionales con stock disponible en vivo
  let serviciosDisponibles = $state<DisponibilidadServicioDto[]>([]);
  let cargandoStockServicios = $state(false);
  let cantidadesServicios = $state<Record<number, number>>({});

  // Reserva presencial (Recepción / Admin)
  let usarModoPresencial = $state(false);
  let terminoCliente = $state('');
  let clientesEncontrados = $state<ClienteBusquedaDto[]>([]);
  let buscandoClientes = $state(false);
  let clienteSeleccionado = $state<ClienteBusquedaDto | null>(null);

  // Cupón promocional opcional (HU-17)
  let codigoPromocionInput = $state('');
  let validandoCupon = $state(false);
  let infoCuponValidado = $state<string | null>(null);

  // Pre-cotización y creación
  let cotizando = $state(false);
  let resumenCotizado = $state<ResumenPreCotizacionUi | null>(null);
  let enviandoReserva = $state(false);
  let errorFormulario = $state<string | null>(null);
  let reservaCreada = $state<ReservaDto | null>(null);

  // Reloj en vivo para cuenta regresiva de 15 minutos en HOLD
  let ahoraMs = $state<number>(Date.now());
  let intervaloReloj: ReturnType<typeof setInterval> | null = null;

  let puedeCrearReserva = $derived(
    Boolean(
      $authStore.usuario?.permisos?.includes(PermisoCodigo.CREAR_RESERVA),
    ),
  );

  let esPersonalRecepcionOAdmin = $derived(
    Boolean(
      $authStore.usuario?.permisos?.includes(PermisoCodigo.VER_TODAS_RESERVAS),
    ),
  );

  let espaciosDisponibles = $derived(
    espacios.filter((e) => e.estado === 'DISPONIBLE'),
  );

  let comboActual = $derived(combos.find((c) => c.id === Number(comboId)) ?? null);

  let segundosRestantesHold = $derived.by(() => {
    if (
      !reservaCreada ||
      reservaCreada.estado !== 'HOLD' ||
      !reservaCreada.expiraHoldEn
    ) {
      return 0;
    }
    const diff = Math.floor(
      (new Date(reservaCreada.expiraHoldEn).getTime() - ahoraMs) / 1000,
    );
    return diff > 0 ? diff : 0;
  });

  function formatearCuentaRegresiva(totalSeg: number): string {
    const min = Math.floor(totalSeg / 60);
    const seg = totalSeg % 60;
    return `${String(min).padStart(2, '0')}:${String(seg).padStart(2, '0')}`;
  }

  // Calcula posición porcentual dentro de una barra visual de 08:00 a 01:00 (+17 horas = 1020 min)
  function calcularBarraHorario(
    fechaDia: string,
    inicioIso: string,
    finIso: string,
  ): { leftPct: number; widthPct: number } {
    const baseMs = new Date(`${fechaDia}T08:00:00-04:00`).getTime();
    const totalVentanaMs = 17 * 60 * 60_000; // 08:00 hasta 01:00 (+1d)
    const iniRel = Math.max(
      0,
      Math.min(totalVentanaMs, new Date(inicioIso).getTime() - baseMs),
    );
    const finRel = Math.max(
      iniRel,
      Math.min(totalVentanaMs, new Date(finIso).getTime() - baseMs),
    );
    const leftPct = (iniRel / totalVentanaMs) * 100;
    const widthPct = Math.max(1.5, ((finRel - iniRel) / totalVentanaMs) * 100);
    return { leftPct, widthPct };
  }

  async function cargarDisponibilidadCalendario() {
    if (!fechaCalendario) return;
    cargandoDisponibilidad = true;
    errorDisponibilidad = null;
    try {
      const espParam = filtroEspacioCalendario
        ? Number(filtroEspacioCalendario)
        : undefined;
      disponibilidadDia = await api.consultarDisponibilidadReservas(
        fechaCalendario,
        espParam,
      );
    } catch (err) {
      errorDisponibilidad =
        err instanceof ApiError
          ? err.message
          : 'No se pudo consultar la disponibilidad del día.';
    } finally {
      cargandoDisponibilidad = false;
    }
  }

  function obtenerVentanaPrincipalIso(): { inicio: string; fin: string } | null {
    if (modo === 'MULTIPLE') {
      if (bloquesMultiples.length === 0) return null;
      const inicios = bloquesMultiples
        .filter((b) => b.fechaInicioLocal && b.fechaFinLocal)
        .map((b) => new Date(aIsoLaPaz(b.fechaInicioLocal)).getTime());
      const fines = bloquesMultiples
        .filter((b) => b.fechaInicioLocal && b.fechaFinLocal)
        .map((b) => new Date(aIsoLaPaz(b.fechaFinLocal)).getTime());
      if (inicios.length === 0 || fines.length === 0) return null;
      const minIni = Math.min(...inicios);
      const maxFin = Math.max(...fines);
      if (maxFin <= minIni) return null;
      return {
        inicio: new Date(minIni).toISOString(),
        fin: new Date(maxFin).toISOString(),
      };
    }

    if (!fechaInicioLocal || !fechaFinLocal) return null;
    const iniMs = new Date(aIsoLaPaz(fechaInicioLocal)).getTime();
    const finMs = new Date(aIsoLaPaz(fechaFinLocal)).getTime();
    if (Number.isNaN(iniMs) || Number.isNaN(finMs) || finMs <= iniMs) {
      return null;
    }
    return {
      inicio: aIsoLaPaz(fechaInicioLocal),
      fin: aIsoLaPaz(fechaFinLocal),
    };
  }

  async function actualizarStockServiciosEnVivo() {
    const ventana = obtenerVentanaPrincipalIso();
    if (!ventana) return;
    cargandoStockServicios = true;
    try {
      serviciosDisponibles = await api.consultarDisponibilidadServicios(
        ventana.inicio,
        ventana.fin,
      );
    } catch {
      // Si el rango aún se está editando, conservar la última lista conocida
    } finally {
      cargandoStockServicios = false;
    }
  }

  function seleccionarEspacioDesdeCalendario(item: DisponibilidadEspacioDiaDto) {
    if (item.estadoEspacio !== 'DISPONIBLE') return;
    resumenCotizado = null;
    errorFormulario = null;

    const horaSugeridaFin = item.duracionMinimaMin >= 240 ? '16:00' : '12:00';
    const inicioCandidatoMs = new Date(`${fechaCalendario}T10:00:00-04:00`).getTime();
    const fechaObjetivo =
      inicioCandidatoMs > Date.now() ? fechaCalendario : mananaLaPaz;

    if (modo === 'COMBO') {
      modo = 'SIMPLE';
    }

    if (modo === 'MULTIPLE') {
      bloquesMultiples = [
        ...bloquesMultiples,
        {
          uid: ++uidCounter,
          espacioId: item.espacioId,
          fechaInicioLocal: `${fechaObjetivo}T10:00`,
          fechaFinLocal: `${fechaObjetivo}T${horaSugeridaFin}`,
        },
      ];
    } else {
      espacioIdSimple = item.espacioId;
      fechaInicioLocal = `${fechaObjetivo}T10:00`;
      fechaFinLocal = `${fechaObjetivo}T${horaSugeridaFin}`;
    }

    void actualizarStockServiciosEnVivo();
    document
      .getElementById('formulario-nueva-reserva')
      ?.scrollIntoView({ behavior: 'smooth' });
  }

  function agregarBloqueMultiple() {
    const espDefault = espaciosDisponibles[0]?.id ?? 5;
    bloquesMultiples = [
      ...bloquesMultiples,
      {
        uid: ++uidCounter,
        espacioId: espDefault,
        fechaInicioLocal: `${fechaCalendario}T12:30`,
        fechaFinLocal: `${fechaCalendario}T14:30`,
      },
    ];
    resumenCotizado = null;
  }

  function eliminarBloqueMultiple(uid: number) {
    if (bloquesMultiples.length <= 1) return;
    bloquesMultiples = bloquesMultiples.filter((b) => b.uid !== uid);
    resumenCotizado = null;
  }

  async function ejecutarBusquedaClientes() {
    const token = $authStore.token;
    if (!token || !esPersonalRecepcionOAdmin) return;
    buscandoClientes = true;
    try {
      clientesEncontrados = await api.buscarClientesReserva(
        token,
        terminoCliente,
      );
    } catch (err) {
      errorFormulario =
        err instanceof ApiError
          ? err.message
          : 'No se pudo buscar el padrón de clientes.';
    } finally {
      buscandoClientes = false;
    }
  }

  function construirServiciosSeleccionados() {
    return Object.entries(cantidadesServicios)
      .map(([idStr, cant]) => ({
        servicioId: Number(idStr),
        cantidad: Number(cant),
      }))
      .filter((s) => s.cantidad > 0);
  }

  async function validarCuponEnLinea() {
    const codigo = codigoPromocionInput.trim().toUpperCase();
    if (!codigo) {
      infoCuponValidado = null;
      return;
    }
    validandoCupon = true;
    errorFormulario = null;
    infoCuponValidado = null;
    try {
      const baseRef = resumenCotizado?.totalBs ?? 0;
      const res = await api.validarPromocion(
        codigo,
        baseRef > 0 ? baseRef : undefined,
      );
      codigoPromocionInput = res.promocion.codigoCupon;
      const etiquetaValor =
        res.promocion.tipoDescuento === 'PORCENTAJE'
          ? `${res.promocion.valor}%`
          : `${res.promocion.valor.toFixed(2)} Bs`;
      infoCuponValidado = `Cupón "${res.promocion.codigoCupon}" válido (-${etiquetaValor} · disponibles: ${res.promocion.usosDisponibles}/${res.promocion.limiteUsos}). Pulsa Pre-cotizar para ver el total con descuento.`;
      resumenCotizado = null;
    } catch (err) {
      errorFormulario =
        err instanceof ApiError
          ? `[HTTP ${err.status}] ${err.message}`
          : 'No se pudo validar el cupón promocional.';
    } finally {
      validandoCupon = false;
    }
  }

  async function calcularPreCotizacion() {
    cotizando = true;
    errorFormulario = null;
    resumenCotizado = null;
    const servicios = construirServiciosSeleccionados();
    const codigoPromo = codigoPromocionInput.trim().toUpperCase() || undefined;
    const clienteCotizarId =
      esPersonalRecepcionOAdmin && usarModoPresencial && clienteSeleccionado
        ? clienteSeleccionado.id
        : $authStore.usuario?.id;

    try {
      if (modo === 'COMBO') {
        const cot = await api.cotizar({
          comboId: Number(comboId),
          fechaInicio: aIsoLaPaz(fechaInicioLocal),
          fechaFin: aIsoLaPaz(fechaFinLocal),
          esFeriado,
          servicios: servicios.length > 0 ? servicios : undefined,
          codigoPromocion: codigoPromo,
          clienteId: clienteCotizarId,
        });
        resumenCotizado = {
          bloquesCount: cot.detallesEspacios.length,
          detallesEspacios: cot.detallesEspacios,
          detallesServicios: cot.detallesServicios,
          subtotalEspaciosBs: cot.subtotalEspaciosBs,
          subtotalServiciosBs:
            cot.subtotalServiciosComboBs + cot.subtotalServiciosExtraBs,
          descuentoBs: cot.descuentoBs,
          totalBs: cot.totalBs,
          adelantoMinimoBs: cot.adelantoMinimoBs,
          porcentajeAdelantoRequerido: cot.porcentajeAdelantoRequerido ?? 50,
          codigoPromocion: cot.codigoPromocion ?? null,
          montoGarantiaBs: cot.montoGarantiaBs,
          requiereContrato: cot.requiereContrato,
          requiereAprobacionAdmin: cot.requiereAprobacionAdmin,
          esExtensionOrdinaria: cot.esExtensionOrdinaria,
        };
      } else {
        const bloquesACotizar: Array<{
          espacioId: number;
          fechaInicio: string;
          fechaFin: string;
        }> = [];

        if (modo === 'MULTIPLE') {
          for (const b of bloquesMultiples) {
            bloquesACotizar.push({
              espacioId: Number(b.espacioId),
              fechaInicio: aIsoLaPaz(b.fechaInicioLocal),
              fechaFin: aIsoLaPaz(b.fechaFinLocal),
            });
          }
        } else {
          const ocurrencias = modo === 'RECURRENTE' ? Number(semanasRecurrente) : 1;
          const iniBaseMs = new Date(aIsoLaPaz(fechaInicioLocal)).getTime();
          const finBaseMs = new Date(aIsoLaPaz(fechaFinLocal)).getTime();
          const semanaMs = 7 * 24 * 60 * 60_000;

          for (let i = 0; i < ocurrencias; i++) {
            bloquesACotizar.push({
              espacioId: Number(espacioIdSimple),
              fechaInicio: new Date(iniBaseMs + i * semanaMs).toISOString(),
              fechaFin: new Date(finBaseMs + i * semanaMs).toISOString(),
            });
          }
        }

        const detallesEspacios: ResultadoCotizacionDto['detallesEspacios'] = [];
        let detallesServicios: ResultadoCotizacionDto['detallesServicios'] = [];
        let subtotalEspaciosBs = 0;
        let subtotalServiciosBs = 0;
        let montoGarantiaBs = 0;
        let requiereContrato = false;
        let requiereAprobacionAdmin = false;
        let esExtensionOrdinaria = false;

        for (let idx = 0; idx < bloquesACotizar.length; idx++) {
          const item = bloquesACotizar[idx];
          const cot = await api.cotizar({
            espacioId: item.espacioId,
            fechaInicio: item.fechaInicio,
            fechaFin: item.fechaFin,
            esFeriado,
            servicios: idx === 0 && servicios.length > 0 ? servicios : undefined,
          });
          detallesEspacios.push(...cot.detallesEspacios);
          subtotalEspaciosBs += cot.subtotalEspaciosBs;
          if (idx === 0) {
            detallesServicios = cot.detallesServicios;
            subtotalServiciosBs = cot.subtotalServiciosExtraBs;
          }
          montoGarantiaBs = Math.max(montoGarantiaBs, cot.montoGarantiaBs);
          requiereContrato = requiereContrato || cot.requiereContrato;
          requiereAprobacionAdmin =
            requiereAprobacionAdmin || cot.requiereAprobacionAdmin;
          esExtensionOrdinaria =
            esExtensionOrdinaria || cot.esExtensionOrdinaria;
        }

        const subtotalBruto = Number(
          (subtotalEspaciosBs + subtotalServiciosBs).toFixed(2),
        );
        let descuentoCuponBs = 0;
        let codigoAplicado: string | null = null;
        if (codigoPromo) {
          const valCupon = await api.validarPromocion(codigoPromo, subtotalBruto);
          descuentoCuponBs = valCupon.descuentoCalculadoBs;
          codigoAplicado = valCupon.promocion.codigoCupon;
        }
        const totalBs = Math.max(
          0,
          Number((subtotalBruto - descuentoCuponBs).toFixed(2)),
        );
        const strikesRef =
          esPersonalRecepcionOAdmin && usarModoPresencial && clienteSeleccionado
            ? (clienteSeleccionado.strikesAcumulados ?? 0)
            : ($authStore.usuario?.strikesAcumulados ?? 0);
        const pctAdelanto = strikesRef >= 3 ? 100 : 50;

        resumenCotizado = {
          bloquesCount: detallesEspacios.length,
          detallesEspacios,
          detallesServicios,
          subtotalEspaciosBs: Number(subtotalEspaciosBs.toFixed(2)),
          subtotalServiciosBs: Number(subtotalServiciosBs.toFixed(2)),
          descuentoBs: descuentoCuponBs,
          totalBs,
          adelantoMinimoBs: Number(((totalBs * pctAdelanto) / 100).toFixed(2)),
          porcentajeAdelantoRequerido: pctAdelanto,
          codigoPromocion: codigoAplicado,
          montoGarantiaBs,
          requiereContrato,
          requiereAprobacionAdmin,
          esExtensionOrdinaria,
        };
      }

      await actualizarStockServiciosEnVivo();
    } catch (err) {
      errorFormulario =
        err instanceof ApiError
          ? `[HTTP ${err.status}] ${err.message}`
          : 'No se pudo calcular la cotización previa.';
    } finally {
      cotizando = false;
    }
  }

  async function confirmarSolicitudReserva(event: SubmitEvent) {
    event.preventDefault();
    if (enviandoReserva) return;

    const token = $authStore.token;
    if (!token || !puedeCrearReserva) {
      errorFormulario =
        'Debes iniciar sesión con una cuenta autorizada para registrar la reserva.';
      return;
    }

    if (esPersonalRecepcionOAdmin && usarModoPresencial && !clienteSeleccionado) {
      errorFormulario =
        'Selecciona un cliente titular del buscador para registrar la reserva presencial.';
      return;
    }

    enviandoReserva = true;
    errorFormulario = null;

    const servicios = construirServiciosSeleccionados();
    const codigoPromocionPayload =
      codigoPromocionInput.trim().toUpperCase() || undefined;
    const clienteIdPayload =
      esPersonalRecepcionOAdmin && usarModoPresencial && clienteSeleccionado
        ? clienteSeleccionado.id
        : undefined;

    try {
      let creada: ReservaDto;

      if (modo === 'COMBO') {
        creada = await api.crearReserva(
          {
            comboId: Number(comboId),
            fechaInicio: aIsoLaPaz(fechaInicioLocal),
            fechaFin: aIsoLaPaz(fechaFinLocal),
            esFeriado,
            servicios: servicios.length > 0 ? servicios : undefined,
            clienteId: clienteIdPayload,
            codigoPromocion: codigoPromocionPayload,
          },
          token,
        );
      } else if (modo === 'MULTIPLE') {
        creada = await api.crearReserva(
          {
            bloques: bloquesMultiples.map((b) => ({
              espacioId: Number(b.espacioId),
              fechaInicio: aIsoLaPaz(b.fechaInicioLocal),
              fechaFin: aIsoLaPaz(b.fechaFinLocal),
            })),
            esFeriado,
            servicios: servicios.length > 0 ? servicios : undefined,
            clienteId: clienteIdPayload,
            codigoPromocion: codigoPromocionPayload,
          },
          token,
        );
      } else if (modo === 'RECURRENTE') {
        creada = await api.crearReserva(
          {
            espacioId: Number(espacioIdSimple),
            fechaInicio: aIsoLaPaz(fechaInicioLocal),
            fechaFin: aIsoLaPaz(fechaFinLocal),
            semanas: Number(semanasRecurrente),
            esFeriado,
            servicios: servicios.length > 0 ? servicios : undefined,
            clienteId: clienteIdPayload,
            codigoPromocion: codigoPromocionPayload,
          },
          token,
        );
      } else {
        creada = await api.crearReserva(
          {
            espacioId: Number(espacioIdSimple),
            fechaInicio: aIsoLaPaz(fechaInicioLocal),
            fechaFin: aIsoLaPaz(fechaFinLocal),
            esFeriado,
            servicios: servicios.length > 0 ? servicios : undefined,
            clienteId: clienteIdPayload,
            codigoPromocion: codigoPromocionPayload,
          },
          token,
        );
      }

      reservaCreada = creada;
      ahoraMs = Date.now();
      await Promise.all([
        cargarDisponibilidadCalendario(),
        actualizarStockServiciosEnVivo(),
      ]);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      errorFormulario =
        err instanceof ApiError
          ? `[HTTP ${err.status}] ${err.message}`
          : 'Error inesperado al registrar la reserva.';
    } finally {
      enviandoReserva = false;
    }
  }

  onMount(async () => {
    intervaloReloj = setInterval(() => {
      ahoraMs = Date.now();
    }, 1000);

    try {
      const [espData, combData] = await Promise.all([
        api.listarEspacios(),
        api.listarCombos(false),
      ]);
      espacios = espData;
      combos = combData;

      const disp = espData.filter((e) => e.estado === 'DISPONIBLE');
      if (disp.length > 0) {
        espacioIdSimple = disp[0].id;
        const finBase = disp[0].duracionMinimaMin >= 240 ? '16:00' : '12:00';
        fechaInicioLocal = `${mananaLaPaz}T10:00`;
        fechaFinLocal = `${mananaLaPaz}T${finBase}`;
        bloquesMultiples[0].espacioId = disp[0].id;
        bloquesMultiples[0].fechaInicioLocal = `${mananaLaPaz}T10:00`;
        bloquesMultiples[0].fechaFinLocal = `${mananaLaPaz}T${finBase}`;
      }
      if (combData.length > 0) {
        comboId = combData[0].id;
      }

      // Aplicar parámetros URL provenientes de /espacios o /recepcion/reservas
      const params = $page.url.searchParams;
      const modoParam = params.get('modo');
      if (
        modoParam === 'SIMPLE' ||
        modoParam === 'MULTIPLE' ||
        modoParam === 'RECURRENTE' ||
        modoParam === 'COMBO'
      ) {
        modo = modoParam;
      }

      const espParam = params.get('espacioId');
      if (espParam && !Number.isNaN(Number(espParam))) {
        const idNum = Number(espParam);
        espacioIdSimple = idNum;
        filtroEspacioCalendario = String(idNum);
        const espObj = espData.find((e) => e.id === idNum);
        if (espObj && !params.get('inicio')) {
          fechaInicioLocal = `${mananaLaPaz}T10:00`;
          fechaFinLocal =
            espObj.duracionMinimaMin >= 240
              ? `${mananaLaPaz}T16:00`
              : `${mananaLaPaz}T12:00`;
        }
      }

      const comboParam = params.get('comboId');
      if (comboParam && !Number.isNaN(Number(comboParam))) {
        modo = 'COMBO';
        comboId = Number(comboParam);
        if (!params.get('inicio')) {
          fechaInicioLocal = `${mananaLaPaz}T10:00`;
          fechaFinLocal = `${mananaLaPaz}T16:00`;
        }
      }

      const inicioParam = params.get('inicio');
      const finParam = params.get('fin');
      if (inicioParam && finParam) {
        fechaInicioLocal = inicioParam;
        fechaFinLocal = finParam;
        const fechaParte = inicioParam.slice(0, 10);
        if (/^\d{4}-\d{2}-\d{2}$/.test(fechaParte)) {
          fechaCalendario = fechaParte;
        }
      }

      if (params.get('feriado') === '1') {
        esFeriado = true;
      }

      if (params.get('presencial') === '1') {
        usarModoPresencial = true;
      }

      await Promise.all([
        cargarDisponibilidadCalendario(),
        actualizarStockServiciosEnVivo(),
      ]);

      if ($authStore.token && esPersonalRecepcionOAdmin && usarModoPresencial) {
        await ejecutarBusquedaClientes();
      }
    } catch (err) {
      errorDisponibilidad =
        err instanceof ApiError
          ? err.message
          : 'Error al inicializar el módulo de reservas.';
    }
  });

  onDestroy(() => {
    if (intervaloReloj) {
      clearInterval(intervaloReloj);
    }
  });
</script>

<div class="space-y-8">
  <header class="space-y-1">
    <h1 class="text-xl sm:text-2xl font-bold text-slate-900">
      Disponibilidad en Tiempo Real y Solicitud de Reserva
    </h1>
    <p class="text-xs sm:text-sm text-slate-600">
      Motor transaccional ACID en zona horaria <code>America/La_Paz (UTC-4)</code> con protección
      contra colisiones concurrentes (<code>btree_gist</code>) y margen obligatorio de limpieza.
    </p>
  </header>

  <!-- RESULTADO DE RESERVA RECIÉN CREADA (HOLD CON TEMPORIZADOR O PEND_APROB_ADMIN) -->
  {#if reservaCreada}
    {#if reservaCreada.estado === 'HOLD'}
      <section
        role="status"
        class="rounded-lg border-2 border-emerald-600 bg-emerald-50 p-5 shadow-sm space-y-4"
      >
        <div class="flex flex-wrap items-center justify-between gap-4">
          <div class="space-y-1">
            <span class="inline-block px-2.5 py-0.5 rounded bg-emerald-700 text-white text-xs font-bold">
              RESERVA EN HOLD TEMPORAL (RN-04)
            </span>
            <h2 class="text-lg font-bold text-slate-900">
              Código de Reserva: <code>{reservaCreada.codigoReserva}</code>
            </h2>
            <p class="text-xs text-slate-700">
              Titular: <strong>{reservaCreada.cliente.nombreCompleto}</strong> ({reservaCreada.cliente.ciNit})
            </p>
          </div>

          <div class="bg-slate-900 text-white rounded-lg px-4 py-3 text-center min-w-[170px]">
            <div class="text-[11px] uppercase tracking-wider text-emerald-300">
              Expira automáticamente en
            </div>
            <div class="text-2xl font-mono font-bold">
              {segundosRestantesHold > 0
                ? formatearCuentaRegresiva(segundosRestantesHold)
                : 'EXPIRADO'}
            </div>
          </div>
        </div>

        <div class="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs bg-white p-3.5 rounded-md border border-emerald-200">
          <div>
            <span class="text-slate-500 block">Total Alquiler:</span>
            <strong class="text-base text-slate-900">{reservaCreada.totalBs.toFixed(2)} Bs</strong>
          </div>
          <div>
            <span class="text-slate-500 block">
              Adelanto mínimo {reservaCreada.porcentajeAdelantoRequerido ?? 50} % (RN-05/08):
            </span>
            <strong class="text-base text-emerald-800">{reservaCreada.adelantoMinimoBs.toFixed(2)} Bs</strong>
          </div>
          <div>
            <span class="text-slate-500 block">Garantía reembolsable (RN-06):</span>
            <strong class="text-base text-amber-900">{reservaCreada.montoGarantiaBs.toFixed(2)} Bs</strong>
          </div>
          <div>
            <span class="text-slate-500 block">Contrato Privado (RN-06):</span>
            <strong class="text-slate-900">{reservaCreada.requiereContrato ? 'Requerido' : 'No aplica'}</strong>
          </div>
        </div>

        <div class="text-xs space-y-1 text-slate-700">
          <div class="font-semibold">Bloques reservados (con margen buffer protegido):</div>
          <ul class="list-disc list-inside space-y-0.5">
            {#each reservaCreada.detalles as det}
              <li>
                <strong>{det.espacioNombre}</strong>: {formatearFechaHoraLaPaz(det.fechaInicio)} →
                {formatearFechaHoraLaPaz(det.fechaFin)}
                <span class="text-amber-800">
                  (buffer limpieza hasta {formatearHoraLaPaz(det.fechaFinConBuffer)})
                </span>
              </li>
            {/each}
          </ul>
        </div>

        <div class="flex flex-wrap gap-3 pt-1">
          {#if esPersonalRecepcionOAdmin}
            <a
              href={`/recepcion/caja?reservaId=${reservaCreada.id}`}
              class="px-4 py-2 rounded-md bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
            >
              Ir a Caja / Cobrar Reserva →
            </a>
          {/if}
          <a
            href="/cliente/reservas"
            class="px-4 py-2 rounded-md bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800"
          >
            Subir Comprobante QR en Mis Reservas →
          </a>
          <button
            type="button"
            onclick={() => {
              reservaCreada = null;
              resumenCotizado = null;
            }}
            class="px-3 py-2 rounded-md border border-slate-300 bg-white text-slate-700 text-xs font-medium hover:bg-slate-100"
          >
            Registrar otra reserva
          </button>
        </div>
      </section>
    {:else if reservaCreada.estado === 'PEND_APROB_ADMIN'}
      <section
        role="status"
        class="rounded-lg border-2 border-amber-500 bg-amber-50 p-5 shadow-sm space-y-3"
      >
        <div class="space-y-1">
          <span class="inline-block px-2.5 py-0.5 rounded bg-amber-700 text-white text-xs font-bold">
            EN ESPERA DE APROBACIÓN ADMINISTRATIVA (&gt;00:30 — RN-02)
          </span>
          <h2 class="text-lg font-bold text-slate-900">
            Solicitud Registrada: <code>{reservaCreada.codigoReserva}</code>
          </h2>
          <p class="text-xs text-amber-950">
            Tu evento supera las <code>00:30</code>. La solicitud quedó registrada en estado
            <code>PEND_APROB_ADMIN</code> con monto referencial de
            <strong>{reservaCreada.totalBs.toFixed(2)} Bs</strong>. Una vez que Administración la
            apruebe, pasará a <code>HOLD</code> por 15 minutos para completar la confirmación.
          </p>
        </div>
        <div class="flex flex-wrap gap-3">
          <a
            href="/cliente/reservas"
            class="px-4 py-2 rounded-md bg-amber-800 text-white text-xs font-semibold hover:bg-amber-900"
          >
            Seguir estado en Mis Reservas
          </a>
          <button
            type="button"
            onclick={() => {
              reservaCreada = null;
              resumenCotizado = null;
            }}
            class="px-3 py-2 rounded-md border border-amber-300 bg-white text-amber-900 text-xs font-medium"
          >
            Nueva consulta
          </button>
        </div>
      </section>
    {/if}
  {/if}

  <!-- 1. CALENDARIO INTERACTIVO DE DISPONIBILIDAD EN TIEMPO REAL (HU-09) -->
  <section class="bg-white border border-slate-200 rounded-lg p-5 shadow-sm space-y-4">
    <div class="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200 pb-4">
      <div>
        <h2 class="text-base font-bold text-slate-900">
          1. Calendario de Disponibilidad Diaria (HU-09)
        </h2>
        <p class="text-xs text-slate-500">
          Visualiza bloques ocupados (<code>HOLD</code>, <code>CONFIRMADA</code>,
          <code>EN_CURSO</code>), márgenes de limpieza (<em>buffer</em>) y mantenimientos activos.
        </p>
      </div>

      <div class="flex flex-wrap items-end gap-2.5 text-xs">
        <div>
          <label for="cal-fecha" class="block font-semibold text-slate-700 mb-1">
            Fecha (America/La_Paz)
          </label>
          <input
            id="cal-fecha"
            type="date"
            bind:value={fechaCalendario}
            onchange={cargarDisponibilidadCalendario}
            class="px-2.5 py-1.5 border border-slate-300 rounded-md"
          />
        </div>
        <div>
          <label for="cal-espacio" class="block font-semibold text-slate-700 mb-1">
            Filtrar espacio
          </label>
          <select
            id="cal-espacio"
            bind:value={filtroEspacioCalendario}
            onchange={cargarDisponibilidadCalendario}
            class="px-2.5 py-1.5 border border-slate-300 rounded-md bg-white"
          >
            <option value="">Todos los espacios</option>
            {#each espacios as esp}
              <option value={String(esp.id)}>{esp.nombre}</option>
            {/each}
          </select>
        </div>
        <button
          type="button"
          onclick={cargarDisponibilidadCalendario}
          class="px-3 py-1.5 rounded-md bg-slate-900 text-white font-semibold hover:bg-slate-800"
        >
          Actualizar
        </button>
      </div>
    </div>

    <!-- Leyenda visual -->
    <div class="flex flex-wrap gap-3 text-[11px] text-slate-700">
      <span class="inline-flex items-center gap-1.5">
        <span class="w-3 h-3 rounded-sm bg-emerald-100 border border-emerald-400 inline-block"></span>
        Horario libre
      </span>
      <span class="inline-flex items-center gap-1.5">
        <span class="w-3 h-3 rounded-sm bg-sky-600 inline-block"></span>
        Reservado (CONFIRMADA / EN_CURSO)
      </span>
      <span class="inline-flex items-center gap-1.5">
        <span class="w-3 h-3 rounded-sm bg-indigo-500 inline-block"></span>
        En HOLD (15 min)
      </span>
      <span class="inline-flex items-center gap-1.5">
        <span class="w-3 h-3 rounded-sm bg-amber-300 border border-amber-500 inline-block"></span>
        Margen Buffer Limpieza
      </span>
      <span class="inline-flex items-center gap-1.5">
        <span class="w-3 h-3 rounded-sm bg-rose-600 inline-block"></span>
        Bloqueo Mantenimiento
      </span>
    </div>

    {#if errorDisponibilidad}
      <div class="p-3 rounded-md bg-red-50 border border-red-200 text-red-800 text-xs">
        {errorDisponibilidad}
      </div>
    {:else if cargandoDisponibilidad}
      <div class="p-4 text-xs text-slate-500">
        Consultando disponibilidad en tiempo real...
      </div>
    {:else}
      <div class="space-y-3">
        {#each disponibilidadDia as item}
          <div class="border border-slate-200 rounded-md p-3.5 space-y-2.5 bg-slate-50/60">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex flex-wrap items-center gap-2">
                <span class="font-bold text-sm text-slate-900">{item.nombre}</span>
                <span class="text-[11px] px-2 py-0.5 rounded bg-slate-200 text-slate-700">
                  {item.ubicacion} · {item.tipoEspacioNombre}
                </span>
                <span class="text-[11px] px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700">
                  Horario: {item.horarioOperativo.apertura}–{item.horarioOperativo.cierreExtensionOrdinaria ??
                    item.horarioOperativo.cierreOrdinario}
                </span>
                <span class="text-[11px] px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-900">
                  Buffer +{item.tiempoBufferMin} min
                </span>
              </div>

              <div class="flex items-center gap-2">
                <span
                  class="text-[11px] font-semibold px-2 py-0.5 rounded {item.estadoEspacio === 'DISPONIBLE'
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-rose-100 text-rose-800'}"
                >
                  {item.estadoEspacio}
                </span>
                {#if item.estadoEspacio === 'DISPONIBLE'}
                  <button
                    type="button"
                    onclick={() => seleccionarEspacioDesdeCalendario(item)}
                    class="px-2.5 py-1 rounded bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800"
                  >
                    Seleccionar
                  </button>
                {/if}
              </div>
            </div>

            <!-- Barra visual proporcional 08:00 a 01:00 (+1d) -->
            <div class="space-y-1">
              <div class="relative h-5 rounded bg-emerald-100/80 border border-emerald-300 overflow-hidden">
                {#each item.bloquesOcupados as b}
                  {@const barraEvento = calcularBarraHorario(item.fecha, b.fechaInicio, b.fechaFin)}
                  {@const barraBuffer = calcularBarraHorario(item.fecha, b.fechaFin, b.fechaFinConBuffer)}
                  <div
                    title={`Ocupado (${b.estadoBloque}): ${formatearHoraLaPaz(b.fechaInicio)} - ${formatearHoraLaPaz(b.fechaFin)}`}
                    style={`left: ${barraEvento.leftPct}%; width: ${barraEvento.widthPct}%;`}
                    class="absolute inset-y-0 {b.estadoBloque === 'HOLD' ? 'bg-indigo-500' : 'bg-sky-600'}"
                  ></div>
                  <div
                    title={`Buffer de limpieza: ${formatearHoraLaPaz(b.fechaFin)} - ${formatearHoraLaPaz(b.fechaFinConBuffer)}`}
                    style={`left: ${barraBuffer.leftPct}%; width: ${barraBuffer.widthPct}%;`}
                    class="absolute inset-y-0 bg-amber-300 border-x border-amber-500"
                  ></div>
                {/each}
                {#each item.bloqueosMantenimiento as m}
                  {@const barraMant = calcularBarraHorario(item.fecha, m.fechaInicio, m.fechaFin)}
                  <div
                    title={`Mantenimiento (${m.motivo}): ${formatearHoraLaPaz(m.fechaInicio)} - ${formatearHoraLaPaz(m.fechaFin)}`}
                    style={`left: ${barraMant.leftPct}%; width: ${barraMant.widthPct}%;`}
                    class="absolute inset-y-0 bg-rose-600/90"
                  ></div>
                {/each}
              </div>
              <div class="flex justify-between text-[10px] text-slate-500 font-mono">
                <span>08:00</span>
                <span>12:00</span>
                <span>16:00</span>
                <span>20:00</span>
                <span>22:30</span>
                <span>00:30+</span>
              </div>
            </div>

            <!-- Detalle textual de ocupaciones y mantenimientos del día -->
            {#if item.bloquesOcupados.length === 0 && item.bloqueosMantenimiento.length === 0}
              <p class="text-xs text-emerald-800 font-medium">
                Sin bloques ocupados ni mantenimientos programados en esta fecha.
              </p>
            {:else}
              <div class="flex flex-wrap gap-2 text-xs">
                {#each item.bloquesOcupados as b}
                  <span class="px-2 py-1 rounded bg-white border border-slate-300 text-slate-800">
                    <strong>{b.estadoBloque}</strong>:
                    {formatearHoraLaPaz(b.fechaInicio)}–{formatearHoraLaPaz(b.fechaFin)}
                    <span class="text-amber-800">
                      (libera {formatearHoraLaPaz(b.fechaFinConBuffer)})
                    </span>
                  </span>
                {/each}
                {#each item.bloqueosMantenimiento as m}
                  <span class="px-2 py-1 rounded bg-rose-50 border border-rose-300 text-rose-900">
                    <strong>MANTENIMIENTO</strong>:
                    {formatearHoraLaPaz(m.fechaInicio)}–{formatearHoraLaPaz(m.fechaFin)} ({m.motivo})
                  </span>
                {/each}
              </div>
            {/if}
          </div>
        {/each}
      </div>
    {/if}
  </section>

  <!-- 2. CONFIGURACIÓN Y CONFIRMACIÓN DE RESERVA (HU-10 y HU-11) -->
  <section
    id="formulario-nueva-reserva"
    class="bg-white border-2 border-slate-900 rounded-lg p-6 shadow-sm space-y-5"
  >
    <div class="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
      <div>
        <h2 class="text-lg font-bold text-slate-900">
          2. Configurar Modalidad, Servicios y Confirmar Reserva
        </h2>
        <p class="text-xs text-slate-500">
          Elige reserva Simple, Múltiple, Recurrente (2 a 8 semanas) o Paquete Combo.
        </p>
      </div>

      <!-- Selector de Modo -->
      <div class="inline-flex flex-wrap rounded-md border border-slate-300 overflow-hidden text-xs font-semibold">
        {#each [
          { id: 'SIMPLE', label: 'Simple' },
          { id: 'MULTIPLE', label: 'Múltiple' },
          { id: 'RECURRENTE', label: 'Recurrente' },
          { id: 'COMBO', label: 'Paquete Combo' },
        ] as tab}
          <button
            type="button"
            onclick={() => {
              modo = tab.id as ModoReservaUi;
              resumenCotizado = null;
              errorFormulario = null;
            }}
            class="px-3 py-1.5 {modo === tab.id
              ? 'bg-slate-900 text-white'
              : 'bg-white text-slate-700 hover:bg-slate-100'}"
          >
            {tab.label}
          </button>
        {/each}
      </div>
    </div>

    {#if !$authStore.token}
      <div class="p-4 rounded-md bg-amber-50 border border-amber-200 text-amber-950 text-xs flex flex-wrap items-center justify-between gap-3">
        <span>
          Puedes pre-cotizar libremente, pero para registrar la reserva en <code>HOLD</code> debes
          iniciar sesión con tu cuenta de cliente o recepción.
        </span>
        <a
          href="/login"
          class="px-3 py-1.5 rounded bg-slate-900 text-white font-semibold hover:bg-slate-800"
        >
          Iniciar Sesión
        </a>
      </div>
    {/if}

    <form onsubmit={confirmarSolicitudReserva} class="space-y-5">
      <!-- RESERVA PRESENCIAL (SOLO RECEPCIÓN / ADMIN CON ver_todas_reservas) -->
      {#if esPersonalRecepcionOAdmin}
        <div class="p-4 rounded-md bg-sky-50 border border-sky-200 space-y-3 text-xs">
          <label class="flex items-center gap-2 font-bold text-sky-950">
            <input
              type="checkbox"
              bind:checked={usarModoPresencial}
              onchange={() => {
                if (usarModoPresencial && clientesEncontrados.length === 0) {
                  void ejecutarBusquedaClientes();
                }
              }}
            />
            <span>Atención Presencial: Reservar a nombre de un cliente registrado</span>
          </label>

          {#if usarModoPresencial}
            <div class="flex flex-wrap gap-2">
              <input
                type="text"
                aria-label="Buscar cliente por nombre, CI/NIT o correo"
                bind:value={terminoCliente}
                placeholder="Buscar por nombre, CI/NIT o correo..."
                class="flex-1 min-w-[220px] px-3 py-1.5 border border-sky-300 rounded bg-white"
              />
              <button
                type="button"
                onclick={ejecutarBusquedaClientes}
                disabled={buscandoClientes}
                class="px-3 py-1.5 rounded bg-sky-800 text-white font-semibold hover:bg-sky-900"
              >
                {buscandoClientes ? 'Buscando...' : 'Buscar Cliente'}
              </button>
            </div>

            {#if clienteSeleccionado}
              <div class="p-2.5 rounded bg-white border border-emerald-400 flex items-center justify-between gap-2">
                <div>
                  <strong>Titular seleccionado:</strong> {clienteSeleccionado.nombreCompleto} · CI/NIT:
                  <code>{clienteSeleccionado.ciNit}</code> · {clienteSeleccionado.correo} ({clienteSeleccionado.telefono})
                </div>
                <button
                  type="button"
                  onclick={() => (clienteSeleccionado = null)}
                  class="text-red-700 underline font-medium"
                >
                  Cambiar
                </button>
              </div>
            {:else if clientesEncontrados.length > 0}
              <div class="grid sm:grid-cols-2 gap-2 max-h-44 overflow-y-auto">
                {#each clientesEncontrados as cli}
                  <button
                    type="button"
                    onclick={() => (clienteSeleccionado = cli)}
                    class="text-left p-2.5 rounded bg-white border border-sky-200 hover:border-sky-500"
                  >
                    <div class="font-bold text-slate-900">{cli.nombreCompleto}</div>
                    <div class="text-slate-600">
                      {cli.ciNit} · {cli.correo} · {cli.telefono}
                    </div>
                  </button>
                {/each}
              </div>
            {/if}
          {/if}
        </div>
      {/if}

      <!-- CAMPOS SEGÚN MODALIDAD -->
      {#if modo === 'SIMPLE' || modo === 'RECURRENTE'}
        <div class="grid sm:grid-cols-3 gap-4">
          <div class="space-y-1">
            <label for="res-espacio" class="block text-xs font-semibold text-slate-700">
              Espacio
            </label>
            <select
              id="res-espacio"
              bind:value={espacioIdSimple}
              onchange={() => (resumenCotizado = null)}
              class="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
            >
              {#each espacios as e}
                <option value={e.id} disabled={e.estado !== 'DISPONIBLE'}>
                  {e.nombre} ({e.ubicacion}){e.estado !== 'DISPONIBLE' ? ` — [${e.estado}]` : ''}
                </option>
              {/each}
            </select>
          </div>

          <div class="space-y-1">
            <label for="res-inicio" class="block text-xs font-semibold text-slate-700">
              Inicio (America/La_Paz)
            </label>
            <input
              id="res-inicio"
              type="datetime-local"
              bind:value={fechaInicioLocal}
              onchange={() => {
                resumenCotizado = null;
                const f = fechaInicioLocal.slice(0, 10);
                if (/^\d{4}-\d{2}-\d{2}$/.test(f)) {
                  fechaCalendario = f;
                  void cargarDisponibilidadCalendario();
                }
                void actualizarStockServiciosEnVivo();
              }}
              required
              class="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
            />
          </div>

          <div class="space-y-1">
            <label for="res-fin" class="block text-xs font-semibold text-slate-700">
              Fin (America/La_Paz)
            </label>
            <input
              id="res-fin"
              type="datetime-local"
              bind:value={fechaFinLocal}
              onchange={() => {
                resumenCotizado = null;
                void actualizarStockServiciosEnVivo();
              }}
              required
              class="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
            />
          </div>
        </div>

        {#if modo === 'RECURRENTE'}
          <div class="p-3.5 rounded-md bg-slate-50 border border-slate-200 grid sm:grid-cols-2 gap-4 items-center text-xs">
            <div class="space-y-1">
              <label for="res-semanas" class="block font-semibold text-slate-800">
                Repetición semanal consecutiva (2 a 8 semanas)
              </label>
              <input
                id="res-semanas"
                type="number"
                min="2"
                max="8"
                bind:value={semanasRecurrente}
                onchange={() => (resumenCotizado = null)}
                class="w-28 px-3 py-1.5 border border-slate-300 rounded text-sm"
              />
            </div>
            <p class="text-slate-600">
              Se validarán e insertarán atómicamente las <strong>{semanasRecurrente}</strong>
              ocurrencias semanales del mismo día y horario. Si alguna colisiona, toda la
              transacción se revierte.
            </p>
          </div>
        {/if}
      {:else if modo === 'MULTIPLE'}
        <div class="space-y-3">
          <div class="flex items-center justify-between">
            <span class="text-xs font-bold text-slate-800">
              Bloques de la Reserva Múltiple ({bloquesMultiples.length})
            </span>
            <button
              type="button"
              onclick={agregarBloqueMultiple}
              class="px-3 py-1 rounded bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
            >
              + Agregar otro bloque
            </button>
          </div>

          {#each bloquesMultiples as b, idx (b.uid)}
            <div class="grid sm:grid-cols-12 gap-2.5 items-end p-3 rounded-md bg-slate-50 border border-slate-200 text-xs">
              <div class="sm:col-span-4">
                <label for={`mul-esp-${b.uid}`} class="block font-medium mb-1">
                  Bloque #{idx + 1} · Espacio
                </label>
                <select
                  id={`mul-esp-${b.uid}`}
                  bind:value={b.espacioId}
                  onchange={() => (resumenCotizado = null)}
                  class="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                >
                  {#each espacios as e}
                    <option value={e.id} disabled={e.estado !== 'DISPONIBLE'}>
                      {e.nombre} ({e.ubicacion})
                    </option>
                  {/each}
                </select>
              </div>
              <div class="sm:col-span-3">
                <label for={`mul-ini-${b.uid}`} class="block font-medium mb-1">Inicio</label>
                <input
                  id={`mul-ini-${b.uid}`}
                  type="datetime-local"
                  bind:value={b.fechaInicioLocal}
                  onchange={() => {
                    resumenCotizado = null;
                    void actualizarStockServiciosEnVivo();
                  }}
                  required
                  class="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                />
              </div>
              <div class="sm:col-span-3">
                <label for={`mul-fin-${b.uid}`} class="block font-medium mb-1">Fin</label>
                <input
                  id={`mul-fin-${b.uid}`}
                  type="datetime-local"
                  bind:value={b.fechaFinLocal}
                  onchange={() => {
                    resumenCotizado = null;
                    void actualizarStockServiciosEnVivo();
                  }}
                  required
                  class="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                />
              </div>
              <div class="sm:col-span-2">
                <button
                  type="button"
                  disabled={bloquesMultiples.length <= 1}
                  onclick={() => eliminarBloqueMultiple(b.uid)}
                  class="w-full py-1.5 px-2 rounded border border-red-300 text-red-700 hover:bg-red-50 disabled:opacity-40"
                >
                  Quitar
                </button>
              </div>
            </div>
          {/each}
        </div>
      {:else if modo === 'COMBO'}
        <div class="grid sm:grid-cols-3 gap-4">
          <div class="space-y-1">
            <label for="res-combo" class="block text-xs font-semibold text-slate-700">
              Paquete Combo Promocional
            </label>
            <select
              id="res-combo"
              bind:value={comboId}
              onchange={() => (resumenCotizado = null)}
              class="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
            >
              {#each combos as c}
                <option value={c.id}>
                  {c.nombre} (-{c.descuentoPorcentaje}%)
                </option>
              {/each}
            </select>
          </div>

          <div class="space-y-1">
            <label for="res-combo-ini" class="block text-xs font-semibold text-slate-700">
              Inicio del Combo (America/La_Paz)
            </label>
            <input
              id="res-combo-ini"
              type="datetime-local"
              bind:value={fechaInicioLocal}
              onchange={() => {
                resumenCotizado = null;
                void actualizarStockServiciosEnVivo();
              }}
              required
              class="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
            />
          </div>

          <div class="space-y-1">
            <label for="res-combo-fin" class="block text-xs font-semibold text-slate-700">
              Fin del Combo (mín. {comboActual?.duracionHoras ?? 6} h)
            </label>
            <input
              id="res-combo-fin"
              type="datetime-local"
              bind:value={fechaFinLocal}
              onchange={() => {
                resumenCotizado = null;
                void actualizarStockServiciosEnVivo();
              }}
              required
              class="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
            />
          </div>
        </div>

        {#if comboActual}
          <div class="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-slate-800 space-y-1">
            <div class="font-bold">
              Incluye automáticamente (-{comboActual.descuentoPorcentaje}% dto. · Garantía {comboActual.montoGarantiaBs.toFixed(2)} Bs):
            </div>
            <ul class="list-disc list-inside">
              {#each comboActual.detalles as d}
                {#if d.espacio}
                  <li>Espacio: <strong>{d.espacio.nombre}</strong> ({d.horasIncluidas ?? comboActual.duracionHoras} h)</li>
                {:else if d.servicio}
                  <li>Servicio: <strong>{d.servicio.nombre}</strong> × {d.cantidad}</li>
                {/if}
              {/each}
            </ul>
          </div>
        {/if}
      {/if}

      <div class="flex flex-wrap items-center justify-between gap-4">
        <div class="flex items-center gap-2">
          <input
            id="res-feriado"
            type="checkbox"
            bind:checked={esFeriado}
            onchange={() => (resumenCotizado = null)}
            class="rounded border-slate-300"
          />
          <label for="res-feriado" class="text-xs font-medium text-slate-700">
            Aplicar tarifa de día feriado
          </label>
        </div>

        <!-- CUPÓN PROMOCIONAL OPCIONAL (HU-17) -->
        <div class="flex flex-wrap items-center gap-2 text-xs">
          <label for="res-cupon" class="font-semibold text-slate-700">
            Código Promocional / Cupón:
          </label>
          <input
            id="res-cupon"
            type="text"
            bind:value={codigoPromocionInput}
            oninput={() => {
              infoCuponValidado = null;
              resumenCotizado = null;
            }}
            placeholder="Ej. MALLASILLA10"
            class="px-2.5 py-1.5 border border-slate-300 rounded uppercase w-40"
          />
          <button
            type="button"
            disabled={validandoCupon || !codigoPromocionInput.trim()}
            onclick={validarCuponEnLinea}
            class="px-3 py-1.5 rounded bg-slate-800 text-white font-semibold hover:bg-slate-900 disabled:opacity-40"
          >
            {validandoCupon ? 'Validando...' : 'Validar Cupón'}
          </button>
        </div>
      </div>

      {#if infoCuponValidado}
        <div class="p-2.5 rounded bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-medium">
          {infoCuponValidado}
        </div>
      {/if}

      {#if ($authStore.usuario?.strikesAcumulados ?? 0) >= 3 && !usarModoPresencial}
        <div class="p-3 rounded bg-rose-50 border border-rose-300 text-rose-950 text-xs font-semibold">
          Aviso RN-08: Tu cuenta registra {$authStore.usuario?.strikesAcumulados} strikes activos. Para confirmar cualquier reserva se exigirá el pago del 100 % por adelantado.
        </div>
      {/if}

      <!-- SERVICIOS ADICIONALES CON STOCK EN VIVO -->
      <div class="border border-slate-200 rounded-md p-3.5 bg-slate-50 space-y-2.5">
        <div class="flex items-center justify-between gap-2">
          <span class="text-xs font-bold text-slate-800">
            Servicios Adicionales con Stock Disponible en Vivo
          </span>
          <button
            type="button"
            onclick={actualizarStockServiciosEnVivo}
            disabled={cargandoStockServicios}
            class="text-xs text-emerald-800 underline font-medium"
          >
            {cargandoStockServicios ? 'Verificando stock...' : 'Actualizar stock en franja'}
          </button>
        </div>

        {#if serviciosDisponibles.length === 0}
          <p class="text-xs text-slate-500">
            Selecciona una franja horaria válida para consultar el inventario disponible.
          </p>
        {:else}
          <div class="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {#each serviciosDisponibles as srv}
              <div class="flex items-center justify-between gap-2 bg-white p-2.5 rounded border border-slate-200 text-xs">
                <div>
                  <div class="font-semibold text-slate-800">{srv.nombre}</div>
                  <div class="text-slate-600">
                    {srv.precioUnitarioBs.toFixed(2)} Bs · Disponible:
                    <strong class={srv.stockDisponible > 0 ? 'text-emerald-700' : 'text-red-700'}>
                      {srv.stockDisponible}
                    </strong>
                    / {srv.stockTotal}
                  </div>
                </div>
                <input
                  type="number"
                  min="0"
                  max={srv.stockDisponible}
                  disabled={srv.stockDisponible === 0}
                  aria-label={`Cantidad de ${srv.nombre}`}
                  value={cantidadesServicios[srv.id] ?? 0}
                  oninput={(e) => {
                    const val = Number((e.currentTarget as HTMLInputElement).value);
                    cantidadesServicios[srv.id] = Number.isNaN(val) ? 0 : val;
                    resumenCotizado = null;
                  }}
                  class="w-16 px-2 py-1 border border-slate-300 rounded text-right disabled:bg-slate-100"
                />
              </div>
            {/each}
          </div>
        {/if}
      </div>

      {#if errorFormulario}
        <div
          role="alert"
          class="p-3.5 rounded-md bg-red-50 border border-red-300 text-red-900 text-xs font-medium"
        >
          {errorFormulario}
        </div>
      {/if}

      <!-- RESUMEN PRE-COTIZADO ANTES DE CONFIRMAR -->
      {#if resumenCotizado}
        <div class="rounded-lg border border-slate-300 bg-slate-50 p-4 space-y-3 text-xs">
          <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
            <h3 class="font-bold text-sm text-slate-900">
              Resumen Cotizado Previo ({resumenCotizado.bloquesCount} bloque{resumenCotizado.bloquesCount ===
              1
                ? ''
                : 's'})
            </h3>
            {#if resumenCotizado.requiereAprobacionAdmin}
              <span class="px-2 py-0.5 rounded bg-amber-200 text-amber-950 font-bold">
                Extensión &gt;00:30 → Ingresará en PEND_APROB_ADMIN
              </span>
            {:else}
              <span class="px-2 py-0.5 rounded bg-emerald-200 text-emerald-950 font-bold">
                Horario Ordinario → Ingresará en HOLD (15 min)
              </span>
            {/if}
          </div>

          <ul class="space-y-1 text-slate-700">
            {#each resumenCotizado.detallesEspacios as d}
              <li>
                <strong>{d.espacioNombre}</strong>: {formatearFechaHoraLaPaz(d.fechaInicio)} →
                {formatearFechaHoraLaPaz(d.fechaFin)}
                <span class="text-amber-800">
                  (buffer +{d.tiempoBufferMin}m hasta {formatearHoraLaPaz(d.fechaFinConBuffer)})
                </span>
                — <strong>{d.subtotalBs.toFixed(2)} Bs</strong>
              </li>
            {/each}
          </ul>

          <div class="grid sm:grid-cols-4 gap-3 pt-2 border-t border-slate-200">
            <div>
              <span class="text-slate-500 block">Subtotal / Dto.:</span>
              <strong>
                {(resumenCotizado.subtotalEspaciosBs + resumenCotizado.subtotalServiciosBs).toFixed(2)} Bs
                {#if resumenCotizado.descuentoBs > 0}
                  (-{resumenCotizado.descuentoBs.toFixed(2)} Bs)
                {/if}
              </strong>
            </div>
            <div>
              <span class="text-slate-500 block">Total Alquiler:</span>
              <strong class="text-sm text-slate-900">{resumenCotizado.totalBs.toFixed(2)} Bs</strong>
            </div>
            <div>
              <span class="text-slate-500 block">
                Adelanto {resumenCotizado.porcentajeAdelantoRequerido} %:
              </span>
              <strong class="text-emerald-800">{resumenCotizado.adelantoMinimoBs.toFixed(2)} Bs</strong>
            </div>
            <div>
              <span class="text-slate-500 block">Garantía / Contrato:</span>
              <strong>
                {resumenCotizado.montoGarantiaBs.toFixed(2)} Bs ·
                {resumenCotizado.requiereContrato ? 'Con Contrato' : 'Sin Contrato'}
              </strong>
            </div>
          </div>
        </div>
      {/if}

      <div class="flex flex-wrap gap-3 pt-1">
        <button
          type="button"
          onclick={calcularPreCotizacion}
          disabled={cotizando}
          class="px-4 py-2.5 rounded-md border border-slate-900 text-slate-900 bg-white text-xs sm:text-sm font-semibold hover:bg-slate-100 disabled:opacity-50"
        >
          {cotizando ? 'Calculando resumen...' : 'Pre-cotizar Resumen en Bs'}
        </button>

        <button
          type="submit"
          disabled={enviandoReserva || !puedeCrearReserva}
          class="px-5 py-2.5 rounded-md bg-emerald-700 text-white text-xs sm:text-sm font-bold hover:bg-emerald-800 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {enviandoReserva
            ? 'Procesando transacción ACID...'
            : 'Confirmar Solicitud de Reserva'}
        </button>
      </div>
    </form>
  </section>
</div>
