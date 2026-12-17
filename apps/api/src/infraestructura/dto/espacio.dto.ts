import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { EstadoEspacio, UbicacionEspacio } from '@alfoncompani/shared';

export class CrearEspacioDto {
  @ApiProperty({ description: 'ID del tipo de espacio', example: 1 })
  @Type(() => Number)
  @IsInt({ message: 'tipoEspacioId debe ser un número entero.' })
  @Min(1, { message: 'tipoEspacioId debe ser mayor a 0.' })
  tipoEspacioId: number;

  @ApiProperty({
    description: 'Nombre del espacio físico',
    example: 'Salón 4 Mirador',
    maxLength: 100,
  })
  @IsString({ message: 'El nombre debe ser una cadena de texto.' })
  @IsNotEmpty({ message: 'El nombre del espacio es obligatorio.' })
  @MaxLength(100, { message: 'El nombre no puede superar 100 caracteres.' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  nombre: string;

  @ApiProperty({
    description: 'Ubicación del espacio en el complejo',
    enum: UbicacionEspacio,
    example: UbicacionEspacio.INTERIOR,
  })
  @IsEnum(UbicacionEspacio, {
    message: 'La ubicación debe ser INTERIOR o EXTERIOR.',
  })
  ubicacion: UbicacionEspacio;

  @ApiProperty({ description: 'Capacidad máxima de personas', example: 120 })
  @Type(() => Number)
  @IsInt({ message: 'La capacidad debe ser un número entero.' })
  @Min(1, { message: 'La capacidad debe ser de al menos 1 persona.' })
  capacidad: number;

  @ApiPropertyOptional({
    description: 'Cantidad de balcones privados incluidos',
    default: 0,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'cantidadBalcones debe ser un número entero.' })
  @Min(0, { message: 'cantidadBalcones no puede ser negativo.' })
  cantidadBalcones?: number;

  @ApiPropertyOptional({
    description: 'Indica si cuenta con cocina auxiliar / kitchenette',
    default: false,
  })
  @IsOptional()
  @IsBoolean({ message: 'tieneCocinaAuxiliar debe ser booleano.' })
  tieneCocinaAuxiliar?: boolean;

  @ApiPropertyOptional({
    description: 'Duración mínima de reserva en minutos',
    default: 60,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'duracionMinimaMin debe ser un número entero.' })
  @Min(30, { message: 'duracionMinimaMin debe ser al menos 30 minutos.' })
  @Max(1440, { message: 'duracionMinimaMin no puede superar 1440 minutos.' })
  duracionMinimaMin?: number;

  @ApiPropertyOptional({
    description: 'Tiempo de margen de limpieza (buffer) en minutos',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'tiempoBufferMin debe ser un número entero.' })
  @Min(0, { message: 'tiempoBufferMin no puede ser negativo.' })
  @Max(240, { message: 'tiempoBufferMin no puede superar 240 minutos.' })
  tiempoBufferMin?: number;

  @ApiPropertyOptional({
    description: 'Monto base de garantía en Bolivianos (Bs)',
    default: 0,
    example: 800,
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'montoGarantia debe ser un monto numérico con hasta 2 decimales.' },
  )
  @Min(0, { message: 'montoGarantia no puede ser negativo.' })
  montoGarantia?: number;

  @ApiPropertyOptional({
    description: 'Estado operativo inicial del espacio',
    enum: EstadoEspacio,
    default: EstadoEspacio.DISPONIBLE,
  })
  @IsOptional()
  @IsEnum(EstadoEspacio, {
    message: 'El estado debe ser DISPONIBLE, MANTENIMIENTO o INACTIVO.',
  })
  estado?: EstadoEspacio;
}

export class ActualizarEspacioDto extends PartialType(CrearEspacioDto) {}

export class CambiarEstadoEspacioDto {
  @ApiProperty({
    description: 'Nuevo estado operativo del espacio',
    enum: EstadoEspacio,
    example: EstadoEspacio.MANTENIMIENTO,
  })
  @IsEnum(EstadoEspacio, {
    message: 'El estado debe ser DISPONIBLE, MANTENIMIENTO o INACTIVO.',
  })
  estado: EstadoEspacio;
}

export class FiltrarEspaciosDto {
  @ApiPropertyOptional({ enum: UbicacionEspacio })
  @IsOptional()
  @IsEnum(UbicacionEspacio, {
    message: 'La ubicación debe ser INTERIOR o EXTERIOR.',
  })
  ubicacion?: UbicacionEspacio;

  @ApiPropertyOptional({ enum: EstadoEspacio })
  @IsOptional()
  @IsEnum(EstadoEspacio, {
    message: 'El estado debe ser DISPONIBLE, MANTENIMIENTO o INACTIVO.',
  })
  estado?: EstadoEspacio;

  @ApiPropertyOptional({ description: 'Filtrar por ID de tipo de espacio' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'tipoEspacioId debe ser un entero.' })
  @Min(1, { message: 'tipoEspacioId debe ser mayor a 0.' })
  tipoEspacioId?: number;
}
