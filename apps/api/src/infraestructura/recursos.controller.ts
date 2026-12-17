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
  ActualizarComboDto,
  CrearComboDto,
  FiltrarCombosDto,
} from './dto/combo.dto';
import {
  ActualizarServicioDto,
  ConsultarDisponibilidadServiciosDto,
  CrearServicioDto,
  FiltrarServiciosDto,
} from './dto/servicio.dto';
import { RecursosService } from './recursos.service';

function extraerIp(req: Request): string | null {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip ?? req.socket?.remoteAddress ?? null;
}

@ApiTags('Infraestructura — Servicios y Combos')
@Controller()
export class RecursosController {
  constructor(private readonly recursosService: RecursosService) {}

  @Publico()
  @Get('servicios')
  @ApiOperation({
    summary: 'Listar servicios adicionales del catálogo (por defecto activos)',
  })
  @ApiResponse({ status: 200, description: 'Catálogo de servicios.' })
  listarServicios(@Query() filtros: FiltrarServiciosDto) {
    return this.recursosService.listarServicios(filtros);
  }

  @Publico()
  @Get('servicios/disponibilidad')
  @ApiOperation({
    summary:
      'Consultar stock disponible de servicios adicionales en una franja horaria',
    description:
      'Descuenta del stock_total las unidades comprometidas en reservas HOLD, CONFIRMADA o EN_CURSO que se solapen con [fechaInicio, fechaFin).',
  })
  @ApiResponse({ status: 200, description: 'Disponibilidad por servicio.' })
  consultarDisponibilidad(@Query() dto: ConsultarDisponibilidadServiciosDto) {
    return this.recursosService.consultarDisponibilidadServicios(dto);
  }

  @Post('servicios')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permisos(PermisoCodigo.GESTIONAR_SERVICIOS)
  @ApiOperation({ summary: 'Registrar un nuevo servicio adicional con stock' })
  @ApiResponse({ status: 201, description: 'Servicio creado y auditado.' })
  @ApiResponse({ status: 403, description: 'Sin permiso gestionar_servicios.' })
  crearServicio(
    @Body() dto: CrearServicioDto,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    return this.recursosService.crearServicio(dto, actor.id, extraerIp(req));
  }

  @Patch('servicios/:id')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permisos(PermisoCodigo.GESTIONAR_SERVICIOS)
  @ApiOperation({
    summary: 'Actualizar stock, precio o estado activo de un servicio adicional',
  })
  @ApiParam({ name: 'id', example: 1 })
  @ApiResponse({ status: 200, description: 'Servicio actualizado y auditado.' })
  actualizarServicio(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ActualizarServicioDto,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    return this.recursosService.actualizarServicio(
      id,
      dto,
      actor.id,
      extraerIp(req),
    );
  }

  @Publico()
  @Get('combos')
  @ApiOperation({
    summary:
      'Listar paquetes combo con sus espacios y servicios incluidos (lectura pública)',
  })
  @ApiResponse({ status: 200, description: 'Lista de paquetes combo.' })
  listarCombos(@Query() filtros: FiltrarCombosDto) {
    return this.recursosService.listarCombos(filtros);
  }

  @Publico()
  @Get('combos/:id')
  @ApiOperation({ summary: 'Obtener detalle de un paquete combo por ID' })
  @ApiParam({ name: 'id', example: 1 })
  @ApiResponse({ status: 200, description: 'Detalle del paquete combo.' })
  @ApiResponse({ status: 404, description: 'Paquete combo no encontrado.' })
  obtenerCombo(@Param('id', ParseIntPipe) id: number) {
    return this.recursosService.obtenerComboPorId(id);
  }

  @Post('combos')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permisos(PermisoCodigo.GESTIONAR_COMBOS)
  @ApiOperation({
    summary:
      'Crear un paquete combo transaccionalmente validando exclusión espacio XOR servicio',
  })
  @ApiResponse({ status: 201, description: 'Combo creado y auditado.' })
  @ApiResponse({ status: 400, description: 'Ítems combo_detalle inválidos.' })
  @ApiResponse({ status: 403, description: 'Sin permiso gestionar_combos.' })
  crearCombo(
    @Body() dto: CrearComboDto,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    return this.recursosService.crearCombo(dto, actor.id, extraerIp(req));
  }

  @Patch('combos/:id')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permisos(PermisoCodigo.GESTIONAR_COMBOS)
  @ApiOperation({
    summary: 'Actualizar datos e ítems de un paquete combo transaccionalmente',
  })
  @ApiParam({ name: 'id', example: 1 })
  @ApiResponse({ status: 200, description: 'Combo actualizado y auditado.' })
  actualizarCombo(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ActualizarComboDto,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    return this.recursosService.actualizarCombo(
      id,
      dto,
      actor.id,
      extraerIp(req),
    );
  }
}
