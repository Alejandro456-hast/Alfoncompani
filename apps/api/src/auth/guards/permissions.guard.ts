import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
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

    if (!permisosRequeridos || permisosRequeridos.length === 0) {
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

    const tieneTodos = permisosRequeridos.every((permiso) =>
      usuario.permisos.includes(permiso),
    );

    if (!tieneTodos) {
      throw new ForbiddenException(
        `Acceso denegado. Permiso requerido: ${permisosRequeridos.join(', ')}.`,
      );
    }

    return true;
  }
}
