export const ZONA_HORARIA = 'America/La_Paz' as const;
export const MONEDA = 'Bs' as const;
export const HORA_APERTURA = '08:00' as const;
export const HORA_CIERRE_ORDINARIO = '22:30' as const;
export const HORA_EXTENSION_ORDINARIA_LIMITE = '00:30' as const;
export const HOLD_DURACION_MINUTOS = 15 as const;
export const ADELANTO_MINIMO_PORCENTAJE = 50 as const;
export const MAX_STRIKES_SIN_RESTRICCION = 3 as const;

export const BUFFER_POR_TIPO_MIN = {
  SALON: 60,
  COCINA_PRINCIPAL: 45,
  EXTERIOR: 10,
} as const;
