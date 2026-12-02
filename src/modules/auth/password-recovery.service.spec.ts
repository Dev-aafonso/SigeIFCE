import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { PasswordRecoveryService } from './password-recovery.service';

describe('PasswordRecoveryService.request', () => {
  const originalEnv = process.env;
  const account = { id: 'user-qa', isActive: true, sessionVersion: 1 };
  const prisma = {
    user: { findUnique: jest.fn<() => Promise<typeof account | null>>() },
    $executeRaw: jest.fn<() => Promise<number>>(),
    passwordResetToken: { deleteMany: jest.fn<() => Promise<{ count: number }>>() },
  };
  let service: PasswordRecoveryService;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      NODE_ENV: 'production',
      APP_URL: 'https://sige.example.test',
      RESEND_API_KEY: 'example-secret',
      PASSWORD_RESET_FROM: 'sige@example.test',
    };
    delete process.env.RENDER;
    delete process.env.RENDER_EXTERNAL_URL;
    jest.resetAllMocks();
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    prisma.user.findUnique.mockResolvedValue(account);
    prisma.$executeRaw.mockResolvedValue(1);
    prisma.passwordResetToken.deleteMany.mockResolvedValue({ count: 1 });
    service = new PasswordRecoveryService(prisma as never);
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.restoreAllMocks();
  });

  it('registra só o nome da configuração ausente, sem consultar a conta', () => {
    delete process.env.PASSWORD_RESET_FROM;
    expect(() => service.request('user@example.test')).toThrow(ServiceUnavailableException);
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
    expect(Logger.prototype.warn).toHaveBeenCalledWith(expect.stringContaining('PASSWORD_RESET_FROM'));
    expect(Logger.prototype.warn).not.toHaveBeenCalledWith(expect.stringContaining('example-secret'));
  });

  it('recusa origem sem HTTPS em produção', () => {
    process.env.APP_URL = 'http://localhost:3000';
    expect(() => service.request('user@example.test')).toThrow(ServiceUnavailableException);
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });

  it('usa a URL pública do Render quando APP_URL está ausente', async () => {
    delete process.env.APP_URL;
    process.env.RENDER = 'true';
    process.env.RENDER_EXTERNAL_URL = 'https://sige.example.test';
    const send = jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 200 }));

    expect(service.request('user@example.test').message).toContain('Se o e-mail estiver cadastrado');
    await new Promise(resolve => setImmediate(resolve));
    expect(send).toHaveBeenCalledWith('https://api.resend.com/emails', expect.objectContaining({
      body: expect.stringContaining('https://sige.example.test/recuperar-senha#token='),
    }));
    expect(prisma.passwordResetToken.deleteMany).not.toHaveBeenCalled();
  });

  it('libera nova tentativa quando o Resend rejeita o envio', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 403 }));
    service.request('user@example.test');
    await new Promise(resolve => setImmediate(resolve));
    expect(prisma.passwordResetToken.deleteMany).toHaveBeenCalledWith({
      where: { userId: account.id, tokenHash: expect.stringMatching(/^[a-f0-9]{64}$/) },
    });
    expect(Logger.prototype.warn).toHaveBeenCalledWith(expect.stringContaining('HTTP 403'));
  });
});
