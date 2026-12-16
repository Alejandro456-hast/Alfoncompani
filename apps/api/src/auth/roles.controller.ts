import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Put,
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
import { ActualizarPermisosRolDto } from './dto/actualizar-permisos-rol.dto';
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
@Controller()
export class RolesController {
  constructor(private readonly usuariosService: UsuariosService) {}

  @Get('roles')
  @Permisos(PermisoCodigo.GESTIONAR_ROLES)
  @ApiOperation({ summary: 'Listar roles del sistema con sus permisos' })
  @ApiResponse({ status: 200, description: 'Lista de roles y permisos.' })
  @ApiResponse({ status: 403, description: 'Permiso insuficiente.' })
  listarRoles() {
    return this.usuariosService.listarRoles();
  }

  @Get('permisos')
  @Permisos(PermisoCodigo.GESTIONAR_ROLES)
  @ApiOperation({ summary: 'Listar el catálogo completo de permisos RBAC' })
  @ApiResponse({ status: 200, description: 'Catálogo de permisos.' })
  listarPermisos() {
    return this.usuariosService.listarPermisos();
  }

  @Put('roles/:id/permisos')
  @Permisos(PermisoCodigo.GESTIONAR_ROLES)
  @ApiOperation({
    summary: 'Reemplazar los permisos granulares asignados a un rol',
  })
  @ApiParam({ name: 'id', description: 'ID del rol', example: 2 })
  @ApiResponse({
    status: 200,
    description: 'Permisos del rol actualizados y auditados.',
  })
  actualizarPermisosRol(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ActualizarPermisosRolDto,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    return this.usuariosService.actualizarPermisosRol(
      id,
      dto,
      actor.id,
      extraerIp(req),
    );
  }
}
