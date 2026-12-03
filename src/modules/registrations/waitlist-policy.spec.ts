import { describe, expect, it, jest } from '@jest/globals';
import { ActionStatus, EventStatus, RegistrationStatus, WaitlistStatus } from '../../generated/prisma/client';
import { actionUnavailable, eventHasCapacity, promoteWaitingEntries, queuePosition } from './waitlist-policy';

const now = new Date('2026-12-03T12:00:00Z');
const later = new Date('2026-12-04T12:00:00Z');
const action = {
  id: 'acao-1', eventId: 'evento-1', capacity: 2, status: ActionStatus.ATIVA, startDate: later, endDate: later,
  event: {
    status: EventStatus.PUBLICADO, endDate: later,
    totalCapacity: null, registrationStartDate: null, registrationEndDate: null,
  },
};

describe('política da fila de espera', () => {
  it('conta somente entradas anteriores da mesma ação e desempata pelo identificador', async () => {
    const count = jest.fn(async () => 3);
    const tx = { waitlistEntry: { count } } as never;
    const entry = { id: 'fila-4', actionId: action.id, createdAt: now, status: WaitlistStatus.WAITING };
    await expect(queuePosition(tx, entry)).resolves.toBe(4);
    expect(count).toHaveBeenCalledWith({ where: {
      actionId: action.id, status: WaitlistStatus.WAITING,
      OR: [{ createdAt: { lt: now } }, { createdAt: now, id: { lt: 'fila-4' } }],
    } });
    await expect(queuePosition(tx, { ...entry, status: WaitlistStatus.PROMOTED })).resolves.toBeNull();
    expect(count).toHaveBeenCalledTimes(1);
  });

  it('considera a ação indisponível ao começar, fechar a inscrição ou cancelar o evento', () => {
    expect(actionUnavailable(action, now)).toBe(false);
    expect(actionUnavailable({ ...action, startDate: now }, now)).toBe(true);
    expect(actionUnavailable({ ...action, capacity: 0 }, now)).toBe(true);
    expect(actionUnavailable({ ...action, status: ActionStatus.CANCELADA }, now)).toBe(true);
    expect(actionUnavailable({ ...action, event: { ...action.event, registrationEndDate: now } }, now)).toBe(true);
    expect(actionUnavailable({ ...action, event: { ...action.event, status: EventStatus.CANCELADO } }, now)).toBe(true);
  });

  it('aplica o limite do evento a pessoas distintas e mantém a vaga de quem já participa', async () => {
    const findMany = jest.fn(async () => [{ userId: 'participante' }]);
    const tx = { registration: { findMany } } as never;
    const fullEvent = { ...action, event: { ...action.event, totalCapacity: 1 } };
    await expect(eventHasCapacity(tx, fullEvent, 'outra-pessoa')).resolves.toBe(false);
    await expect(eventHasCapacity(tx, fullEvent, 'participante')).resolves.toBe(true);
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ distinct: ['userId'] }));
  });

  it('deixa a primeira pessoa na fila da ação lotada e avalia a fila de outra ação', async () => {
    const second = { ...action, id: 'acao-2' };
    const full = { id: 'fila-1', actionId: action.id, userId: 'pessoa-1', user: { isActive: true } };
    const next = { id: 'fila-2', actionId: second.id, userId: 'pessoa-2', user: { isActive: true } };
    const findFirst = jest.fn<() => Promise<typeof full | null>>()
      .mockResolvedValueOnce(full).mockResolvedValueOnce(next).mockResolvedValue(null);
    const create = jest.fn(async () => ({ id: 'inscricao-nova' }));
    const update = jest.fn(async () => ({}));
    const tx = {
      $queryRaw: jest.fn(async () => []),
      action: { findUnique: jest.fn().mockReturnValueOnce(action).mockReturnValueOnce(second) },
      registration: {
        findUnique: jest.fn(async () => null), findFirst: jest.fn(async () => null),
        count: jest.fn().mockReturnValueOnce(2).mockReturnValueOnce(1), create,
      },
      waitlistEntry: { findFirst, update },
    };
    await expect(promoteWaitingEntries(tx as never, action.eventId, now)).resolves.toBe(1);
    expect(findFirst).toHaveBeenNthCalledWith(2, expect.objectContaining({
      where: expect.objectContaining({ actionId: { notIn: [action.id] } }),
    }));
    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith(expect.objectContaining({
      data: { userId: next.userId, actionId: second.id, status: RegistrationStatus.ACTIVE },
    }));
    expect(update).toHaveBeenCalledWith({
      where: { id: next.id }, data: { status: WaitlistStatus.PROMOTED, promotedAt: now, reason: null },
    });
  });

  it('pula a pessoa com conflito de horário sem criar inscrição', async () => {
    const queued = { id: 'fila-1', actionId: action.id, userId: 'pessoa-1', user: { isActive: true } };
    const conflicting = jest.fn(async () => ({ id: 'inscricao-existente' }));
    const create = jest.fn();
    const update = jest.fn();
    const tx = {
      $queryRaw: jest.fn(async () => []),
      action: { findUnique: jest.fn(async () => action) },
      registration: { findUnique: jest.fn(async () => null), findFirst: conflicting, create },
      waitlistEntry: {
        findFirst: jest.fn<() => Promise<typeof queued | null>>().mockResolvedValueOnce(queued).mockResolvedValue(null),
        update,
      },
    };
    await expect(promoteWaitingEntries(tx as never, action.eventId, now)).resolves.toBe(0);
    expect(conflicting).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        action: expect.objectContaining({ startDate: { lt: action.endDate }, endDate: { gt: action.startDate } }),
      }),
    }));
    expect(create).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledWith({
      where: { id: queued.id }, data: { status: WaitlistStatus.SKIPPED, reason: expect.stringMatching(/conflita/) },
    });
  });
});
