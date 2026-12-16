import { SetMetadata } from '@nestjs/common';
import type { RolNombre } from '@alfoncompani/shared';

export const ROLES_KEY = 'roles_requeridos';
export const Roles = (...roles: Array<RolNombre | string>) =>
  SetMetadata(ROLES_KEY, roles);
