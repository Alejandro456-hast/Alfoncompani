import {
  ConflictException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import {
  EstadoUsuario,
  RolNombre,
  type AuthResponseDto,
  type UsuarioSesionDto,
} from '@alfoncompani/shared';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { PrismaService } from '../prisma/prisma.service';
import type { LoginDto } from './dto/login.dto';
import type { RegisterDto } from './dto/register.dto';
import type {
  JwtPayload,
  UsuarioAutenticado,
} from './interfaces/usuario-autenticado.interface';

const BCRYPT_COST = 10;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly auditoriaService: AuditoriaService,
  ) {}

  async register(
    dto: RegisterDto,
    ipOrigen?: string | null,
  ): Promise<AuthResponseDto> {
    const existente = await this.prisma.usuario.findUnique({
      where: { correo: dto.correo },
    });

    if (existente) {
      throw new ConflictException(
        'Ya existe una cuenta registrada con ese correo electrónico.',
      );
    }

    const rolCliente = await this.prisma.rol.findUnique({
      where: { nombre: RolNombre.CLIENTE },
      include: {
        rolPermisos: {
          include: { permiso: true },
        },
      },
    });

    if (!rolCliente || !rolCliente.activo) {
      throw new InternalServerErrorException(
        'No se encontró el rol CLIENTE activo. Ejecute el seed inicial de la base de datos.',
      );
    }

    const passwordHash = await bcrypt.hash(dto.password, BCRYPT_COST);

    const usuario = await this.prisma.usuario.create({
      data: {
        rolId: rolCliente.id,
        ciNit: dto.ciNit,
        nombreCompleto: dto.nombreCompleto,
        correo: dto.correo,
        telefono: dto.telefono,
        passwordHash,
        estado: EstadoUsuario.ACTIVO,
      },
      include: {
        rol: {
          include: {
            rolPermisos: {
              include: { permiso: true },
            },
          },
        },
      },
    });

    const usuarioDto = this.mapearUsuarioSesion(usuario);

    await this.auditoriaService.registrar({
      usuarioId: usuario.id,
      accion: 'REGISTRO',
      entidad: 'usuarios',
      registroId: usuario.id,
      datosNuevos: {
        correo: usuario.correo,
        nombreCompleto: usuario.nombreCompleto,
        ciNit: usuario.ciNit,
        rol: usuarioDto.rol,
      },
      ipOrigen: ipOrigen ?? null,
    });

    const accessToken = await this.firmarToken(
      usuario.id,
      usuario.correo,
      usuarioDto.rol,
    );

    return {
      mensaje: 'Cuenta de cliente registrada correctamente.',
      accessToken,
      usuario: usuarioDto,
    };
  }

  async login(
    dto: LoginDto,
    ipOrigen?: string | null,
  ): Promise<AuthResponseDto> {
    const usuario = await this.prisma.usuario.findUnique({
      where: { correo: dto.correo },
      include: {
        rol: {
          include: {
            rolPermisos: {
              include: { permiso: true },
            },
          },
        },
      },
    });

    if (!usuario) {
      throw new UnauthorizedException(
        'Credenciales inválidas. Verifique su correo y contraseña.',
      );
    }

    const passwordValido = await bcrypt.compare(
      dto.password,
      usuario.passwordHash,
    );

    if (!passwordValido) {
      throw new UnauthorizedException(
        'Credenciales inválidas. Verifique su correo y contraseña.',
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

    const usuarioDto = this.mapearUsuarioSesion(usuario);

    await this.auditoriaService.registrar({
      usuarioId: usuario.id,
      accion: 'LOGIN',
      entidad: 'auth',
      registroId: usuario.id,
      datosNuevos: {
        correo: usuario.correo,
        rol: usuarioDto.rol,
        estado: usuario.estado,
      },
      ipOrigen: ipOrigen ?? null,
    });

    const accessToken = await this.firmarToken(
      usuario.id,
      usuario.correo,
      usuarioDto.rol,
    );

    return {
      mensaje: 'Inicio de sesión exitoso.',
      accessToken,
      usuario: usuarioDto,
    };
  }

  perfil(usuario: UsuarioAutenticado): UsuarioSesionDto {
    return {
      id: usuario.id,
      ciNit: usuario.ciNit,
      nombreCompleto: usuario.nombreCompleto,
      correo: usuario.correo,
      telefono: usuario.telefono,
      estado: usuario.estado,
      strikesAcumulados: usuario.strikesAcumulados,
      rol: usuario.rol,
      permisos: usuario.permisos,
      creadoEn: usuario.creadoEn.toISOString(),
    };
  }

  async logout(
    usuario: UsuarioAutenticado,
    ipOrigen?: string | null,
  ): Promise<{ mensaje: string }> {
    await this.auditoriaService.registrar({
      usuarioId: usuario.id,
      accion: 'LOGOUT',
      entidad: 'auth',
      registroId: usuario.id,
      datosNuevos: {
        correo: usuario.correo,
        rol: usuario.rol,
      },
      ipOrigen: ipOrigen ?? null,
    });

    return { mensaje: 'Sesión cerrada correctamente.' };
  }

  private async firmarToken(
    sub: number,
    correo: string,
    rol: string,
  ): Promise<string> {
    const payload: JwtPayload = { sub, correo, rol };
    return this.jwtService.signAsync(payload);
  }

  private mapearUsuarioSesion(usuario: {
    id: number;
    ciNit: string;
    nombreCompleto: string;
    correo: string;
    telefono: string;
    estado: string;
    strikesAcumulados: number;
    creadoEn: Date;
    rol: {
      nombre: string;
      rolPermisos: Array<{ permiso: { codigo: string } }>;
    };
  }): UsuarioSesionDto {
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
      creadoEn: usuario.creadoEn.toISOString(),
    };
  }
}
