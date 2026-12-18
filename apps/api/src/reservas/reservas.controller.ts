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
import { CrearReservaDto } from './dto/crear-reserva.dto';
import { ConsultarDisponibilidadDto } from './dto/disponibilidad.dto';
import {
  BuscarClientesReservaDto,
  FiltrarReservasDto,
} from './dto/filtrar-reservas.dto';
import {
  AprobarExtensionDto,
  CancelarReservaDto,
  RechazarExtensionDto,
} from './dto/gestion-reserva.dto';
import { ReservasService } from './reservas.service';

function extraerIp(req: Request): string | null {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip ?? req.socket?.remoteAddress ?? null;
}

@ApiTags('Reservas, Extensiones >00:30 y Pase QR')
@Controller('reservas')
export class ReservasController {
  constructor(private readonly reservasService: ReservasService) {}

  // =========================================================================
  // RUTAS ESTÁTICAS / PREFIJOS (DEBEN IR ANTES DE :id)
  // =========================================================================

  @Publico()
  @Get('disponibilidad')
  @ApiOperation({
    summary:
      'Consultar disponibilidad en tiempo real por fecha y espacio en America/La_Paz (HU-09)',
    description:
      'Retorna horario operativo, estado general del espacio, bloques ocupados (diferenciando fechaFin y fechaFinConBuffer) y bloqueos de mantenimiento activos.',
  })
  @ApiResponse({ status: 200, description: 'Disponibilidad por espacio.' })
  consultarDisponibilidad(@Query() dto: ConsultarDisponibilidadDto) {
    return this.reservasService.consultarDisponibilidad(dto);
  }

  @Get('clientes-busqueda')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permisos(PermisoCodigo.VER_TODAS_RESERVAS)
  @ApiOperation({
    summary:
      'Buscar clientes activos por nombre, CI/NIT o correo para reservas presenciales',
  })
  @ApiResponse({
    status: 200,
    description: 'Datos básicos de contacto de clientes coincidentes.',
  })
  buscarClientes(@Query() dto: BuscarClientesReservaDto) {
    return this.reservasService.buscarClientesParaReserva(dto);
  }

  @Get('mias')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permisos(PermisoCodigo.VER_RESERVAS_PROPIAS)
  @ApiOperation({
    summary: 'Listar únicamente las reservas pertenecientes al cliente autenticado',
  })
  @ApiResponse({ status: 200, description: 'Historial de reservas propias.' })
  listarMias(@UsuarioActual() actor: UsuarioAutenticado) {
    return this.reservasService.listarMisReservas(actor.id);
  }

  @Get('extensiones-pendientes')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permisos(PermisoCodigo.APROBAR_EXTENSION_0030)
  @ApiOperation({
    summary:
      'Listar solicitudes de extensión extraordinaria >00:30 pendientes de aprobación (HU-11)',
  })
  @ApiResponse({
    status: 200,
    description: 'Bandeja de reservas en estado PEND_APROB_ADMIN.',
  })
  listarExtensionesPendientes() {
    return this.reservasService.listarExtensionesPendientes();
  }

  @Get('qr/:tokenQr')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permisos(PermisoCodigo.REALIZAR_CHECKIN)
  @ApiOperation({
    summary:
      'Validar token UUID de un Pase Digital QR en recepción y consultar saldo (HU-12)',
  })
  @ApiParam({
    name: 'tokenQr',
    description: 'UUID v4 codificado en el pase QR de la reserva',
  })
  @ApiResponse({ status: 200, description: 'Información completa del pase.' })
  @ApiResponse({ status: 404, description: 'Token QR inexistente.' })
  validarQr(@Param('tokenQr') tokenQr: string) {
    return this.reservasService.validarTokenQrRecepcion(tokenQr);
  }

  @Post('qr/:tokenQr/checkin')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permisos(PermisoCodigo.REALIZAR_CHECKIN)
  @ApiOperation({
    summary: 'Registrar check-in presencial escaneando el Pase QR (pasa a EN_CURSO)',
  })
  @ApiParam({ name: 'tokenQr', description: 'UUID v4 del pase QR' })
  @ApiResponse({ status: 200, description: 'Check-in registrado con éxito.' })
  @ApiResponse({ status: 400, description: 'Reserva no está en estado CONFIRMADA.' })
  @ApiResponse({ status: 409, description: 'Check-in ya registrado anteriormente.' })
  registrarCheckin(
    @Param('tokenQr') tokenQr: string,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    return this.reservasService.registrarCheckinQr(
      tokenQr,
      actor,
      extraerIp(req),
    );
  }

  // =========================================================================
  // COLECCIÓN RAÍZ Y OPERACIONES POR ID
  // =========================================================================

