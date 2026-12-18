import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsInt,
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

@ValidatorConstraint({ name: 'ModoCrearReservaValido', async: false })
export class ModoCrearReservaValidoConstraint
  implements ValidatorConstraintInterface
{
  validate(_value: unknown, args: ValidationArguments): boolean {
    const dto = args.object as CrearReservaDto;
    const tieneEspacio = dto.espacioId !== undefined && dto.espacioId !== null;
    const tieneCombo = dto.comboId !== undefined && dto.comboId !== null;
    const tieneBloques = Array.isArray(dto.bloques) && dto.bloques.length > 0;

    // Exactamente uno de los tres selectores principales
    const modosActivos =
      Number(tieneEspacio) + Number(tieneCombo) + Number(tieneBloques);
    if (modosActivos !== 1) {
      return false;
    }

    // Si es espacio individual o combo, requiere fechaInicio y fechaFin en la raíz
    if (tieneEspacio || tieneCombo) {
      if (!dto.fechaInicio || !dto.fechaFin) {
        return false;
      }
    }

    // Repetición semanal (`semanas`) solo aplica a espacio individual
    if (
      dto.semanas !== undefined &&
      dto.semanas !== null &&
      dto.semanas > 1 &&
      !tieneEspacio
    ) {
      return false;
    }

    return true;
  }

  defaultMessage(): string {
    return 'Modalidad de reserva inválida: indique exactamente (1) espacioId + fechaInicio + fechaFin [+ semanas], (2) comboId + fechaInicio + fechaFin, o (3) bloques[] para reserva múltiple.';
  }
}

export class BloqueReservaItemDto {
  @ApiProperty({ description: 'ID del espacio del bloque', example: 5 })
  @Type(() => Number)
  @IsInt({ message: 'espacioId en bloques debe ser un número entero.' })
  @Min(1, { message: 'espacioId en bloques debe ser mayor a 0.' })
  espacioId: number;

  @ApiProperty({
    description: 'Inicio del bloque en formato ISO-8601',
    example: '2026-12-21T10:00:00-04:00',
  })
  @IsDateString(
    {},
    { message: 'fechaInicio en bloques debe ser una fecha ISO-8601 válida.' },
  )
  fechaInicio: string;

  @ApiProperty({
    description: 'Fin del bloque en formato ISO-8601',
    example: '2026-12-21T12:00:00-04:00',
  })
  @IsDateString(
    {},
    { message: 'fechaFin en bloques debe ser una fecha ISO-8601 válida.' },
  )
  fechaFin: string;
}

export class ServicioReservaItemDto {
  @ApiProperty({ description: 'ID del servicio adicional', example: 1 })
  @Type(() => Number)
  @IsInt({ message: 'servicioId debe ser un número entero.' })
  @Min(1, { message: 'servicioId debe ser mayor a 0.' })
  servicioId: number;

  @ApiProperty({ description: 'Cantidad solicitada', example: 2 })
  @Type(() => Number)
  @IsInt({ message: 'cantidad debe ser un número entero.' })
  @Min(1, { message: 'La cantidad mínima de un servicio es 1.' })
  cantidad: number;
}

export class CrearReservaDto {
  @ApiPropertyOptional({
    description:
      'ID del espacio para reserva simple o recurrente (excluyente con comboId y bloques)',
    example: 5,
  })
  @ValidateIf(
    (o: CrearReservaDto) =>
      (o.espacioId !== undefined && o.espacioId !== null) ||
      ((o.comboId === undefined || o.comboId === null) &&
        (!Array.isArray(o.bloques) || o.bloques.length === 0)),
  )
  @Validate(ModoCrearReservaValidoConstraint)
  @Type(() => Number)
  @IsInt({ message: 'espacioId debe ser un número entero.' })
  @Min(1, { message: 'espacioId debe ser mayor a 0.' })
  espacioId?: number;

