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
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiProduces,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { PermisoCodigo } from '@alfoncompani/shared';
import { Permisos } from '../auth/decorators/permisos.decorator';
import { UsuarioActual } from '../auth/decorators/usuario-actual.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import type { UsuarioAutenticado } from '../auth/interfaces/usuario-autenticado.interface';
import { ContratosService } from './contratos.service';
import {
  FiltrarContratosDto,
  FirmarContratoDto,
  GenerarContratoDto,
} from './dto/contratos.dto';

function extraerIp(req: Request): string | null {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip ?? req.socket?.remoteAddress ?? null;
}

@ApiTags('Contratos Privados PDF')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('contratos')
export class ContratosController {
  constructor(private readonly contratosService: ContratosService) {}

  @Post('generar/:reservaId')
  @ApiOperation({
    summary:
      'Generar o regenerar Contrato Privado de Arrendamiento en PDF con PDFKit (HU-13 — RN-06)',
  })
  @ApiParam({ name: 'reservaId', example: 1 })
  @ApiResponse({ status: 201, description: 'Contrato generado y almacenado.' })
  @ApiResponse({ status: 400, description: 'La reserva no requiere contrato.' })
  @ApiResponse({ status: 403, description: 'Sin permiso sobre reserva ajena.' })
  generar(
    @Param('reservaId', ParseIntPipe) reservaId: number,
    @Body() dto: GenerarContratoDto,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    return this.contratosService.generarContrato(
      reservaId,
      dto,
      actor,
      extraerIp(req),
    );
  }

  @Get()
  @Permisos(PermisoCodigo.GESTIONAR_CONTRATOS)
  @ApiOperation({
    summary: 'Listar todos los contratos emitidos con filtros de estado y búsqueda',
  })
  @ApiResponse({ status: 200, description: 'Listado de contratos.' })
  listar(@Query() filtros: FiltrarContratosDto) {
    return this.contratosService.listarContratos(filtros);
  }

  @Get('reserva/:reservaId')
  @ApiOperation({
    summary: 'Obtener el contrato asociado a una reserva (propietario o personal)',
  })
  @ApiParam({ name: 'reservaId', example: 1 })
  @ApiResponse({ status: 200, description: 'Datos del contrato.' })
  obtenerPorReserva(
    @Param('reservaId', ParseIntPipe) reservaId: number,
    @UsuarioActual() actor: UsuarioAutenticado,
  ) {
    return this.contratosService.obtenerPorReserva(reservaId, actor);
  }

  @Get(':id/pdf')
  @ApiProduces('application/pdf')
  @ApiOperation({
    summary:
      'Descargar el archivo PDF real del Contrato Privado (protegido contra acceso cruzado OWASP A01:2025)',
  })
  @ApiParam({ name: 'id', example: 1 })
  @ApiResponse({ status: 200, description: 'Archivo PDF binario.' })
  @ApiResponse({ status: 403, description: 'Acceso denegado a contrato ajeno.' })
  async descargarPdf(
    @Param('id', ParseIntPipe) id: number,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Res() res: Response,
  ) {
    const { buffer, nombreArchivo } =
      await this.contratosService.obtenerBufferPdf(id, actor);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${nombreArchivo}"`,
      'Content-Length': String(buffer.length),
    });
    res.send(buffer);
  }

  @Patch(':id/firmar')
  @Permisos(PermisoCodigo.GESTIONAR_CONTRATOS)
  @ApiOperation({
    summary:
      'Registrar firma y aceptación formal del Contrato Privado en recepción (pasa a FIRMADO)',
  })
  @ApiParam({ name: 'id', example: 1 })
  @ApiResponse({ status: 200, description: 'Contrato firmado y auditado.' })
  firmar(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: FirmarContratoDto,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    return this.contratosService.firmarContrato(id, dto, actor, extraerIp(req));
  }
}
