import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { UserRole } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { jpegDimensions } from '../../common/jpeg-dimensions';
import { UpdateProfileDto } from './dto/update-profile.dto';

export const MAX_AVATAR_BYTES = 128 * 1024;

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
      select: { email: true, isActive: true },
    });
    if (!current?.isActive) throw new NotFoundException('Usuário não encontrado.');
    if (email !== current.email.trim().toLowerCase()) {
      throw new ConflictException('Use a opção Alterar e-mail e confirme o novo endereço pelo link enviado.');
    }

    try {
      return await this.prisma.user.update({
        where: { id, isActive: true },
        data: {
          name,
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
        throw new NotFoundException('Usuário não encontrado.');
      }

      throw error;
    }
  }

  async findMyAvatar(userId: string) {
    const avatar = await this.prisma.userAvatar.findUnique({ where: { userId }, select: { data: true } });
    return avatar?.data;
  }

  async saveMyAvatar(userId: string, file?: { buffer: Buffer; mimetype: string }) {
    const bytes = file?.buffer;
    const dimensions = bytes && bytes.length <= MAX_AVATAR_BYTES && jpegDimensions(bytes);
    if (file?.mimetype !== 'image/jpeg' || !bytes || !dimensions ||
        dimensions.width !== 256 || dimensions.height !== 256) {
      throw new BadRequestException('Selecione uma imagem válida na opção de foto do perfil.');
    }
    const data = Uint8Array.from(bytes);
    await this.prisma.userAvatar.upsert({ where: { userId }, create: { userId, data }, update: { data } });
  }

  async removeMyAvatar(userId: string) {
    await this.prisma.userAvatar.deleteMany({ where: { userId } });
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
