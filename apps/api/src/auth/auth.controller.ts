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
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { AuthService } from './auth.service';
import { Publico } from './decorators/publico.decorator';
import { UsuarioActual } from './decorators/usuario-actual.decorator';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import type { UsuarioAutenticado } from './interfaces/usuario-autenticado.interface';

function extraerIp(req: Request): string | null {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip ?? req.socket?.remoteAddress ?? null;
}

@ApiTags('Autenticación')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Publico()
  @Post('register')
  @Throttle({ default: { ttl: 60000, limit: 10 } })
  @ApiOperation({
    summary: 'Registrar una nueva cuenta de cliente',
    description:
      'Crea un usuario con rol CLIENTE, cifra la contraseña con bcrypt (cost >= 10), registra el evento en auditoría y devuelve un token JWT.',
  })
  @ApiResponse({
    status: 201,
    description: 'Cliente registrado y autenticado correctamente.',
  })
  @ApiResponse({
    status: 400,
    description: 'Datos de entrada inválidos.',
  })
  @ApiResponse({
    status: 409,
    description: 'El correo electrónico ya se encuentra registrado.',
  })
  @ApiResponse({
    status: 429,
    description: 'Demasiados intentos. Intente nuevamente más tarde.',
  })
  register(@Body() dto: RegisterDto, @Req() req: Request) {
    return this.authService.register(dto, extraerIp(req));
  }

  @Publico()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { ttl: 60000, limit: 10 } })
  @ApiOperation({
    summary: 'Iniciar sesión con correo y contraseña',
    description:
      'Valida las credenciales contra PostgreSQL, verifica que el usuario no esté INACTIVO, registra el evento en bitacora_auditoria y emite un JWT.',
  })
  @ApiResponse({
    status: 200,
    description: 'Inicio de sesión exitoso.',
  })
  @ApiResponse({
    status: 401,
    description: 'Credenciales inválidas.',
  })
  @ApiResponse({
    status: 403,
    description: 'Cuenta inactiva o rol deshabilitado.',
  })
  @ApiResponse({
    status: 429,
    description: 'Demasiados intentos de inicio de sesión.',
  })
  login(@Body() dto: LoginDto, @Req() req: Request) {
    return this.authService.login(dto, extraerIp(req));
  }

  @Get('perfil')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({
    summary: 'Obtener el perfil, rol y permisos del usuario autenticado',
  })
  @ApiResponse({ status: 200, description: 'Perfil actual de la sesión.' })
  @ApiResponse({ status: 401, description: 'Token ausente o inválido.' })
  perfil(@UsuarioActual() usuario: UsuarioAutenticado) {
    return this.authService.perfil(usuario);
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({
    summary: 'Cerrar sesión y registrar evento en auditoría',
  })
  @ApiResponse({ status: 200, description: 'Sesión cerrada correctamente.' })
  logout(@UsuarioActual() usuario: UsuarioAutenticado, @Req() req: Request) {
    return this.authService.logout(usuario, extraerIp(req));
  }
}
