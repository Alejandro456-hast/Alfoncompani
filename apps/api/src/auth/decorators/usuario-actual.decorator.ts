import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { UsuarioAutenticado } from '../interfaces/usuario-autenticado.interface';

export const UsuarioActual = createParamDecorator(
  (
    campo: keyof UsuarioAutenticado | undefined,
    ctx: ExecutionContext,
  ): unknown => {
    const request = ctx
      .switchToHttp()
      .getRequest<{ user?: UsuarioAutenticado }>();
    const usuario = request.user;
    if (!usuario) return undefined;
    return campo ? usuario[campo] : usuario;
  },
);