  @Get()
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permisos(PermisoCodigo.VER_TODAS_RESERVAS)
  @ApiOperation({
    summary:
      'Listar agenda general de reservas filtrable por fecha, estado, espacio y código',
  })
  @ApiResponse({ status: 200, description: 'Listado de reservas.' })
  listarTodas(@Query() filtros: FiltrarReservasDto) {
    return this.reservasService.listarTodasReservas(filtros);
  }

  @Post()
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permisos(PermisoCodigo.CREAR_RESERVA)
  @ApiOperation({
    summary:
      'Crear reserva en transacción ACID (simple, múltiple, recurrente o paquete combo — HU-10)',
    description:
      'Horario <=00:30 entra en HOLD por 15 min validando btree_gist (23P01 -> 409). Horario >00:30 entra en PEND_APROB_ADMIN (RN-02).',
  })
  @ApiResponse({ status: 201, description: 'Reserva creada correctamente.' })
  @ApiResponse({
    status: 409,
    description: 'Colisión de horario/buffer (23P01), bloqueo de mantenimiento o stock insuficiente.',
  })
  crear(
    @Body() dto: CrearReservaDto,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    return this.reservasService.crearReserva(dto, actor, extraerIp(req));
  }

  @Get(':id/pase-qr')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({
    summary:
      'Obtener Pase Digital con imagen QR en Base64 (solo reservas CONFIRMADA o EN_CURSO — HU-12)',
  })
  @ApiParam({ name: 'id', example: 1 })
  @ApiResponse({ status: 200, description: 'Pase digital QR generado.' })
  @ApiResponse({ status: 400, description: 'Reserva aún no confirmada.' })
  @ApiResponse({ status: 403, description: 'Sin acceso a reserva ajena.' })
  obtenerPaseQr(
    @Param('id', ParseIntPipe) id: number,
    @UsuarioActual() actor: UsuarioAutenticado,
  ) {
    return this.reservasService.obtenerPaseQr(id, actor);
  }

  @Get(':id')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({
    summary: 'Obtener detalle de una reserva (propietario o personal autorizado)',
  })
  @ApiParam({ name: 'id', example: 1 })
  @ApiResponse({ status: 200, description: 'Detalle de la reserva.' })
  @ApiResponse({ status: 403, description: 'Sin acceso a reserva ajena.' })
  obtenerPorId(
    @Param('id', ParseIntPipe) id: number,
    @UsuarioActual() actor: UsuarioAutenticado,
  ) {
    return this.reservasService.obtenerReservaPorId(id, actor);
  }

  @Patch(':id/cancelar')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({
    summary:
      'Cancelar una reserva liberando sus horarios en detalle_reservas',
  })
  @ApiParam({ name: 'id', example: 1 })
  @ApiResponse({ status: 200, description: 'Reserva cancelada y auditada.' })
  cancelar(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CancelarReservaDto,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    return this.reservasService.cancelarReserva(id, dto, actor, extraerIp(req));
  }

  @Patch(':id/aprobar-extension')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permisos(PermisoCodigo.APROBAR_EXTENSION_0030)
  @ApiOperation({
    summary:
      'Aprobar solicitud de extensión >00:30 transicionando atómicamente a HOLD (15 min)',
  })
  @ApiParam({ name: 'id', example: 1 })
  @ApiResponse({ status: 200, description: 'Extensión aprobada (pasa a HOLD).' })
  @ApiResponse({ status: 409, description: 'El horario fue ocupado antes de aprobar (23P01).' })
  aprobarExtension(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: AprobarExtensionDto,
    @UsuarioActual() admin: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    return this.reservasService.aprobarExtension(
      id,
      dto,
      admin,
      extraerIp(req),
    );
  }

  @Patch(':id/rechazar-extension')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permisos(PermisoCodigo.APROBAR_EXTENSION_0030)
  @ApiOperation({
    summary:
      'Rechazar solicitud de extensión >00:30 con motivo obligatorio (pasa a CANCELADA)',
  })
  @ApiParam({ name: 'id', example: 1 })
  @ApiResponse({ status: 200, description: 'Extensión rechazada y auditada.' })
  rechazarExtension(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: RechazarExtensionDto,
    @UsuarioActual() admin: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    return this.reservasService.rechazarExtension(
      id,
      dto,
      admin,
      extraerIp(req),
    );
  }

  @Patch(':id/confirmar')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permisos(PermisoCodigo.VALIDAR_PAGO_QR)
  @ApiOperation({
    summary:
      'Confirmar reserva en HOLD (puente operativo Sprint 3 hacia validación de pagos del Sprint 4)',
  })
  @ApiParam({ name: 'id', example: 1 })
  @ApiResponse({ status: 200, description: 'Reserva confirmada (habilita Pase QR).' })
  confirmarPuente(
    @Param('id', ParseIntPipe) id: number,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    return this.reservasService.confirmarReservaPuente(
      id,
      actor,
      extraerIp(req),
    );
  }
}
