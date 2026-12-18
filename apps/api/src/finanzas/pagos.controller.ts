import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiParam,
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
import {
  RegistrarPagoPresencialDto,
  SubirComprobanteQrDto,
  ValidarPagoQrDto,
} from './dto/pagos.dto';
import { PagosService } from './pagos.service';

function extraerIp(req: Request): string | null {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip ?? req.socket?.remoteAddress ?? null;
}

@ApiTags('Finanzas — Pagos QR y Cobros Presenciales')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('pagos')
export class PagosController {
  constructor(private readonly pagosService: PagosService) {}

  @Get('qr-instrucciones/:reservaId')
  @ApiOperation({
    summary:
      'Obtener QR institucional simulado e instrucciones de adelanto (50 % normal o 100 % por >= 3 strikes — RN-05 / RN-08)',
  })
  @ApiParam({ name: 'reservaId', example: 1 })
  @ApiResponse({ status: 200, description: 'Instrucciones y QR de pago.' })
  obtenerInstruccionesQr(
    @Param('reservaId', ParseIntPipe) reservaId: number,
    @UsuarioActual() actor: UsuarioAutenticado,
  ) {
    return this.pagosService.obtenerInstruccionesQr(reservaId, actor);
  }

  @Post('qr-comprobante')
  @Permisos(PermisoCodigo.REGISTRAR_PAGO)
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileInterceptor('archivo', {
      limits: { fileSize: 5 * 1024 * 1024 }, // Máximo 5 MB
    }),
  )
  @ApiOperation({
    summary:
      'Subir comprobante de pago por QR (PNG, JPG, WEBP o PDF <= 5 MB) con referencia bancaria (HU-14)',
  })
  @ApiResponse({
    status: 201,
    description: 'Comprobante recibido en estado PENDIENTE de verificación.',
  })
  @ApiResponse({
    status: 400,
    description: 'Archivo inválido (MIME/magic bytes) o monto superior al saldo.',
  })
  subirComprobanteQr(
    @Body() dto: SubirComprobanteQrDto,
    @UploadedFile() archivo: Express.Multer.File | undefined,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    return this.pagosService.subirComprobanteQr(
      dto,
      archivo,
      actor,
      extraerIp(req),
    );
  }

  @Get('pendientes-qr')
  @Permisos(PermisoCodigo.VALIDAR_PAGO_QR)
  @ApiOperation({
    summary: 'Listar bandeja de comprobantes QR pendientes de verificación',
  })
  @ApiResponse({ status: 200, description: 'Comprobantes QR pendientes.' })
  listarPendientesQr() {
    return this.pagosService.listarPendientesQr();
  }

  @Patch(':id/validar')
  @Permisos(PermisoCodigo.VALIDAR_PAGO_QR)
  @ApiOperation({
    summary:
      'Aprobar o rechazar comprobante QR; al alcanzar el 50 % (o 100 % con >=3 strikes) confirma automáticamente la reserva',
  })
  @ApiParam({ name: 'id', example: 1 })
  @ApiResponse({ status: 200, description: 'Pago validado en transacción ACID.' })
  validarQr(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ValidarPagoQrDto,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    return this.pagosService.validarComprobanteQr(
      id,
      dto,
      actor,
      extraerIp(req),
    );
  }

  @Post('presencial')
  @Permisos(PermisoCodigo.VALIDAR_PAGO_QR)
  @ApiOperation({
    summary:
      'Registrar cobro presencial en Recepción (EFECTIVO exige turno de caja ABIERTO — RN-07)',
  })
  @ApiResponse({ status: 201, description: 'Cobro presencial verificado.' })
  @ApiResponse({
    status: 409,
    description: 'Sin turno de caja ABIERTO para cobros en EFECTIVO (RN-07).',
  })
  registrarPresencial(
    @Body() dto: RegistrarPagoPresencialDto,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    return this.pagosService.registrarPagoPresencial(
      dto,
      actor,
      extraerIp(req),
    );
  }

  @Get('reserva/:reservaId')
  @ApiOperation({
    summary: 'Listar pagos asociados a una reserva (propietario o personal)',
  })
  @ApiParam({ name: 'reservaId', example: 1 })
  listarPorReserva(
    @Param('reservaId', ParseIntPipe) reservaId: number,
    @UsuarioActual() actor: UsuarioAutenticado,
  ) {
    return this.pagosService.listarPagosPorReserva(reservaId, actor);
  }

  @Get(':id/comprobante')
  @ApiOperation({
    summary:
      'Descargar archivo de comprobante QR protegido con validación de propiedad/permisos y anti-path-traversal',
  })
  @ApiParam({ name: 'id', example: 1 })
  async descargarComprobante(
    @Param('id', ParseIntPipe) id: number,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Res() res: Response,
  ) {
    const { buffer, nombreArchivo, contentType } =
      await this.pagosService.obtenerArchivoComprobante(id, actor);
    res.set({
      'Content-Type': contentType,
      'Content-Disposition': `inline; filename="${nombreArchivo}"`,
      'Content-Length': String(buffer.length),
    });
    res.send(buffer);
  }
}
