import { SetMetadata } from '@nestjs/common';
import { PermisoCodigo } from '@alfoncompani/shared';

export const ALGUN_PERMISO_KEY = 'algun_permiso';

/**
 * Exige que el usuario autenticado posea AL MENOS UNO de los permisos listados (OR lógico).
 */
export const AlgunPermiso = (...permisos: (PermisoCodigo | string)[]) =>
  SetMetadata(ALGUN_PERMISO_KEY, permisos);
