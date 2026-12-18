import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

export class CancelarReservaDto {
  @ApiPropertyOptional({
    description: 'Motivo de la cancelación (registrado en auditoría)',
    example: 'Cambio de fecha del evento por parte del cliente',
    maxLength: 250,
  })
  @IsOptional()
  @IsString({ message: 'El motivo debe ser una cadena de texto.' })
  @MaxLength(250, { message: 'El motivo no puede superar 250 caracteres.' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  motivo?: string;
}

export class AprobarExtensionDto {
  @ApiPropertyOptional({
    description:
      'Recargo extraordinario adicional pactado en Bs a sumar al total cotizado (0 o vacío si se mantiene la tarifa EXTRA_0030 ya cotizada)',
    example: 0,
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'recargoExtraBs debe ser un monto numérico con hasta 2 decimales.' },
  )
  @Min(0, { message: 'recargoExtraBs no puede ser negativo.' })
  recargoExtraBs?: number;

  @ApiPropertyOptional({
    description: 'Nota o condición del acuerdo administrativo (>00:30)',
    example: 'Autorizado hasta las 02:30 con personal de seguridad asignado',
    maxLength: 300,
  })
  @IsOptional()
  @IsString({ message: 'notaAcuerdo debe ser una cadena de texto.' })
  @MaxLength(300, {
    message: 'notaAcuerdo no puede superar 300 caracteres.',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  notaAcuerdo?: string;
}

export class RechazarExtensionDto {
  @ApiProperty({
    description: 'Motivo obligatorio del rechazo de la solicitud >00:30',
    example: 'No se dispone de personal operativo de madrugada en esa fecha',
    maxLength: 300,
  })
  @IsString({ message: 'El motivo debe ser una cadena de texto.' })
  @IsNotEmpty({ message: 'El motivo del rechazo es obligatorio.' })
  @MaxLength(300, { message: 'El motivo no puede superar 300 caracteres.' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  motivo: string;
}
