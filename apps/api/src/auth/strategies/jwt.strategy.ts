import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { EstadoUsuario } from '@alfoncompani/shared';
import { PrismaService } from '../../prisma/prisma.service';
import type {
  JwtPayload,
  UsuarioAutenticado,
} from '../interfaces/usuario-autenticado.interface';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    configService: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey:
        configService.get<string>('JWT_SECRET') ??
        'alfoncompani_jwt_secreto_local_2026_cambiar_en_produccion',
    });
  }

  async validate(payload: JwtPayload): Promise<UsuarioAutenticado> {
    const usuario = await this.prisma.usuario.findUnique({
      where: { id: payload.sub },
      include: {
        rol: {
          include: {
            rolPermisos: {
              include: {
                permiso: true,
              },
            },
          },
        },
      },
    });

    if (!usuario) {
      throw new UnauthorizedException(
        'El usuario asociado al token ya no existe.',
      );
    }

    if (usuario.estado === EstadoUsuario.INACTIVO) {
      throw new ForbiddenException(
        'La cuenta de usuario se encuentra inactiva. Comuníquese con administración.',
      );
    }

    if (!usuario.rol.activo) {
      throw new ForbiddenException(
        'El rol asignado al usuario se encuentra deshabilitado.',
      );
    }

    return {
      id: usuario.id,
      ciNit: usuario.ciNit,
      nombreCompleto: usuario.nombreCompleto,
      correo: usuario.correo,
      telefono: usuario.telefono,
      estado: usuario.estado,
      strikesAcumulados: usuario.strikesAcumulados,
      rol: usuario.rol.nombre,
      permisos: usuario.rol.rolPermisos.map((rp) => rp.permiso.codigo),
      creadoEn: usuario.creadoEn,
    };
  }
}
