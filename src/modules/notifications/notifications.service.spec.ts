import { describe, expect, it, jest } from '@jest/globals';
import { NotFoundException } from '@nestjs/common';
import { NotificationsService } from './notifications.service';
import { PrismaService } from '../../database/prisma.service';

describe('NotificationsService', () => {
  const now = new Date('2026-11-10T10:00:00Z');
  function setup() {
    const db = {
      registration: { findMany: jest.fn(async () => [{ id: 'r1', createdAt: now, cancelledAt: null, action: { title: 'Oficina', event: { title: 'Semana' } } }]) },
      certificate: { findMany: jest.fn(async () => [{ id: 'c1', issuedAt: now, event: { title: 'Semana' } }]) },
      notificationRead: {
        findMany: jest.fn(async () => [{ key: 'certificate:c1' }]),
        upsert: jest.fn(async () => ({})),
        createMany: jest.fn(async () => ({ count: 1 })),
      },
    };
    return { db, service: new NotificationsService(db as unknown as PrismaService) };
  }
  it('lista apenas dados do usuário e mostra o estado de leitura', async () => {
    const { service, db } = setup();
    const result = await service.list('u1');
    expect(db.registration.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 'u1' } }));
    expect(db.certificate.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 'u1', revokedAt: null } }));
    expect(db.notificationRead.findMany).toHaveBeenCalledWith({
      where: { userId: 'u1', key: { in: ['registration-created:r1', 'certificate:c1'] } }, select: { key: true },
    });
    expect(result).toEqual(expect.arrayContaining([expect.objectContaining({ key: 'certificate:c1', read: true }), expect.objectContaining({ key: 'registration-created:r1', read: false })]));
  });
  it('só permite marcar uma notificação pertencente ao usuário', async () => {
    const { service, db } = setup();
    await expect(service.markRead('u1', 'certificate:outro')).rejects.toThrow(NotFoundException);
    expect(db.notificationRead.upsert).not.toHaveBeenCalled();
    await service.markRead('u1', 'certificate:c1');
    expect(db.notificationRead.upsert).toHaveBeenCalledWith(expect.objectContaining({ create: { userId: 'u1', key: 'certificate:c1' } }));
  });
  it('marca em lote apenas os avisos ainda não lidos do usuário autenticado', async () => {
    const { service, db } = setup();
    await expect(service.markAllRead('u1')).resolves.toEqual({ count: 1 });
    expect(db.notificationRead.createMany).toHaveBeenCalledWith({
      data: [{ userId: 'u1', key: 'registration-created:r1' }],
      skipDuplicates: true,
    });
    db.notificationRead.createMany.mockClear();
    db.notificationRead.findMany.mockResolvedValue([{ key: 'certificate:c1' }, { key: 'registration-created:r1' }]);
    await expect(service.markAllRead('u1')).resolves.toEqual({ count: 0 });
    expect(db.notificationRead.createMany).not.toHaveBeenCalled();
  });
});
