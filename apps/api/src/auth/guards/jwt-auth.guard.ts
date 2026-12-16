import {
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { ES_PUBLICO_KEY } from '../decorators/publico.decorator';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private readonly reflector: Reflector) {
    super();
  }

  canActivate(context: ExecutionContext) {
    const esPublico = this.reflector.getAllAndOverride<boolean>(
      ES_PUBLICO_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (esPublico) {
      return true;
    }

    return super.canActivate(context);
  }

  handleRequest<TUser = unknown>(
    err: unknown,
    user: TUser,
    info?: unknown,
  ): TUser {
    if (err instanceof ForbiddenException) {
      throw err;
    }
    if (err || !user) {
      const mensajeInfo =
        info && typeof info === 'object' && 'name' in info
          ? (info as { name?: string }).name === 'TokenExpiredError'
            ? 'El token de sesión ha expirado. Inicie sesión nuevamente.'
            : 'Token de autenticación ausente o inválido.'
          : 'Token de autenticación ausente o inválido.';
      throw new UnauthorizedException(mensajeInfo);
    }
    return user;
  }
}
