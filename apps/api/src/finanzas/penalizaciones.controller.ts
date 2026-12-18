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
import { Permisos } from '../auth/decorators/permisos.decorator';
import { UsuarioActual } from '../auth/decorators/usuario-actual.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import type { UsuarioAutenticado } from '../auth/interfaces/usuario-autenticado.interface';
import {
  CrearPenalizacionDto,
  ResolverPenalizacionDto,
} from './dto/promociones-penalizaciones.dto';
import { PenalizacionesService } from './penalizaciones.service';

function extraerIp(req: Request): string | null {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip ?? req.socket?.remoteAddress ?? null;
}

@ApiTags('Control — Penalizaciones y Strikes (RN-08)')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('penalizaciones')
export class PenalizacionesController {
  constructor(private readonly penalizacionesService: PenalizacionesService) {}

  @Get('mias')
  @Permisos(PermisoCodigo.VER_RESERVAS_PROPIAS)
  @ApiOperation({
    summary: 'Listar penalizaciones y strikes propios del cliente autenticado',
  })
  listarMias(@UsuarioActual() actor: UsuarioAutenticado) {
    return this.penalizacionesService.listarMias(actor.id);
  }

  @Get()
  @Permisos(PermisoCodigo.REGISTRAR_PENALIZACIONES)
  @ApiOperation({
    summary: 'Listar registro general de penalizaciones y strikes (RECEPCION / ADMIN)',
  })
  @ApiQuery({ name: 'soloPendientes', required: false })
  listar(@Query('soloPendientes') soloPendientes?: string) {
    return this.penalizacionesService.listarTodas(soloPendientes === 'true');
  }

  @Post()
  @Permisos(PermisoCodigo.REGISTRAR_PENALIZACIONES)
  @ApiOperation({
    summary:
      'Registrar penalización por NO_SHOW o cancelación tardía, incrementando strikesAcumulados (HU-17 — RN-08)',
  })
  @ApiResponse({
    status: 201,
    description: 'Penalización registrada (al llegar a 3 strikes el usuario pasa a RESTRINGIDO 100 % adelanto).',
  })
  registrar(
    @Body() dto: CrearPenalizacionDto,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    return this.penalizacionesService.registrarPenalizacion(
      dto,
      actor,
      extraerIp(req),
    );
  }

  @Patch(':id/resolver')
  @Permisos(PermisoCodigo.REGISTRAR_PENALIZACIONES)
  @ApiOperation({
    summary:
      'Marcar penalización como pagada o condonada, recalculando strikes activos del cliente',
  })
  @ApiParam({ name: 'id', example: 1 })
  resolver(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ResolverPenalizacionDto,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    return this.penalizacionesService.resolverPenalizacion(
      id,
      dto,
      actor,
      extraerIp(req),
    );
  }
}
