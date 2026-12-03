import { describe, expect, it, jest } from '@jest/globals';
import { ForbiddenException } from '@nestjs/common';
import { UserRole } from '../../../generated/prisma/client';
import { PrismaService } from '../../../database/prisma.service';
import { DashboardService } from '../dashboard.service';

describe('DashboardService', () => {
  const service = new DashboardService({} as PrismaService);

  it('rejects a profile without administrative dashboard access', async () => {
    await expect(
      service.getOverview({ id: 'user-1', role: UserRole.ALUNO }, {}),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects an inverted date interval before querying the database', async () => {
    await expect(
      service.getOverview(
        { id: 'admin-1', role: UserRole.ADMIN },
        { startDateFrom: '2026-10-10', startDateTo: '2026-10-01' },
      ),
    ).rejects.toThrow('A data inicial deve ser anterior ou igual à data final.');
  });

  it('scopes the overview to the organizer and aggregates unique participants by month', async () => {
    const now = new Date();
    const prisma = {
      event: { findMany: jest.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: 'e1', title: 'Evento', totalCapacity: null, actions: [{ capacity: 10, _count: { registrations: 2 } }] }]) },
      registration: { findMany: jest.fn().mockResolvedValueOnce([{ userId: 'u1', createdAt: now }, { userId: 'u1', createdAt: now }]).mockResolvedValueOnce([]) },
      presence: { findMany: jest.fn().mockResolvedValueOnce([{ registeredAt: now, registration: { userId: 'u1' } }]).mockResolvedValueOnce([]) },
    };
    const dashboard = new DashboardService(prisma as unknown as PrismaService);
    const result = await dashboard.getSummary({ id: 'organizer-1', role: UserRole.ORGANIZADOR });
    expect(prisma.event.findMany.mock.calls[0][0].where.organizerId).toBe('organizer-1');
    expect(result.events[0]).toMatchObject({ capacity: 10, registrations: 2 });
    expect(result.trend.at(-1)).toMatchObject({ registrations: 1, presences: 1 });
  });

  it('consolida inscrições, frequências e certificados apenas no escopo selecionado', async () => {
    const when = new Date();
    const registrationCount = jest.fn().mockReturnValueOnce(4).mockReturnValueOnce(3);
    const certificateCount = jest.fn()
      .mockReturnValueOnce(3).mockReturnValueOnce(2).mockReturnValueOnce(0).mockReturnValueOnce(2);
    const prisma = {
      event: { count: async () => 1, groupBy: async () => [{ status: 'PUBLICADO', _count: { _all: 1 } }] },
      action: { count: async () => 1, groupBy: async () => [{ status: 'ATIVA', _count: { _all: 1 } }] },
      registration: {
        count: registrationCount,
        findMany: jest.fn().mockReturnValueOnce([{ userId: 'p1' }, { userId: 'p2' }])
          .mockReturnValueOnce([{ createdAt: when }, { createdAt: when }]),
      },
      certificate: { count: certificateCount },
    };
    const dashboard = new DashboardService(prisma as unknown as PrismaService);
    const overview = await dashboard.getOverview(
      { id: 'prof-1', role: UserRole.PROFESSOR },
      { eventId: 'evento-1', actionId: 'acao-1', startDateFrom: '2026-01-01' },
    );
    expect(overview.totals).toEqual({
      events: 1, actions: 1, activeRegistrations: 4, uniqueParticipants: 2,
      presentRegistrations: 3, absentRegistrations: 1, attendanceRate: 75,
      certificatesIssued: 3, certificatesValid: 2, certificatesConsolidated: 0, certificatesLegacy: 2,
    });
    expect(overview.eventStatuses).toEqual([{ status: 'PUBLICADO', count: 1 }]);
    expect(overview.registrationTrend.at(-1)?.registrations).toBe(2);
    expect(registrationCount).toHaveBeenNthCalledWith(2, { where: {
      status: 'ACTIVE', presence: { isNot: null },
      action: { is: { id: 'acao-1', event: { is: expect.objectContaining({ id: 'evento-1', organizerId: 'prof-1' }) } } },
    } });
    expect(certificateCount).toHaveBeenNthCalledWith(2, {
      where: expect.objectContaining({ actionId: 'acao-1', scope: 'ACTION', revokedAt: null }),
    });
  });

  it('calcula ocupação por ação e mantém resultados zerados para ações sem inscrições', async () => {
    const baseline = { eventId: 'evento-1', event: { title: 'Semana do IFCE' }, startDate: new Date(), durationMinutes: 60, status: 'ATIVA' };
    const findMany = jest.fn(async () => [
      { ...baseline, id: 'acao-1', title: 'Oficina', capacity: 4 },
      { ...baseline, id: 'acao-2', title: 'Palestra', capacity: 0 },
    ]);
    const groupBy = jest.fn().mockReturnValueOnce([{ actionId: 'acao-1', _count: { _all: 3 } }])
      .mockReturnValueOnce([{ actionId: 'acao-1', _count: { _all: 2 } }]);
    const dashboard = new DashboardService({ action: { findMany }, registration: { groupBy } } as unknown as PrismaService);
    const actions = await dashboard.getActionBreakdown({ id: 'org-1', role: UserRole.ORGANIZADOR }, { eventId: 'evento-1' });
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { event: { is: expect.objectContaining({ organizerId: 'org-1', id: 'evento-1' }) } },
    }));
    expect(actions).toMatchObject([
      { id: 'acao-1', activeRegistrations: 3, presentRegistrations: 2, absentRegistrations: 1, occupancyPercent: 75 },
      { id: 'acao-2', activeRegistrations: 0, presentRegistrations: 0, absentRegistrations: 0, occupancyPercent: 0 },
    ]);
  });
});
