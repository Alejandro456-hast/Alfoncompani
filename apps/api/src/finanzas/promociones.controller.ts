import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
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
  ApiQuery,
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
  ActualizarPromocionDto,
  CrearPromocionDto,
  ValidarPromocionDto,
} from './dto/promociones-penalizaciones.dto';
import { PromocionesService } from './promociones.service';

function extraerIp(req: Request): string | null {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip ?? req.socket?.remoteAddress ?? null;
}

@ApiTags('Finanzas — Promociones y Cupones')
@Controller('promociones')
export class PromocionesController {
  constructor(private readonly promocionesService: PromocionesService) {}

  @Publico()
  @Get()
  @ApiOperation({
    summary: 'Listar cupones promocionales activos (o todos con incluirInactivas=true)',
  })
  @ApiQuery({ name: 'incluirInactivas', required: false })
  listar(@Query('incluirInactivas') incluirInactivas?: string) {
    return this.promocionesService.listarPromociones(
      incluirInactivas === 'true',
    );
  }

  @Publico()
  @Post('validar')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Validar vigencia, cupos disponibles y descuento calculado de un código promocional (HU-17)',
  })
  @ApiResponse({ status: 200, description: 'Cupón válido.' })
  validar(@Body() dto: ValidarPromocionDto) {
    return this.promocionesService.validarCupon(dto);
  }

  @Post()
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permisos(PermisoCodigo.GESTIONAR_PROMOCIONES)
  @ApiOperation({
    summary: 'Crear un nuevo cupón promocional (ADMIN)',
  })
  @ApiResponse({ status: 201, description: 'Promoción creada.' })
  crear(
    @Body() dto: CrearPromocionDto,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    return this.promocionesService.crearPromocion(dto, actor, extraerIp(req));
  }

  @Patch(':id')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permisos(PermisoCodigo.GESTIONAR_PROMOCIONES)
  @ApiOperation({
    summary: 'Actualizar parámetros o activar/desactivar una promoción (ADMIN)',
  })
  @ApiParam({ name: 'id', example: 1 })
  actualizar(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ActualizarPromocionDto,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    return this.promocionesService.actualizarPromocion(
      id,
      dto,
      actor,
      extraerIp(req),
    );
  }
}
