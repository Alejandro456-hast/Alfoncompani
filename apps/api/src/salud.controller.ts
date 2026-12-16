import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { ZONA_HORARIA } from '@alfoncompani/shared';
import { Publico } from './auth/decorators/publico.decorator';

@ApiTags('Sistema')
@Controller('salud')
export class SaludController {
  @Publico()
  @SkipThrottle()
  @Get()
  @ApiOperation({ summary: 'Verificar estado operativo de la API' })
  @ApiResponse({ status: 200, description: 'API operativa.' })
  verificar() {
    return {
      estado: 'ok',
      servicio: 'AlfonCompani API',
      zonaHoraria: ZONA_HORARIA,
      timestamp: new Date().toISOString(),
    };
  }
}
