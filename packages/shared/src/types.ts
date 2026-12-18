import type {
  EstadoEspacio,
  EstadoUsuario,
  ModalidadTarifa,
  RolNombre,
  UbicacionEspacio,
} from './enums';

export interface UsuarioSesionDto {
  id: number;
  ciNit: string;
  nombreCompleto: string;
  correo: string;
  telefono: string;
  estado: EstadoUsuario | string;
  strikesAcumulados: number;
  rol: RolNombre | string;
  permisos: string[];
  creadoEn: string;
}

export interface AuthResponseDto {
  mensaje: string;
  accessToken: string;
  usuario: UsuarioSesionDto;
}

export interface RegistroAuditoriaDto {
  id: string;
  usuarioId: number;
  usuario?: {
    id: number;
    nombreCompleto: string;
    correo: string;
  };
  accion: string;
  entidad: string;
  registroId: string;
  datosAnteriores: Record<string, unknown> | null;
  datosNuevos: Record<string, unknown> | null;
  ipOrigen: string | null;
  creadoEn: string;
}

export interface ListaPaginadaDto<T> {
  datos: T[];
  total: number;
  pagina: number;
  limite: number;
}

// =========================================================================
// DOMINIO 2: INFRAESTRUCTURA, TARIFAS Y RECURSOS (SPRINT 2)
// =========================================================================

export interface TipoEspacioDto {
  id: number;
  nombre: string;
  horaCierreDefecto: string; // HH:mm
  permiteExtension0030: boolean;
  bufferDefectoMin: number;
  requiereContrato: boolean;
}

export interface TarifaDto {
  id: number;
  espacioId: number;
  espacioNombre?: string;
  modalidad: ModalidadTarifa | string;
  diaSemana: number | null;
  esFeriado: boolean;
  horaInicio: string; // HH:mm
  horaFin: string; // HH:mm
  precioBs: number;
  vigente: boolean;
}

export interface EspacioDto {
  id: number;
  tipoEspacioId: number;
  nombre: string;
  ubicacion: UbicacionEspacio | string;
  capacidad: number;
  cantidadBalcones: number;
  tieneCocinaAuxiliar: boolean;
  duracionMinimaMin: number;
  tiempoBufferMin: number;
  montoGarantia: number;
  estado: EstadoEspacio | string;
  tipoEspacio?: TipoEspacioDto;
  tarifas?: TarifaDto[];
}

export interface ServicioAdicionalDto {
  id: number;
  nombre: string;
  stockTotal: number;
  precioUnitarioBs: number;
  requiereGarantiaExtra: boolean;
  activo: boolean;
}

export interface DisponibilidadServicioDto extends ServicioAdicionalDto {
  stockOcupado: number;
  stockDisponible: number;
}

export interface ComboDetalleDto {
  id: number;
  comboId: number;
  espacioId: number | null;
  servicioId: number | null;
  cantidad: number;
  horasIncluidas: number | null;
  espacio?: {
    id: number;
    nombre: string;
    ubicacion: string;
    tiempoBufferMin: number;
  } | null;
  servicio?: {
    id: number;
    nombre: string;
    precioUnitarioBs: number;
  } | null;
}

export interface PaqueteComboDto {
  id: number;
  nombre: string;
  descripcion: string | null;
  descuentoPorcentaje: number;
  duracionHoras: number;
  montoGarantiaBs: number;
  activo: boolean;
  detalles: ComboDetalleDto[];
}

export interface DetalleCotizacionEspacioDto {
  espacioId: number;
  espacioNombre: string;
  ubicacion: string;
  fechaInicio: string;
  fechaFin: string;
  tiempoBufferMin: number;
  fechaFinConBuffer: string;
  duracionMinutos: number;
  modalidadAplicada: string;
  tarifaReferenciaBs: number;
  subtotalBs: number;
  desgloseTramos: string[];
}

export interface DetalleCotizacionServicioDto {
  servicioId: number;
  nombre: string;
  cantidad: number;
  precioUnitarioBs: number;
  subtotalBs: number;
  incluidoEnCombo: boolean;
  requiereGarantiaExtra: boolean;
}

export interface ResultadoCotizacionDto {
  modo: 'ESPACIO' | 'COMBO';
  zonaHoraria: 'America/La_Paz';
  moneda: 'Bs';
  comboId: number | null;
  comboNombre: string | null;
  fechaInicio: string;
  fechaFin: string;
  fechaFinConBuffer: string;
  esFeriado: boolean;
  esExtensionOrdinaria: boolean;
  esExtensionEspecial: boolean;
  requiereAprobacionAdmin: boolean;
  requiereContrato: boolean;
  detallesEspacios: DetalleCotizacionEspacioDto[];
  detallesServicios: DetalleCotizacionServicioDto[];
  subtotalEspaciosBs: number;
  subtotalServiciosComboBs: number;
  subtotalServiciosExtraBs: number;
  subtotalBrutoBs: number;
  descuentoPorcentaje: number;
  descuentoBs: number;
  totalBs: number;
  adelantoMinimoBs: number;
  montoGarantiaBs: number;
  observaciones: string[];
}

