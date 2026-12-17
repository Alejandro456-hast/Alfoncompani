import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

export class CrearServicioDto {
  @ApiProperty({
    description: 'Nombre del servicio o equipamiento adicional',
    example: 'Proyector Multimedia HD',
    maxLength: 100,
  })
  @IsString({ message: 'El nombre debe ser una cadena de texto.' })
  @IsNotEmpty({ message: 'El nombre del servicio es obligatorio.' })
  @MaxLength(100, { message: 'El nombre no puede superar 100 caracteres.' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  nombre: string;

  @ApiProperty({
    description: 'Stock físico total disponible en el complejo',
    example: 5,
  })
  @Type(() => Number)
  @IsInt({ message: 'stockTotal debe ser un número entero.' })
  @Min(0, { message: 'stockTotal no puede ser negativo.' })
  stockTotal: number;

  @ApiProperty({
    description: 'Precio unitario en Bolivianos (Bs)',
    example: 120,
  })
  @Type(() => Number)
  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'precioUnitarioBs debe ser numérico con hasta 2 decimales.' },
  )
  @Min(0, { message: 'precioUnitarioBs no puede ser negativo.' })
  precioUnitarioBs: number;

  @ApiPropertyOptional({
    description: 'Indica si exige depósito de garantía adicional',
    default: false,
  })
  @IsOptional()
  @IsBoolean({ message: 'requiereGarantiaExtra debe ser booleano.' })
  requiereGarantiaExtra?: boolean;

  @ApiPropertyOptional({
    description: 'Estado activo del servicio en catálogo',
    default: true,
  })
  @IsOptional()
  @IsBoolean({ message: 'activo debe ser booleano.' })
  activo?: boolean;
}

export class ActualizarServicioDto extends PartialType(CrearServicioDto) {}

export class FiltrarServiciosDto {
  @ApiPropertyOptional({
    description: 'Incluir servicios desactivados',
    default: false,
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    value === true || value === 'true',
  )
  @IsBoolean({ message: 'incluirInactivos debe ser booleano.' })
  incluirInactivos?: boolean;
}

export class ConsultarDisponibilidadServiciosDto {
  @ApiProperty({
    description: 'Inicio de la franja a consultar en formato ISO-8601',
    example: '2026-12-21T10:00:00-04:00',
  })
  @IsDateString(
    {},
    { message: 'fechaInicio debe ser una fecha ISO-8601 válida.' },
  )
  fechaInicio: string;

  @ApiProperty({
    description: 'Fin de la franja a consultar en formato ISO-8601',
    example: '2026-12-21T16:00:00-04:00',
  })
  @IsDateString(
    {},
    { message: 'fechaFin debe ser una fecha ISO-8601 válida.' },
  )
  fechaFin: string;
}
