import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsNotEmpty,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export class RegisterDto {
  @ApiProperty({
    description: 'Cédula de Identidad o NIT del cliente',
    example: '8492015 LP',
    maxLength: 30,
  })
  @IsString({ message: 'El CI/NIT debe ser una cadena de texto.' })
  @IsNotEmpty({ message: 'El CI/NIT es obligatorio.' })
  @MaxLength(30, { message: 'El CI/NIT no puede superar 30 caracteres.' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  ciNit: string;

  @ApiProperty({
    description: 'Nombre completo del cliente',
    example: 'Ana Paula Mendoza',
    maxLength: 150,
  })
  @IsString({ message: 'El nombre completo debe ser una cadena de texto.' })
  @IsNotEmpty({ message: 'El nombre completo es obligatorio.' })
  @MinLength(3, {
    message: 'El nombre completo debe tener al menos 3 caracteres.',
  })
  @MaxLength(150, {
    message: 'El nombre completo no puede superar 150 caracteres.',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  nombreCompleto: string;

  @ApiProperty({
    description: 'Correo electrónico único',
    example: 'ana.mendoza@correo.bo',
    maxLength: 120,
  })
  @IsEmail({}, { message: 'Debe proporcionar un correo electrónico válido.' })
  @MaxLength(120, { message: 'El correo no puede superar 120 caracteres.' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  correo: string;

  @ApiProperty({
    description: 'Teléfono o celular de contacto (WhatsApp)',
    example: '76543210',
    maxLength: 25,
  })
  @IsString({ message: 'El teléfono debe ser una cadena de texto.' })
  @IsNotEmpty({ message: 'El teléfono es obligatorio.' })
  @MaxLength(25, { message: 'El teléfono no puede superar 25 caracteres.' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  telefono: string;

  @ApiProperty({
    description:
      'Contraseña (mínimo 8 caracteres, debe incluir mayúscula, minúscula y número)',
    example: 'ClaveSegura2026',
    minLength: 8,
  })
  @IsString({ message: 'La contraseña debe ser una cadena de texto.' })
  @MinLength(8, {
    message: 'La contraseña debe tener al menos 8 caracteres.',
  })
  @MaxLength(72, {
    message: 'La contraseña no puede superar 72 caracteres.',
  })
  @Matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).+$/, {
    message:
      'La contraseña debe incluir al menos una letra mayúscula, una minúscula y un número.',
  })
  password: string;
}
