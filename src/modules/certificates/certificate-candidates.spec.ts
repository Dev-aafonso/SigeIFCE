import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { ActionStatus, EventStatus, RegistrationStatus, UserRole } from '../../generated/prisma/client';
import { CertificatesService } from './certificates.service';

describe('Elegibilidade e prévia de candidatos à certificação', () => {
  const event = { id: 'event-test', title: 'Evento de teste', status: EventStatus.ENCERRADO, organizerId: 'manager-test', minAttendancePercent: 75 };
  const row = (userId: string, actionId: string, durationMinutes: number, present: boolean) => ({
    userId, user: { name: `Pessoa ${userId}`, email: `${userId}@example.test` },
    status: RegistrationStatus.ACTIVE, presence: present ? { id: `presence-${actionId}` } : null,
    action: { id: actionId, status: ActionStatus.ENCERRADA, durationMinutes },
  });
  const prisma = { event: { findUnique: jest.fn() }, registration: { findMany: jest.fn() } };
  const service = new CertificatesService(prisma as never, {} as never);
  const manager = { id: event.organizerId, role: UserRole.ORGANIZADOR };

  beforeEach(() => {
    jest.resetAllMocks();
    prisma.event.findUnique.mockResolvedValue(event as never);
    prisma.registration.findMany.mockResolvedValue([] as never);
  });

  it('agrupa por participante, consolida as ações e aplica percentual mínimo', async () => {
    prisma.registration.findMany.mockResolvedValue([
      row('u1', 'a1', 180, true), row('u1', 'a2', 60, false),
      row('u2', 'a1', 180, false), row('u2', 'a2', 60, true),
      { ...row('u1', 'a3', 600, true), status: RegistrationStatus.CANCELLED },
    ] as never);
    const result = await service.listEventCandidates(event.id, manager);
    expect(result.totalParticipants).toBe(2);
    expect(result.candidates).toEqual([
      expect.objectContaining({ userId: 'u1', enrolledMinutes: 240, attendedMinutes: 180, attendancePercent: 75, eligible: true }),
      expect.objectContaining({ userId: 'u2', enrolledMinutes: 240, attendedMinutes: 60, attendancePercent: 25, eligible: false }),
    ]);
    expect(prisma.registration.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { action: { eventId: event.id } }, take: 5001 }));
  });

  it('não marca candidatos aptos enquanto evento está em andamento', async () => {
    prisma.event.findUnique.mockResolvedValue({ ...event, status: EventStatus.EM_ANDAMENTO } as never);
    prisma.registration.findMany.mockResolvedValue([row('u1', 'a1', 60, true)] as never);
    const result = await service.listEventCandidates(event.id, manager);
    expect(result.candidates[0]).toMatchObject({ attendancePercent: 100, eligible: false });
  });

  it('impede prévia parcial acima do limite e orienta relatório', async () => {
    prisma.registration.findMany.mockResolvedValue(Array.from({ length: 5001 }, () => row('u1', 'a1', 60, true)) as never);
    await expect(service.listEventCandidates(event.id, manager)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('retorna ausência do evento e impede leitura fora do escopo de gestão', async () => {
    prisma.event.findUnique.mockResolvedValueOnce(null as never);
    await expect(service.listEventCandidates('missing', manager)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.listEventCandidates(event.id, { id: 'other', role: UserRole.ORGANIZADOR })).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.registration.findMany).not.toHaveBeenCalled();
  });

  it('permite ao professor responsável consultar elegibilidade de aluno no próprio evento', async () => {
    prisma.registration.findMany.mockResolvedValue([row('u1', 'a1', 60, true)] as never);
    const result = await service.getEventEligibility(event.id, { id: event.organizerId, role: UserRole.PROFESSOR }, 'u1');
    expect(result).toMatchObject({ eligible: true, attendedMinutes: 60 });
    expect(prisma.registration.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 'u1', action: { eventId: event.id } } }));
  });

  it('valida identificação da sessão e existência do evento antes de calcular elegibilidade', async () => {
    await expect(service.getEventEligibility(event.id, { id: '' })).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.event.findUnique).not.toHaveBeenCalled();
    prisma.event.findUnique.mockResolvedValueOnce(null as never);
    await expect(service.getEventEligibility('missing', { id: 'u1' })).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.registration.findMany).not.toHaveBeenCalled();
  });
});
