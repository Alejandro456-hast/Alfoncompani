import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export const REGEX_HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/;

export class CrearTipoEspacioDto {
  @ApiProperty({
    description: 'Nombre único del tipo de espacio',
    example: 'Salón VIP',
    maxLength: 60,
  })
  @IsString({ message: 'El nombre debe ser una cadena de texto.' })
  @IsNotEmpty({ message: 'El nombre del tipo de espacio es obligatorio.' })
  @MaxLength(60, { message: 'El nombre no puede superar 60 caracteres.' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  nombre: string;

  @ApiProperty({
    description: 'Hora de cierre ordinario por defecto en formato HH:mm',
    example: '22:30',
  })
  @IsString({ message: 'horaCierreDefecto debe ser una cadena en formato HH:mm.' })
  @Matches(REGEX_HH_MM, {
    message: 'horaCierreDefecto debe tener formato HH:mm válido (00:00 a 23:59).',
  })
  horaCierreDefecto: string;

  @ApiPropertyOptional({
    description: 'Indica si permite extensión hasta las 00:30 y solicitud >00:30',
    default: false,
  })
  @IsOptional()
  @IsBoolean({ message: 'permiteExtension0030 debe ser booleano.' })
  permiteExtension0030?: boolean;

  @ApiPropertyOptional({
    description: 'Margen de limpieza/buffer por defecto en minutos',
    default: 10,
    minimum: 0,
    maximum: 240,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'bufferDefectoMin debe ser un número entero.' })
  @Min(0, { message: 'bufferDefectoMin no puede ser negativo.' })
  @Max(240, { message: 'bufferDefectoMin no puede superar 240 minutos.' })
  bufferDefectoMin?: number;

  @ApiPropertyOptional({
    description: 'Indica si las reservas de este tipo exigen contrato privado',
    default: false,
  })
  @IsOptional()
  @IsBoolean({ message: 'requiereContrato debe ser booleano.' })
  requiereContrato?: boolean;
}

export class ActualizarTipoEspacioDto extends PartialType(CrearTipoEspacioDto) {}
