import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

export class CrearBloqueoDto {
  @ApiProperty({
    description: 'ID del espacio afectado por mantenimiento',
    example: 5,
  })
  @Type(() => Number)
  @IsInt({ message: 'espacioId debe ser un número entero.' })
  @Min(1, { message: 'espacioId debe ser mayor a 0.' })
  espacioId: number;

  @ApiProperty({
    description: 'Motivo operativo del bloqueo',
    example: 'Mantenimiento preventivo de césped y demarcación',
    maxLength: 200,
  })
  @IsString({ message: 'El motivo debe ser una cadena de texto.' })
  @IsNotEmpty({ message: 'El motivo del bloqueo es obligatorio.' })
  @MaxLength(200, { message: 'El motivo no puede superar 200 caracteres.' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  motivo: string;

  @ApiProperty({
    description: 'Fecha y hora de inicio del bloqueo (ISO-8601)',
    example: '2026-12-22T08:00:00-04:00',
  })
  @IsDateString(
    {},
    { message: 'fechaInicio debe ser una fecha y hora ISO-8601 válida.' },
  )
  fechaInicio: string;

  @ApiProperty({
    description: 'Fecha y hora de fin del bloqueo (ISO-8601)',
    example: '2026-12-22T12:00:00-04:00',
  })
  @IsDateString(
    {},
    { message: 'fechaFin debe ser una fecha y hora ISO-8601 válida.' },
  )
  fechaFin: string;

  @ApiPropertyOptional({
    description: 'Indica si el bloqueo queda activo inmediatamente',
    default: true,
  })
  @IsOptional()
  @IsBoolean({ message: 'activo debe ser booleano.' })
  activo?: boolean;
}

export class ActualizarBloqueoDto extends PartialType(CrearBloqueoDto) {}

export class FiltrarBloqueosDto {
  @ApiPropertyOptional({ description: 'Filtrar por ID de espacio' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'espacioId debe ser un número entero.' })
  @Min(1, { message: 'espacioId debe ser mayor a 0.' })
  espacioId?: number;

  @ApiPropertyOptional({
    description: 'Mostrar únicamente bloqueos activos',
    default: false,
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    value === true || value === 'true',
  )
  @IsBoolean({ message: 'soloActivos debe ser booleano.' })
  soloActivos?: boolean;
}
