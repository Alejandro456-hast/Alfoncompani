import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, Min } from 'class-validator';
import { RegisterDto } from './register.dto';

export class CrearUsuarioDto extends RegisterDto {
  @ApiProperty({
    description: 'ID del rol a asignar (ADMIN, RECEPCION, MANTENIMIENTO o CLIENTE)',
    example: 2,
  })
  @Type(() => Number)
  @IsInt({ message: 'El rolId debe ser un número entero.' })
  @Min(1, { message: 'El rolId debe ser mayor a 0.' })
  rolId: number;
}
