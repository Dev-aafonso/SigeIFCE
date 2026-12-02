import { ActionStatus, EventStatus, Prisma, RegistrationStatus, WaitlistStatus } from '../../generated/prisma/client';

export const enrollmentActionSelect = {
  id: true, eventId: true, capacity: true, status: true, startDate: true, endDate: true,
  event: { select: { status: true, endDate: true, totalCapacity: true, registrationStartDate: true, registrationEndDate: true } },
} satisfies Prisma.ActionSelect;

type EnrollmentAction = Prisma.ActionGetPayload<{ select: typeof enrollmentActionSelect }>;

export const waitlistSelect = {
  id: true, actionId: true, status: true, createdAt: true, updatedAt: true,
  promotedAt: true, cancelledAt: true, reason: true,
  action: { select: { id: true, title: true, startDate: true, endDate: true, status: true, event: { select: { id: true, title: true, status: true } } } },
} satisfies Prisma.WaitlistEntrySelect;

type QueuePosition = { id: string; actionId: string; createdAt: Date; status: WaitlistStatus };

export async function queuePosition(tx: Prisma.TransactionClient, entry: QueuePosition): Promise<number | null> {
  if (entry.status !== WaitlistStatus.WAITING) return null;
  return 1 + await tx.waitlistEntry.count({
    where: { actionId: entry.actionId, status: WaitlistStatus.WAITING,
      OR: [{ createdAt: { lt: entry.createdAt } }, { createdAt: entry.createdAt, id: { lt: entry.id } }] },
  });
}

/** Terminal conditions differ from a temporarily closed/reopened admission window. */
export function actionUnavailable(action: EnrollmentAction, now: Date): boolean {
  return action.status !== ActionStatus.ATIVA ||
    (action.event.status !== EventStatus.PUBLICADO && action.event.status !== EventStatus.EM_ANDAMENTO) ||
    action.startDate <= now || action.endDate <= now || action.event.endDate <= now ||
    (action.event.registrationEndDate != null && action.event.registrationEndDate <= now) ||
    !Number.isInteger(action.capacity) || action.capacity < 1;
}

export async function eventHasCapacity(tx: Prisma.TransactionClient, action: EnrollmentAction, userId: string): Promise<boolean> {
  if (action.event.totalCapacity == null) return true;
  const participants = await tx.registration.findMany({
    where: { action: { eventId: action.eventId }, status: RegistrationStatus.ACTIVE },
    select: { userId: true }, distinct: ['userId'],
  });
  return participants.some(row => row.userId === userId) || participants.length < action.event.totalCapacity;
}

export async function hasScheduleConflict(tx: Prisma.TransactionClient, action: EnrollmentAction, userId: string): Promise<boolean> {
  const conflict = await tx.registration.findFirst({ where: {
    userId, status: RegistrationStatus.ACTIVE, actionId: { not: action.id },
    action: {
      status: { not: ActionStatus.CANCELADA }, event: { status: { not: EventStatus.CANCELADO } },
      startDate: { lt: action.endDate }, endDate: { gt: action.startDate },
    },
  }, select: { id: true } });
  return conflict != null;
}

/** Call only inside a serializable transaction owning the Event row lock.
 * The queue is FIFO per action. A capacity-blocked action does not block queues
 * for other actions; an otherwise eligible head is never bypassed on its own action.
 * The event lock also serializes shared event-capacity checks across actions.
 */
export async function promoteWaitingEntries(tx: Prisma.TransactionClient, eventId: string, now = new Date()): Promise<number> {
  const blockedActions: string[] = [];
  let promoted = 0;
  // Bound work in one transaction; the existing event lifecycle reconciliation
  // continues processing remaining queues in subsequent passes.
  for (let pass = 0; pass < 50; pass += 1) {
    const entry = await tx.waitlistEntry.findFirst({
      where: { status: WaitlistStatus.WAITING, action: { eventId }, ...(blockedActions.length ? { actionId: { notIn: blockedActions } } : {}) },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true, actionId: true, userId: true, user: { select: { isActive: true } } },
    });
    if (!entry) break;

    // Global lock order: Event -> Action -> Registration (when needed).
    await tx.$queryRaw`SELECT "id" FROM "Action" WHERE "id" = ${entry.actionId} FOR UPDATE`;
    const action = await tx.action.findUnique({ where: { id: entry.actionId }, select: enrollmentActionSelect });
    if (!action || actionUnavailable(action, now)) {
      await tx.waitlistEntry.updateMany({ where: { actionId: entry.actionId, status: WaitlistStatus.WAITING }, data: {
        status: WaitlistStatus.SKIPPED, reason: 'A ação ou o período de inscrição não está mais disponível.',
      } });
      continue;
    }
    if (action.event.registrationStartDate && action.event.registrationStartDate > now) {
      blockedActions.push(action.id); continue;
    }

    const previous = await tx.registration.findUnique({ where: { userId_actionId: { userId: entry.userId, actionId: action.id } }, select: { id: true } });
    let reason: string | null = null;
    if (!entry.user.isActive) reason = 'A conta do participante está inativa.';
    else if (previous) reason = 'Já existe uma inscrição registrada para esta ação.';
    else if (await hasScheduleConflict(tx, action, entry.userId)) reason = 'Esta ação conflita com outra inscrição ativa.';
    if (reason) {
      await tx.waitlistEntry.update({ where: { id: entry.id }, data: { status: WaitlistStatus.SKIPPED, reason } });
      continue;
    }

    const occupied = await tx.registration.count({ where: { actionId: action.id, status: RegistrationStatus.ACTIVE } });
    if (occupied >= action.capacity || !await eventHasCapacity(tx, action, entry.userId)) {
      blockedActions.push(action.id); continue;
    }

    // Revalidation and insert occur in the same serializable transaction as seat
    // release. Unique indexes and conflict retries guard competing events too.
    await tx.registration.create({ data: { userId: entry.userId, actionId: action.id, status: RegistrationStatus.ACTIVE }, select: { id: true } });
    await tx.waitlistEntry.update({ where: { id: entry.id }, data: { status: WaitlistStatus.PROMOTED, promotedAt: now, reason: null } });
    promoted += 1;
  }
  return promoted;
}
