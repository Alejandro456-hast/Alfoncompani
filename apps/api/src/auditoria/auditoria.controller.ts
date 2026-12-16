import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { PermisoCodigo } from '@alfoncompani/shared';
import { Permisos } from '../auth/decorators/permisos.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { AuditoriaService } from './auditoria.service';
import { ConsultarAuditoriaDto } from './dto/consultar-auditoria.dto';

@ApiTags('Auditoría')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('auditoria')
export class AuditoriaController {
  constructor(private readonly auditoriaService: AuditoriaService) {}

  @Get()
  @Permisos(PermisoCodigo.VER_AUDITORIA)
  @ApiOperation({
    summary: 'Listar registros de la bitácora de auditoría (solo lectura)',
    description:
      'Retorna los eventos inmutables registrados en bitacora_auditoria con paginación y filtros. Los identificadores BigInt se serializan como string.',
  })
  @ApiResponse({
    status: 200,
    description: 'Listado paginado de registros de auditoría.',
  })
  @ApiResponse({
    status: 403,
    description: 'Sin permiso ver_auditoria.',
  })
  listar(@Query() filtros: ConsultarAuditoriaDto) {
    return this.auditoriaService.listar(filtros);
  }

  @Get(':id')
  @Permisos(PermisoCodigo.VER_AUDITORIA)
  @ApiOperation({
    summary: 'Obtener detalle de un registro de auditoría por ID',
  })
  @ApiParam({
    name: 'id',
    description: 'ID numérico (BigInt serializado como texto) del registro',
    example: '1',
  })
  @ApiResponse({ status: 200, description: 'Registro encontrado.' })
  @ApiResponse({ status: 404, description: 'Registro no encontrado.' })
  obtenerPorId(@Param('id') id: string) {
    return this.auditoriaService.obtenerPorId(id);
  }
}
