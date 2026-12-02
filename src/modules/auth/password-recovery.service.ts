import { BadRequestException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import * as argon2 from 'argon2';
import { PrismaService } from '../../database/prisma.service';
import type { Prisma } from '../../generated/prisma/client';
import { publicAppUrl } from '../../common/public-app-url';
import { ResetPasswordDto } from './dto/password-recovery.dto';
import { renderPasswordRecoveryEmail } from './password-recovery.email';
import { sendRecoveryEmail } from './recovery-mail.sender';

const REQUEST_MESSAGE = 'Se o e-mail estiver cadastrado e ativo, você receberá um link para redefinir sua senha.';
const INVALID_LINK = 'Este link é inválido, expirou ou já foi utilizado. Solicite um novo link.';
const TOKEN_TTL_MINUTES = 30;
const TOKEN_TTL_MS = TOKEN_TTL_MINUTES * 60_000;
const REQUEST_INTERVAL_MS = 2 * 60_000;
type DeliveryConfig = { apiKey: string; from: string; url: URL };

function digest(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

@Injectable()
export class PasswordRecoveryService {
  private readonly logger = new Logger(PasswordRecoveryService.name);
  private configurationWarning?: string;

  constructor(private readonly prisma: PrismaService) {}

  request(email: string) {
    const delivery = this.deliveryConfig();
    void this.issue({ email: email.trim().toLowerCase() }, delivery).catch(() => this.logProcessingFailure());
    return { message: REQUEST_MESSAGE };
  }

  async requestForUser(id: string) {
    const delivery = this.deliveryConfig();
    const state = await this.issue({ id }, delivery).catch(() => {
      this.logProcessingFailure();
      return 'failed';
    });
    if (state === 'failed') throw new ServiceUnavailableException('Não foi possível enviar o link agora.');
    const message = state === 'sent'
      ? 'Link solicitado. Confira o e-mail cadastrado na sua conta.'
      : 'Confira se o link chegou ao e-mail da sua conta. Se você já pediu um, use a mensagem mais recente.';
    return { message };
  }

  private logProcessingFailure() {
    this.logger.warn('Falha ao processar recuperação de senha. Verifique o banco de dados e a conexão com o Resend.');
  }

  private deliveryConfig(): DeliveryConfig {
    const apiKey = process.env.RESEND_API_KEY?.trim();
    const from = process.env.PASSWORD_RESET_FROM?.trim();
    const url = this.recoveryUrl();
    if (!apiKey || !from || !url) {
      const missing = [
        !apiKey && 'RESEND_API_KEY',
        !from && 'PASSWORD_RESET_FROM',
        !url && 'APP_URL (origem HTTPS)',
      ].filter(Boolean).join(', ');
      if (this.configurationWarning !== missing) {
        this.logger.warn(`Recuperação de senha indisponível. Confira a configuração de: ${missing}.`);
        this.configurationWarning = missing;
      }
      throw new ServiceUnavailableException('A recuperação por e-mail está indisponível no momento.');
    }
    this.configurationWarning = undefined;

    return { url, from, apiKey };
  }

  private recoveryUrl(): URL | undefined {
    try {
      const url = new URL('/recuperar-senha', publicAppUrl());
      const localHttp = process.env.NODE_ENV !== 'production' && url.protocol === 'http:' &&
        ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
      if (!url.username && !url.password && (url.protocol === 'https:' || localHttp)) return url;
    } catch {
      return undefined;
    }
    return undefined;
  }

  private async issue(where: Prisma.UserWhereUniqueInput, { url, from, apiKey }: DeliveryConfig) {
    const user = await this.prisma.user.findUnique({
      where, select: { id: true, email: true, isActive: true, sessionVersion: true },
    });
    if (!user?.isActive) return 'failed';
    const { email } = user;

    const token = randomBytes(32).toString('base64url');
    const tokenHash = digest(token);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + TOKEN_TTL_MS);
    const cutoff = new Date(now.getTime() - REQUEST_INTERVAL_MS);
    const issued = await this.prisma.$executeRaw`
      INSERT INTO "PasswordResetToken" ("userId", "tokenHash", "email", "sessionVersion", "createdAt", "expiresAt")
      VALUES (${user.id}, ${tokenHash}, ${email}, ${user.sessionVersion}, ${now}, ${expiresAt})
      ON CONFLICT ("userId") DO UPDATE SET
        "tokenHash" = EXCLUDED."tokenHash", "email" = EXCLUDED."email",
        "sessionVersion" = EXCLUDED."sessionVersion", "createdAt" = EXCLUDED."createdAt",
        "expiresAt" = EXCLUDED."expiresAt"
      WHERE "PasswordResetToken"."createdAt" <= ${cutoff}
        OR "PasswordResetToken"."email" <> EXCLUDED."email"
        OR "PasswordResetToken"."sessionVersion" <> EXCLUDED."sessionVersion"
    `;
    if (!issued) return 'recent';

    url.hash = new URLSearchParams({ token }).toString();
    const send = await sendRecoveryEmail(apiKey, from, email, renderPasswordRecoveryEmail(url, TOKEN_TTL_MINUTES));
    if (send.accepted === true) return 'sent';

    // Keep potentially delivered links valid after an ambiguous failure.
    if (send.possiblyAccepted) {
      const status = send.status ? `HTTP ${send.status}` : 'falha de conexão';
      this.logger.warn(`Não foi possível confirmar o envio do link de recuperação (${status}).`);
      return 'pending';
    }
    this.logger.warn(`Resend recusou o envio do link de recuperação (HTTP ${send.status}).`);
    await this.prisma.passwordResetToken.deleteMany({ where: { userId: user.id, tokenHash } });
    return 'failed';
  }

  async reset(dto: ResetPasswordDto) {
    if (dto.password !== dto.passwordConfirmation) {
      throw new BadRequestException('A confirmação não corresponde à nova senha.');
    }
    const tokenHash = digest(dto.token);
    const candidate = await this.prisma.passwordResetToken.findUnique({ where: { tokenHash } });
    if (!candidate || candidate.expiresAt <= new Date()) throw new BadRequestException(INVALID_LINK);

    const password = await argon2.hash(dto.password);
    await this.prisma.$transaction(async tx => {
      const consumed = await tx.passwordResetToken.deleteMany({
        where: { userId: candidate.userId, tokenHash, expiresAt: { gt: new Date() } },
      });
      if (consumed.count !== 1) throw new BadRequestException(INVALID_LINK);
      const updated = await tx.user.updateMany({
        where: {
          id: candidate.userId, email: candidate.email, sessionVersion: candidate.sessionVersion, isActive: true,
        },
        data: { password, sessionVersion: { increment: 1 } },
      });
      if (updated.count !== 1) throw new BadRequestException(INVALID_LINK);
    });
    return { message: 'Senha redefinida. Entre novamente com sua nova senha.' };
  }
}
