import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { EstadoFirmaContrato } from '@alfoncompani/shared';

export class GenerarContratoDto {
  @ApiPropertyOptional({
    description:
      'Hora de cierre pactada en formato HH:mm (si se omite, se toma del último bloque en America/La_Paz)',
    example: '00:30',
  })
  @IsOptional()
  @IsString({ message: 'horaCierrePactada debe ser texto en formato HH:mm.' })
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, {
    message: 'horaCierrePactada debe cumplir el formato HH:mm (00:00 a 23:59).',
  })
  horaCierrePactada?: string;

  @ApiPropertyOptional({
    description:
      'Cláusulas o condiciones particulares adicionales pactadas para el evento',
    example: 'Prohibido el ingreso de pirotecnia en área interior y balcones.',
    maxLength: 1500,
  })
  @IsOptional()
  @IsString({ message: 'clausulasEspeciales debe ser una cadena de texto.' })
  @MaxLength(1500, {
    message: 'clausulasEspeciales no puede exceder 1500 caracteres.',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  clausulasEspeciales?: string;
}

export class FirmarContratoDto {
  @ApiPropertyOptional({
    description:
      'Nota u observación adicional al momento de registrar la firma formal en recepción',
    example: 'Firmado presencialmente con presentación de cédula de identidad original.',
    maxLength: 1500,
  })
  @IsOptional()
  @IsString({ message: 'clausulasEspeciales debe ser una cadena de texto.' })
  @MaxLength(1500, {
    message: 'clausulasEspeciales no puede exceder 1500 caracteres.',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  clausulasEspeciales?: string;
}

export class FiltrarContratosDto {
  @ApiPropertyOptional({
    description: 'Filtrar por estado de firma',
    enum: Object.values(EstadoFirmaContrato),
  })
  @IsOptional()
  @IsIn(Object.values(EstadoFirmaContrato), {
    message: 'estadoFirma debe ser PENDIENTE, FIRMADO o ANULADO.',
  })
  estadoFirma?: string;

  @ApiPropertyOptional({
    description: 'Filtrar por código de reserva o número de contrato',
    example: 'AC-2026-',
  })
  @IsOptional()
  @IsString({ message: 'q debe ser texto.' })
  @MaxLength(50)
  q?: string;
}
