import type { EstadoUsuario, RolNombre } from '@alfoncompani/shared';

export interface JwtPayload {
  sub: number;
  correo: string;
  rol: string;
}

export interface UsuarioAutenticado {
  id: number;
  ciNit: string;
  nombreCompleto: string;
  correo: string;
  telefono: string;
  estado: EstadoUsuario | string;
  strikesAcumulados: number;
  rol: RolNombre | string;
  permisos: string[];
  creadoEn: Date;
}
