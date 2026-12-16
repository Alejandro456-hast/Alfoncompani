import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, Min } from 'class-validator';

export class ActualizarRolUsuarioDto {
  @ApiProperty({
    description: 'Nuevo ID de rol para el usuario',
    example: 2,
  })
  @Type(() => Number)
  @IsInt({ message: 'El rolId debe ser un número entero.' })
  @Min(1, { message: 'El rolId debe ser mayor a 0.' })
  rolId: number;
}
