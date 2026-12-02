import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditQueryDto } from './dto/audit-query.dto';

export type AdministrativeAuditRecord = {
  actorId: string | null;
  actorRole: string | null;
  method: string;
  route: string;
  targetId: string | null;
  outcome: 'success' | 'failure';
  statusCode: number;
  durationMs: number;
  createdAt: Date;
};

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async record(entry: AdministrativeAuditRecord): Promise<void> {
    await this.prisma.auditLog.create({ data: entry, select: { id: true } });
  }

  async list(query: AuditQueryDto) {
    const { page = 1, limit = 25, actorId, actorRole, method, outcome, from, to } = query;
    const start = from ? new Date(from) : undefined;
    const end = to ? new Date(to) : undefined;
    if ((start && Number.isNaN(start.getTime())) || (end && Number.isNaN(end.getTime())) ||
        (start && end && start >= end)) {
      throw new BadRequestException('Intervalo de datas inválido.');
    }
    // Also enforce bounds in the service for non-HTTP callers.
    if (!Number.isInteger(page) || page < 1 || page > 10000 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new BadRequestException('Paginação inválida.');
    }
    const where: Prisma.AuditLogWhereInput = {
      ...(actorId ? { actorId } : {}),
      ...(actorRole ? { actorRole } : {}),
      ...(method ? { method } : {}),
      ...(outcome ? { outcome } : {}),
      ...(start || end ? { createdAt: { ...(start ? { gte: start } : {}), ...(end ? { lt: end } : {}) } } : {}),
    };
    const [data, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true, actorId: true, actorRole: true, method: true, route: true,
          targetId: true, outcome: true, statusCode: true, durationMs: true, createdAt: true,
        },
      }),
      this.prisma.auditLog.count({ where }),
    ]);
    return { data, total, page, limit, pages: Math.max(1, Math.ceil(total / limit)) };
  }
}
