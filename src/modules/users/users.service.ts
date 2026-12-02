import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import * as argon2 from 'argon2';
import { UserRole } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { UpdateProfileDto } from './dto/update-profile.dto';

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll() {
    return this.prisma.user.findMany({
      select: { id: true, name: true, email: true, role: true, isActive: true, lastAccessAt: true, enrollmentNumber: true, course: true, campus: true },
      orderBy: { email: 'asc' },
    });
  }

  async findById(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: { id: true, email: true, role: true },
    });

    if (!user) {
      throw new NotFoundException('Usuário não encontrado.');
    }

    return user;
  }

  async findMyProfile(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: { id: true, name: true, email: true, role: true, isActive: true, lastAccessAt: true, enrollmentNumber: true, course: true, campus: true },
    });

    if (!user) {
      throw new NotFoundException('Usuário não encontrado.');
    }

    return user;
  }

  async updateMyProfile(id: string, dto: UpdateProfileDto) {
    const name = dto.name.trim();
    const email = dto.email.trim().toLowerCase();

    if (name.length < 2) {
      throw new BadRequestException('O nome deve ter pelo menos 2 caracteres.');
    }

    const current = await this.prisma.user.findUnique({
      where: { id },
      select: { email: true, sessionVersion: true, password: true, isActive: true },
    });
    if (!current?.isActive) throw new NotFoundException('Usuário não encontrado.');
    const changingEmail = email !== current.email;
    if (changingEmail && (!dto.currentPassword || !await argon2.verify(current.password, dto.currentPassword))) {
      throw new UnauthorizedException('Confirme a senha atual para alterar o e-mail.');
    }

    try {
      return await this.prisma.user.update({
        where: { id, ...(changingEmail ? { email: current.email, sessionVersion: current.sessionVersion, isActive: true } : {}) },
        data: {
          name,
          ...(changingEmail ? { email, sessionVersion: { increment: 1 } } : {}),
          ...(dto.enrollmentNumber !== undefined ? { enrollmentNumber: dto.enrollmentNumber.trim() || null } : {}),
          ...(dto.course !== undefined ? { course: dto.course.trim() || null } : {}),
          ...(dto.campus !== undefined ? { campus: dto.campus.trim() || null } : {}),
        },
        select: { id: true, name: true, email: true, role: true, isActive: true, lastAccessAt: true, enrollmentNumber: true, course: true, campus: true },
      });
    } catch (error: unknown) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Este e-mail já está em uso.');
      }

      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'P2025'
      ) {
        if (changingEmail) throw new ConflictException('Os dados da conta mudaram. Entre novamente e tente outra vez.');
        throw new NotFoundException('Usuário não encontrado.');
      }

      throw error;
    }
  }

  async updateRole(id: string, role: UserRole) {
    await this.findById(id);

    return this.prisma.user.update({
      where: { id },
      data: { role, sessionVersion: { increment: 1 } },
      select: { id: true, email: true, role: true },
    });
  }

  async updateStatus(id: string, isActive: boolean, requesterId: string) {
    if (id === requesterId) throw new BadRequestException("Você não pode alterar o status da própria conta.");
    await this.findById(id);
    return this.prisma.user.update({ where: { id }, data: { isActive, sessionVersion: { increment: 1 } }, select: { id: true, isActive: true } });
  }

  async remove(id: string) {
    await this.findById(id);
    await this.prisma.user.delete({ where: { id } });
    return { message: 'Usuário removido com sucesso.' };
  }
}
