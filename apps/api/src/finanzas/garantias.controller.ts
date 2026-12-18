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
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { PermisoCodigo } from '@alfoncompani/shared';
import { AlgunPermiso } from '../auth/decorators/algun-permiso.decorator';
import { Permisos } from '../auth/decorators/permisos.decorator';
import { UsuarioActual } from '../auth/decorators/usuario-actual.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import type { UsuarioAutenticado } from '../auth/interfaces/usuario-autenticado.interface';
import {
  InspeccionarGarantiaDto,
  LiquidarGarantiaDto,
  RegistrarGarantiaDto,
} from './dto/garantias.dto';
import { GarantiasService } from './garantias.service';

function extraerIp(req: Request): string | null {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip ?? req.socket?.remoteAddress ?? null;
}

@ApiTags('Finanzas — Depósitos de Garantía e Inspección')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('garantias')
export class GarantiasController {
  constructor(private readonly garantiasService: GarantiasService) {}

  @Post()
  @Permisos(PermisoCodigo.GESTIONAR_GARANTIAS)
  @ApiOperation({
    summary:
      'Registrar recepción de depósito de garantía (EFECTIVO exige turno de caja ABIERTO — HU-16 / RN-06 / RN-07)',
  })
  @ApiResponse({ status: 201, description: 'Garantía recibida.' })
  registrar(
    @Body() dto: RegistrarGarantiaDto,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    return this.garantiasService.registrarRecepcion(
      dto,
      actor,
      extraerIp(req),
    );
  }

  @Get()
  @AlgunPermiso(
    PermisoCodigo.GESTIONAR_GARANTIAS,
    PermisoCodigo.INSPECCIONAR_GARANTIAS,
  )
  @ApiOperation({
    summary:
      'Listar depósitos de garantía para recepción/liquidación o inspección de mantenimiento',
  })
  @ApiQuery({ name: 'estado', required: false })
  listar(@Query('estado') estado?: string) {
    return this.garantiasService.listarGarantias(estado);
  }

  @Get('reserva/:reservaId')
  @ApiOperation({
    summary: 'Consultar estado del depósito de garantía de una reserva',
  })
  @ApiParam({ name: 'reservaId', example: 1 })
  obtenerPorReserva(
    @Param('reservaId', ParseIntPipe) reservaId: number,
    @UsuarioActual() actor: UsuarioAutenticado,
  ) {
    return this.garantiasService.obtenerPorReserva(reservaId, actor);
  }

  @Patch(':id/inspeccion')
  @Permisos(PermisoCodigo.INSPECCIONAR_GARANTIAS)
  @ApiOperation({
    summary:
      'Registrar Acta de Inspección post-evento constatando conformidad o daños (MANTENIMIENTO / ADMIN)',
  })
  @ApiParam({ name: 'id', example: 1 })
  inspeccionar(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: InspeccionarGarantiaDto,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    return this.garantiasService.registrarActaInspeccion(
      id,
      dto,
      actor,
      extraerIp(req),
    );
  }

  @Patch(':id/liquidar')
  @Permisos(PermisoCodigo.GESTIONAR_GARANTIAS)
  @ApiOperation({
    summary:
      'Ejecutar devolución total, devolución parcial o retención total tras inspección (RECEPCION / ADMIN)',
  })
  @ApiParam({ name: 'id', example: 1 })
  liquidar(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: LiquidarGarantiaDto,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    return this.garantiasService.liquidarGarantia(
      id,
      dto,
      actor,
      extraerIp(req),
    );
  }
}
