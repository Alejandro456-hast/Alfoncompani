import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import {
  EstadoUsuario,
  PermisoCodigo,
  RolNombre,
  type UsuarioSesionDto,
} from '@alfoncompani/shared';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { PrismaService } from '../prisma/prisma.service';
import type { ActualizarEstadoUsuarioDto } from './dto/actualizar-estado-usuario.dto';
import type { ActualizarPermisosRolDto } from './dto/actualizar-permisos-rol.dto';
import type { ActualizarRolUsuarioDto } from './dto/actualizar-rol-usuario.dto';
import type { CrearUsuarioDto } from './dto/crear-usuario.dto';

const BCRYPT_COST = 10;

@Injectable()
export class UsuariosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoriaService: AuditoriaService,
  ) {}

  async listarUsuarios(): Promise<UsuarioSesionDto[]> {
    const usuarios = await this.prisma.usuario.findMany({
      orderBy: { id: 'asc' },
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

    return usuarios.map((u) => this.mapearUsuario(u));
  }

  async crearUsuario(
    dto: CrearUsuarioDto,
    actorId: number,
    ipOrigen?: string | null,
  ): Promise<UsuarioSesionDto> {
    const correoExistente = await this.prisma.usuario.findUnique({
      where: { correo: dto.correo },
    });
    if (correoExistente) {
      throw new ConflictException(
        'Ya existe un usuario registrado con ese correo electrónico.',
      );
    }

    const rol = await this.prisma.rol.findUnique({
      where: { id: dto.rolId },
    });
    if (!rol || !rol.activo) {
      throw new NotFoundException(
        `No se encontró un rol activo con ID ${dto.rolId}.`,
      );
    }

    const passwordHash = await bcrypt.hash(dto.password, BCRYPT_COST);

    const creado = await this.prisma.usuario.create({
      data: {
        rolId: dto.rolId,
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

    const resultado = this.mapearUsuario(creado);

    await this.auditoriaService.registrar({
      usuarioId: actorId,
      accion: 'CREAR_USUARIO',
      entidad: 'usuarios',
      registroId: creado.id,
      datosNuevos: {
        id: creado.id,
        correo: creado.correo,
        nombreCompleto: creado.nombreCompleto,
        rol: creado.rol.nombre,
        estado: creado.estado,
      },
      ipOrigen: ipOrigen ?? null,
    });

    return resultado;
  }

  async cambiarRol(
    usuarioId: number,
    dto: ActualizarRolUsuarioDto,
    actorId: number,
    ipOrigen?: string | null,
  ): Promise<UsuarioSesionDto> {
    const usuarioActual = await this.prisma.usuario.findUnique({
      where: { id: usuarioId },
      include: { rol: true },
    });
    if (!usuarioActual) {
      throw new NotFoundException(
        `No se encontró el usuario con ID ${usuarioId}.`,
      );
    }

    const nuevoRol = await this.prisma.rol.findUnique({
      where: { id: dto.rolId },
    });
    if (!nuevoRol || !nuevoRol.activo) {
      throw new NotFoundException(
        `No se encontró un rol activo con ID ${dto.rolId}.`,
      );
    }

    if (usuarioId === actorId && nuevoRol.nombre !== RolNombre.ADMIN) {
      throw new BadRequestException(
        'No puede retirar el rol ADMIN de su propia cuenta.',
      );
    }

    const actualizado = await this.prisma.usuario.update({
      where: { id: usuarioId },
      data: { rolId: dto.rolId },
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

    await this.auditoriaService.registrar({
      usuarioId: actorId,
      accion: 'CAMBIAR_ROL',
      entidad: 'usuarios',
      registroId: usuarioId,
      datosAnteriores: {
        rolId: usuarioActual.rolId,
        rol: usuarioActual.rol.nombre,
      },
      datosNuevos: {
        rolId: actualizado.rolId,
        rol: actualizado.rol.nombre,
      },
      ipOrigen: ipOrigen ?? null,
    });

    return this.mapearUsuario(actualizado);
  }

  async cambiarEstado(
    usuarioId: number,
    dto: ActualizarEstadoUsuarioDto,
    actorId: number,
    ipOrigen?: string | null,
  ): Promise<UsuarioSesionDto> {
    const usuarioActual = await this.prisma.usuario.findUnique({
      where: { id: usuarioId },
    });
    if (!usuarioActual) {
      throw new NotFoundException(
        `No se encontró el usuario con ID ${usuarioId}.`,
      );
    }

    if (usuarioId === actorId && dto.estado === EstadoUsuario.INACTIVO) {
      throw new BadRequestException(
        'No puede desactivar su propia cuenta de administrador.',
      );
    }

    const actualizado = await this.prisma.usuario.update({
      where: { id: usuarioId },
      data: { estado: dto.estado },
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

    await this.auditoriaService.registrar({
      usuarioId: actorId,
      accion: 'CAMBIAR_ESTADO',
      entidad: 'usuarios',
      registroId: usuarioId,
      datosAnteriores: { estado: usuarioActual.estado },
      datosNuevos: { estado: actualizado.estado },
      ipOrigen: ipOrigen ?? null,
    });

    return this.mapearUsuario(actualizado);
  }

  async listarRoles() {
    const roles = await this.prisma.rol.findMany({
      orderBy: { id: 'asc' },
      include: {
        rolPermisos: {
          include: { permiso: true },
          orderBy: { permisoId: 'asc' },
        },
      },
    });

    return roles.map((rol) => ({
      id: rol.id,
      nombre: rol.nombre,
      descripcion: rol.descripcion,
      activo: rol.activo,
      permisos: rol.rolPermisos.map((rp) => ({
        id: rp.permiso.id,
        codigo: rp.permiso.codigo,
        modulo: rp.permiso.modulo,
        descripcion: rp.permiso.descripcion,
      })),
    }));
  }

  async listarPermisos() {
    return this.prisma.permiso.findMany({
      orderBy: [{ modulo: 'asc' }, { codigo: 'asc' }],
    });
  }

  async actualizarPermisosRol(
    rolId: number,
    dto: ActualizarPermisosRolDto,
    actorId: number,
    ipOrigen?: string | null,
  ) {
    const rol = await this.prisma.rol.findUnique({
      where: { id: rolId },
      include: {
        rolPermisos: {
          include: { permiso: true },
        },
      },
    });

    if (!rol) {
      throw new NotFoundException(`No se encontró el rol con ID ${rolId}.`);
    }

    const permisosValidos = await this.prisma.permiso.findMany({
      where: { id: { in: dto.permisoIds } },
    });

    if (permisosValidos.length !== dto.permisoIds.length) {
      throw new BadRequestException(
        'Uno o más IDs de permisos proporcionados no existen.',
      );
    }

    // Evitar que ADMIN pierda la capacidad de administrar roles/usuarios
    if (rol.nombre === RolNombre.ADMIN) {
      const codigosNuevos = new Set(permisosValidos.map((p) => p.codigo));
      if (
        !codigosNuevos.has(PermisoCodigo.GESTIONAR_ROLES) ||
        !codigosNuevos.has(PermisoCodigo.GESTIONAR_USUARIOS)
      ) {
        throw new BadRequestException(
          'El rol ADMIN debe conservar los permisos gestionar_roles y gestionar_usuarios.',
        );
      }
    }

    const permisosAnteriores = rol.rolPermisos.map((rp) => rp.permiso.codigo);

    await this.prisma.$transaction(async (tx) => {
      await tx.rolPermiso.deleteMany({ where: { rolId } });
      if (dto.permisoIds.length > 0) {
        await tx.rolPermiso.createMany({
          data: dto.permisoIds.map((permisoId) => ({ rolId, permisoId })),
        });
      }
    });

    const rolActualizado = await this.prisma.rol.findUniqueOrThrow({
      where: { id: rolId },
      include: {
        rolPermisos: {
          include: { permiso: true },
          orderBy: { permisoId: 'asc' },
        },
      },
    });

    const permisosNuevos = rolActualizado.rolPermisos.map(
      (rp) => rp.permiso.codigo,
    );

    await this.auditoriaService.registrar({
      usuarioId: actorId,
      accion: 'ACTUALIZAR_PERMISOS_ROL',
      entidad: 'roles',
      registroId: rolId,
      datosAnteriores: {
        rol: rol.nombre,
        permisos: permisosAnteriores,
      },
      datosNuevos: {
        rol: rolActualizado.nombre,
        permisos: permisosNuevos,
      },
      ipOrigen: ipOrigen ?? null,
    });

    return {
      id: rolActualizado.id,
      nombre: rolActualizado.nombre,
      descripcion: rolActualizado.descripcion,
      activo: rolActualizado.activo,
      permisos: rolActualizado.rolPermisos.map((rp) => ({
        id: rp.permiso.id,
        codigo: rp.permiso.codigo,
        modulo: rp.permiso.modulo,
        descripcion: rp.permiso.descripcion,
      })),
    };
  }

  private mapearUsuario(u: {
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
      id: u.id,
      ciNit: u.ciNit,
      nombreCompleto: u.nombreCompleto,
      correo: u.correo,
      telefono: u.telefono,
      estado: u.estado,
      strikesAcumulados: u.strikesAcumulados,
      rol: u.rol.nombre,
      permisos: u.rol.rolPermisos.map((rp) => rp.permiso.codigo),
      creadoEn: u.creadoEn.toISOString(),
    };
  }
}
