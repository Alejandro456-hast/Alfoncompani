import { SetMetadata } from '@nestjs/common';

export const AUDITAR_KEY = 'auditar_operacion';

export interface AuditarOpciones {
  accion: string;
  entidad: string;
}

export const Auditar = (opciones: AuditarOpciones) =>
  SetMetadata(AUDITAR_KEY, opciones);
