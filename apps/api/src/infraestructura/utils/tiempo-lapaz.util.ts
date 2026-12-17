export const LA_PAZ_OFFSET_MIN = -240; // UTC-4 fijo todo el año en Bolivia
const LA_PAZ_OFFSET_MS = LA_PAZ_OFFSET_MIN * 60_000;

export const MINUTO_APERTURA = 8 * 60; // 08:00 = 480
export const MINUTO_CIERRE_ORDINARIO = 22 * 60 + 30; // 22:30 = 1350
export const MINUTO_LIMITE_EXT_ORDINARIA = 24 * 60 + 30; // 00:30 (+1d) = 1470
export const MINUTO_LIMITE_EXT_ESPECIAL = 30 * 60; // 06:00 (+1d) = 1800

export interface FechaDescompuestaLaPaz {
  anio: number;
  mes: number; // 1..12
  dia: number; // 1..31
  diaSemana: number; // 0=Dom, 1=Lun, 2=Mar, 3=Mié, 4=Jue, 5=Vie, 6=Sáb
  horas: number; // 0..23
  minutos: number; // 0..59
  segundos: number;
  minutosDelDia: number; // 0..1439
  claveFecha: string; // YYYY-MM-DD
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function descomponerEnLaPaz(fecha: Date): FechaDescompuestaLaPaz {
  const desplazada = new Date(fecha.getTime() + LA_PAZ_OFFSET_MS);
  const anio = desplazada.getUTCFullYear();
  const mes = desplazada.getUTCMonth() + 1;
  const dia = desplazada.getUTCDate();
  const diaSemana = desplazada.getUTCDay();
  const horas = desplazada.getUTCHours();
  const minutos = desplazada.getUTCMinutes();
  const segundos = desplazada.getUTCSeconds();

  return {
    anio,
    mes,
    dia,
    diaSemana,
    horas,
    minutos,
    segundos,
    minutosDelDia: horas * 60 + minutos,
    claveFecha: `${anio}-${pad2(mes)}-${pad2(dia)}`,
  };
}

/**
 * Devuelve el timestamp UTC (ms) correspondiente a las 00:00:00.000
 * en America/La_Paz del día calendario al que pertenece `fecha`.
 */
export function inicioDiaLaPazUtcMs(fecha: Date): number {
  const d = descomponerEnLaPaz(fecha);
  return Date.UTC(d.anio, d.mes - 1, d.dia, 0, 0, 0, 0) - LA_PAZ_OFFSET_MS;
}

export function parsearHoraHhMmADate(hhmm: string): Date {
  const [hStr, mStr] = hhmm.trim().split(':');
  const horas = Number(hStr);
  const minutos = Number(mStr);
  return new Date(Date.UTC(1970, 0, 1, horas, minutos, 0, 0));
}

export function formatearTimeDbAHhMm(fechaTime: Date): string {
  return `${pad2(fechaTime.getUTCHours())}:${pad2(fechaTime.getUTCMinutes())}`;
}

export function horaDbAMinutos(fechaTime: Date): number {
  return fechaTime.getUTCHours() * 60 + fechaTime.getUTCMinutes();
}

/**
 * Convierte un rango [horaInicio, horaFin] (@db.Time(0)) a minutos continuos
 * relativos a las 00:00 del día de inicio de la jornada (donde 08:00 = 480,
 * 22:30 = 1350, 00:30 del día siguiente = 1470 y 06:00 del día siguiente = 1800).
 */
export function rangoTarifaEnMinutosJornada(
  horaInicioDb: Date,
  horaFinDb: Date,
): { inicioMin: number; finMin: number } {
  const i = horaDbAMinutos(horaInicioDb);
  const f = horaDbAMinutos(horaFinDb);

  // Tarifas de madrugada del día siguiente (ej. EXTRA_0030: 00:30 -> 06:00)
  if (i < MINUTO_APERTURA) {
    const inicioMin = i + 1440;
    const finMin = f <= i ? f + 2880 : f + 1440;
    return { inicioMin, finMin };
  }

  // Tarifas que cruzan la medianoche (ej. 17:00 -> 00:30 o 22:30 -> 00:30)
  if (f <= i) {
    return { inicioMin: i, finMin: f + 1440 };
  }

  return { inicioMin: i, finMin: f };
}

export function redondearBs(valor: number): number {
  return Math.round((valor + Number.EPSILON) * 100) / 100;
}
