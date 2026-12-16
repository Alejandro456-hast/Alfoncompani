import { PUBLIC_API_URL } from '$env/static/public';
import type {
  AuthResponseDto,
  ListaPaginadaDto,
  RegistroAuditoriaDto,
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
};
