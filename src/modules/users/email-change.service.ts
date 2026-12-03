import {
  BadRequestException, ConflictException, Injectable, Logger, ServiceUnavailableException, UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import * as argon2 from 'argon2';
import { sendAccountEmail, TEST_DELIVERY_RESTRICTED } from '../../common/account-mail.sender';
import { publicAccountUrl } from '../../common/public-app-url';
import { PrismaService } from '../../database/prisma.service';
import { renderAccountLinkEmail } from '../auth/password-recovery.email';
import { RequestEmailChangeDto } from './dto/email-change.dto';

const TTL_MINUTES = 30;
const REQUEST_INTERVAL_MS = 2 * 60_000;
const INVALID = 'Este link está inválido, expirou ou já foi utilizado.';
const UNAVAILABLE = 'O envio de confirmação está temporariamente indisponível.';
const hash = (value: string) => createHash('sha256').update(value).digest('hex');

@Injectable()
export class EmailChangeService {
  private readonly logger = new Logger(EmailChangeService.name);

  constructor(private readonly prisma: PrismaService) {}

  async request(id: string, dto: RequestEmailChangeDto) {
    const newEmail = dto.newEmail.trim().toLowerCase();
    const current = await this.prisma.user.findUnique({
      where: { id },
      select: { email: true, isActive: true, password: true, sessionVersion: true },
    });
    if (!current?.isActive || !await argon2.verify(current.password, dto.currentPassword)) {
      throw new UnauthorizedException('Confirme a senha atual para solicitar a alteração.');
    }
    if (newEmail === current.email.trim().toLowerCase()) {
      throw new BadRequestException('Informe um endereço diferente do e-mail atual.');
    }
    const existing = await this.prisma.user.findUnique({ where: { email: newEmail }, select: { id: true } });
    if (existing) throw new ConflictException('Este e-mail está indisponível.');
    const url = publicAccountUrl('/confirmar-email');
    const apiKey = process.env.RESEND_API_KEY?.trim();
    const from = process.env.PASSWORD_RESET_FROM?.trim();
    if (!url || !apiKey || !from) throw new ServiceUnavailableException(UNAVAILABLE);

    const token = randomBytes(32).toString('base64url');
    const tokenHash = hash(token);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + TTL_MINUTES * 60_000);
    const cutoff = new Date(now.getTime() - REQUEST_INTERVAL_MS);
    const issued = await this.prisma.$executeRaw`
      INSERT INTO "EmailChangeToken"
        ("userId", "tokenHash", "currentEmail", "newEmail", "sessionVersion", "createdAt", "expiresAt")
      SELECT "id", ${tokenHash}, "email", ${newEmail}, "sessionVersion", ${now}, ${expiresAt}
      FROM "User"
      WHERE "id" = ${id} AND "email" = ${current.email}
        AND "sessionVersion" = ${current.sessionVersion} AND "isActive" = true
      ON CONFLICT ("userId") DO UPDATE SET
        "tokenHash" = EXCLUDED."tokenHash", "currentEmail" = EXCLUDED."currentEmail",
        "newEmail" = EXCLUDED."newEmail", "sessionVersion" = EXCLUDED."sessionVersion",
        "createdAt" = EXCLUDED."createdAt", "expiresAt" = EXCLUDED."expiresAt"
      WHERE "EmailChangeToken"."sessionVersion" < EXCLUDED."sessionVersion"
        OR ("EmailChangeToken"."sessionVersion" = EXCLUDED."sessionVersion"
          AND "EmailChangeToken"."createdAt" <= ${cutoff})
    `;
    if (!issued) throw new ConflictException('Você solicitou um link há pouco. Aguarde dois minutos para enviar outro.');
    url.hash = new URLSearchParams({ token }).toString();
    const mail = renderAccountLinkEmail({
      url, expiresInMinutes: TTL_MINUTES,
      subject: 'Confirme seu novo e-mail do SIGE IFCE', heading: 'Confirme seu novo e-mail',
      intro: 'Este endereço foi informado em um pedido de alteração de e-mail no SIGE IFCE.',
      action: 'Confirmar meu e-mail',
      safety: 'Se você não reconhece o pedido, ignore o link. A ativação depende da sua confirmação.',
    });
    const result = await sendAccountEmail(apiKey, from, newEmail, mail, 'email-change');
    if (result.accepted) return { message: 'Confira o link no novo e-mail para concluir a alteração.' };
    if (result.possiblyAccepted) return { message: 'Confira se o link chegou ao novo e-mail. Você pode solicitar outro em instantes.' };
    await this.prisma.emailChangeToken.deleteMany({ where: { userId: id, tokenHash } });
    this.logger.warn(`Envio de confirmação de e-mail recusado (HTTP ${result.status}).`);
    if (result.restrictedRecipient) throw new UnprocessableEntityException(TEST_DELIVERY_RESTRICTED);
    throw new ServiceUnavailableException(UNAVAILABLE);
  }

  async confirm(token: string) {
    const tokenHash = hash(token);
    const candidate = await this.prisma.emailChangeToken.findUnique({ where: { tokenHash } });
    if (!candidate || candidate.expiresAt <= new Date()) throw new BadRequestException(INVALID);
    try {
      await this.prisma.$transaction(async tx => {
        const consumed = await tx.emailChangeToken.deleteMany({
          where: { userId: candidate.userId, tokenHash, expiresAt: { gt: new Date() } },
        });
        if (consumed.count !== 1) throw new BadRequestException(INVALID);
        await tx.passwordResetToken.deleteMany({ where: { userId: candidate.userId } });
        const updated = await tx.user.updateMany({
          where: {
            id: candidate.userId, email: candidate.currentEmail, sessionVersion: candidate.sessionVersion, isActive: true,
          },
          data: { email: candidate.newEmail, sessionVersion: { increment: 1 } },
        });
        if (updated.count !== 1) throw new BadRequestException(INVALID);
      });
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'P2002') {
        throw new ConflictException('Este e-mail está indisponível. Solicite a troca com outro endereço.');
      }
      throw error;
    }
    void this.notifyPreviousEmail(candidate.currentEmail).catch(() => {
      this.logger.warn('Falha ao notificar o e-mail anterior após confirmação.');
    });
    return { message: 'E-mail confirmado. Entre novamente com o novo endereço.' };
  }

  private async notifyPreviousEmail(email: string) {
    const apiKey = process.env.RESEND_API_KEY?.trim();
    const from = process.env.PASSWORD_RESET_FROM?.trim();
    if (!apiKey || !from) throw new Error('Envio indisponível.');
    const subject = 'Seu e-mail do SIGE IFCE foi alterado';
    const text = 'O e-mail de acesso à sua conta no SIGE IFCE foi alterado. Se você não reconhece a alteração, entre em contato com o suporte institucional do IFCE.';
    const result = await sendAccountEmail(apiKey, from, email, { subject, text, html: `<p>${text}</p>` }, 'email-changed');
    if (!result.accepted) this.logger.warn('Não foi possível confirmar o aviso ao e-mail anterior.');
  }
}
