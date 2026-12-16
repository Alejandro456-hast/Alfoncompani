import { ApiProperty } from '@nestjs/swagger';
import { ArrayUnique, IsArray, IsInt, Min } from 'class-validator';

export class ActualizarPermisosRolDto {
  @ApiProperty({
    description: 'Lista completa de IDs de permisos asignados al rol',
    type: [Number],
    example: [1, 2, 3],
  })
  @IsArray({ message: 'permisoIds debe ser un arreglo de enteros.' })
  @ArrayUnique({ message: 'No se permiten IDs de permisos duplicados.' })
  @IsInt({
    each: true,
    message: 'Cada elemento de permisoIds debe ser un número entero.',
  })
  @Min(1, {
    each: true,
    message: 'Cada ID de permiso debe ser mayor a 0.',
  })
  permisoIds: number[];
}
