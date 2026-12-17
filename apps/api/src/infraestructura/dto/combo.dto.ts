import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  Validate,
  ValidateIf,
  ValidateNested,
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';

@ValidatorConstraint({ name: 'ComboItemExcluyente', async: false })
export class ComboItemExcluyenteConstraint
  implements ValidatorConstraintInterface
{
  validate(_value: unknown, args: ValidationArguments): boolean {
    const item = args.object as ComboDetalleItemDto;
    const tieneEspacio =
      item.espacioId !== undefined && item.espacioId !== null;
    const tieneServicio =
      item.servicioId !== undefined && item.servicioId !== null;
    return tieneEspacio !== tieneServicio;
  }

  defaultMessage(): string {
    return 'Cada ítem de combo_detalle debe especificar exactamente espacioId O servicioId (nunca ambos ni ninguno).';
  }
}

export class ComboDetalleItemDto {
  @ApiPropertyOptional({
    description: 'ID del espacio incluido (excluyente con servicioId)',
    example: 1,
    nullable: true,
  })
  @Transform(({ value }: { value: unknown }) =>
    value === null || value === '' || value === undefined
      ? undefined
      : Number(value),
  )
  @ValidateIf(
    (o: ComboDetalleItemDto) =>
      (o.servicioId === undefined || o.servicioId === null) ||
      (o.espacioId !== undefined && o.espacioId !== null),
  )
  @Validate(ComboItemExcluyenteConstraint)
  @IsInt({ message: 'espacioId debe ser un número entero.' })
  @Min(1, { message: 'espacioId debe ser mayor a 0.' })
  espacioId?: number;

  @ApiPropertyOptional({
    description: 'ID del servicio adicional incluido (excluyente con espacioId)',
    example: null,
    nullable: true,
  })
  @Transform(({ value }: { value: unknown }) =>
    value === null || value === '' || value === undefined
      ? undefined
      : Number(value),
  )
  @IsOptional()
  @Validate(ComboItemExcluyenteConstraint)
  @IsInt({ message: 'servicioId debe ser un número entero.' })
  @Min(1, { message: 'servicioId debe ser mayor a 0.' })
  servicioId?: number;

  @ApiPropertyOptional({
    description: 'Cantidad de unidades incluidas',
    default: 1,
    minimum: 1,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'cantidad debe ser un número entero.' })
  @Min(1, { message: 'La cantidad mínima en combo_detalle es 1.' })
  cantidad?: number;

  @ApiPropertyOptional({
    description: 'Horas incluidas cuando el ítem apunta a un espacio',
    example: 6,
    nullable: true,
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => {
    if (value === undefined) return undefined;
    if (value === null || value === '') return null;
    return Number(value);
  })
  @IsInt({ message: 'horasIncluidas debe ser un número entero.' })
  @Min(1, { message: 'horasIncluidas debe ser de al menos 1 hora.' })
  @Max(24, { message: 'horasIncluidas no puede superar 24 horas.' })
  horasIncluidas?: number | null;
}

export class CrearComboDto {
  @ApiProperty({
    description: 'Nombre comercial del paquete combo',
    example: 'Combo Fiesta + Cancha 2h',
    maxLength: 120,
  })
  @IsString({ message: 'El nombre debe ser una cadena de texto.' })
  @IsNotEmpty({ message: 'El nombre del paquete combo es obligatorio.' })
  @MaxLength(120, { message: 'El nombre no puede superar 120 caracteres.' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  nombre: string;

  @ApiPropertyOptional({
    description: 'Descripción detallada del paquete combo',
  })
  @IsOptional()
  @IsString({ message: 'La descripción debe ser una cadena de texto.' })
  descripcion?: string;

  @ApiProperty({
    description: 'Porcentaje de descuento aplicado al paquete (0 a 90)',
    example: 10,
  })
  @Type(() => Number)
  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'descuentoPorcentaje debe tener hasta 2 decimales.' },
  )
  @Min(0, { message: 'descuentoPorcentaje no puede ser negativo.' })
  @Max(90, { message: 'descuentoPorcentaje no puede superar el 90 %.' })
  descuentoPorcentaje: number;

  @ApiProperty({
    description: 'Duración base del paquete combo en horas',
    example: 6,
  })
  @Type(() => Number)
  @IsInt({ message: 'duracionHoras debe ser un número entero.' })
  @Min(1, { message: 'duracionHoras debe ser de al menos 1 hora.' })
  @Max(18, { message: 'duracionHoras no puede superar 18 horas.' })
  duracionHoras: number;

  @ApiPropertyOptional({
    description: 'Monto de depósito de garantía del combo en Bolivianos (Bs)',
    default: 0,
    example: 1000,
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'montoGarantiaBs debe ser numérico con hasta 2 decimales.' },
  )
  @Min(0, { message: 'montoGarantiaBs no puede ser negativo.' })
  montoGarantiaBs?: number;

  @ApiPropertyOptional({
    description: 'Indica si el combo está activo para cotización y reserva',
    default: true,
  })
  @IsOptional()
  @IsBoolean({ message: 'activo debe ser booleano.' })
  activo?: boolean;

  @ApiProperty({
    description: 'Lista de espacios y/o servicios incluidos en el combo',
    type: [ComboDetalleItemDto],
  })
  @IsArray({ message: 'detalles debe ser un arreglo de ítems.' })
  @ArrayMinSize(1, {
    message: 'Un paquete combo debe incluir al menos un ítem en detalles.',
  })
  @ValidateNested({ each: true })
  @Type(() => ComboDetalleItemDto)
  detalles: ComboDetalleItemDto[];
}

export class ActualizarComboDto extends PartialType(CrearComboDto) {}

export class FiltrarCombosDto {
  @ApiPropertyOptional({
    description: 'Incluir paquetes combo inactivos',
    default: false,
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    value === true || value === 'true',
  )
  @IsBoolean({ message: 'incluirInactivos debe ser booleano.' })
  incluirInactivos?: boolean;
}
