import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { ModalidadTarifa } from '@alfoncompani/shared';
import { REGEX_HH_MM } from './tipo-espacio.dto';

export class CrearTarifaDto {
  @ApiProperty({ description: 'ID del espacio al que aplica la tarifa', example: 5 })
  @Type(() => Number)
  @IsInt({ message: 'espacioId debe ser un número entero.' })
  @Min(1, { message: 'espacioId debe ser mayor a 0.' })
  espacioId: number;

  @ApiProperty({
    description: 'Modalidad de cobro de la tarifa',
    enum: ModalidadTarifa,
    example: ModalidadTarifa.POR_HORA,
  })
  @IsEnum(ModalidadTarifa, {
    message: 'La modalidad debe ser POR_HORA, BLOQUE_6H o EXTRA_0030.',
  })
  modalidad: ModalidadTarifa;

  @ApiPropertyOptional({
    description: 'Día de la semana (0=Dom .. 6=Sáb) o null para todos los días',
    nullable: true,
    example: null,
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => {
    if (value === undefined) return undefined;
    if (value === '' || value === null) return null;
    return Number(value);
  })
  @IsInt({ message: 'diaSemana debe ser un entero entre 0 y 6 o null.' })
  @Min(0, { message: 'diaSemana mínimo es 0 (Domingo).' })
  @Max(6, { message: 'diaSemana máximo es 6 (Sábado).' })
  diaSemana?: number | null;

  @ApiPropertyOptional({
    description: 'Indica si la tarifa aplica específicamente a feriados',
    default: false,
  })
  @IsOptional()
  @IsBoolean({ message: 'esFeriado debe ser booleano.' })
  esFeriado?: boolean;

  @ApiProperty({
    description: 'Hora de inicio del tramo en formato HH:mm',
    example: '08:00',
  })
  @IsString({ message: 'horaInicio debe ser una cadena HH:mm.' })
  @Matches(REGEX_HH_MM, {
    message: 'horaInicio debe tener formato HH:mm válido (00:00 a 23:59).',
  })
  horaInicio: string;

  @ApiProperty({
    description:
      'Hora de fin del tramo en formato HH:mm (soporta cruce de medianoche ej. 17:00 a 00:30)',
    example: '18:00',
  })
  @IsString({ message: 'horaFin debe ser una cadena HH:mm.' })
  @Matches(REGEX_HH_MM, {
    message: 'horaFin debe tener formato HH:mm válido (00:00 a 23:59).',
  })
  horaFin: string;

  @ApiProperty({
    description: 'Precio en Bolivianos (Bs)',
    example: 150,
  })
  @Type(() => Number)
  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'precioBs debe ser un monto numérico con hasta 2 decimales.' },
  )
  @Min(0.01, { message: 'precioBs debe ser mayor a 0 Bs.' })
  precioBs: number;

  @ApiPropertyOptional({
    description: 'Indica si la tarifa se encuentra vigente',
    default: true,
  })
  @IsOptional()
  @IsBoolean({ message: 'vigente debe ser booleano.' })
  vigente?: boolean;
}

export class ActualizarTarifaDto extends PartialType(CrearTarifaDto) {}

export class FiltrarTarifasDto {
  @ApiPropertyOptional({ description: 'Filtrar por ID de espacio' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'espacioId debe ser un entero.' })
  @Min(1, { message: 'espacioId debe ser mayor a 0.' })
  espacioId?: number;

  @ApiPropertyOptional({ enum: ModalidadTarifa })
  @IsOptional()
  @IsEnum(ModalidadTarifa, {
    message: 'La modalidad debe ser POR_HORA, BLOQUE_6H o EXTRA_0030.',
  })
  modalidad?: ModalidadTarifa;

  @ApiPropertyOptional({
    description: 'Incluir también tarifas no vigentes (históricas)',
    default: false,
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    value === true || value === 'true',
  )
  @IsBoolean({ message: 'incluirNoVigentes debe ser booleano.' })
  incluirNoVigentes?: boolean;
}
