import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { UnauthorizedException } from '@nestjs/common';
import type { Request, Response } from 'express';
jest.unstable_mockModule('@nestjs/throttler', () => ({ Throttle: () => () => undefined }));
const { AuthController } = await import('./auth.controller');

describe('sessão e recuperação por e-mail', () => {
  const user = { id: 'pessoa-qa', name: 'Perfil QA', email: 'perfil@example.test', role: 'ALUNO' };
  const credentials = { email: user.email, password: 'senha-ficticia-de-teste' };
  const session = { user, accessToken: 'token-simulado' };
  const responseCookie = { path: '/', sameSite: 'lax', secure: true, httpOnly: true };
  const auth = {
    login: jest.fn(async () => session),
    register: jest.fn(async () => session),
    logoutEverywhere: jest.fn(async () => {}),
  };
  const recovery = {
    request: jest.fn(() => ({ message: 'Solicitação recebida.' })),
    requestForUser: jest.fn(async () => ({ message: 'Confira o e-mail cadastrado.' })),
    reset: jest.fn(async () => ({ message: 'Senha redefinida.' })),
  };
  const controller = new AuthController(auth as never, recovery as never);
  const cookie = jest.fn();
  const clearCookie = jest.fn();
  const response = { cookie, clearCookie } as unknown as Response;
  const request = { user: { sub: user.id } } as Request & { user: { sub: string } };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.replaceProperty(process, 'env', { NODE_ENV: 'production' });
  });
  afterEach(() => jest.restoreAllMocks());

  it('devolve a identidade no login e mantém a credencial no cookie seguro', async () => {
    await expect(controller.login(credentials, response)).resolves.toEqual(user);
    expect(cookie).toHaveBeenCalledWith('access_token', session.accessToken, {
      ...responseCookie, maxAge: 24 * 60 * 60 * 1000,
    });
  });

  it('usa o mesmo cookie ao cadastrar uma conta', async () => {
    const registration = { name: user.name, ...credentials, passwordConfirmation: credentials.password };
    await expect(controller.register(registration, response)).resolves.toEqual(user);
    expect(auth.register).toHaveBeenCalledWith(registration);
    expect(cookie).toHaveBeenCalledWith('access_token', session.accessToken, expect.objectContaining(responseCookie));
  });

  it('revoga as sessões e limpa o cookie ao sair', async () => {
    await controller.logout(request, response);
    expect(auth.logoutEverywhere).toHaveBeenCalledWith(user.id);
    expect(clearCookie).toHaveBeenCalledWith('access_token', responseCookie);
    expect(controller.me(request)).toEqual(request.user);
  });

  it('usa a identidade autenticada ao solicitar o link pelo perfil', async () => {
    await expect(controller.requestPasswordChange(request)).resolves.toEqual({ message: 'Confira o e-mail cadastrado.' });
    expect(recovery.requestForUser).toHaveBeenCalledWith(user.id);
    expect(() => controller.requestPasswordChange({} as Request)).toThrow(UnauthorizedException);
    await expect(controller.logout({} as Request, response)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(auth.logoutEverywhere).not.toHaveBeenCalled();
  });

  it('solicita recuperação e remove o cookie somente após redefinir com sucesso', async () => {
    controller.requestPasswordRecovery({ email: user.email });
    expect(recovery.request).toHaveBeenCalledWith(user.email);
    const change = { token: 'token-simulado', password: credentials.password, passwordConfirmation: credentials.password };
    recovery.reset.mockRejectedValueOnce(new UnauthorizedException());
    await expect(controller.resetPassword(change, response)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(clearCookie).not.toHaveBeenCalled();
    await expect(controller.resetPassword(change, response)).resolves.toEqual({ message: 'Senha redefinida.' });
    expect(recovery.reset).toHaveBeenLastCalledWith(change);
    expect(clearCookie).toHaveBeenCalledWith('access_token', responseCookie);
  });
});
