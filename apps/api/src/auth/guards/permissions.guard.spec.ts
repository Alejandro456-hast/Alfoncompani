import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PermisoCodigo } from '@alfoncompani/shared';
import { ALGUN_PERMISO_KEY } from '../decorators/algun-permiso.decorator';
import { PERMISOS_KEY } from '../decorators/permisos.decorator';
import { PermissionsGuard } from './permissions.guard';

describe('PermissionsGuard (Pruebas Unitarias)', () => {
  let guard: PermissionsGuard;
  let reflector: Reflector;

  const crearContexto = (usuario?: { permisos: string[] }): ExecutionContext =>
    ({
      getHandler: () => () => undefined,
      getClass: () => class {},
      switchToHttp: () => ({
        getRequest: () => ({ user: usuario }),
      }),
    }) as unknown as ExecutionContext;

  beforeEach(() => {
    reflector = new Reflector();
    guard = new PermissionsGuard(reflector);
  });

  it('permite el paso cuando no se requieren permisos explícitos', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(undefined);
    expect(guard.canActivate(crearContexto())).toBe(true);
  });

  it('permite el paso cuando el usuario posee todos los permisos requeridos', () => {
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockImplementation((key: unknown) =>
        key === PERMISOS_KEY ? [PermisoCodigo.VER_AUDITORIA] : undefined,
      );
    const ctx = crearContexto({
      permisos: [PermisoCodigo.VER_AUDITORIA, PermisoCodigo.GESTIONAR_USUARIOS],
    });
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('lanza ForbiddenException (403) cuando falta un permiso requerido', () => {
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockImplementation((key: unknown) =>
        key === PERMISOS_KEY ? [PermisoCodigo.VER_AUDITORIA] : undefined,
      );
    const ctx = crearContexto({
      permisos: [PermisoCodigo.CREAR_RESERVA],
    });
    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });

  it('soporta @AlgunPermiso permitiendo el paso si posee cualquiera de los permisos y rechazando (403) si no tiene ninguno', () => {
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockImplementation((key: unknown) =>
        key === ALGUN_PERMISO_KEY
          ? [
              PermisoCodigo.GESTIONAR_GARANTIAS,
              PermisoCodigo.INSPECCIONAR_GARANTIAS,
            ]
          : undefined,
      );

    expect(
      guard.canActivate(
        crearContexto({ permisos: [PermisoCodigo.INSPECCIONAR_GARANTIAS] }),
      ),
    ).toBe(true);

    expect(() =>
      guard.canActivate(
        crearContexto({ permisos: [PermisoCodigo.CREAR_RESERVA] }),
      ),
    ).toThrow(ForbiddenException);
  });
});
