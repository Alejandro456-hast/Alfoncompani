import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import {
  EstadoEspacio,
  EstadoUsuario,
  ModalidadTarifa,
  PermisoCodigo,
  RolNombre,
  UbicacionEspacio,
} from '@alfoncompani/shared';

const prisma = new PrismaClient();

function crearHora(horas: number, minutos: number): Date {
  return new Date(Date.UTC(1970, 0, 1, horas, minutos, 0, 0));
}

async function upsertEspacioPorNombre(data: {
  tipoEspacioId: number;
  nombre: string;
  ubicacion: string;
  capacidad: number;
  cantidadBalcones: number;
  tieneCocinaAuxiliar: boolean;
  duracionMinimaMin: number;
  tiempoBufferMin: number;
  montoGarantia: number;
  estado: string;
}) {
  const existente = await prisma.espacio.findFirst({
    where: { nombre: data.nombre },
  });

  if (existente) {
    return prisma.espacio.update({
      where: { id: existente.id },
      data,
    });
  }

  return prisma.espacio.create({ data });
}

async function upsertTarifa(data: {
  espacioId: number;
  modalidad: string;
  diaSemana: number | null;
  esFeriado: boolean;
  horaInicio: Date;
  horaFin: Date;
  precioBs: number;
  vigente: boolean;
}) {
  const existente = await prisma.tarifa.findFirst({
    where: {
      espacioId: data.espacioId,
      modalidad: data.modalidad,
      diaSemana: data.diaSemana,
      esFeriado: data.esFeriado,
      horaInicio: data.horaInicio,
      horaFin: data.horaFin,
    },
  });

  if (existente) {
    return prisma.tarifa.update({
      where: { id: existente.id },
      data: {
        precioBs: data.precioBs,
        vigente: data.vigente,
      },
    });
  }

  return prisma.tarifa.create({ data });
}

async function upsertServicioPorNombre(data: {
  nombre: string;
  stockTotal: number;
  precioUnitarioBs: number;
  requiereGarantiaExtra: boolean;
  activo: boolean;
}) {
  const existente = await prisma.servicioAdicional.findFirst({
    where: { nombre: data.nombre },
  });

  if (existente) {
    return prisma.servicioAdicional.update({
      where: { id: existente.id },
      data,
    });
  }

  return prisma.servicioAdicional.create({ data });
}

