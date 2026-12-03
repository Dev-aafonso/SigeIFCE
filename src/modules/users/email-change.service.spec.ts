import { BadRequestException, ConflictException, Logger, ServiceUnavailableException, UnauthorizedException, UnprocessableEntityException } from '@nestjs/common';
import { afterEach, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import * as argon2 from 'argon2';
import { createHash } from 'node:crypto';
import { EmailChangeService } from './email-change.service';

describe('EmailChangeService', () => {
  const oldEmail = 'atual@example.test';
  const newEmail = 'novo@example.test';
  const id = 'user-qa';
  const currentPassword = 'senha-original-de-teste';
  const token = 't'.repeat(43);
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const env = process.env;
  let password: string;

  const tokens = { findUnique: jest.fn(), deleteMany: jest.fn() };
  const tx = {
    emailChangeToken: { deleteMany: jest.fn() },
    passwordResetToken: { deleteMany: jest.fn() },
    user: { updateMany: jest.fn() },
  };
  const prisma = {
    user: { findUnique: jest.fn() },
    emailChangeToken: tokens,
    $executeRaw: jest.fn(),
    $transaction: jest.fn((work: (transaction: typeof tx) => Promise<void>) => work(tx)),
  };
  const service = new EmailChangeService(prisma as never);

  beforeAll(async () => { password = await argon2.hash(currentPassword); });
  beforeEach(() => {
    jest.clearAllMocks();
    process.env = { ...env, APP_URL: 'https://sige.example.test', RESEND_API_KEY: 'test-only', PASSWORD_RESET_FROM: 'sige@example.test' };
    prisma.user.findUnique.mockResolvedValueOnce({ email: oldEmail, password, isActive: true, sessionVersion: 7 } as never)
      .mockResolvedValue(null as never);
    prisma.$executeRaw.mockResolvedValue(1 as never);
    tx.emailChangeToken.deleteMany.mockResolvedValue({ count: 1 } as never);
    tx.user.updateMany.mockResolvedValue({ count: 1 } as never);
    tokens.findUnique.mockResolvedValue({
      userId: id, currentEmail: oldEmail, newEmail, sessionVersion: 7, expiresAt: new Date(Date.now() + 60_000),
    } as never);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    process.env = env;
    jest.restoreAllMocks();
  });

  it('entrega um link ao novo endereço e persiste somente o hash', async () => {
    const send = jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 200 }));
    await expect(service.request(id, { newEmail: ' NOVO@EXAMPLE.TEST ', currentPassword })).resolves.toHaveProperty('message');
    const mail = JSON.parse(String(send.mock.calls[0][1]?.body));
    expect(mail.to).toEqual([newEmail]);
    const url = new URL(mail.text.split('\n').find((line: string) => line.startsWith('https://')));
    expect(url.pathname).toBe('/confirmar-email');
    const issued = new URLSearchParams(url.hash.slice(1)).get('token')!;
    expect(issued).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(prisma.$executeRaw.mock.calls[0]).toContain(createHash('sha256').update(issued).digest('hex'));
    expect(prisma.$executeRaw.mock.calls[0]).not.toContain(issued);
    expect(tx.user.updateMany).not.toHaveBeenCalled();
  });

  it('não aceita senha incorreta, endereço igual ou endereço ocupado', async () => {
    await expect(service.request(id, { newEmail, currentPassword: 'teste-incorreto' })).rejects.toBeInstanceOf(UnauthorizedException);
    prisma.user.findUnique.mockResolvedValueOnce({ email: oldEmail, password, isActive: true, sessionVersion: 7 } as never);
    await expect(service.request(id, { newEmail: oldEmail, currentPassword })).rejects.toBeInstanceOf(BadRequestException);
    prisma.user.findUnique.mockResolvedValueOnce({ email: oldEmail, password, isActive: true, sessionVersion: 7 } as never)
      .mockResolvedValueOnce({ id: 'outra-conta' } as never);
    await expect(service.request(id, { newEmail, currentPassword })).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
  });

  it('descarta o token quando o provedor recusa o envio e permite nova solicitação', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 403 }));
    await expect(service.request(id, { newEmail, currentPassword })).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(tokens.deleteMany).toHaveBeenCalledWith({ where: { userId: id, tokenHash: expect.stringMatching(/^[a-f0-9]{64}$/) } });
  });

  it('informa a restrição do remetente de teste e descarta o link recusado', async () => {
    process.env.PASSWORD_RESET_FROM = 'SIGE IFCE <onboarding@resend.dev>';
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      message: 'You can only send testing emails to your own email address (private@example.test).',
    }), { status: 403 }));

    await expect(service.request(id, { newEmail, currentPassword })).rejects.toBeInstanceOf(UnprocessableEntityException);
    expect(tokens.deleteMany).toHaveBeenCalledTimes(1);
    expect(Logger.prototype.warn).not.toHaveBeenCalledWith(expect.stringContaining('private@example.test'));
    expect(tx.user.updateMany).not.toHaveBeenCalled();
  });

  it('confirma apenas uma vez, invalida sessões e avisa o endereço anterior', async () => {
    const send = jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 200 }));
    await expect(service.confirm(token)).resolves.toHaveProperty('message');
    expect(tokens.findUnique).toHaveBeenCalledWith({ where: { tokenHash } });
    expect(tx.user.updateMany).toHaveBeenCalledWith({
      where: { id, email: oldEmail, sessionVersion: 7, isActive: true },
      data: { email: newEmail, sessionVersion: { increment: 1 } },
    });
    expect(tx.passwordResetToken.deleteMany).toHaveBeenCalledWith({ where: { userId: id } });
    expect(JSON.parse(String(send.mock.calls[0][1]?.body)).to).toEqual([oldEmail]);
    tx.emailChangeToken.deleteMany.mockResolvedValueOnce({ count: 0 } as never);
    await expect(service.confirm(token)).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.user.updateMany).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('recusa confirmação vencida ou associada a uma versão anterior da conta', async () => {
    tokens.findUnique.mockResolvedValueOnce({ expiresAt: new Date(Date.now() - 1) } as never);
    await expect(service.confirm(token)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    tx.user.updateMany.mockResolvedValueOnce({ count: 0 } as never);
    await expect(service.confirm(token)).rejects.toBeInstanceOf(BadRequestException);
  });
});
