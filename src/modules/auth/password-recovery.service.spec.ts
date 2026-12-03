import { Logger, ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { PasswordRecoveryService } from './password-recovery.service';

describe('PasswordRecoveryService.request', () => {
  const originalEnv = process.env;
  const account = { id: 'user-qa', email: 'user@example.test', isActive: true, sessionVersion: 1 };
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
    jest.useRealTimers();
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
    const mail = JSON.parse(String(send.mock.calls[0][1]?.body));
    const link = mail.text.split('\n').find((line: string) => line.startsWith('https://'));
    expect(new URLSearchParams(new URL(link).hash.slice(1)).get('token')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(mail.html).toContain(`href="${link}"`);
    expect(mail.html).toContain('Redefinir minha senha');
    expect(mail.html).toContain('30 minutos');
    expect(mail.text).toContain('30 minutos');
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

  it('explica a restrição do remetente de teste apenas para a conta autenticada', async () => {
    process.env.PASSWORD_RESET_FROM = 'SIGE IFCE <onboarding@resend.dev>';
    jest.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({
      message: 'You can only send testing emails to your own email address (private@example.test).',
    }), { status: 403 }));

    await expect(service.requestForUser(account.id)).rejects.toBeInstanceOf(UnprocessableEntityException);
    expect(prisma.passwordResetToken.deleteMany).toHaveBeenCalledTimes(1);
    expect(service.request(account.email).message).toContain('Se o e-mail estiver cadastrado');
    await new Promise(resolve => setImmediate(resolve));
    expect(prisma.passwordResetToken.deleteMany).toHaveBeenCalledTimes(2);
    expect(Logger.prototype.warn).not.toHaveBeenCalledWith(expect.stringContaining('private@example.test'));
  });

  it('repete uma falha temporária com o mesmo link e a mesma chave de envio', async () => {
    jest.useFakeTimers();
    const send = jest.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }));

    service.request('user@example.test');
    await jest.advanceTimersByTimeAsync(749);
    expect(send).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);
    expect(send).toHaveBeenCalledTimes(2);
    const [first, second] = send.mock.calls.map(([, request]) => request);
    expect(first.headers['Idempotency-Key']).toMatch(/^password-reset\/[\da-f-]+$/);
    expect(second.headers['Idempotency-Key']).toBe(first.headers['Idempotency-Key']);
    expect(second.body).toBe(first.body);
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
    expect(prisma.passwordResetToken.deleteMany).not.toHaveBeenCalled();
  });

  it('mantém o link quando a primeira tentativa pode ter sido aceita', async () => {
    jest.useFakeTimers();
    const send = jest.spyOn(globalThis, 'fetch')
      .mockRejectedValueOnce(new TypeError('falha de conexão simulada'))
      .mockResolvedValueOnce(new Response(null, { status: 403 }));

    service.request('user@example.test');
    await jest.advanceTimersByTimeAsync(750);
    expect(send).toHaveBeenCalledTimes(2);
    expect(prisma.passwordResetToken.deleteMany).not.toHaveBeenCalled();
    expect(Logger.prototype.warn).toHaveBeenCalledWith(expect.stringContaining('Não foi possível confirmar'));
  });

  it('respeita uma espera longa solicitada pelo provedor, sem disparar outra tentativa imediata', async () => {
    const send = jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, {
      status: 429, headers: { 'Retry-After': '60' },
    }));
    service.request('user@example.test');
    await new Promise(resolve => setImmediate(resolve));
    expect(send).toHaveBeenCalledTimes(1);
    expect(prisma.passwordResetToken.deleteMany).toHaveBeenCalledTimes(1);
  });

  it('responde da mesma forma para uma conta inexistente e não envia mensagem', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    const send = jest.spyOn(globalThis, 'fetch');
    expect(service.request('inexistente@example.test').message).toContain('Se o e-mail estiver cadastrado');
    await new Promise(resolve => setImmediate(resolve));
    expect(send).not.toHaveBeenCalled();
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
  });

  it('para a troca autenticada, busca pelo identificador da sessão e envia ao endereço cadastrado', async () => {
    const send = jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 200 }));
    await expect(service.requestForUser(account.id)).resolves.toEqual({ message: expect.stringContaining('Link solicitado') });
    expect(prisma.user.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: account.id } }));
    const mail = JSON.parse(String(send.mock.calls[0][1]?.body));
    expect(mail.to).toEqual([account.email]);
    expect(mail.text).toContain('/recuperar-senha#token=');
  });

  it('sinaliza indisponibilidade somente ao solicitante autenticado quando o provedor recusa', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 403 }));
    await expect(service.requestForUser(account.id)).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(prisma.passwordResetToken.deleteMany).toHaveBeenCalledTimes(1);
  });
});
