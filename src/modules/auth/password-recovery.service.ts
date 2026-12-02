import { BadRequestException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import * as argon2 from 'argon2';
import { PrismaService } from '../../database/prisma.service';
import { publicAppUrl } from '../../common/public-app-url';
import { ResetPasswordDto } from './dto/password-recovery.dto';

const REQUEST_MESSAGE = 'Se o e-mail estiver cadastrado e ativo, você receberá um link para redefinir sua senha.';
const INVALID_LINK = 'Este link é inválido, expirou ou já foi utilizado. Solicite um novo link.';
const TOKEN_TTL_MS = 30 * 60_000;
const REQUEST_INTERVAL_MS = 2 * 60_000;

function digest(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

@Injectable()
export class PasswordRecoveryService {
  private readonly logger = new Logger(PasswordRecoveryService.name);
  private configurationWarning?: string;

  constructor(private readonly prisma: PrismaService) {}

  request(email: string) {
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

    // Respond before looking up the account or calling the mail provider.
    void this.issue(email.trim().toLowerCase(), url, from, apiKey).catch(() => {
      this.logger.warn('Falha ao processar recuperação de senha. Verifique o banco de dados e a conexão com o Resend.');
    });
    return { message: REQUEST_MESSAGE };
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

  private async issue(email: string, url: URL, from: string, apiKey: string) {
    const user = await this.prisma.user.findUnique({
      where: { email }, select: { id: true, isActive: true, sessionVersion: true },
    });
    if (!user?.isActive) return;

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
    if (!issued) return;

    url.hash = new URLSearchParams({ token }).toString();
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from, to: [email], subject: 'Redefina sua senha do SIGE IFCE',
        text: 'Abra o link para definir uma nova senha. Ele expira em 30 minutos.\n\n' + url.href +
          '\n\nSe você não solicitou a recuperação, ignore esta mensagem.',
      }),
      signal: AbortSignal.timeout(8_000),
      redirect: 'error',
    });
    await response.body?.cancel().catch(() => {});
    if (!response.ok) {
      // Record only the provider status. Its payload can contain addresses or
      // configuration values. This attempt's token was never sent.
      this.logger.warn(`Resend recusou o envio do link de recuperação (HTTP ${response.status}).`);
      await this.prisma.passwordResetToken.deleteMany({ where: { userId: user.id, tokenHash } });
    }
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
