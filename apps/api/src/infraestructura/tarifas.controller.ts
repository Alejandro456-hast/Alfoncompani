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
import { CotizadorService } from './cotizador.service';
import { CotizarReservaDto } from './dto/cotizar.dto';
import {
  ActualizarTarifaDto,
  CrearTarifaDto,
  FiltrarTarifasDto,
} from './dto/tarifa.dto';
import { TarifasService } from './tarifas.service';

function extraerIp(req: Request): string | null {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip ?? req.socket?.remoteAddress ?? null;
}

@ApiTags('Infraestructura — Tarifas y Cotizador')
@Controller('tarifas')
export class TarifasController {
  constructor(
    private readonly tarifasService: TarifasService,
    private readonly cotizadorService: CotizadorService,
  ) {}

  @Publico()
  @Get()
  @ApiOperation({
    summary: 'Listar tarifas dinámicas (por defecto solo vigentes)',
  })
  @ApiResponse({ status: 200, description: 'Lista de tarifas en Bs.' })
  listar(@Query() filtros: FiltrarTarifasDto) {
    return this.tarifasService.listarTarifas(filtros);
  }

  @Publico()
  @Post('cotizar')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Cotizar en tiempo real un espacio o paquete combo en zona America/La_Paz',
    description:
      'Valida horarios operativos RN-01/RN-02 (>00:30 requiere aprobación admin), duración mínima, margen de limpieza (RN-03), servicios adicionales, descuento de combo, contrato y garantía (RN-06).',
  })
  @ApiResponse({
    status: 200,
    description: 'Desglose completo de cotización en Bolivianos (Bs).',
  })
  @ApiResponse({
    status: 400,
    description: 'Incumplimiento de horario operativo, duración mínima o DTO.',
  })
  cotizar(@Body() dto: CotizarReservaDto) {
    return this.cotizadorService.cotizar(dto);
  }

  @Post()
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permisos(PermisoCodigo.GESTIONAR_TARIFAS)
  @ApiOperation({ summary: 'Crear una nueva tarifa dinámica' })
  @ApiResponse({ status: 201, description: 'Tarifa creada y auditada.' })
  @ApiResponse({ status: 403, description: 'Sin permiso gestionar_tarifas.' })
  crear(
    @Body() dto: CrearTarifaDto,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    return this.tarifasService.crearTarifa(dto, actor.id, extraerIp(req));
  }

  @Patch(':id')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permisos(PermisoCodigo.GESTIONAR_TARIFAS)
  @ApiOperation({
    summary: 'Actualizar precio, horario, condiciones o vigencia de una tarifa',
  })
  @ApiParam({ name: 'id', example: 1 })
  @ApiResponse({ status: 200, description: 'Tarifa actualizada y auditada.' })
  actualizar(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ActualizarTarifaDto,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    return this.tarifasService.actualizarTarifa(
      id,
      dto,
      actor.id,
      extraerIp(req),
    );
  }
}
