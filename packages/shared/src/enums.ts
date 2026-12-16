export enum RolNombre {
  ADMIN = 'ADMIN',
  RECEPCION = 'RECEPCION',
  MANTENIMIENTO = 'MANTENIMIENTO',
  CLIENTE = 'CLIENTE',
}

export enum EstadoUsuario {
  ACTIVO = 'ACTIVO',
  RESTRINGIDO = 'RESTRINGIDO',
  INACTIVO = 'INACTIVO',
}

export enum UbicacionEspacio {
  INTERIOR = 'INTERIOR',
  EXTERIOR = 'EXTERIOR',
}

export enum EstadoEspacio {
  DISPONIBLE = 'DISPONIBLE',
  MANTENIMIENTO = 'MANTENIMIENTO',
  INACTIVO = 'INACTIVO',
}

export enum ModalidadTarifa {
  POR_HORA = 'POR_HORA',
  BLOQUE_6H = 'BLOQUE_6H',
  EXTRA_0030 = 'EXTRA_0030',
}

export enum EstadoReserva {
  HOLD = 'HOLD',
  PEND_APROB_ADMIN = 'PEND_APROB_ADMIN',
  CONFIRMADA = 'CONFIRMADA',
  EN_CURSO = 'EN_CURSO',
  COMPLETADA = 'COMPLETADA',
  CANCELADA = 'CANCELADA',
  EXPIRADA = 'EXPIRADA',
  NO_SHOW = 'NO_SHOW',
}

export enum EstadoDevolucionServicio {
  PENDIENTE = 'PENDIENTE',
  DEVUELTO = 'DEVUELTO',
  DANADO = 'DANADO',
}

export enum EstadoFirmaContrato {
  PENDIENTE = 'PENDIENTE',
  FIRMADO = 'FIRMADO',
  ANULADO = 'ANULADO',
}

export enum EstadoTurnoCaja {
  ABIERTO = 'ABIERTO',
  CERRADO = 'CERRADO',
}

export enum TipoPago {
  ADELANTO_50 = 'ADELANTO_50',
  SALDO = 'SALDO',
  TOTAL = 'TOTAL',
  REEMBOLSO = 'REEMBOLSO',
}

export enum MetodoPago {
  QR = 'QR',
  EFECTIVO = 'EFECTIVO',
  TRANSFERENCIA = 'TRANSFERENCIA',
}

export enum EstadoPago {
  PENDIENTE = 'PENDIENTE',
  VERIFICADO = 'VERIFICADO',
  RECHAZADO = 'RECHAZADO',
}

export enum EstadoGarantia {
  PENDIENTE = 'PENDIENTE',
  RECIBIDA = 'RECIBIDA',
  DEVUELTA = 'DEVUELTA',
  RETENIDA_PARCIAL = 'RETENIDA_PARCIAL',
  RETENIDA_TOTAL = 'RETENIDA_TOTAL',
}

export enum TipoDescuento {
  PORCENTAJE = 'PORCENTAJE',
  MONTO_FIJO = 'MONTO_FIJO',
}

export enum MotivoPenalizacion {
  NO_SHOW = 'NO_SHOW',
  CANCELACION_TARDIA = 'CANCELACION_TARDIA',
  EXCESO_HORARIO = 'EXCESO_HORARIO',
  DANO = 'DANO',
}

export enum CanalNotificacion {
  CORREO = 'CORREO',
  WHATSAPP_LINK = 'WHATSAPP_LINK',
  SISTEMA = 'SISTEMA',
}

export enum TipoNotificacion {
  CONFIRMACION = 'CONFIRMACION',
  RECORDATORIO = 'RECORDATORIO',
  APROBACION_0030 = 'APROBACION_0030',
  EXPIRACION = 'EXPIRACION',
}

export enum EstadoEnvioNotificacion {
  PENDIENTE = 'PENDIENTE',
  ENVIADA = 'ENVIADA',
  FALLIDA = 'FALLIDA',
}

export enum PermisoCodigo {
  GESTIONAR_USUARIOS = 'gestionar_usuarios',
  GESTIONAR_ROLES = 'gestionar_roles',
  VER_AUDITORIA = 'ver_auditoria',
  GESTIONAR_ESPACIOS = 'gestionar_espacios',
  GESTIONAR_TARIFAS = 'gestionar_tarifas',
  GESTIONAR_SERVICIOS = 'gestionar_servicios',
  GESTIONAR_COMBOS = 'gestionar_combos',
  GESTIONAR_BLOQUEOS = 'gestionar_bloqueos',
  CREAR_RESERVA = 'crear_reserva',
  VER_RESERVAS_PROPIAS = 'ver_reservas_propias',
  VER_TODAS_RESERVAS = 'ver_todas_reservas',
  APROBAR_EXTENSION_0030 = 'aprobar_extension_0030',
  REALIZAR_CHECKIN = 'realizar_checkin',
  GESTIONAR_CONTRATOS = 'gestionar_contratos',
  ABRIR_CAJA = 'abrir_caja',
  CERRAR_CAJA = 'cerrar_caja',
  REGISTRAR_PAGO = 'registrar_pago',
  VALIDAR_PAGO_QR = 'validar_pago_qr',
  GESTIONAR_GARANTIAS = 'gestionar_garantias',
  INSPECCIONAR_GARANTIAS = 'inspeccionar_garantias',
  GESTIONAR_PROMOCIONES = 'gestionar_promociones',
  REGISTRAR_PENALIZACIONES = 'registrar_penalizaciones',
  VER_REPORTES = 'ver_reportes',
}
