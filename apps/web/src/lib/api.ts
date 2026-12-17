import { PUBLIC_API_URL } from '$env/static/public';
import type {
  AuthResponseDto,
  BloqueoMantenimientoDto,
  DisponibilidadServicioDto,
  EspacioDto,
  EstadoEspacio,
  ListaPaginadaDto,
  ModalidadTarifa,
  PaqueteComboDto,
  RegistroAuditoriaDto,
  RespuestaMutacionBloqueoDto,
  ResultadoCotizacionDto,
  ServicioAdicionalDto,
  TarifaDto,
  TipoEspacioDto,
  UbicacionEspacio,
  UsuarioSesionDto,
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
  if (opciones.body && !headers.has('Content-Type')) {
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
};
