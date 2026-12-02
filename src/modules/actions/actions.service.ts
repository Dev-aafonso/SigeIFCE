import { assertDraftOwner } from '../events/event-visibility';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ActionStatus,
  EventStatus,
  UserRole,
} from '../../generated/prisma/enums';
import { Prisma, RegistrationStatus, WaitlistStatus } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { CreateActionDto } from './dto/create-action.dto';
import { UpdateActionDto } from './dto/update-action.dto';
import { promoteWaitingEntries } from '../registrations/waitlist-policy';
import { isTransactionConflict } from '../../common/transaction-conflict';

type AuthUser = { id?: string; sub?: string; role: UserRole };

@Injectable()
export class ActionsService {
  constructor(private readonly prisma: PrismaService) {}

  private userId(user: AuthUser): string {
    const id = user.sub ?? user.id;

    if (!id) {
      throw new ForbiddenException(
        'UsuÃ¡rio autenticado sem identificador.',
      );
    }

    return id;
  }

  private manager(user: AuthUser) {
    if (
      user.role !== UserRole.ADMIN &&
      user.role !== UserRole.ORGANIZADOR &&
      user.role !== UserRole.PROFESSOR
    ) {
      throw new ForbiddenException(
        'Apenas ADMIN ou ORGANIZADOR podem gerenciar aÃ§Ãµes.',
      );
    }
  }

  private validateDates(
    start: Date,
    end: Date,
  ) {
    if (
      Number.isNaN(start.getTime()) ||
      Number.isNaN(end.getTime())
    ) {
      throw new BadRequestException('Datas invÃ¡lidas.');
    }

    if (end <= start) {
      throw new BadRequestException(
        'A data de tÃ©rmino deve ser posterior Ã  data de inÃ­cio.',
      );
    }
  }

  private validateDuration(
    start: Date,
    end: Date,
    minutes: number,
  ) {
    const actualMs =
      end.getTime() - start.getTime();

    const expectedMs =
      minutes * 60_000;

    if (actualMs !== expectedMs) {
      throw new BadRequestException(
        'durationMinutes deve corresponder exatamente ao intervalo entre inÃ­cio e tÃ©rmino.',
      );
    }
  }

  private validateInsideEvent(
    start: Date,
    end: Date,
    eventStart: Date,
    eventEnd: Date,
  ) {
    if (
      start < eventStart ||
      end > eventEnd
    ) {
      throw new BadRequestException(
        'A aÃ§Ã£o deve ocorrer integralmente dentro do perÃ­odo do evento.',
      );
    }
  }

  private scope(
    event: { organizerId: string; status: EventStatus },
    user: AuthUser,
  ) {
    assertDraftOwner(event, this.userId(user));
    if (user.role === UserRole.ADMIN) return;

    if (
      event.organizerId !== this.userId(user)
    ) {
      throw new ForbiddenException(
        'VocÃª nÃ£o possui acesso ao evento.',
      );
    }
  }

  private async getEvent(
    eventId: string,
  ) {
    const event =
      await this.prisma.event.findUnique({
        where: {
          id: eventId,
        },
      });

    if (!event) {
      throw new NotFoundException(
        'Evento nÃ£o encontrado.',
      );
    }

    return event;
  }

  private async getAction(id: string) {
    const action =
      await this.prisma.action.findUnique({
        where: {
          id,
        },
        include: {
          event: true,
        },
      });

    if (!action) {
      throw new NotFoundException(
        'AÃ§Ã£o nÃ£o encontrada.',
      );
    }

    return action;
  }

  async create(
    eventId: string,
    dto: CreateActionDto,
    user: AuthUser,
  ) {
    this.manager(user);

    const event =
      await this.getEvent(eventId);

    this.scope(
      event,
      user,
    );

    if (
      event.status === EventStatus.CANCELADO ||
      event.status === EventStatus.ENCERRADO
    ) {
      throw new ConflictException(
        'NÃ£o Ã© possÃ­vel adicionar aÃ§Ãµes a evento cancelado ou encerrado.',
      );
    }

    const start =
      new Date(dto.startDate);

    const end =
      new Date(dto.endDate);

    this.validateDates(start, end);

    this.validateInsideEvent(
      start,
      end,
      event.startDate,
      event.endDate,
    );

    this.validateDuration(
      start,
      end,
      dto.durationMinutes,
    );

    if (dto.capacity < 1) {
      throw new BadRequestException(
        'A capacidade deve ser maior que zero.',
      );
    }

    return this.prisma.action.create({
      data: {
        eventId,
        title: dto.title.trim(),
        description: dto.description.trim(),
        startDate: start,
        endDate: end,
        durationMinutes:
          dto.durationMinutes,
        capacity: dto.capacity,
        location:
          dto.location?.trim() || null,
      },
      include: {
        event: {
          select: {
            id: true,
            title: true,
            status: true,
          },
        },
      },
    });
  }

