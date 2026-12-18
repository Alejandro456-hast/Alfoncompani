import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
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
import { CajaService } from './caja.service';
import { AbrirTurnoCajaDto, CerrarTurnoCajaDto } from './dto/caja.dto';

function extraerIp(req: Request): string | null {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip ?? req.socket?.remoteAddress ?? null;
}

@ApiTags('Finanzas — Turnos de Caja y Arqueo')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('caja')
export class CajaController {
  constructor(private readonly cajaService: CajaService) {}

  @Post('abrir')
  @Permisos(PermisoCodigo.ABRIR_CAJA)
  @ApiOperation({
    summary:
      'Abrir turno de caja con fondo inicial en efectivo (HU-15 — RN-07: máximo 1 turno ABIERTO por operador)',
  })
  @ApiResponse({ status: 201, description: 'Turno de caja abierto.' })
  @ApiResponse({
    status: 409,
    description: 'El operador ya posee un turno ABIERTO (uq_turno_abierto_por_operador — 23505).',
  })
  abrir(
    @Body() dto: AbrirTurnoCajaDto,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    return this.cajaService.abrirTurno(dto, actor, extraerIp(req));
  }

  @Get('turno-actual')
  @AlgunPermiso(PermisoCodigo.ABRIR_CAJA, PermisoCodigo.CERRAR_CAJA)
  @ApiOperation({
    summary:
      'Consultar el turno ABIERTO del operador autenticado con desglose de efectivo, QR y garantías en vivo',
  })
  @ApiResponse({ status: 200, description: 'Estado del turno actual.' })
  turnoActual(@UsuarioActual() actor: UsuarioAutenticado) {
    return this.cajaService.consultarTurnoActual(actor);
  }

  @Post('cerrar')
  @HttpCode(HttpStatus.OK)
  @Permisos(PermisoCodigo.CERRAR_CAJA)
  @ApiOperation({
    summary:
      'Cerrar el turno ABIERTO del operador calculando efectivo esperado y diferencia de arqueo',
  })
  @ApiResponse({ status: 200, description: 'Turno cerrado y auditado.' })
  cerrar(
    @Body() dto: CerrarTurnoCajaDto,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    return this.cajaService.cerrarTurno(dto, actor, extraerIp(req));
  }

  @Get('turnos')
  @AlgunPermiso(
    PermisoCodigo.ABRIR_CAJA,
    PermisoCodigo.CERRAR_CAJA,
    PermisoCodigo.VER_REPORTES,
  )
  @ApiOperation({
    summary:
      'Listar historial de turnos de caja (el operador ve los suyos; ADMIN consulta todos)',
  })
  @ApiResponse({ status: 200, description: 'Historial de turnos de caja.' })
  listar(@UsuarioActual() actor: UsuarioAutenticado) {
    return this.cajaService.listarTurnos(actor);
  }
}
