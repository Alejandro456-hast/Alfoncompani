import { BadRequestException, NotFoundException } from '@nestjs/common';
import { AuditoriaService } from './auditoria.service';
import type { PrismaService } from '../prisma/prisma.service';

describe('AuditoriaService (Pruebas Unitarias)', () => {
  let service: AuditoriaService;
  let prismaMock: {
    bitacoraAuditoria: {
      create: jest.Mock;
      findMany: jest.Mock;
      count: jest.Mock;
      findUnique: jest.Mock;
    };
  };

  beforeEach(() => {
    prismaMock = {
      bitacoraAuditoria: {
        create: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
        findUnique: jest.fn(),
      },
    };
    service = new AuditoriaService(prismaMock as unknown as PrismaService);
  });

  it('debe sanitizar campos sensibles y serializar BigInt a string al registrar', async () => {
    const ahora = new Date('2026-05-01T14:00:00.000Z');
    prismaMock.bitacoraAuditoria.create.mockResolvedValue({
      id: BigInt('9007199254740993'),
      usuarioId: 1,
      accion: 'LOGIN',
      entidad: 'auth',
      registroId: '1',
      datosAnteriores: null,
      datosNuevos: { correo: 'admin@alfoncompani.bo' },
      ipOrigen: '127.0.0.1',
      creadoEn: ahora,
      usuario: {
        id: 1,
        nombreCompleto: 'Carlos Alfonso Quispe',
        correo: 'admin@alfoncompani.bo',
      },
    });

    const resultado = await service.registrar({
      usuarioId: 1,
      accion: 'LOGIN',
      entidad: 'auth',
      registroId: 1,
      datosNuevos: {
        correo: 'admin@alfoncompani.bo',
        password: 'NoDebeGuardarse123',
        passwordHash: '$2b$10$hash',
        accessToken: 'jwt-secreto',
      },
      ipOrigen: '127.0.0.1',
    });

    const llamada = prismaMock.bitacoraAuditoria.create.mock.calls[0][0];
    expect(llamada.data.datosNuevos).toEqual({
      correo: 'admin@alfoncompani.bo',
    });
    expect(llamada.data.datosNuevos).not.toHaveProperty('password');
    expect(llamada.data.datosNuevos).not.toHaveProperty('passwordHash');
    expect(llamada.data.datosNuevos).not.toHaveProperty('accessToken');

    expect(typeof resultado.id).toBe('string');
    expect(resultado.id).toBe('9007199254740993');
    expect(() => JSON.stringify(resultado)).not.toThrow();
  });

  it('debe rechazar un ID no numérico en obtenerPorId', async () => {
    await expect(service.obtenerPorId('abc-invalido')).rejects.toThrow(
      BadRequestException,
    );
  });

  it('debe lanzar NotFoundException si el registro de auditoría no existe', async () => {
    prismaMock.bitacoraAuditoria.findUnique.mockResolvedValue(null);
    await expect(service.obtenerPorId('999999')).rejects.toThrow(
      NotFoundException,
    );
  });
});
