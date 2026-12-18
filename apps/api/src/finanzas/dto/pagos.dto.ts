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
  MaxLength,
  Min,
} from 'class-validator';
import { MetodoPago, TipoPago } from '@alfoncompani/shared';

export class SubirComprobanteQrDto {
  @ApiProperty({ description: 'ID de la reserva a abonar', example: 1 })
  @Type(() => Number)
  @IsInt({ message: 'reservaId debe ser un número entero.' })
  @Min(1, { message: 'reservaId debe ser mayor a 0.' })
  reservaId: number;

  @ApiProperty({
    description: 'Monto abonado por QR en Bolivianos (Bs)',
    example: 1600,
  })
  @Type(() => Number)
  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'montoBs debe ser un monto numérico con hasta 2 decimales.' },
  )
  @Min(0.01, { message: 'El monto del pago debe ser mayor a 0 Bs.' })
  montoBs: number;

  @ApiProperty({
    description: 'Número de referencia u operación bancaria del pago QR',
    example: 'QR-BNB-9948201',
    maxLength: 60,
  })
  @IsString({ message: 'referencia debe ser una cadena de texto.' })
  @IsNotEmpty({ message: 'La referencia o número de operación es obligatoria.' })
  @MaxLength(60, { message: 'La referencia no puede superar 60 caracteres.' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  referencia: string;

  @ApiPropertyOptional({
    description: 'Tipo de abono (ADELANTO_50, SALDO o TOTAL)',
    enum: [TipoPago.ADELANTO_50, TipoPago.SALDO, TipoPago.TOTAL],
  })
  @IsOptional()
  @IsIn([TipoPago.ADELANTO_50, TipoPago.SALDO, TipoPago.TOTAL], {
    message: 'tipoPago debe ser ADELANTO_50, SALDO o TOTAL.',
  })
  tipoPago?: string;
}

export class ValidarPagoQrDto {
  @ApiProperty({
    description: 'true para aprobar (VERIFICADO), false para rechazar (RECHAZADO)',
    example: true,
  })
  @IsBoolean({ message: 'aprobar debe ser un valor booleano (true/false).' })
  aprobar: boolean;

  @ApiPropertyOptional({
    description:
      'Motivo de rechazo u observación de verificación (obligatorio cuando aprobar = false)',
    example: 'Comprobante verificado en extracto bancario.',
    maxLength: 250,
  })
  @IsOptional()
  @IsString({ message: 'motivo debe ser texto.' })
  @MaxLength(250, { message: 'motivo no puede superar 250 caracteres.' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  motivo?: string;
}

export class RegistrarPagoPresencialDto {
  @ApiProperty({ description: 'ID de la reserva a cobrar', example: 1 })
  @Type(() => Number)
  @IsInt({ message: 'reservaId debe ser un número entero.' })
  @Min(1, { message: 'reservaId debe ser mayor a 0.' })
  reservaId: number;

  @ApiProperty({
    description: 'Método de cobro presencial (EFECTIVO exige turno de caja ABIERTO — RN-07)',
    enum: [MetodoPago.EFECTIVO, MetodoPago.QR, MetodoPago.TRANSFERENCIA],
    example: MetodoPago.EFECTIVO,
  })
  @IsIn([MetodoPago.EFECTIVO, MetodoPago.QR, MetodoPago.TRANSFERENCIA], {
    message: 'metodo debe ser EFECTIVO, QR o TRANSFERENCIA.',
  })
  metodo: string;

  @ApiProperty({
    description: 'Monto cobrado en Bolivianos (Bs)',
    example: 1600,
  })
  @Type(() => Number)
  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'montoBs debe ser un monto numérico con hasta 2 decimales.' },
  )
  @Min(0.01, { message: 'El monto a cobrar debe ser mayor a 0 Bs.' })
  montoBs: number;

  @ApiPropertyOptional({
    description: 'Concepto del pago (ADELANTO_50, SALDO o TOTAL)',
    enum: [TipoPago.ADELANTO_50, TipoPago.SALDO, TipoPago.TOTAL],
  })
  @IsOptional()
  @IsIn([TipoPago.ADELANTO_50, TipoPago.SALDO, TipoPago.TOTAL], {
    message: 'tipoPago debe ser ADELANTO_50, SALDO o TOTAL.',
  })
  tipoPago?: string;

  @ApiPropertyOptional({
    description: 'Referencia de recibo o transferencia (opcional)',
    example: 'REC-CAJA-0042',
    maxLength: 60,
  })
  @IsOptional()
  @IsString({ message: 'referencia debe ser texto.' })
  @MaxLength(60, { message: 'referencia no puede superar 60 caracteres.' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  referencia?: string;
}
