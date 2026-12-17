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
import { PermisoCodigo } from '@alfoncompani/shared';
import { Permisos } from '../auth/decorators/permisos.decorator';
import { Publico } from '../auth/decorators/publico.decorator';
import { UsuarioActual } from '../auth/decorators/usuario-actual.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import type { UsuarioAutenticado } from '../auth/interfaces/usuario-autenticado.interface';
import {
  ActualizarEspacioDto,
  CambiarEstadoEspacioDto,
  CrearEspacioDto,
  FiltrarEspaciosDto,
} from './dto/espacio.dto';
import {
  ActualizarTipoEspacioDto,
  CrearTipoEspacioDto,
} from './dto/tipo-espacio.dto';
import { EspaciosService } from './espacios.service';

function extraerIp(req: Request): string | null {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip ?? req.socket?.remoteAddress ?? null;
}

@ApiTags('Infraestructura — Espacios')
@Controller()
export class EspaciosController {
  constructor(private readonly espaciosService: EspaciosService) {}

  @Publico()
  @Get('tipos-espacio')
  @ApiOperation({
    summary: 'Listar todos los tipos de espacio (lectura pública)',
  })
  @ApiResponse({ status: 200, description: 'Catálogo de tipos de espacio.' })
  listarTipos() {
    return this.espaciosService.listarTiposEspacio();
  }

  @Post('tipos-espacio')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permisos(PermisoCodigo.GESTIONAR_ESPACIOS)
  @ApiOperation({ summary: 'Crear un nuevo tipo de espacio' })
  @ApiResponse({ status: 201, description: 'Tipo de espacio creado.' })
  @ApiResponse({ status: 403, description: 'Sin permiso gestionar_espacios.' })
  crearTipo(
    @Body() dto: CrearTipoEspacioDto,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    return this.espaciosService.crearTipoEspacio(dto, actor.id, extraerIp(req));
  }

  @Patch('tipos-espacio/:id')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permisos(PermisoCodigo.GESTIONAR_ESPACIOS)
  @ApiOperation({ summary: 'Actualizar un tipo de espacio existente' })
  @ApiParam({ name: 'id', example: 1 })
  @ApiResponse({ status: 200, description: 'Tipo de espacio actualizado.' })
  actualizarTipo(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ActualizarTipoEspacioDto,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    return this.espaciosService.actualizarTipoEspacio(
      id,
      dto,
      actor.id,
      extraerIp(req),
    );
  }

  @Publico()
  @Get('espacios')
  @ApiOperation({
    summary:
      'Listar espacios del complejo con su tipo y tarifas vigentes (lectura pública)',
  })
  @ApiResponse({ status: 200, description: 'Lista de espacios físicos.' })
  listarEspacios(@Query() filtros: FiltrarEspaciosDto) {
    return this.espaciosService.listarEspacios(filtros);
  }

  @Publico()
  @Get('espacios/:id')
  @ApiOperation({
    summary: 'Obtener detalle de un espacio incluyendo tarifas vigentes y buffer',
  })
  @ApiParam({ name: 'id', example: 1 })
  @ApiResponse({ status: 200, description: 'Detalle del espacio.' })
  @ApiResponse({ status: 404, description: 'Espacio no encontrado.' })
  obtenerEspacio(@Param('id', ParseIntPipe) id: number) {
    return this.espaciosService.obtenerEspacioPorId(id);
  }

  @Post('espacios')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permisos(PermisoCodigo.GESTIONAR_ESPACIOS)
  @ApiOperation({ summary: 'Crear un nuevo espacio físico' })
  @ApiResponse({ status: 201, description: 'Espacio creado y auditado.' })
  @ApiResponse({ status: 403, description: 'Sin permiso gestionar_espacios.' })
  crearEspacio(
    @Body() dto: CrearEspacioDto,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    return this.espaciosService.crearEspacio(dto, actor.id, extraerIp(req));
  }

  @Patch('espacios/:id')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permisos(PermisoCodigo.GESTIONAR_ESPACIOS)
  @ApiOperation({ summary: 'Actualizar datos operativos de un espacio' })
  @ApiParam({ name: 'id', example: 1 })
  @ApiResponse({ status: 200, description: 'Espacio actualizado y auditado.' })
  actualizarEspacio(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ActualizarEspacioDto,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    return this.espaciosService.actualizarEspacio(
      id,
      dto,
      actor.id,
      extraerIp(req),
    );
  }

  @Patch('espacios/:id/estado')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permisos(PermisoCodigo.GESTIONAR_ESPACIOS)
  @ApiOperation({
    summary:
      'Cambiar el estado operativo de un espacio (DISPONIBLE, MANTENIMIENTO, INACTIVO)',
  })
  @ApiParam({ name: 'id', example: 1 })
  @ApiResponse({ status: 200, description: 'Estado del espacio actualizado.' })
  cambiarEstado(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CambiarEstadoEspacioDto,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    return this.espaciosService.cambiarEstadoEspacio(
      id,
      dto,
      actor.id,
      extraerIp(req),
    );
  }
}
