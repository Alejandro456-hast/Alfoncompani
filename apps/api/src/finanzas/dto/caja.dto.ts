import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

export class AbrirTurnoCajaDto {
  @ApiProperty({
    description: 'Fondo inicial de apertura en efectivo (Bs)',
    example: 500,
    minimum: 0,
  })
  @Type(() => Number)
  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'montoInicialBs debe ser un monto numérico con hasta 2 decimales.' },
  )
  @Min(0, { message: 'El monto inicial de apertura no puede ser negativo.' })
  montoInicialBs: number;
}

export class CerrarTurnoCajaDto {
  @ApiProperty({
    description: 'Efectivo físico real contado en caja al cierre del turno (Bs)',
    example: 2350,
    minimum: 0,
  })
  @Type(() => Number)
  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'montoContadoBs debe ser un monto numérico con hasta 2 decimales.' },
  )
  @Min(0, { message: 'El monto contado en caja no puede ser negativo.' })
  montoContadoBs: number;

  @ApiPropertyOptional({
    description: 'Observaciones del arqueo al cierre (registradas en auditoría)',
    example: 'Cierre de turno sin novedades. Cuadre exacto.',
    maxLength: 300,
  })
  @IsOptional()
  @IsString({ message: 'observaciones debe ser texto.' })
  @MaxLength(300, {
    message: 'observaciones no puede exceder 300 caracteres.',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  observaciones?: string;
}
