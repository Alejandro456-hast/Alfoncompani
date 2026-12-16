import { ApiProperty } from '@nestjs/swagger';
import { IsEnum } from 'class-validator';
import { EstadoUsuario } from '@alfoncompani/shared';

export class ActualizarEstadoUsuarioDto {
  @ApiProperty({
    description: 'Nuevo estado del usuario',
    enum: EstadoUsuario,
    example: EstadoUsuario.ACTIVO,
  })
  @IsEnum(EstadoUsuario, {
    message: 'El estado debe ser ACTIVO, RESTRINGIDO o INACTIVO.',
  })
  estado: EstadoUsuario;
}
