import { PUBLIC_API_URL } from '$env/static/public';
import type {
  AuthResponseDto,
  BloqueoMantenimientoDto,
  ClienteBusquedaDto,
  ContratoDto,
  DepositoGarantiaDto,
  DisponibilidadEspacioDiaDto,
  DisponibilidadServicioDto,
  EspacioDto,
  EstadoEspacio,
  InstruccionesQrReservaDto,
  ListaPaginadaDto,
  ModalidadTarifa,
  PagoDto,
  PaqueteComboDto,
  PaseQrDto,
  PenalizacionDto,
  PromocionDto,
  RegistroAuditoriaDto,
  ReservaDto,
  RespuestaMutacionBloqueoDto,
  ResultadoCotizacionDto,
  ServicioAdicionalDto,
  TarifaDto,
  TipoEspacioDto,
  TurnoCajaDto,
  UbicacionEspacio,
  UsuarioSesionDto,
  ValidacionPromocionDto,
  ValidacionQrRecepcionDto,
} from '@alfoncompani/shared';

const BASE_URL = PUBLIC_API_URL || 'http://localhost:3000/api';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function solicitar<T>(
  ruta: string,
  opciones: RequestInit = {},
  token?: string | null,
): Promise<T> {
  const headers = new Headers(opciones.headers);
  if (
    opciones.body &&
    !(opciones.body instanceof FormData) &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  let respuesta: Response;
  try {
    respuesta = await fetch(`${BASE_URL}${ruta}`, {
      ...opciones,
      headers,
    });
  } catch {
    throw new ApiError(
      0,
      'No se pudo conectar con el servidor API. Verifique que apps/api esté en ejecución.',
    );
  }

  const esJson = respuesta.headers
    .get('content-type')
    ?.includes('application/json');
  const cuerpo = esJson ? await respuesta.json() : null;

  if (!respuesta.ok) {
    let mensaje = `Error HTTP ${respuesta.status}`;
    if (cuerpo && typeof cuerpo === 'object' && 'message' in cuerpo) {
      const msg = (cuerpo as { message: unknown }).message;
      if (Array.isArray(msg)) {
        mensaje = msg.join(' ');
      } else if (typeof msg === 'string') {
        mensaje = msg;
      }
    }
    throw new ApiError(respuesta.status, mensaje);
  }

  return cuerpo as T;
}

async function solicitarBlob(ruta: string, token: string): Promise<Blob> {
  let respuesta: Response;
  try {
    respuesta = await fetch(`${BASE_URL}${ruta}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    throw new ApiError(
      0,
      'No se pudo conectar con el servidor API para descargar el archivo.',
    );
  }

  if (!respuesta.ok) {
    const esJson = respuesta.headers
      .get('content-type')
      ?.includes('application/json');
    const cuerpo = esJson ? await respuesta.json() : null;
    let mensaje = `Error HTTP ${respuesta.status}`;
    if (cuerpo && typeof cuerpo === 'object' && 'message' in cuerpo) {
      const msg = (cuerpo as { message: unknown }).message;
      mensaje = Array.isArray(msg) ? msg.join(' ') : String(msg);
    }
    throw new ApiError(respuesta.status, mensaje);
  }

  return respuesta.blob();
}

export interface RolConPermisos {
  id: number;
  nombre: string;
  descripcion: string | null;
  activo: boolean;
  permisos: Array<{
    id: number;
    codigo: string;
    modulo: string;
    descripcion: string | null;
  }>;
}

export const api = {
  // Autenticación y Usuarios (Sprint 1)
  login(correo: string, password: string) {
    return solicitar<AuthResponseDto>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ correo, password }),
    });
  },

  register(datos: {
    ciNit: string;
    nombreCompleto: string;
    correo: string;
    telefono: string;
    password: string;
  }) {
    return solicitar<AuthResponseDto>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(datos),
    });
  },

  obtenerPerfil(token: string) {
    return solicitar<UsuarioSesionDto>('/auth/perfil', { method: 'GET' }, token);
  },

  logout(token: string) {
    return solicitar<{ mensaje: string }>(
      '/auth/logout',
      { method: 'POST' },
      token,
    );
  },

  listarUsuarios(token: string) {
    return solicitar<UsuarioSesionDto[]>('/usuarios', { method: 'GET' }, token);
  },

  listarRoles(token: string) {
    return solicitar<RolConPermisos[]>('/roles', { method: 'GET' }, token);
  },

  listarAuditoria(token: string, limite = 10) {
    return solicitar<ListaPaginadaDto<RegistroAuditoriaDto>>(
      `/auditoria?limite=${limite}`,
      { method: 'GET' },
      token,
    );
  },

  // Tipos de Espacio y Espacios (HU-05)
  listarTiposEspacio() {
    return solicitar<TipoEspacioDto[]>('/tipos-espacio', { method: 'GET' });
  },

  crearTipoEspacio(
    datos: {
      nombre: string;
      horaCierreDefecto: string;
      permiteExtension0030: boolean;
      bufferDefectoMin: number;
      requiereContrato: boolean;
    },
    token: string,
  ) {
    return solicitar<TipoEspacioDto>(
      '/tipos-espacio',
      { method: 'POST', body: JSON.stringify(datos) },
      token,
    );
  },

  listarEspacios(filtros?: {
    ubicacion?: UbicacionEspacio | string;
    estado?: EstadoEspacio | string;
    tipoEspacioId?: number;
  }) {
    const params = new URLSearchParams();
    if (filtros?.ubicacion) params.set('ubicacion', filtros.ubicacion);
    if (filtros?.estado) params.set('estado', filtros.estado);
    if (filtros?.tipoEspacioId)
      params.set('tipoEspacioId', String(filtros.tipoEspacioId));
    const qs = params.toString();
    return solicitar<EspacioDto[]>(
      `/espacios${qs ? `?${qs}` : ''}`,
      { method: 'GET' },
    );
  },

  obtenerEspacio(id: number) {
    return solicitar<EspacioDto>(`/espacios/${id}`, { method: 'GET' });
  },

  crearEspacio(
    datos: {
      tipoEspacioId: number;
      nombre: string;
      ubicacion: string;
      capacidad: number;
      cantidadBalcones?: number;
      tieneCocinaAuxiliar?: boolean;
      duracionMinimaMin?: number;
      tiempoBufferMin?: number;
      montoGarantia?: number;
    },
    token: string,
  ) {
    return solicitar<EspacioDto>(
      '/espacios',
      { method: 'POST', body: JSON.stringify(datos) },
      token,
    );
  },

  actualizarEspacio(
    id: number,
    datos: Partial<{
      nombre: string;
      capacidad: number;
      cantidadBalcones: number;
      tieneCocinaAuxiliar: boolean;
      duracionMinimaMin: number;
      tiempoBufferMin: number;
      montoGarantia: number;
    }>,
    token: string,
  ) {
    return solicitar<EspacioDto>(
      `/espacios/${id}`,
      { method: 'PATCH', body: JSON.stringify(datos) },
      token,
    );
  },

  cambiarEstadoEspacio(id: number, estado: string, token: string) {
    return solicitar<EspacioDto>(
      `/espacios/${id}/estado`,
      { method: 'PATCH', body: JSON.stringify({ estado }) },
      token,
    );
  },

  // Tarifas y Cotizador (HU-06)
  listarTarifas(filtros?: {
    espacioId?: number;
    modalidad?: ModalidadTarifa | string;
    incluirNoVigentes?: boolean;
  }) {
    const params = new URLSearchParams();
    if (filtros?.espacioId) params.set('espacioId', String(filtros.espacioId));
    if (filtros?.modalidad) params.set('modalidad', filtros.modalidad);
    if (filtros?.incluirNoVigentes) params.set('incluirNoVigentes', 'true');
    const qs = params.toString();
    return solicitar<TarifaDto[]>(
      `/tarifas${qs ? `?${qs}` : ''}`,
      { method: 'GET' },
    );
  },

  crearTarifa(
    datos: {
      espacioId: number;
      modalidad: string;
      diaSemana?: number | null;
      esFeriado?: boolean;
      horaInicio: string;
      horaFin: string;
      precioBs: number;
      vigente?: boolean;
    },
    token: string,
  ) {
    return solicitar<TarifaDto>(
      '/tarifas',
      { method: 'POST', body: JSON.stringify(datos) },
      token,
    );
  },

  actualizarTarifa(
    id: number,
    datos: Partial<{
      precioBs: number;
      horaInicio: string;
      horaFin: string;
      diaSemana: number | null;
      esFeriado: boolean;
      vigente: boolean;
    }>,
    token: string,
  ) {
    return solicitar<TarifaDto>(
      `/tarifas/${id}`,
      { method: 'PATCH', body: JSON.stringify(datos) },
      token,
    );
  },

  cotizar(datos: {
    espacioId?: number;
    comboId?: number;
    fechaInicio: string;
    fechaFin: string;
    esFeriado?: boolean;
    servicios?: Array<{ servicioId: number; cantidad: number }>;
    codigoPromocion?: string;
    clienteId?: number;
  }) {
    return solicitar<ResultadoCotizacionDto>('/tarifas/cotizar', {
      method: 'POST',
      body: JSON.stringify(datos),
    });
  },

  // Servicios Adicionales y Combos (HU-07)
  listarServicios(incluirInactivos = false) {
    return solicitar<ServicioAdicionalDto[]>(
      `/servicios${incluirInactivos ? '?incluirInactivos=true' : ''}`,
      { method: 'GET' },
    );
  },

  consultarDisponibilidadServicios(fechaInicio: string, fechaFin: string) {
    const params = new URLSearchParams({ fechaInicio, fechaFin });
    return solicitar<DisponibilidadServicioDto[]>(
      `/servicios/disponibilidad?${params.toString()}`,
      { method: 'GET' },
    );
  },

  crearServicio(
    datos: {
      nombre: string;
      stockTotal: number;
      precioUnitarioBs: number;
      requiereGarantiaExtra?: boolean;
      activo?: boolean;
    },
    token: string,
  ) {
    return solicitar<ServicioAdicionalDto>(
      '/servicios',
      { method: 'POST', body: JSON.stringify(datos) },
      token,
    );
  },

  actualizarServicio(
    id: number,
    datos: Partial<{
      nombre: string;
      stockTotal: number;
      precioUnitarioBs: number;
      requiereGarantiaExtra: boolean;
      activo: boolean;
    }>,
    token: string,
  ) {
    return solicitar<ServicioAdicionalDto>(
      `/servicios/${id}`,
      { method: 'PATCH', body: JSON.stringify(datos) },
      token,
    );
  },

  listarCombos(incluirInactivos = false) {
    return solicitar<PaqueteComboDto[]>(
      `/combos${incluirInactivos ? '?incluirInactivos=true' : ''}`,
      { method: 'GET' },
    );
  },

  crearCombo(
    datos: {
      nombre: string;
      descripcion?: string;
      descuentoPorcentaje: number;
      duracionHoras: number;
      montoGarantiaBs: number;
      activo?: boolean;
      detalles: Array<{
        espacioId?: number;
        servicioId?: number;
        cantidad: number;
        horasIncluidas?: number | null;
      }>;
    },
    token: string,
  ) {
    return solicitar<PaqueteComboDto>(
      '/combos',
      { method: 'POST', body: JSON.stringify(datos) },
      token,
    );
  },

  actualizarCombo(
    id: number,
    datos: Partial<{
      nombre: string;
      descripcion: string;
      descuentoPorcentaje: number;
      duracionHoras: number;
      montoGarantiaBs: number;
      activo: boolean;
    }>,
    token: string,
  ) {
    return solicitar<PaqueteComboDto>(
      `/combos/${id}`,
      { method: 'PATCH', body: JSON.stringify(datos) },
      token,
    );
  },

  // Bloqueos de Mantenimiento (HU-08)
  listarBloqueos(
    token: string,
    filtros?: { espacioId?: number; soloActivos?: boolean },
  ) {
    const params = new URLSearchParams();
    if (filtros?.espacioId) params.set('espacioId', String(filtros.espacioId));
    if (filtros?.soloActivos) params.set('soloActivos', 'true');
    const qs = params.toString();
    return solicitar<BloqueoMantenimientoDto[]>(
      `/bloqueos${qs ? `?${qs}` : ''}`,
      { method: 'GET' },
      token,
    );
  },

  crearBloqueo(
    datos: {
      espacioId: number;
      motivo: string;
      fechaInicio: string;
      fechaFin: string;
    },
    token: string,
  ) {
    return solicitar<RespuestaMutacionBloqueoDto>(
      '/bloqueos',
      { method: 'POST', body: JSON.stringify(datos) },
      token,
    );
  },

  desactivarBloqueo(id: number, token: string) {
    return solicitar<RespuestaMutacionBloqueoDto>(
      `/bloqueos/${id}/desactivar`,
      { method: 'PATCH' },
      token,
    );
  },

  // =========================================================================
  // Reservas, Disponibilidad, Excepción >00:30 y Pase QR (Sprint 3: HU-09 a HU-12)
  // =========================================================================

  consultarDisponibilidadReservas(fecha: string, espacioId?: number) {
    const params = new URLSearchParams({ fecha });
    if (espacioId !== undefined) {
      params.set('espacioId', String(espacioId));
    }
    return solicitar<DisponibilidadEspacioDiaDto[]>(
      `/reservas/disponibilidad?${params.toString()}`,
      { method: 'GET' },
    );
  },

  buscarClientesReserva(token: string, q?: string) {
    const params = new URLSearchParams();
    if (q && q.trim().length > 0) {
      params.set('q', q.trim());
    }
    const qs = params.toString();
    return solicitar<ClienteBusquedaDto[]>(
      `/reservas/clientes-busqueda${qs ? `?${qs}` : ''}`,
      { method: 'GET' },
      token,
    );
  },

  crearReserva(
    datos: {
      espacioId?: number;
      comboId?: number;
      fechaInicio?: string;
      fechaFin?: string;
      semanas?: number;
      bloques?: Array<{
        espacioId: number;
        fechaInicio: string;
        fechaFin: string;
      }>;
      esFeriado?: boolean;
      servicios?: Array<{ servicioId: number; cantidad: number }>;
      clienteId?: number;
      codigoPromocion?: string;
    },
    token: string,
  ) {
    return solicitar<ReservaDto>(
      '/reservas',
      { method: 'POST', body: JSON.stringify(datos) },
      token,
    );
  },

  listarMisReservas(token: string) {
    return solicitar<ReservaDto[]>('/reservas/mias', { method: 'GET' }, token);
  },

  listarTodasReservas(
    token: string,
    filtros?: {
      fecha?: string;
      estado?: string;
      espacioId?: number;
      codigoReserva?: string;
    },
  ) {
    const params = new URLSearchParams();
    if (filtros?.fecha) params.set('fecha', filtros.fecha);
    if (filtros?.estado) params.set('estado', filtros.estado);
    if (filtros?.espacioId)
      params.set('espacioId', String(filtros.espacioId));
    if (filtros?.codigoReserva && filtros.codigoReserva.trim()) {
      params.set('codigoReserva', filtros.codigoReserva.trim());
    }
    const qs = params.toString();
    return solicitar<ReservaDto[]>(
      `/reservas${qs ? `?${qs}` : ''}`,
      { method: 'GET' },
      token,
    );
  },

  obtenerReserva(id: number, token: string) {
    return solicitar<ReservaDto>(`/reservas/${id}`, { method: 'GET' }, token);
  },

  cancelarReserva(id: number, motivo: string | undefined, token: string) {
    return solicitar<ReservaDto>(
      `/reservas/${id}/cancelar`,
      {
        method: 'PATCH',
        body: JSON.stringify(motivo ? { motivo } : {}),
      },
      token,
    );
  },

  listarExtensionesPendientes(token: string) {
    return solicitar<ReservaDto[]>(
      '/reservas/extensiones-pendientes',
      { method: 'GET' },
      token,
    );
  },

  aprobarExtensionReserva(
    id: number,
    datos: { recargoExtraBs?: number; notaAcuerdo?: string },
    token: string,
  ) {
    return solicitar<ReservaDto>(
      `/reservas/${id}/aprobar-extension`,
      { method: 'PATCH', body: JSON.stringify(datos) },
      token,
    );
  },

  rechazarExtensionReserva(id: number, motivo: string, token: string) {
    return solicitar<ReservaDto>(
      `/reservas/${id}/rechazar-extension`,
      { method: 'PATCH', body: JSON.stringify({ motivo }) },
      token,
    );
  },

  confirmarReservaPuente(id: number, token: string) {
    return solicitar<ReservaDto>(
      `/reservas/${id}/confirmar`,
      { method: 'PATCH' },
      token,
    );
  },

  obtenerPaseQr(id: number, token: string) {
    return solicitar<PaseQrDto>(
      `/reservas/${id}/pase-qr`,
      { method: 'GET' },
      token,
    );
  },

  validarTokenQrRecepcion(tokenQr: string, token: string) {
    return solicitar<ValidacionQrRecepcionDto>(
      `/reservas/qr/${encodeURIComponent(tokenQr.trim())}`,
      { method: 'GET' },
      token,
    );
  },

  registrarCheckinQr(tokenQr: string, token: string) {
    return solicitar<ReservaDto>(
      `/reservas/qr/${encodeURIComponent(tokenQr.trim())}/checkin`,
      { method: 'POST' },
      token,
    );
  },

  // =========================================================================
  // Contratos Privados PDF (Sprint 4: HU-13 — RN-06)
  // =========================================================================

  generarContrato(
    reservaId: number,
    datos: { horaCierrePactada?: string; clausulasEspeciales?: string },
    token: string,
  ) {
    return solicitar<ContratoDto>(
      `/contratos/generar/${reservaId}`,
      { method: 'POST', body: JSON.stringify(datos) },
      token,
    );
  },

  listarContratos(
    token: string,
    filtros?: { estadoFirma?: string; q?: string },
  ) {
    const params = new URLSearchParams();
    if (filtros?.estadoFirma) params.set('estadoFirma', filtros.estadoFirma);
    if (filtros?.q?.trim()) params.set('q', filtros.q.trim());
    const qs = params.toString();
    return solicitar<ContratoDto[]>(
      `/contratos${qs ? `?${qs}` : ''}`,
      { method: 'GET' },
      token,
    );
  },

  obtenerContratoPorReserva(reservaId: number, token: string) {
    return solicitar<ContratoDto>(
      `/contratos/reserva/${reservaId}`,
      { method: 'GET' },
      token,
    );
  },

  descargarContratoPdfBlob(contratoId: number, token: string) {
    return solicitarBlob(`/contratos/${contratoId}/pdf`, token);
  },

  firmarContrato(
    contratoId: number,
    clausulasEspeciales: string | undefined,
    token: string,
  ) {
    return solicitar<ContratoDto>(
      `/contratos/${contratoId}/firmar`,
      {
        method: 'PATCH',
        body: JSON.stringify(
          clausulasEspeciales ? { clausulasEspeciales } : {},
        ),
      },
      token,
    );
  },

  // =========================================================================
  // Turnos de Caja y Arqueo (Sprint 4: HU-15 — RN-07)
  // =========================================================================

  abrirTurnoCaja(montoInicialBs: number, token: string) {
    return solicitar<TurnoCajaDto>(
      '/caja/abrir',
      { method: 'POST', body: JSON.stringify({ montoInicialBs }) },
      token,
    );
  },

  consultarTurnoActual(token: string) {
    return solicitar<{ abierto: boolean; turno: TurnoCajaDto | null }>(
      '/caja/turno-actual',
      { method: 'GET' },
      token,
    );
  },

  cerrarTurnoCaja(
    datos: { montoContadoBs: number; observaciones?: string },
    token: string,
  ) {
    return solicitar<TurnoCajaDto>(
      '/caja/cerrar',
      { method: 'POST', body: JSON.stringify(datos) },
      token,
    );
  },

  listarTurnosCaja(token: string) {
    return solicitar<TurnoCajaDto[]>('/caja/turnos', { method: 'GET' }, token);
  },

  // =========================================================================
  // Pagos QR y Cobros Presenciales (Sprint 4: HU-14 — RN-05 / RN-07 / RN-08)
  // =========================================================================

  obtenerInstruccionesQr(reservaId: number, token: string) {
    return solicitar<InstruccionesQrReservaDto>(
      `/pagos/qr-instrucciones/${reservaId}`,
      { method: 'GET' },
      token,
    );
  },

  subirComprobanteQr(
    datos: {
      reservaId: number;
      montoBs: number;
      referencia: string;
      archivo: File;
    },
    token: string,
  ) {
    const fd = new FormData();
    fd.set('reservaId', String(datos.reservaId));
    fd.set('montoBs', String(datos.montoBs));
    fd.set('referencia', datos.referencia);
    fd.set('archivo', datos.archivo);
    return solicitar<PagoDto>(
      '/pagos/qr-comprobante',
      { method: 'POST', body: fd },
      token,
    );
  },

  listarPagosPendientesQr(token: string) {
    return solicitar<PagoDto[]>(
      '/pagos/pendientes-qr',
      { method: 'GET' },
      token,
    );
  },

  validarPagoQr(
    pagoId: number,
    datos: { aprobar: boolean; motivo?: string },
    token: string,
  ) {
    return solicitar<{
      pago: PagoDto;
      reservaConfirmadaAutomaticamente: boolean;
      estadoReservaActual: string;
    }>(
      `/pagos/${pagoId}/validar`,
      { method: 'PATCH', body: JSON.stringify(datos) },
      token,
    );
  },

  registrarPagoPresencial(
    datos: {
      reservaId: number;
      metodo: string;
      montoBs: number;
      tipoPago?: string;
      referencia?: string;
    },
    token: string,
  ) {
    return solicitar<{
      pago: PagoDto;
      reservaConfirmadaAutomaticamente: boolean;
      estadoReservaActual: string;
    }>(
      '/pagos/presencial',
      { method: 'POST', body: JSON.stringify(datos) },
      token,
    );
  },

  listarPagosPorReserva(reservaId: number, token: string) {
    return solicitar<PagoDto[]>(
      `/pagos/reserva/${reservaId}`,
      { method: 'GET' },
      token,
    );
  },

  descargarComprobantePagoBlob(pagoId: number, token: string) {
    return solicitarBlob(`/pagos/${pagoId}/comprobante`, token);
  },

  // =========================================================================
  // Depósitos de Garantía e Inspección (Sprint 4: HU-16 — RN-06 / RN-07)
  // =========================================================================

  registrarGarantia(
    datos: {
      reservaId: number;
      montoRecibidoBs: number;
      metodo: string;
      observacion?: string;
    },
    token: string,
  ) {
    return solicitar<DepositoGarantiaDto>(
      '/garantias',
      { method: 'POST', body: JSON.stringify(datos) },
      token,
    );
  },

  listarGarantias(token: string, estado?: string) {
    const qs = estado ? `?estado=${encodeURIComponent(estado)}` : '';
    return solicitar<DepositoGarantiaDto[]>(
      `/garantias${qs}`,
      { method: 'GET' },
      token,
    );
  },

  inspeccionarGarantia(
    garantiaId: number,
    datos: {
      observaciones: string;
      huboDanos: boolean;
      montoDescontadoBs?: number;
    },
    token: string,
  ) {
    return solicitar<DepositoGarantiaDto>(
      `/garantias/${garantiaId}/inspeccion`,
      { method: 'PATCH', body: JSON.stringify(datos) },
      token,
    );
  },

  liquidarGarantia(
    garantiaId: number,
    datos: {
      montoRetenidoBs: number;
      metodoDevolucion: string;
      observacion?: string;
    },
    token: string,
  ) {
    return solicitar<DepositoGarantiaDto>(
      `/garantias/${garantiaId}/liquidar`,
      { method: 'PATCH', body: JSON.stringify(datos) },
      token,
    );
  },

  // =========================================================================
  // Promociones / Cupones y Penalizaciones / Strikes (Sprint 4: HU-17 — RN-08)
  // =========================================================================

  listarPromociones(incluirInactivas = false) {
    return solicitar<PromocionDto[]>(
      `/promociones${incluirInactivas ? '?incluirInactivas=true' : ''}`,
      { method: 'GET' },
    );
  },

  validarPromocion(codigoCupon: string, montoBaseBs?: number) {
    return solicitar<ValidacionPromocionDto>('/promociones/validar', {
      method: 'POST',
      body: JSON.stringify({ codigoCupon, montoBaseBs }),
    });
  },

  crearPromocion(
    datos: {
      codigoCupon: string;
      descripcion?: string;
      tipoDescuento: string;
      valor: number;
      fechaInicio: string;
      fechaFin: string;
      limiteUsos: number;
      activo?: boolean;
    },
    token: string,
  ) {
    return solicitar<PromocionDto>(
      '/promociones',
      { method: 'POST', body: JSON.stringify(datos) },
      token,
    );
  },

  actualizarPromocion(
    id: number,
    datos: Partial<{
      codigoCupon: string;
      descripcion: string;
      tipoDescuento: string;
      valor: number;
      fechaInicio: string;
      fechaFin: string;
      limiteUsos: number;
      activo: boolean;
    }>,
    token: string,
  ) {
    return solicitar<PromocionDto>(
      `/promociones/${id}`,
      { method: 'PATCH', body: JSON.stringify(datos) },
      token,
    );
  },

  listarMisPenalizaciones(token: string) {
    return solicitar<PenalizacionDto[]>(
      '/penalizaciones/mias',
      { method: 'GET' },
      token,
    );
  },

  listarPenalizaciones(token: string, soloPendientes = false) {
    return solicitar<PenalizacionDto[]>(
      `/penalizaciones${soloPendientes ? '?soloPendientes=true' : ''}`,
      { method: 'GET' },
      token,
    );
  },

  registrarPenalizacion(
    datos: {
      reservaId: number;
      motivo: string;
      puntosStrike?: number;
      multaBs?: number;
      observacion?: string;
    },
    token: string,
  ) {
    return solicitar<PenalizacionDto>(
      '/penalizaciones',
      { method: 'POST', body: JSON.stringify(datos) },
      token,
    );
  },

  resolverPenalizacion(
    id: number,
    observacion: string | undefined,
    token: string,
  ) {
    return solicitar<PenalizacionDto>(
      `/penalizaciones/${id}/resolver`,
      {
        method: 'PATCH',
        body: JSON.stringify(observacion ? { observacion } : {}),
      },
      token,
    );
  },
};
