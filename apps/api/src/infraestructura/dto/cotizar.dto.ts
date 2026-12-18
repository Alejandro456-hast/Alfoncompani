import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  Validate,
  ValidateIf,
  ValidateNested,
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';

@ValidatorConstraint({ name: 'EspacioOComboExcluyente', async: false })
export class EspacioOComboExcluyenteConstraint
  implements ValidatorConstraintInterface
{
  validate(_value: unknown, args: ValidationArguments): boolean {
    const obj = args.object as CotizarReservaDto;
    const tieneEspacio = obj.espacioId !== undefined && obj.espacioId !== null;
    const tieneCombo = obj.comboId !== undefined && obj.comboId !== null;
    return tieneEspacio !== tieneCombo;
  }

  defaultMessage(): string {
    return 'Debe indicar exactamente uno: espacioId o comboId (no ambos ni ninguno).';
  }
}

export class ServicioCotizarItemDto {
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

export class CotizarReservaDto {
  @ApiPropertyOptional({
    description: 'ID del espacio individual a cotizar (excluyente con comboId)',
    example: 5,
  })
  @ValidateIf(
    (o: CotizarReservaDto) =>
      (o.comboId === undefined || o.comboId === null) ||
      (o.espacioId !== undefined && o.espacioId !== null),
  )
  @Validate(EspacioOComboExcluyenteConstraint)
  @Type(() => Number)
  @IsInt({ message: 'espacioId debe ser un número entero.' })
  @Min(1, { message: 'espacioId debe ser mayor a 0.' })
  espacioId?: number;

  @ApiPropertyOptional({
    description: 'ID del paquete combo a cotizar (excluyente con espacioId)',
    example: 1,
  })
  @IsOptional()
  @Validate(EspacioOComboExcluyenteConstraint)
  @Type(() => Number)
  @IsInt({ message: 'comboId debe ser un número entero.' })
  @Min(1, { message: 'comboId debe ser mayor a 0.' })
  comboId?: number;

  @ApiProperty({
    description: 'Fecha y hora de inicio en formato ISO-8601 (ej. con offset -04:00)',
    example: '2026-12-21T10:00:00-04:00',
  })
  @IsDateString(
    {},
    { message: 'fechaInicio debe ser una fecha y hora ISO-8601 válida.' },
  )
  fechaInicio: string;

  @ApiProperty({
    description: 'Fecha y hora de finalización en formato ISO-8601',
    example: '2026-12-21T16:00:00-04:00',
  })
  @IsDateString(
    {},
    { message: 'fechaFin debe ser una fecha y hora ISO-8601 válida.' },
  )
  fechaFin: string;

  @ApiPropertyOptional({
    description: 'Indica si la fecha corresponde a un día feriado',
    default: false,
  })
  @IsOptional()
  @IsBoolean({ message: 'esFeriado debe ser booleano.' })
  esFeriado?: boolean;

  @ApiPropertyOptional({
    description: 'Lista opcional de servicios adicionales a incluir en la cotización',
    type: [ServicioCotizarItemDto],
  })
  @IsOptional()
  @IsArray({ message: 'servicios debe ser un arreglo.' })
  @ValidateNested({ each: true })
  @Type(() => ServicioCotizarItemDto)
  servicios?: ServicioCotizarItemDto[];

  @ApiPropertyOptional({
    description: 'Código opcional de cupón promocional a aplicar (HU-17)',
    example: 'MALLASILLA10',
  })
  @IsOptional()
  @IsString({ message: 'codigoPromocion debe ser texto.' })
  @MaxLength(40)
  codigoPromocion?: string;

  @ApiPropertyOptional({
    description:
      'ID opcional del cliente para evaluar porcentaje de adelanto requerido según strikes (RN-08)',
    example: 4,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'clienteId debe ser entero.' })
  @Min(1)
  clienteId?: number;
}
