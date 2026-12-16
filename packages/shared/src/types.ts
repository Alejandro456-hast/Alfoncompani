import type { EstadoUsuario, RolNombre } from './enums';

export interface UsuarioSesionDto {
  id: number;
  ciNit: string;
  nombreCompleto: string;
  correo: string;
  telefono: string;
  estado: EstadoUsuario | string;
  strikesAcumulados: number;
  rol: RolNombre | string;
  permisos: string[];
  creadoEn: string;
}

export interface AuthResponseDto {
  mensaje: string;
  accessToken: string;
  usuario: UsuarioSesionDto;
}

export interface RegistroAuditoriaDto {
  id: string;
  usuarioId: number;
  usuario?: {
    id: number;
    nombreCompleto: string;
    correo: string;
  };
  accion: string;
  entidad: string;
  registroId: string;
  datosAnteriores: Record<string, unknown> | null;
  datosNuevos: Record<string, unknown> | null;
  ipOrigen: string | null;
  creadoEn: string;
}

export interface ListaPaginadaDto<T> {
  datos: T[];
  total: number;
  pagina: number;
  limite: number;
}