  async findPublicByEvent(
    eventId: string,
  ) {
    const event =
      await this.getEvent(eventId);

    if (
      ![EventStatus.PUBLICADO, EventStatus.EM_ANDAMENTO, EventStatus.ENCERRADO].includes(event.status as never)
    ) {
      throw new NotFoundException(
        'As aÃ§Ãµes ficam pÃºblicas somente apÃ³s a publicaÃ§Ã£o do evento.',
      );
    }

    return this.prisma.action.findMany({
      where: {
        eventId,
        status: {
          not: ActionStatus.CANCELADA,
        },
      },
      orderBy: {
        startDate: 'asc',
      },
    });
  }

  async findPublicById(id: string) {
    const action =
      await this.prisma.action.findFirst({
        where: {
          id,
          status: {
            not: ActionStatus.CANCELADA,
          },
          event: {
            status: { in: [EventStatus.PUBLICADO, EventStatus.EM_ANDAMENTO, EventStatus.ENCERRADO] },
          },
        },
        include: {
          event: {
            select: {
              id: true,
              title: true,
              status: true,
            },
          },
        },
      });

    if (!action) {
      throw new NotFoundException(
        'AÃ§Ã£o pÃºblica nÃ£o encontrada.',
      );
    }

    return action;
  }

  async update(
    id: string,
    dto: UpdateActionDto,
    user: AuthUser,
  ) {
    this.manager(user);

    const current =
      await this.getAction(id);

    this.scope(
      current.event,
      user,
    );

    if (
      current.status === ActionStatus.CANCELADA ||
      current.status === ActionStatus.ENCERRADA
    ) {
      throw new ConflictException(
        'AÃ§Ãµes canceladas ou encerradas nÃ£o podem ser editadas.',
      );
    }

    if (
      current.event.status === EventStatus.CANCELADO ||
      current.event.status === EventStatus.ENCERRADO
    ) {
      throw new ConflictException(
        'O evento estÃ¡ em estado final.',
      );
    }

    const start = dto.startDate
      ? new Date(dto.startDate)
      : current.startDate;

    const end = dto.endDate
      ? new Date(dto.endDate)
      : current.endDate;

    const durationMinutes =
      dto.durationMinutes ??
      current.durationMinutes;

    const capacity =
      dto.capacity ??
      current.capacity;

    this.validateDates(
      start,
      end,
    );

    this.validateInsideEvent(
      start,
      end,
      current.event.startDate,
      current.event.endDate,
    );

    this.validateDuration(
      start,
      end,
      durationMinutes,
    );

    if (capacity < 1) {
      throw new BadRequestException(
        'A capacidade deve ser maior que zero.',
      );
    }

    const updateData = {
        ...(dto.title !== undefined
          ? {
              title: dto.title.trim(),
            }
          : {}),
        ...(dto.description !== undefined
          ? {
              description:
                dto.description.trim(),
            }
          : {}),
        ...(dto.startDate !== undefined
          ? {
              startDate: start,
            }
          : {}),
        ...(dto.endDate !== undefined
          ? {
              endDate: end,
            }
          : {}),
        ...(dto.durationMinutes !== undefined
          ? {
              durationMinutes,
            }
          : {}),
        ...(dto.capacity !== undefined
          ? {
              capacity,
            }
          : {}),
        ...(dto.location !== undefined
          ? {
              location:
                dto.location.trim() || null,
            }
          : {}),
    };
    const query = {
      where: { id },
      data: updateData,
      include: {
        event: {
          select: { id: true, title: true, status: true },
        },
      },
    } as const;

    const scheduleChanged = dto.startDate !== undefined || dto.endDate !== undefined;
    if (dto.capacity === undefined && !scheduleChanged) {
      return this.prisma.action.update(query);
    }

    // A inscricao ja usa FOR UPDATE na linha de Action. O mesmo lock
    // torna atomico conferir a ocupacao e alterar a capacidade.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        return await this.prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT "id" FROM "Event" WHERE "id" = ${current.event.id} FOR UPDATE`;
          const locked = await tx.$queryRaw<Array<{ id: string }>>`
            SELECT "id" FROM "Action" WHERE "id" = ${id} FOR UPDATE
          `;
          if (locked.length === 0) {
            throw new NotFoundException('Acao nao encontrada.');
          }
          const latest = await tx.action.findUnique({
            where: { id },
            select: {
              status: true,
              event: { select: { status: true, organizerId: true, startDate: true, endDate: true } },
            },
          });
          if (!latest) {
            throw new NotFoundException('Acao nao encontrada.');
          }
          this.scope(latest.event, user);
          if (
            latest.status !== ActionStatus.ATIVA ||
            latest.event.status === EventStatus.CANCELADO ||
            latest.event.status === EventStatus.ENCERRADO
          ) {
            throw new ConflictException('Acao ou evento indisponivel para edicao.');
          }
          this.validateInsideEvent(
            start,
            end,
            latest.event.startDate,
            latest.event.endDate,
          );
          const active = await tx.registration.count({
            where: { actionId: id, status: RegistrationStatus.ACTIVE },
          });
          if (capacity < active) {
            throw new ConflictException(
              'Capacidade menor que a quantidade de inscricoes ativas.',
            );
          }
          if (scheduleChanged && active > 0) {
            const conflict = await tx.registration.findFirst({
              where: {
                actionId: id,
                status: RegistrationStatus.ACTIVE,
                user: { registrations: { some: {
                  actionId: { not: id },
                  status: RegistrationStatus.ACTIVE,
                  action: {
                    status: { not: ActionStatus.CANCELADA },
                    event: { status: { not: EventStatus.CANCELADO } },
                    startDate: { lt: end },
                    endDate: { gt: start },
                  },
                } } },
              },
              select: { id: true },
            });
            if (conflict) throw new ConflictException('O novo horário conflita com outra inscrição de um participante.');
          }
          const updated = await tx.action.update(query);
          await promoteWaitingEntries(tx, current.event.id);
          return updated;
        }, {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          maxWait: 5000,
          timeout: 10000,
        });
      } catch (error) {
        if (isTransactionConflict(error) && attempt < 2) {
          await new Promise((resolve) => setTimeout(resolve, 50 * (2 ** attempt)));
          continue;
        }
        throw error;
      }
    }
    throw new ConflictException('Nao foi possivel atualizar a capacidade.');
  }

  async cancel(
    id: string,
    user: AuthUser,
  ) {
    this.manager(user);

    const current =
      await this.getAction(id);

    this.scope(
      current.event,
      user,
    );

    if (
      current.status === ActionStatus.CANCELADA ||
      current.status === ActionStatus.ENCERRADA
    ) {
      throw new ConflictException(
        'AÃ§Ã£o jÃ¡ estÃ¡ em estado final.',
      );
    }

    return this.finishAction(id, current.event.id, ActionStatus.CANCELADA);
  }

  async close(
    id: string,
    user: AuthUser,
  ) {
    this.manager(user);

    const current =
      await this.getAction(id);

    this.scope(
      current.event,
      user,
    );

    if (
      current.status !== ActionStatus.ATIVA
    ) {
      throw new ConflictException(
        'Somente aÃ§Ãµes ATIVAS podem ser encerradas.',
      );
    }

    if (current.endDate > new Date()) {
      throw new ConflictException(
        'Nao e possivel encerrar uma acao antes de sua data final.',
      );
    }

    return this.finishAction(id, current.event.id, ActionStatus.ENCERRADA);
  }

  private async finishAction(id: string, eventId: string, status: ActionStatus) {
    return this.prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT "id" FROM "Event" WHERE "id" = ${eventId} FOR UPDATE`;
      await tx.$queryRaw`SELECT "id" FROM "Action" WHERE "id" = ${id} FOR UPDATE`;
      const action = await tx.action.findUnique({ where: { id }, select: { status: true, endDate: true } });
      if (!action || action.status !== ActionStatus.ATIVA || (status === ActionStatus.ENCERRADA && action.endDate > new Date())) {
        throw new ConflictException('A ação não está disponível para esta alteração.');
      }
      const now = new Date();
      const updated = await tx.action.update({ where: { id }, data: { status, ...(status === ActionStatus.CANCELADA ? { canceledAt: now } : { closedAt: now }) } });
      await tx.waitlistEntry.updateMany({ where: { actionId: id, status: WaitlistStatus.WAITING }, data: {
        status: WaitlistStatus.SKIPPED, reason: 'A ação foi cancelada ou encerrada.',
      } });
      return updated;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }).catch((error: unknown) => {
      if (isTransactionConflict(error)) throw new ConflictException('A ação foi alterada simultaneamente. Tente novamente.');
      throw error;
    });
  }
}
