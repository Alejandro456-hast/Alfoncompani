import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { EstadoDevolucionServicio, MetodoPago } from '@alfoncompani/shared';

export class RegistrarGarantiaDto {
  @ApiProperty({ description: 'ID de la reserva', example: 1 })
  @Type(() => Number)
  @IsInt({ message: 'reservaId debe ser un número entero.' })
  @Min(1, { message: 'reservaId debe ser mayor a 0.' })
  reservaId: number;

  @ApiProperty({
    description: 'Monto de depósito de garantía recibido en Bs',
    example: 800,
  })
  @Type(() => Number)
  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'montoRecibidoBs debe ser numérico con hasta 2 decimales.' },
  )
  @Min(0.01, { message: 'El monto recibido debe ser mayor a 0 Bs.' })
  montoRecibidoBs: number;

  @ApiProperty({
    description: 'Medio de recepción (EFECTIVO exige turno de caja ABIERTO — RN-07)',
    enum: [MetodoPago.EFECTIVO, MetodoPago.QR, MetodoPago.TRANSFERENCIA],
    example: MetodoPago.EFECTIVO,
  })
  @IsIn([MetodoPago.EFECTIVO, MetodoPago.QR, MetodoPago.TRANSFERENCIA], {
    message: 'metodo debe ser EFECTIVO, QR o TRANSFERENCIA.',
  })
  metodo: string;

  @ApiPropertyOptional({
    description: 'Nota opcional al recibir la garantía',
    example: 'Recibido en ventanilla antes de ingreso al Salón 1',
    maxLength: 250,
  })
  @IsOptional()
  @IsString({ message: 'observacion debe ser texto.' })
  @MaxLength(250)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  observacion?: string;
}

export class EstadoServicioInspeccionItemDto {
  @ApiProperty({ description: 'ID en reserva_servicios', example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  reservaServicioId: number;

  @ApiProperty({
    description: 'Estado constatado del equipamiento',
    enum: [EstadoDevolucionServicio.DEVUELTO, EstadoDevolucionServicio.DANADO],
  })
  @IsIn([EstadoDevolucionServicio.DEVUELTO, EstadoDevolucionServicio.DANADO], {
    message: 'estadoDevolucion debe ser DEVUELTO o DANADO.',
  })
  estadoDevolucion: string;
}

export class InspeccionarGarantiaDto {
  @ApiProperty({
    description:
      'Detalle técnico del estado del espacio, balcones, cocina auxiliar y equipamiento',
    example:
      'Salón limpio, cocina auxiliar conforme, 1 vidrio lateral en balcón #2 astillado.',
    maxLength: 1500,
  })
  @IsString({ message: 'observaciones debe ser texto.' })
  @IsNotEmpty({ message: 'Las observaciones del acta de inspección son obligatorias.' })
  @MaxLength(1500)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  observaciones: string;

  @ApiProperty({
    description: 'Indica si se constataron daños o faltantes imputables al evento',
    example: false,
  })
  @IsBoolean({ message: 'huboDanos debe ser booleano.' })
  huboDanos: boolean;

  @ApiPropertyOptional({
    description: 'Monto en Bs sugerido/evaluado a descontar por daños (0 si no hubo daños)',
    example: 150,
    minimum: 0,
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0, { message: 'montoDescontadoBs no puede ser negativo.' })
  montoDescontadoBs?: number;

  @ApiPropertyOptional({
    description: 'Actualización opcional del estado de devolución de servicios adicionales',
    type: [EstadoServicioInspeccionItemDto],
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => EstadoServicioInspeccionItemDto)
  serviciosEstado?: EstadoServicioInspeccionItemDto[];
}

export class LiquidarGarantiaDto {
  @ApiProperty({
    description: 'Monto definitivo a retener por daños en Bs (0 para devolución total)',
    example: 150,
    minimum: 0,
  })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0, { message: 'montoRetenidoBs no puede ser negativo.' })
  montoRetenidoBs: number;

  @ApiProperty({
    description:
      'Medio de devolución del remanente (EFECTIVO exige turno de caja ABIERTO cuando montoDevuelto > 0)',
    enum: [MetodoPago.EFECTIVO, MetodoPago.QR, MetodoPago.TRANSFERENCIA],
    example: MetodoPago.EFECTIVO,
  })
  @IsIn([MetodoPago.EFECTIVO, MetodoPago.QR, MetodoPago.TRANSFERENCIA], {
    message: 'metodoDevolucion debe ser EFECTIVO, QR o TRANSFERENCIA.',
  })
  metodoDevolucion: string;

  @ApiPropertyOptional({
    description: 'Nota de liquidación o constancia de entrega',
    example: 'Devuelto saldo de 650 Bs en efectivo al titular tras acta firmada.',
    maxLength: 300,
  })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  observacion?: string;
}
