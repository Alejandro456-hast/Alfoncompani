import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ALGUN_PERMISO_KEY } from '../decorators/algun-permiso.decorator';
import { PERMISOS_KEY } from '../decorators/permisos.decorator';
import type { UsuarioAutenticado } from '../interfaces/usuario-autenticado.interface';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const permisosRequeridos = this.reflector.getAllAndOverride<string[]>(
      PERMISOS_KEY,
      [context.getHandler(), context.getClass()],
    );
    const algunPermisoRequerido = this.reflector.getAllAndOverride<string[]>(
      ALGUN_PERMISO_KEY,
      [context.getHandler(), context.getClass()],
    );

    const requiereTodos =
      Array.isArray(permisosRequeridos) && permisosRequeridos.length > 0;
    const requiereAlguno =
      Array.isArray(algunPermisoRequerido) && algunPermisoRequerido.length > 0;

    if (!requiereTodos && !requiereAlguno) {
      return true;
    }

    const request = context
      .switchToHttp()
      .getRequest<{ user?: UsuarioAutenticado }>();
    const usuario = request.user;

    if (!usuario) {
      throw new ForbiddenException(
        'No cuenta con los permisos necesarios para realizar esta operación.',
      );
    }

    if (requiereTodos) {
      const tieneTodos = permisosRequeridos.every((permiso) =>
        usuario.permisos.includes(permiso),
      );
      if (!tieneTodos) {
        throw new ForbiddenException(
          `Acceso denegado. Permiso requerido: ${permisosRequeridos.join(', ')}.`,
        );
      }
    }

    if (requiereAlguno) {
      const tieneAlguno = algunPermisoRequerido.some((permiso) =>
        usuario.permisos.includes(permiso),
      );
      if (!tieneAlguno) {
        throw new ForbiddenException(
          `Acceso denegado. Se requiere al menos uno de los permisos: ${algunPermisoRequerido.join(', ')}.`,
        );
      }
    }

    return true;
  }
}
