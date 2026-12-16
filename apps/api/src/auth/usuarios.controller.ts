import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { PermisoCodigo } from '@alfoncompani/shared';
import { Permisos } from './decorators/permisos.decorator';
import { UsuarioActual } from './decorators/usuario-actual.decorator';
import { ActualizarEstadoUsuarioDto } from './dto/actualizar-estado-usuario.dto';
import { ActualizarRolUsuarioDto } from './dto/actualizar-rol-usuario.dto';
import { CrearUsuarioDto } from './dto/crear-usuario.dto';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { PermissionsGuard } from './guards/permissions.guard';
import type { UsuarioAutenticado } from './interfaces/usuario-autenticado.interface';
import { UsuariosService } from './usuarios.service';

function extraerIp(req: Request): string | null {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip ?? req.socket?.remoteAddress ?? null;
}

@ApiTags('Usuarios y RBAC')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('usuarios')
export class UsuariosController {
  constructor(private readonly usuariosService: UsuariosService) {}

  @Get()
  @Permisos(PermisoCodigo.GESTIONAR_USUARIOS)
  @ApiOperation({ summary: 'Listar todos los usuarios registrados con su rol' })
  @ApiResponse({ status: 200, description: 'Lista de usuarios.' })
  @ApiResponse({ status: 403, description: 'Permiso insuficiente.' })
  listar() {
    return this.usuariosService.listarUsuarios();
  }

  @Post()
  @Permisos(PermisoCodigo.GESTIONAR_USUARIOS)
  @ApiOperation({
    summary: 'Crear una cuenta de usuario interna o de cliente (ADMIN)',
  })
  @ApiResponse({ status: 201, description: 'Usuario creado correctamente.' })
  @ApiResponse({ status: 409, description: 'Correo electrónico duplicado.' })
  crear(
    @Body() dto: CrearUsuarioDto,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    return this.usuariosService.crearUsuario(dto, actor.id, extraerIp(req));
  }

  @Patch(':id/rol')
  @Permisos(PermisoCodigo.GESTIONAR_USUARIOS)
  @ApiOperation({ summary: 'Cambiar el rol asignado a un usuario' })
  @ApiParam({ name: 'id', description: 'ID del usuario', example: 2 })
  @ApiResponse({ status: 200, description: 'Rol actualizado correctamente.' })
  cambiarRol(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ActualizarRolUsuarioDto,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    return this.usuariosService.cambiarRol(id, dto, actor.id, extraerIp(req));
  }

  @Patch(':id/estado')
  @Permisos(PermisoCodigo.GESTIONAR_USUARIOS)
  @ApiOperation({
    summary: 'Cambiar el estado de un usuario (ACTIVO, RESTRINGIDO, INACTIVO)',
  })
  @ApiParam({ name: 'id', description: 'ID del usuario', example: 4 })
  @ApiResponse({
    status: 200,
    description: 'Estado del usuario actualizado correctamente.',
  })
  cambiarEstado(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ActualizarEstadoUsuarioDto,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    return this.usuariosService.cambiarEstado(
      id,
      dto,
      actor.id,
      extraerIp(req),
    );
  }
}
