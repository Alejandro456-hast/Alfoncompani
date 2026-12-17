import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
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
import { PermisoCodigo, RolNombre } from '@alfoncompani/shared';
import { Permisos } from '../auth/decorators/permisos.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { UsuarioActual } from '../auth/decorators/usuario-actual.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import type { UsuarioAutenticado } from '../auth/interfaces/usuario-autenticado.interface';
import { BloqueosService } from './bloqueos.service';
import {
  ActualizarBloqueoDto,
  CrearBloqueoDto,
  FiltrarBloqueosDto,
} from './dto/bloqueo.dto';

function extraerIp(req: Request): string | null {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip ?? req.socket?.remoteAddress ?? null;
}

@ApiTags('Infraestructura — Bloqueos de Mantenimiento')
@ApiBearerAuth()
@Controller('bloqueos')
export class BloqueosController {
  constructor(private readonly bloqueosService: BloqueosService) {}

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RolNombre.ADMIN, RolNombre.RECEPCION, RolNombre.MANTENIMIENTO)
  @ApiOperation({
    summary:
      'Listar bloqueos operativos de mantenimiento (ADMIN, RECEPCION y MANTENIMIENTO)',
  })
  @ApiResponse({ status: 200, description: 'Lista de bloqueos.' })
  @ApiResponse({ status: 403, description: 'Rol no autorizado.' })
  listar(@Query() filtros: FiltrarBloqueosDto) {
    return this.bloqueosService.listarBloqueos(filtros);
  }

  @Post()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permisos(PermisoCodigo.GESTIONAR_BLOQUEOS)
  @ApiOperation({
    summary:
      'Registrar un bloqueo de mantenimiento y detectar reservas activas solapadas',
  })
  @ApiResponse({
    status: 201,
    description:
      'Bloqueo creado junto con la alerta conflictosReservas si existen solapamientos.',
  })
  @ApiResponse({ status: 403, description: 'Sin permiso gestionar_bloqueos.' })
  crear(
    @Body() dto: CrearBloqueoDto,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    return this.bloqueosService.crearBloqueo(dto, actor.id, extraerIp(req));
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permisos(PermisoCodigo.GESTIONAR_BLOQUEOS)
  @ApiOperation({
    summary:
      'Editar un bloqueo de mantenimiento y reevaluar conflictos con reservas activas',
  })
  @ApiParam({ name: 'id', example: 1 })
  @ApiResponse({ status: 200, description: 'Bloqueo actualizado y auditado.' })
  actualizar(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ActualizarBloqueoDto,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    return this.bloqueosService.actualizarBloqueo(
      id,
      dto,
      actor.id,
      extraerIp(req),
    );
  }

  @Patch(':id/desactivar')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permisos(PermisoCodigo.GESTIONAR_BLOQUEOS)
  @ApiOperation({
    summary: 'Desactivar (levantar) un bloqueo de mantenimiento activo',
  })
  @ApiParam({ name: 'id', example: 1 })
  @ApiResponse({ status: 200, description: 'Bloqueo desactivado y auditado.' })
  desactivar(
    @Param('id', ParseIntPipe) id: number,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    return this.bloqueosService.desactivarBloqueo(
      id,
      actor.id,
      extraerIp(req),
    );
  }
}
