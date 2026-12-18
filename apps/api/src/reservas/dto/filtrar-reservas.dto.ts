import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';
import { EstadoReserva } from '@alfoncompani/shared';
import { REGEX_FECHA_ISO } from './disponibilidad.dto';

export class FiltrarReservasDto {
  @ApiPropertyOptional({
    description: 'Filtrar reservas que tengan bloques en esta fecha (YYYY-MM-DD, America/La_Paz)',
    example: '2026-12-21',
  })
  @IsOptional()
  @IsString({ message: 'fecha debe ser una cadena YYYY-MM-DD.' })
  @Matches(REGEX_FECHA_ISO, {
    message: 'fecha debe tener formato YYYY-MM-DD válido.',
  })
  fecha?: string;

  @ApiPropertyOptional({
    description: 'Filtrar por estado de la reserva',
    enum: EstadoReserva,
  })
  @IsOptional()
  @IsEnum(EstadoReserva, {
    message:
      'estado inválido. Valores permitidos: HOLD, PEND_APROB_ADMIN, CONFIRMADA, EN_CURSO, COMPLETADA, CANCELADA, EXPIRADA, NO_SHOW.',
  })
  estado?: EstadoReserva;

  @ApiPropertyOptional({
    description: 'Filtrar por ID de espacio incluido',
    example: 1,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'espacioId debe ser un entero.' })
  @Min(1, { message: 'espacioId debe ser mayor a 0.' })
  espacioId?: number;

  @ApiPropertyOptional({
    description: 'Buscar por coincidencia parcial en codigoReserva',
    example: 'AC-2026',
  })
  @IsOptional()
  @IsString({ message: 'codigoReserva debe ser una cadena de texto.' })
  @MaxLength(30, { message: 'codigoReserva no puede superar 30 caracteres.' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  codigoReserva?: string;
}

export class BuscarClientesReservaDto {
  @ApiPropertyOptional({
    description: 'Texto de búsqueda por nombre completo, CI/NIT o correo electrónico',
    example: 'María',
  })
  @IsOptional()
  @IsString({ message: 'q debe ser una cadena de texto.' })
  @MaxLength(100, { message: 'q no puede superar 100 caracteres.' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  q?: string;
}
