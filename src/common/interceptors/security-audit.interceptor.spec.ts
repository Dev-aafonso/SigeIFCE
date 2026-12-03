import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { ConflictException, Logger } from '@nestjs/common';
import { firstValueFrom, of, throwError } from 'rxjs';
import type { AdministrativeAuditRecord, AuditService } from '../../modules/audit/audit.service';
import { SecurityAuditInterceptor } from './security-audit.interceptor';

describe('SecurityAuditInterceptor', () => {
  const record = jest.fn(async (_entry: AdministrativeAuditRecord) => {});
  const audit = new SecurityAuditInterceptor({ record } as unknown as AuditService);
  let log: ReturnType<typeof jest.spyOn<typeof Logger.prototype, 'log'>>;
  beforeEach(() => {
    record.mockReset().mockImplementation(async () => {});
    log = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  function context(method: string, baseUrl: string, path: string, role = 'ADMIN') {
    return {
      switchToHttp: () => ({
        getRequest: () => ({
          method, baseUrl, route: { path }, user: { sub: 'qa-actor', role },
          params: { id: 'event-42' }, body: { password: 'segredo-sintetico' },
        }),
        getResponse: () => ({ statusCode: 201 }),
      }),
    } as never;
  }

  it('persiste a criação por um administrador com o identificador retornado', async () => {
    const result = { id: 'event-42', privateValue: 'valor-do-retorno' };
    await expect(firstValueFrom(audit.intercept(context('POST', '/events', ''), { handle: () => of(result) }))).resolves.toBe(result);
    expect(record).toHaveBeenCalledWith(expect.objectContaining({
      actorId: 'qa-actor', actorRole: 'ADMIN', route: '/events', targetId: 'event-42', outcome: 'success', statusCode: 201,
    }));
    expect(log.mock.calls[0]?.[0]).not.toContain('valor-do-retorno');
    expect(log.mock.calls[0]?.[0]).not.toContain('segredo-sintetico');
  });

  it('registra a operação recusada e preserva a exceção original', async () => {
    const failure = new ConflictException('detalhe-sintetico');
    await expect(firstValueFrom(audit.intercept(context('POST', '/events', '/:id/publish'), {
      handle: () => throwError(() => failure),
    }))).rejects.toBe(failure);
    expect(record).toHaveBeenCalledWith(expect.objectContaining({
      route: '/events/:id/publish', targetId: 'event-42', statusCode: 409, outcome: 'failure',
    }));
    expect(log.mock.calls[0]?.[0]).not.toContain('detalhe-sintetico');
  });

  it('preserva o resultado da operação quando o histórico está indisponível', async () => {
    record.mockRejectedValueOnce(new Error('banco de teste indisponível'));
    await expect(firstValueFrom(audit.intercept(context('PATCH', '/events', '/:id'), {
      handle: () => of({ id: 'event-42' }),
    }))).resolves.toEqual({ id: 'event-42' });
    expect(record).toHaveBeenCalledTimes(1);
  });

  it('exclui autenticação e leitura do registro e limita a persistência aos administradores e gestores', async () => {
    const handler = { handle: () => of('ok') };
    await firstValueFrom(audit.intercept(context('GET', '/events', ''), handler));
    await firstValueFrom(audit.intercept(context('POST', '/auth', '/login'), handler));
    expect(log).not.toHaveBeenCalled();
    await firstValueFrom(audit.intercept(context('PATCH', '/users', '/:id/status', 'ALUNO'), handler));
    expect(log).toHaveBeenCalledTimes(1);
    expect(record).not.toHaveBeenCalled();
  });
});
