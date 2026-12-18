import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  EstadoPago,
  EstadoTurnoCaja,
  MetodoPago,
  PermisoCodigo,
  RolNombre,
  TipoPago,
  type TurnoCajaDto,
} from '@alfoncompani/shared';
import { AuditoriaService } from '../auditoria/auditoria.service';
import type { UsuarioAutenticado } from '../auth/interfaces/usuario-autenticado.interface';
import { redondearBs } from '../infraestructura/utils/tiempo-lapaz.util';
import { PrismaService } from '../prisma/prisma.service';
import type { AbrirTurnoCajaDto, CerrarTurnoCajaDto } from './dto/caja.dto';
import { calcularArqueoTurno } from './reglas-financieras.util';

@Injectable()
export class CajaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoriaService: AuditoriaService,
  ) {}

  async abrirTurno(
    dto: AbrirTurnoCajaDto,
    actor: UsuarioAutenticado,
    ipOrigen?: string | null,
  ): Promise<TurnoCajaDto> {
    const montoInicial = redondearBs(dto.montoInicialBs);

    try {
      const creado = await this.prisma.turnoCaja.create({
        data: {
          operadorId: actor.id,
          montoInicialBs: montoInicial,
          totalEfectivoEsperado: montoInicial,
          totalQrEsperado: 0,
          estado: EstadoTurnoCaja.ABIERTO,
        },
      });

      await this.auditoriaService.registrar({
        usuarioId: actor.id,
        accion: 'ABRIR_TURNO_CAJA',
        entidad: 'turnos_caja',
        registroId: creado.id,
        datosNuevos: {
          operadorId: actor.id,
          montoInicialBs: montoInicial,
          estado: EstadoTurnoCaja.ABIERTO,
        },
        ipOrigen: ipOrigen ?? null,
      });

      return this.hidratarYCalcularTurno(creado.id);
    } catch (error) {
      const esDuplicado =
        (error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002') ||
        (error instanceof Error &&
          (error.message.includes('23505') ||
            error.message.includes('uq_turno_abierto_por_operador')));

      if (esDuplicado) {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          codigoPg: '23505',
          message:
            'El operador ya tiene un turno de caja ABIERTO. Debe cerrarlo antes de abrir un nuevo turno (RN-07).',
        });
      }
      throw error;
    }
  }

  async consultarTurnoActual(
    actor: UsuarioAutenticado,
  ): Promise<{ abierto: boolean; turno: TurnoCajaDto | null }> {
    const turno = await this.prisma.turnoCaja.findFirst({
      where: {
        operadorId: actor.id,
        estado: EstadoTurnoCaja.ABIERTO,
      },
      orderBy: { id: 'desc' },
    });

    if (!turno) {
      return { abierto: false, turno: null };
    }

    const dto = await this.hidratarYCalcularTurno(turno.id);
    return { abierto: true, turno: dto };
  }

  async cerrarTurno(
    dto: CerrarTurnoCajaDto,
    actor: UsuarioAutenticado,
    ipOrigen?: string | null,
  ): Promise<TurnoCajaDto> {
    const turnoAbierto = await this.prisma.turnoCaja.findFirst({
      where: {
        operadorId: actor.id,
        estado: EstadoTurnoCaja.ABIERTO,
      },
    });

    if (!turnoAbierto) {
      throw new BadRequestException(
        'No posee ningún turno de caja ABIERTO para cerrar.',
      );
    }

    const resumenPrevio = await this.hidratarYCalcularTurno(turnoAbierto.id);
    const montoContado = redondearBs(dto.montoContadoBs);
    const diferenciaBs = redondearBs(
      montoContado - resumenPrevio.totalEfectivoEsperado,
    );
    const fechaCierre = new Date();

    await this.prisma.turnoCaja.update({
      where: { id: turnoAbierto.id },
      data: {
        estado: EstadoTurnoCaja.CERRADO,
        fechaCierre,
        totalEfectivoEsperado: resumenPrevio.totalEfectivoEsperado,
        totalQrEsperado: resumenPrevio.totalQrEsperado,
        totalRealDeclarado: montoContado,
        diferenciaBs,
      },
    });

    await this.auditoriaService.registrar({
      usuarioId: actor.id,
      accion: 'CERRAR_TURNO_CAJA',
      entidad: 'turnos_caja',
      registroId: turnoAbierto.id,
      datosAnteriores: {
        estado: EstadoTurnoCaja.ABIERTO,
        montoInicialBs: resumenPrevio.montoInicialBs,
      },
      datosNuevos: {
        estado: EstadoTurnoCaja.CERRADO,
        totalEfectivoEsperado: resumenPrevio.totalEfectivoEsperado,
        totalQrEsperado: resumenPrevio.totalQrEsperado,
        totalRealDeclarado: montoContado,
        diferenciaBs,
        observaciones: dto.observaciones ?? null,
      },
      ipOrigen: ipOrigen ?? null,
    });

    return this.hidratarYCalcularTurno(turnoAbierto.id);
  }

  async listarTurnos(actor: UsuarioAutenticado): Promise<TurnoCajaDto[]> {
    const esAdmin =
      actor.rol === RolNombre.ADMIN ||
      actor.permisos.includes(PermisoCodigo.GESTIONAR_USUARIOS);

    const turnos = await this.prisma.turnoCaja.findMany({
      where: esAdmin ? {} : { operadorId: actor.id },
      orderBy: { id: 'desc' },
      take: 40,
    });

    const resultados: TurnoCajaDto[] = [];
    for (const t of turnos) {
      resultados.push(await this.hidratarYCalcularTurno(t.id));
    }
    return resultados;
  }

  async obtenerTurnoAbiertoObligatorio(
    operadorId: number,
    tx?: Prisma.TransactionClient,
  ) {
    const clienteDb = tx ?? this.prisma;
    const turno = await clienteDb.turnoCaja.findFirst({
      where: {
        operadorId,
        estado: EstadoTurnoCaja.ABIERTO,
      },
    });

    if (!turno) {
      throw new ConflictException(
        'Operación en efectivo rechazada (RN-07): el operador autenticado debe abrir un turno de caja antes de cobrar o devolver efectivo.',
      );
    }

    return turno;
  }

  async obtenerTurnoAbiertoOpcional(
    operadorId: number,
    tx?: Prisma.TransactionClient,
  ) {
    const clienteDb = tx ?? this.prisma;
    return clienteDb.turnoCaja.findFirst({
      where: {
        operadorId,
        estado: EstadoTurnoCaja.ABIERTO,
      },
    });
  }

  async sincronizarEsperadosTurno(
    turnoId: number,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    const resumen = await this.hidratarYCalcularTurno(turnoId, tx);
    const clienteDb = tx ?? this.prisma;
    await clienteDb.turnoCaja.update({
      where: { id: turnoId },
      data: {
        totalEfectivoEsperado: resumen.totalEfectivoEsperado,
        totalQrEsperado: resumen.totalQrEsperado,
      },
    });
  }

  async hidratarYCalcularTurno(
    turnoId: number,
    tx?: Prisma.TransactionClient,
  ): Promise<TurnoCajaDto> {
    const clienteDb = tx ?? this.prisma;
    const turno = await clienteDb.turnoCaja.findUniqueOrThrow({
      where: { id: turnoId },
      include: {
        operador: {
          select: { id: true, nombreCompleto: true },
        },
        pagos: {
          where: { estado: EstadoPago.VERIFICADO },
        },
        garantias: true,
      },
    });

    let cobrosEfectivoBs = 0;
    let cobrosQrTransferenciaBs = 0;

    for (const p of turno.pagos) {
      const monto = Number(p.montoBs);
      const signo = p.tipoPago === TipoPago.REEMBOLSO ? -1 : 1;
      if (p.metodo === MetodoPago.EFECTIVO) {
        cobrosEfectivoBs = redondearBs(cobrosEfectivoBs + signo * monto);
      } else {
        cobrosQrTransferenciaBs = redondearBs(
          cobrosQrTransferenciaBs + signo * monto,
        );
      }
    }

    // Garantías recibidas en EFECTIVO en este turno (depositos_garantia.turnoCajaId solo se asigna en recepciones EFECTIVO y nunca se sobrescribe al liquidar)
    const garantiasEfectivoRecibidasBs = redondearBs(
      turno.garantias.reduce((acc, g) => acc + Number(g.montoRecibidoBs), 0),
    );

    // Devoluciones de garantía entregadas en EFECTIVO durante ESTE turno (soporta devoluciones en el mismo turno o en turnos posteriores)
    const bitacorasDevolucion = await clienteDb.bitacoraAuditoria.findMany({
      where: {
        entidad: 'depositos_garantia',
        accion: 'LIQUIDAR_GARANTIA',
        datosNuevos: {
          path: ['turnoCajaDevolucionId'],
          equals: turno.id,
        },
      },
      select: {
        datosNuevos: true,
      },
    });

    let devolucionesGarantiaEfectivoBs = 0;
    for (const b of bitacorasDevolucion) {
      const datos = (b.datosNuevos ?? {}) as Record<string, unknown>;
      if (
        datos.metodoDevolucion === MetodoPago.EFECTIVO &&
        typeof datos.montoDevueltoBs === 'number'
      ) {
        devolucionesGarantiaEfectivoBs = redondearBs(
          devolucionesGarantiaEfectivoBs + datos.montoDevueltoBs,
        );
      }
    }

    const montoInicialBs = redondearBs(Number(turno.montoInicialBs));
    const montoContadoBs =
      turno.totalRealDeclarado !== null
        ? redondearBs(Number(turno.totalRealDeclarado))
        : null;

    const arqueo = calcularArqueoTurno({
      montoInicialBs,
      cobrosEfectivoBs,
      cobrosQrTransferenciaBs,
      garantiasEfectivoRecibidasBs,
      devolucionesGarantiaEfectivoBs,
      montoContadoBs,
    });

    return {
      id: turno.id,
      operadorId: turno.operadorId,
      operadorNombre: turno.operador.nombreCompleto,
      fechaApertura: turno.fechaApertura.toISOString(),
      fechaCierre: turno.fechaCierre ? turno.fechaCierre.toISOString() : null,
      montoInicialBs,
      cobrosEfectivoBs,
      cobrosQrTransferenciaBs,
      garantiasEfectivoRecibidasBs,
      devolucionesGarantiaEfectivoBs,
      totalEfectivoEsperado: arqueo.totalEfectivoEsperado,
      totalQrEsperado: arqueo.totalQrEsperado,
      totalRealDeclarado: montoContadoBs,
      diferenciaBs:
        turno.diferenciaBs !== null
          ? redondearBs(Number(turno.diferenciaBs))
          : arqueo.diferenciaBs,
      estado: turno.estado,
      cantidadTransacciones:
        turno.pagos.length + turno.garantias.length + bitacorasDevolucion.length,
    };
  }
}