async function main() {
  console.log('Iniciando carga de datos iniciales de AlfonCompani...');

  // 1. Roles (4)
  const rolesDefinicion = [
    {
      nombre: RolNombre.ADMIN,
      descripcion: 'Administrador general del complejo con acceso total al sistema',
    },
    {
      nombre: RolNombre.RECEPCION,
      descripcion: 'Operador de recepción, turnos de caja, validación QR y check-in',
    },
    {
      nombre: RolNombre.MANTENIMIENTO,
      descripcion: 'Personal de mantenimiento, bloqueos operativos e inspección de garantías',
    },
    {
      nombre: RolNombre.CLIENTE,
      descripcion: 'Cliente registrado con acceso a sus reservas, pagos QR y contratos',
    },
  ];

  const rolesMap = new Map<string, number>();
  for (const rolDef of rolesDefinicion) {
    const rol = await prisma.rol.upsert({
      where: { nombre: rolDef.nombre },
      update: { descripcion: rolDef.descripcion, activo: true },
      create: { nombre: rolDef.nombre, descripcion: rolDef.descripcion, activo: true },
    });
    rolesMap.set(rol.nombre, rol.id);
  }

  // 2. Permisos granulares
  const permisosDefinicion: Array<{ codigo: PermisoCodigo; modulo: string; descripcion: string }> = [
    { codigo: PermisoCodigo.GESTIONAR_USUARIOS, modulo: 'SEGURIDAD', descripcion: 'Crear y administrar cuentas de usuario, roles y estados' },
    { codigo: PermisoCodigo.GESTIONAR_ROLES, modulo: 'SEGURIDAD', descripcion: 'Consultar roles y modificar asignación de permisos granulares' },
    { codigo: PermisoCodigo.VER_AUDITORIA, modulo: 'AUDITORIA', descripcion: 'Consultar la bitácora inmutable de auditoría' },
    { codigo: PermisoCodigo.GESTIONAR_ESPACIOS, modulo: 'INFRAESTRUCTURA', descripcion: 'Administrar tipos de espacio y espacios físicos' },
    { codigo: PermisoCodigo.GESTIONAR_TARIFAS, modulo: 'INFRAESTRUCTURA', descripcion: 'Administrar tarifas por hora, bloques y extensiones' },
    { codigo: PermisoCodigo.GESTIONAR_SERVICIOS, modulo: 'INFRAESTRUCTURA', descripcion: 'Administrar catálogo y stock de servicios adicionales' },
    { codigo: PermisoCodigo.GESTIONAR_COMBOS, modulo: 'INFRAESTRUCTURA', descripcion: 'Administrar paquetes combo y sus ítems' },
    { codigo: PermisoCodigo.GESTIONAR_BLOQUEOS, modulo: 'INFRAESTRUCTURA', descripcion: 'Crear y levantar bloqueos de mantenimiento' },
    { codigo: PermisoCodigo.CREAR_RESERVA, modulo: 'RESERVAS', descripcion: 'Crear reservas de espacios y paquetes combo' },
    { codigo: PermisoCodigo.VER_RESERVAS_PROPIAS, modulo: 'RESERVAS', descripcion: 'Ver el historial y estado de las reservas propias' },
    { codigo: PermisoCodigo.VER_TODAS_RESERVAS, modulo: 'RESERVAS', descripcion: 'Consultar la agenda completa de reservas del complejo' },
    { codigo: PermisoCodigo.APROBAR_EXTENSION_0030, modulo: 'RESERVAS', descripcion: 'Aprobar o rechazar extensiones extraordinarias >00:30' },
    { codigo: PermisoCodigo.REALIZAR_CHECKIN, modulo: 'RESERVAS', descripcion: 'Validar pase QR y registrar check-in presencial' },
    { codigo: PermisoCodigo.GESTIONAR_CONTRATOS, modulo: 'CONTRATOS', descripcion: 'Emitir contratos privados en PDF y registrar firmas' },
    { codigo: PermisoCodigo.ABRIR_CAJA, modulo: 'FINANZAS', descripcion: 'Abrir turno de caja propio' },
    { codigo: PermisoCodigo.CERRAR_CAJA, modulo: 'FINANZAS', descripcion: 'Cerrar turno de caja y registrar arqueo' },
    { codigo: PermisoCodigo.REGISTRAR_PAGO, modulo: 'FINANZAS', descripcion: 'Registrar pagos presenciales o subir comprobantes QR' },
    { codigo: PermisoCodigo.VALIDAR_PAGO_QR, modulo: 'FINANZAS', descripcion: 'Verificar o rechazar comprobantes de pago QR' },
    { codigo: PermisoCodigo.GESTIONAR_GARANTIAS, modulo: 'FINANZAS', descripcion: 'Recibir, devolver o retener depósitos de garantía' },
    { codigo: PermisoCodigo.INSPECCIONAR_GARANTIAS, modulo: 'FINANZAS', descripcion: 'Registrar actas de inspección de depósitos de garantía' },
    { codigo: PermisoCodigo.GESTIONAR_PROMOCIONES, modulo: 'FINANZAS', descripcion: 'Crear y administrar cupones y promociones' },
    { codigo: PermisoCodigo.REGISTRAR_PENALIZACIONES, modulo: 'CONTROL', descripcion: 'Registrar penalizaciones, strikes y multas' },
    { codigo: PermisoCodigo.VER_REPORTES, modulo: 'REPORTES', descripcion: 'Consultar indicadores KPI y exportar reportes gerenciales' },
  ];

  const permisosMap = new Map<string, number>();
  for (const permDef of permisosDefinicion) {
    const permiso = await prisma.permiso.upsert({
      where: { codigo: permDef.codigo },
      update: { modulo: permDef.modulo, descripcion: permDef.descripcion },
      create: permDef,
    });
    permisosMap.set(permiso.codigo, permiso.id);
  }

  // Asignación rol_permiso
  const matrizRolPermisos: Record<RolNombre, PermisoCodigo[]> = {
    [RolNombre.ADMIN]: Object.values(PermisoCodigo),
    [RolNombre.RECEPCION]: [
      PermisoCodigo.CREAR_RESERVA,
      PermisoCodigo.VER_TODAS_RESERVAS,
      PermisoCodigo.REALIZAR_CHECKIN,
      PermisoCodigo.GESTIONAR_CONTRATOS,
      PermisoCodigo.ABRIR_CAJA,
      PermisoCodigo.CERRAR_CAJA,
      PermisoCodigo.REGISTRAR_PAGO,
      PermisoCodigo.VALIDAR_PAGO_QR,
      PermisoCodigo.GESTIONAR_GARANTIAS,
      PermisoCodigo.REGISTRAR_PENALIZACIONES,
    ],
    [RolNombre.MANTENIMIENTO]: [
      PermisoCodigo.GESTIONAR_BLOQUEOS,
      PermisoCodigo.VER_TODAS_RESERVAS,
      PermisoCodigo.INSPECCIONAR_GARANTIAS,
    ],
    [RolNombre.CLIENTE]: [
      PermisoCodigo.CREAR_RESERVA,
      PermisoCodigo.VER_RESERVAS_PROPIAS,
      PermisoCodigo.REGISTRAR_PAGO,
    ],
  };

  for (const [rolNombre, codigos] of Object.entries(matrizRolPermisos)) {
    const rolId = rolesMap.get(rolNombre)!;
    for (const codigo of codigos) {
      const permisoId = permisosMap.get(codigo)!;
      await prisma.rolPermiso.upsert({
        where: { rolId_permisoId: { rolId, permisoId } },
        update: {},
        create: { rolId, permisoId },
      });
    }
  }

  // 3. Usuarios de prueba (4 — 1 por rol)
  const usuariosDefinicion = [
    {
      rol: RolNombre.ADMIN,
      ciNit: '4829103 LP',
      nombreCompleto: 'Carlos Alfonso Quispe',
      correo: 'admin@alfoncompani.bo',
      telefono: '70123456',
      passwordPlano: 'Admin2026!',
    },
    {
      rol: RolNombre.RECEPCION,
      ciNit: '6134820 LP',
      nombreCompleto: 'Lucía Mamani Condori',
      correo: 'recepcion@alfoncompani.bo',
      telefono: '71234567',
      passwordPlano: 'Recepcion2026!',
    },
    {
      rol: RolNombre.MANTENIMIENTO,
      ciNit: '5291847 LP',
      nombreCompleto: 'Jorge Paredes Rojas',
      correo: 'mantenimiento@alfoncompani.bo',
      telefono: '72345678',
      passwordPlano: 'Mant2026!',
    },
    {
      rol: RolNombre.CLIENTE,
      ciNit: '8492015 LP',
      nombreCompleto: 'María Fernanda Gutiérrez',
      correo: 'cliente@alfoncompani.bo',
      telefono: '76543210',
      passwordPlano: 'Cliente2026!',
    },
  ];

  for (const u of usuariosDefinicion) {
    const passwordHash = await bcrypt.hash(u.passwordPlano, 10);
    await prisma.usuario.upsert({
      where: { correo: u.correo },
      update: {
        rolId: rolesMap.get(u.rol)!,
        ciNit: u.ciNit,
        nombreCompleto: u.nombreCompleto,
        telefono: u.telefono,
        estado: EstadoUsuario.ACTIVO,
      },
      create: {
        rolId: rolesMap.get(u.rol)!,
        ciNit: u.ciNit,
        nombreCompleto: u.nombreCompleto,
        correo: u.correo,
        telefono: u.telefono,
        passwordHash,
        estado: EstadoUsuario.ACTIVO,
      },
    });
  }

  // 4. Tipos de espacio (4) — SPEC.md Sección 5.3
  const tipoSalon = await prisma.tipoEspacio.upsert({
    where: { nombre: 'Salón de Eventos' },
    update: {
      horaCierreDefecto: crearHora(22, 30),
      permiteExtension0030: true,
      bufferDefectoMin: 60,
      requiereContrato: true,
    },
    create: {
      nombre: 'Salón de Eventos',
      horaCierreDefecto: crearHora(22, 30),
      permiteExtension0030: true,
      bufferDefectoMin: 60,
      requiereContrato: true,
    },
  });

  const tipoCocina = await prisma.tipoEspacio.upsert({
    where: { nombre: 'Cocina Principal' },
    update: {
      horaCierreDefecto: crearHora(22, 30),
      permiteExtension0030: true,
      bufferDefectoMin: 45,
      requiereContrato: true,
    },
    create: {
      nombre: 'Cocina Principal',
      horaCierreDefecto: crearHora(22, 30),
      permiteExtension0030: true,
      bufferDefectoMin: 45,
      requiereContrato: true,
    },
  });

  const tipoCancha = await prisma.tipoEspacio.upsert({
    where: { nombre: 'Cancha Competitiva' },
    update: {
      horaCierreDefecto: crearHora(22, 30),
      permiteExtension0030: false,
      bufferDefectoMin: 10,
      requiereContrato: false,
    },
    create: {
      nombre: 'Cancha Competitiva',
      horaCierreDefecto: crearHora(22, 30),
      permiteExtension0030: false,
      bufferDefectoMin: 10,
      requiereContrato: false,
    },
  });

  const tipoPatio = await prisma.tipoEspacio.upsert({
    where: { nombre: 'Patio Multifuncional' },
    update: {
      horaCierreDefecto: crearHora(22, 30),
      permiteExtension0030: false,
      bufferDefectoMin: 10,
      requiereContrato: false,
    },
    create: {
      nombre: 'Patio Multifuncional',
      horaCierreDefecto: crearHora(22, 30),
      permiteExtension0030: false,
      bufferDefectoMin: 10,
      requiereContrato: false,
    },
  });

  // 5. Espacios físicos (8) — SPEC.md Sección 5.4
  const salon1 = await upsertEspacioPorNombre({
    tipoEspacioId: tipoSalon.id,
    nombre: 'Salón 1',
    ubicacion: UbicacionEspacio.INTERIOR,
    capacidad: 120,
    cantidadBalcones: 4,
    tieneCocinaAuxiliar: true,
    duracionMinimaMin: 240,
    tiempoBufferMin: 60,
    montoGarantia: 800,
    estado: EstadoEspacio.DISPONIBLE,
  });

  const salon2 = await upsertEspacioPorNombre({
    tipoEspacioId: tipoSalon.id,
    nombre: 'Salón 2',
    ubicacion: UbicacionEspacio.INTERIOR,
    capacidad: 120,
    cantidadBalcones: 4,
    tieneCocinaAuxiliar: true,
    duracionMinimaMin: 240,
    tiempoBufferMin: 60,
    montoGarantia: 800,
    estado: EstadoEspacio.DISPONIBLE,
  });

  const salon3 = await upsertEspacioPorNombre({
    tipoEspacioId: tipoSalon.id,
    nombre: 'Salón 3',
    ubicacion: UbicacionEspacio.INTERIOR,
    capacidad: 120,
    cantidadBalcones: 4,
    tieneCocinaAuxiliar: true,
    duracionMinimaMin: 240,
    tiempoBufferMin: 60,
    montoGarantia: 800,
    estado: EstadoEspacio.DISPONIBLE,
  });

  const cocinaPrincipal = await upsertEspacioPorNombre({
    tipoEspacioId: tipoCocina.id,
    nombre: 'Cocina Principal',
    ubicacion: UbicacionEspacio.INTERIOR,
    capacidad: 15,
    cantidadBalcones: 0,
    tieneCocinaAuxiliar: false,
    duracionMinimaMin: 240,
    tiempoBufferMin: 45,
    montoGarantia: 300,
    estado: EstadoEspacio.DISPONIBLE,
  });

  const canchaFutbol = await upsertEspacioPorNombre({
    tipoEspacioId: tipoCancha.id,
    nombre: 'Cancha de Fútbol',
    ubicacion: UbicacionEspacio.EXTERIOR,
    capacidad: 22,
    cantidadBalcones: 0,
    tieneCocinaAuxiliar: false,
    duracionMinimaMin: 60,
    tiempoBufferMin: 10,
    montoGarantia: 0,
    estado: EstadoEspacio.DISPONIBLE,
  });

  const canchaBasquet = await upsertEspacioPorNombre({
    tipoEspacioId: tipoCancha.id,
    nombre: 'Cancha de Básquetbol',
    ubicacion: UbicacionEspacio.EXTERIOR,
    capacidad: 14,
    cantidadBalcones: 0,
    tieneCocinaAuxiliar: false,
    duracionMinimaMin: 60,
    tiempoBufferMin: 10,
    montoGarantia: 0,
    estado: EstadoEspacio.DISPONIBLE,
  });

  const canchaVoley = await upsertEspacioPorNombre({
    tipoEspacioId: tipoCancha.id,
    nombre: 'Cancha de Voleibol',
    ubicacion: UbicacionEspacio.EXTERIOR,
    capacidad: 14,
    cantidadBalcones: 0,
    tieneCocinaAuxiliar: false,
    duracionMinimaMin: 60,
    tiempoBufferMin: 10,
    montoGarantia: 0,
    estado: EstadoEspacio.DISPONIBLE,
  });

  const patioMulti = await upsertEspacioPorNombre({
    tipoEspacioId: tipoPatio.id,
    nombre: 'Patio Multifuncional',
    ubicacion: UbicacionEspacio.EXTERIOR,
    capacidad: 40,
    cantidadBalcones: 0,
    tieneCocinaAuxiliar: false,
    duracionMinimaMin: 60,
    tiempoBufferMin: 10,
    montoGarantia: 0,
    estado: EstadoEspacio.DISPONIBLE,
  });

  // 6. Tarifas exactas en Bs — SPEC.md Sección 5.5
  for (const salon of [salon1, salon2, salon3]) {
    // Bloque diurno 6h (08:00–17:00) = 2600 Bs
    await upsertTarifa({
      espacioId: salon.id,
      modalidad: ModalidadTarifa.BLOQUE_6H,
      diaSemana: null,
      esFeriado: false,
      horaInicio: crearHora(8, 0),
      horaFin: crearHora(17, 0),
      precioBs: 2600,
      vigente: true,
    });
    // Bloque nocturno 6h (17:00–00:30) = 3200 Bs
    await upsertTarifa({
      espacioId: salon.id,
      modalidad: ModalidadTarifa.BLOQUE_6H,
      diaSemana: null,
      esFeriado: false,
      horaInicio: crearHora(17, 0),
      horaFin: crearHora(0, 30),
      precioBs: 3200,
      vigente: true,
    });
    // Por hora lun–jue mín. 4h = 500 Bs/h (1=Lun, 2=Mar, 3=Mié, 4=Jue)
    for (const dia of [1, 2, 3, 4]) {
      await upsertTarifa({
        espacioId: salon.id,
        modalidad: ModalidadTarifa.POR_HORA,
        diaSemana: dia,
        esFeriado: false,
        horaInicio: crearHora(8, 0),
        horaFin: crearHora(22, 30),
        precioBs: 500,
        vigente: true,
      });
    }
    // Extensión ordinaria 22:30–00:30 = 450 Bs/h
    await upsertTarifa({
      espacioId: salon.id,
      modalidad: ModalidadTarifa.POR_HORA,
      diaSemana: null,
      esFeriado: false,
      horaInicio: crearHora(22, 30),
      horaFin: crearHora(0, 30),
      precioBs: 450,
      vigente: true,
    });
    // Extensión extraordinaria >00:30 = 600 Bs/h
    await upsertTarifa({
      espacioId: salon.id,
      modalidad: ModalidadTarifa.EXTRA_0030,
      diaSemana: null,
      esFeriado: false,
      horaInicio: crearHora(0, 30),
      horaFin: crearHora(6, 0),
      precioBs: 600,
      vigente: true,
    });
  }

  // Cocina Principal: 450 Bs por jornada de evento (BLOQUE_6H)
  await upsertTarifa({
    espacioId: cocinaPrincipal.id,
    modalidad: ModalidadTarifa.BLOQUE_6H,
    diaSemana: null,
    esFeriado: false,
    horaInicio: crearHora(8, 0),
    horaFin: crearHora(0, 30),
    precioBs: 450,
    vigente: true,
  });

  // Espacios exteriores (diurno 08:00–18:00 y nocturno 18:00–22:30)
  const tarifasExteriores = [
    { espacioId: canchaFutbol.id, diurno: 150, nocturno: 190 },
    { espacioId: canchaBasquet.id, diurno: 90, nocturno: 120 },
    { espacioId: canchaVoley.id, diurno: 80, nocturno: 110 },
    { espacioId: patioMulti.id, diurno: 70, nocturno: 95 },
  ];

  for (const t of tarifasExteriores) {
    await upsertTarifa({
      espacioId: t.espacioId,
      modalidad: ModalidadTarifa.POR_HORA,
      diaSemana: null,
      esFeriado: false,
      horaInicio: crearHora(8, 0),
      horaFin: crearHora(18, 0),
      precioBs: t.diurno,
      vigente: true,
    });
    await upsertTarifa({
      espacioId: t.espacioId,
      modalidad: ModalidadTarifa.POR_HORA,
      diaSemana: null,
      esFeriado: false,
      horaInicio: crearHora(18, 0),
      horaFin: crearHora(22, 30),
      precioBs: t.nocturno,
      vigente: true,
    });
  }

  // 7. Servicios adicionales — SPEC.md Sección 5.6
  const serviciosDefinicion = [
    { nombre: 'Balón de Fútbol', stockTotal: 6, precioUnitarioBs: 20, requiereGarantiaExtra: false, activo: true },
    { nombre: 'Balón de Básquetbol', stockTotal: 6, precioUnitarioBs: 20, requiereGarantiaExtra: false, activo: true },
    { nombre: 'Balón de Voleibol', stockTotal: 6, precioUnitarioBs: 20, requiereGarantiaExtra: false, activo: true },
    { nombre: 'Juego de Chalecos Deportivos', stockTotal: 4, precioUnitarioBs: 25, requiereGarantiaExtra: false, activo: true },
    { nombre: 'Equipo de Sonido', stockTotal: 3, precioUnitarioBs: 350, requiereGarantiaExtra: true, activo: true },
    { nombre: 'Mesa Adicional', stockTotal: 40, precioUnitarioBs: 25, requiereGarantiaExtra: false, activo: true },
    { nombre: 'Silla Adicional', stockTotal: 250, precioUnitarioBs: 8, requiereGarantiaExtra: false, activo: true },
  ];

  for (const s of serviciosDefinicion) {
    await upsertServicioPorNombre(s);
  }

  // 8. Paquete Combo ejemplo — SPEC.md Sección 5.6
  // "Salón 1 + Cocina Principal + 2h Cancha de Fútbol" con 10 % descuento y garantía 1000 Bs
  const nombreCombo = 'Salón 1 + Cocina Principal + 2h Cancha de Fútbol';
  let combo = await prisma.paqueteCombo.findFirst({
    where: { nombre: nombreCombo },
  });

  if (combo) {
    combo = await prisma.paqueteCombo.update({
      where: { id: combo.id },
      data: {
        descripcion:
          'Combo integral de evento y deporte: Salón 1 (6h) + Cocina Principal (6h) + 2 horas de Cancha de Fútbol con 10 % de descuento.',
        descuentoPorcentaje: 10,
        duracionHoras: 6,
        montoGarantiaBs: 1000,
        activo: true,
      },
    });
  } else {
    combo = await prisma.paqueteCombo.create({
      data: {
        nombre: nombreCombo,
        descripcion:
          'Combo integral de evento y deporte: Salón 1 (6h) + Cocina Principal (6h) + 2 horas de Cancha de Fútbol con 10 % de descuento.',
        descuentoPorcentaje: 10,
        duracionHoras: 6,
        montoGarantiaBs: 1000,
        activo: true,
      },
    });
  }

  // Detalles del combo cumpliendo chk_combo_item_excluyente (solo espacioId != null)
  const itemsCombo = [
    { espacioId: salon1.id, cantidad: 1, horasIncluidas: 6 },
    { espacioId: cocinaPrincipal.id, cantidad: 1, horasIncluidas: 6 },
    { espacioId: canchaFutbol.id, cantidad: 1, horasIncluidas: 2 },
  ];

  for (const item of itemsCombo) {
    const detalleExistente = await prisma.comboDetalle.findFirst({
      where: { comboId: combo.id, espacioId: item.espacioId },
    });
    if (detalleExistente) {
      await prisma.comboDetalle.update({
        where: { id: detalleExistente.id },
        data: {
          cantidad: item.cantidad,
          horasIncluidas: item.horasIncluidas,
        },
      });
    } else {
      await prisma.comboDetalle.create({
        data: {
          comboId: combo.id,
          espacioId: item.espacioId,
          servicioId: null,
          cantidad: item.cantidad,
          horasIncluidas: item.horasIncluidas,
        },
      });
    }
  }

  console.log('Seed de AlfonCompani completado correctamente.');
  console.log(
    `Resumen: 4 roles, ${permisosDefinicion.length} permisos, 4 usuarios, 4 tipos de espacio, 8 espacios, 33 tarifas, ${serviciosDefinicion.length} servicios adicionales, 1 combo.`,
  );
}

main()
  .catch((error) => {
    console.error('Error al ejecutar el seed de AlfonCompani:', error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
