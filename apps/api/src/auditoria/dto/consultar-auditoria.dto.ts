import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsDateString,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';

export class ConsultarAuditoriaDto {
  @ApiPropertyOptional({
    description: 'Filtrar por entidad auditada (ej. usuarios, roles, auth)',
    example: 'usuarios',
  })
  @IsOptional()
  @IsString({ message: 'La entidad debe ser una cadena de texto.' })
  entidad?: string;

  @ApiPropertyOptional({
    description: 'Filtrar por acción registrada (ej. LOGIN, REGISTRO, CAMBIAR_ROL)',
    example: 'LOGIN',
  })
  @IsOptional()
  @IsString({ message: 'La acción debe ser una cadena de texto.' })
  accion?: string;

  @ApiPropertyOptional({
    description: 'Filtrar por ID del usuario que ejecutó la acción',
    example: 1,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'El ID de usuario debe ser un número entero.' })
  @Min(1, { message: 'El ID de usuario debe ser mayor a 0.' })
  usuarioId?: number;

  @ApiPropertyOptional({
    description: 'Fecha/hora mínima en formato ISO-8601',
    example: '2026-01-01T00:00:00-04:00',
  })
  @IsOptional()
  @IsDateString(
    {},
    { message: 'La fecha inicial debe tener formato ISO-8601 válido.' },
  )
  desde?: string;

  @ApiPropertyOptional({
    description: 'Fecha/hora máxima en formato ISO-8601',
    example: '2026-12-31T23:59:59-04:00',
  })
  @IsOptional()
  @IsDateString(
    {},
    { message: 'La fecha final debe tener formato ISO-8601 válido.' },
  )
  hasta?: string;

  @ApiPropertyOptional({
    description: 'Número de página (base 1)',
    default: 1,
    minimum: 1,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'La página debe ser un número entero.' })
  @Min(1, { message: 'La página mínima es 1.' })
  pagina?: number = 1;

  @ApiPropertyOptional({
    description: 'Cantidad de registros por página (máximo 100)',
    default: 20,
    minimum: 1,
    maximum: 100,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'El límite debe ser un número entero.' })
  @Min(1, { message: 'El límite mínimo es 1.' })
  @Max(100, { message: 'El límite máximo por página es 100.' })
  limite?: number = 20;
}
