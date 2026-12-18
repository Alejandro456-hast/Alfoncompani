import { PartialType } from '@nestjs/swagger';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { MotivoPenalizacion, TipoDescuento } from '@alfoncompani/shared';

export class CrearPromocionDto {
  @ApiProperty({
    description: 'Código único del cupón promocional (se normaliza a mayúsculas)',
    example: 'MALLASILLA10',
    maxLength: 40,
  })
  @IsString({ message: 'codigoCupon debe ser texto.' })
  @IsNotEmpty({ message: 'codigoCupon es obligatorio.' })
  @MaxLength(40)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  codigoCupon: string;

  @ApiPropertyOptional({
    description: 'Descripción comercial de la promoción',
    example: 'Descuento del 10 % por inauguración de temporada',
    maxLength: 200,
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  descripcion?: string;

  @ApiProperty({
    description: 'Tipo de descuento (PORCENTAJE o MONTO_FIJO)',
    enum: [TipoDescuento.PORCENTAJE, TipoDescuento.MONTO_FIJO],
    example: TipoDescuento.PORCENTAJE,
  })
  @IsIn([TipoDescuento.PORCENTAJE, TipoDescuento.MONTO_FIJO], {
    message: 'tipoDescuento debe ser PORCENTAJE o MONTO_FIJO.',
  })
  tipoDescuento: string;

  @ApiProperty({
    description: 'Valor del descuento (% de 0.01 a 100, o monto fijo en Bs)',
    example: 10,
  })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01, { message: 'El valor del descuento debe ser mayor a 0.' })
  valor: number;

  @ApiProperty({
    description: 'Fecha de inicio de vigencia (YYYY-MM-DD)',
    example: '2026-01-01',
  })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'fechaInicio debe tener formato YYYY-MM-DD.',
  })
  fechaInicio: string;

  @ApiProperty({
    description: 'Fecha de fin de vigencia (YYYY-MM-DD)',
    example: '2027-12-31',
  })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'fechaFin debe tener formato YYYY-MM-DD.',
  })
  fechaFin: string;

  @ApiProperty({
    description: 'Cantidad máxima de usos permitidos del cupón',
    example: 50,
    minimum: 1,
  })
  @Type(() => Number)
  @IsInt({ message: 'limiteUsos debe ser entero.' })
  @Min(1, { message: 'limiteUsos debe ser al menos 1.' })
  limiteUsos: number;

  @ApiPropertyOptional({
    description: 'Estado activo del cupón',
  })
  @IsOptional()
  @IsBoolean()
  activo?: boolean;
}

export class ActualizarPromocionDto extends PartialType(CrearPromocionDto) {}

export class ValidarPromocionDto {
  @ApiProperty({
    description: 'Código del cupón a validar',
    example: 'MALLASILLA10',
  })
  @IsString()
  @IsNotEmpty({ message: 'Debe ingresar un código de cupón.' })
  @MaxLength(40)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  codigoCupon: string;

  @ApiPropertyOptional({
    description: 'Monto base referencial en Bs sobre el cual simular el descuento',
    example: 2600,
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  montoBaseBs?: number;
}

export class CrearPenalizacionDto {
  @ApiProperty({
    description: 'ID de la reserva que originó la penalización',
    example: 1,
  })
  @Type(() => Number)
  @IsInt({ message: 'reservaId debe ser entero.' })
  @Min(1)
  reservaId: number;

  @ApiProperty({
    description: 'Causal de la penalización (NO_SHOW, CANCELACION_TARDIA, EXCESO_HORARIO, DANO)',
    enum: Object.values(MotivoPenalizacion),
    example: MotivoPenalizacion.NO_SHOW,
  })
  @IsIn(Object.values(MotivoPenalizacion), {
    message:
      'motivo debe ser NO_SHOW, CANCELACION_TARDIA, EXCESO_HORARIO o DANO.',
  })
  motivo: string;

  @ApiPropertyOptional({
    description: 'Puntos de strike a acumular (1 a 3; por defecto 1 — RN-08)',
    example: 1,
    minimum: 1,
    maximum: 3,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(3)
  puntosStrike?: number;

  @ApiPropertyOptional({
    description: 'Multa económica asociada en Bs (0 si solo aplica strike)',
    example: 0,
    minimum: 0,
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  multaBs?: number;

  @ApiPropertyOptional({
    description: 'Detalle u observación registrada en auditoría',
    example: 'Cliente no se presentó tras 45 minutos de iniciado su bloque.',
    maxLength: 250,
  })
  @IsOptional()
  @IsString()
  @MaxLength(250)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  observacion?: string;
}

export class ResolverPenalizacionDto {
  @ApiPropertyOptional({
    description: 'Observación de pago de multa o condonación autorizada',
    example: 'Multa cancelada en recepción, se levanta strike activo.',
    maxLength: 250,
  })
  @IsOptional()
  @IsString()
  @MaxLength(250)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  observacion?: string;
}