export interface ConflictoReservaBloqueoDto {
  detalleReservaId: number;
  reservaId: number;
  codigoReserva: string;
  estadoReserva: string;
  estadoBloque: string;
  fechaInicio: string;
  fechaFin: string;
  fechaFinConBuffer: string;
  cliente: {
    id: number;
    nombreCompleto: string;
    correo: string;
    telefono: string;
  };
}

export interface BloqueoMantenimientoDto {
  id: number;
  espacioId: number;
  espacioNombre?: string;
  creadoPorId: number;
  creadoPorNombre?: string;
  motivo: string;
  fechaInicio: string;
  fechaFin: string;
  activo: boolean;
}

export interface RespuestaMutacionBloqueoDto {
  mensaje: string;
  bloqueo: BloqueoMantenimientoDto;
  tieneConflictos: boolean;
  conflictosReservas: ConflictoReservaBloqueoDto[];
}

// =========================================================================
// DOMINIO 3: RESERVAS, DISPONIBILIDAD, EXTENSIÓN >00:30 Y PASE QR (SPRINT 3)
// =========================================================================

export interface BloqueOcupadoDisponibilidadDto {
  detalleReservaId: number;
  estadoBloque: string;
  fechaInicio: string;
  fechaFin: string;
  fechaFinConBuffer: string;
  expiraHoldEn: string | null;
}

export interface BloqueoDisponibilidadDto {
  id: number;
  motivo: string;
  fechaInicio: string;
  fechaFin: string;
}

export interface DisponibilidadEspacioDiaDto {
  fecha: string; // YYYY-MM-DD en America/La_Paz
  zonaHoraria: 'America/La_Paz';
  espacioId: number;
  nombre: string;
  ubicacion: string;
  tipoEspacioNombre: string;
  estadoEspacio: string;
  capacidad: number;
  duracionMinimaMin: number;
  tiempoBufferMin: number;
  permiteExtension0030: boolean;
  requiereContrato: boolean;
  horarioOperativo: {
    apertura: string;
    cierreOrdinario: string;
    cierreExtensionOrdinaria: string | null;
  };
  bloquesOcupados: BloqueOcupadoDisponibilidadDto[];
  bloqueosMantenimiento: BloqueoDisponibilidadDto[];
}

export interface ClienteBusquedaDto {
  id: number;
  ciNit: string;
  nombreCompleto: string;
  correo: string;
  telefono: string;
  estado: string;
}

export interface DetalleReservaDto {
  id: number;
  reservaId: number;
  espacioId: number;
  espacioNombre: string;
  espacioUbicacion: string;
  tiempoBufferMin: number;
  fechaInicio: string;
  fechaFin: string;
  fechaFinConBuffer: string;
  estadoBloque: string;
  tarifaAplicadaBs: number;
  subtotalBs: number;
}

export interface ReservaServicioDto {
  id: number;
  reservaId: number;
  servicioId: number;
  servicioNombre: string;
  cantidad: number;
  precioHistoricoBs: number;
  subtotalBs: number;
  estadoDevolucion: string;
}

export interface ReservaDto {
  id: number;
  codigoReserva: string;
  clienteId: number;
  cliente: ClienteBusquedaDto;
  creadoPorId: number;
  creadoPorNombre?: string;
  aprobadoPorId: number | null;
  aprobadoPorNombre?: string | null;
  comboId: number | null;
  comboNombre?: string | null;
  estado: string;
  expiraHoldEn: string | null;
  esExtensionEspecial: boolean;
  requiereContrato: boolean;
  subtotalBs: number;
  descuentoBs: number;
  totalBs: number;
  pagadoBs: number;
  saldoPendienteBs: number;
  adelantoMinimoBs: number;
  montoGarantiaBs: number;
  checkinEn: string | null;
  creadoEn: string;
  detalles: DetalleReservaDto[];
  servicios: ReservaServicioDto[];
}

export interface PaseQrDto {
  reservaId: number;
  codigoReserva: string;
  tokenQr: string;
  qrDataUrl: string;
  estado: string;
  checkinEn: string | null;
  cliente: ClienteBusquedaDto;
  detalles: DetalleReservaDto[];
  servicios: ReservaServicioDto[];
  totalBs: number;
  pagadoBs: number;
  saldoPendienteBs: number;
}

export interface ValidacionQrRecepcionDto {
  reservaId: number;
  codigoReserva: string;
  tokenQr: string;
  estado: string;
  puedeHacerCheckin: boolean;
  motivoEstado: string;
  checkinEn: string | null;
  esExtensionEspecial: boolean;
  requiereContrato: boolean;
  cliente: ClienteBusquedaDto;
  detalles: DetalleReservaDto[];
  servicios: ReservaServicioDto[];
  resumenFinanciero: {
    subtotalBs: number;
    descuentoBs: number;
    totalBs: number;
    pagadoBs: number;
    saldoPendienteBs: number;
  };
}
