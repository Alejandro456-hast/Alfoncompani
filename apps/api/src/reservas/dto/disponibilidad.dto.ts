import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Min,
} from 'class-validator';

export const REGEX_FECHA_ISO = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export class ConsultarDisponibilidadDto {
  @ApiProperty({
    description: 'Fecha a consultar en formato YYYY-MM-DD (zona America/La_Paz)',
    example: '2026-12-21',
  })
  @IsString({ message: 'La fecha debe ser una cadena YYYY-MM-DD.' })
  @Matches(REGEX_FECHA_ISO, {
    message: 'La fecha debe tener formato YYYY-MM-DD válido.',
  })
  fecha: string;

  @ApiPropertyOptional({
    description:
      'ID del espacio a consultar (si se omite, devuelve todos los espacios)',
    example: 1,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'espacioId debe ser un número entero.' })
  @Min(1, { message: 'espacioId debe ser mayor a 0.' })
  espacioId?: number;
}
