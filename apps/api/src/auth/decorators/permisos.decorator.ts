import { SetMetadata } from '@nestjs/common';
import type { PermisoCodigo } from '@alfoncompani/shared';

export const PERMISOS_KEY = 'permisos_requeridos';
export const Permisos = (...permisos: Array<PermisoCodigo | string>) =>
  SetMetadata(PERMISOS_KEY, permisos);
