import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { BadRequestException, HttpException, Logger } from '@nestjs/common';
import { SafeExceptionFilter } from './safe-exception.filter';

function responseFor(exception: unknown) {
  const json = jest.fn();
  const status = jest.fn(() => ({ json }));
  const host = {
    switchToHttp: () => ({
      getRequest: () => ({ method: 'POST', path: '/users/me', originalUrl: '/users/me?chave=dado-sintetico' }),
      getResponse: () => ({ status }),
    }),
  };
  new SafeExceptionFilter().catch(exception, host as never);
  return { json, status };
}

describe('SafeExceptionFilter', () => {
  afterEach(() => jest.restoreAllMocks());

  it('responde com mensagem genérica para erros internos sem copiar dados ao cliente', () => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    const { json, status } = responseFor(new Error('detalhe interno sintético'));
    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalledWith({
      statusCode: 500, message: 'Erro interno do servidor.', path: '/users/me', timestamp: expect.any(String),
    });
  });

  it('preserva detalhes de validação e o status HTTP previsto', () => {
    const { json, status } = responseFor(new BadRequestException(['Informe o nome.']));
    expect(status).toHaveBeenCalledWith(400);
    expect(json).toHaveBeenCalledWith(expect.objectContaining({
      statusCode: 400, message: ['Informe o nome.'], path: '/users/me',
    }));
  });

  it('adapta uma mensagem HTTP em texto ao formato da API', () => {
    const { json } = responseFor(new HttpException('Operação indisponível.', 409));
    expect(json).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 409, message: 'Operação indisponível.' }));
  });
});