  @ApiPropertyOptional({
    description:
      'ID del paquete combo a reservar (excluyente con espacioId y bloques)',
    example: 1,
  })
  @IsOptional()
  @Validate(ModoCrearReservaValidoConstraint)
  @Type(() => Number)
  @IsInt({ message: 'comboId debe ser un número entero.' })
  @Min(1, { message: 'comboId debe ser mayor a 0.' })
  comboId?: number;

  @ApiPropertyOptional({
    description: 'Fecha/hora de inicio ISO-8601 (requerida con espacioId o comboId)',
    example: '2026-12-21T10:00:00-04:00',
  })
  @ValidateIf(
    (o: CrearReservaDto) =>
      o.fechaInicio !== undefined ||
      o.espacioId !== undefined ||
      o.comboId !== undefined,
  )
  @IsDateString(
    {},
    { message: 'fechaInicio debe ser una fecha y hora ISO-8601 válida.' },
  )
  fechaInicio?: string;

  @ApiPropertyOptional({
    description: 'Fecha/hora de fin ISO-8601 (requerida con espacioId o comboId)',
    example: '2026-12-21T12:00:00-04:00',
  })
  @ValidateIf(
    (o: CrearReservaDto) =>
      o.fechaFin !== undefined ||
      o.espacioId !== undefined ||
      o.comboId !== undefined,
  )
  @IsDateString(
    {},
    { message: 'fechaFin debe ser una fecha y hora ISO-8601 válida.' },
  )
  fechaFin?: string;

  @ApiPropertyOptional({
    description:
      'Cantidad de ocurrencias semanales consecutivas para reserva recurrente (1 a 8)',
    example: 4,
    minimum: 1,
    maximum: 8,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'semanas debe ser un número entero.' })
  @Min(1, { message: 'semanas debe ser al menos 1.' })
  @Max(8, { message: 'El máximo de ocurrencias semanales por operación es 8.' })
  semanas?: number;

  @ApiPropertyOptional({
    description:
      'Arreglo de bloques para reserva múltiple atómica (excluyente con espacioId y comboId)',
    type: [BloqueReservaItemDto],
  })
  @IsOptional()
  @Validate(ModoCrearReservaValidoConstraint)
  @IsArray({ message: 'bloques debe ser un arreglo.' })
  @ArrayMinSize(1, { message: 'bloques debe contener al menos 1 ítem.' })
  @ArrayMaxSize(12, {
    message: 'Una reserva múltiple admite hasta 12 bloques por transacción.',
  })
  @ValidateNested({ each: true })
  @Type(() => BloqueReservaItemDto)
  bloques?: BloqueReservaItemDto[];

  @ApiPropertyOptional({
    description: 'Indica si aplica tarifa de feriado',
    default: false,
  })
  @IsOptional()
  @IsBoolean({ message: 'esFeriado debe ser booleano.' })
  esFeriado?: boolean;

  @ApiPropertyOptional({
    description: 'Servicios adicionales solicitados para la reserva',
    type: [ServicioReservaItemDto],
  })
  @IsOptional()
  @IsArray({ message: 'servicios debe ser un arreglo.' })
  @ValidateNested({ each: true })
  @Type(() => ServicioReservaItemDto)
  servicios?: ServicioReservaItemDto[];

  @ApiPropertyOptional({
    description:
      'ID del cliente titular (solo respetado para personal con permiso ver_todas_reservas; para CLIENTE se fuerza al usuario del JWT)',
    example: 4,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'clienteId debe ser un número entero.' })
  @Min(1, { message: 'clienteId debe ser mayor a 0.' })
  clienteId?: number;

  @ApiPropertyOptional({
    description: 'Código de cupón promocional opcional (HU-17)',
    example: 'MALLASILLA10',
    maxLength: 40,
  })
  @IsOptional()
  @IsString({ message: 'codigoPromocion debe ser texto.' })
  @MaxLength(40)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  codigoPromocion?: string;
}
