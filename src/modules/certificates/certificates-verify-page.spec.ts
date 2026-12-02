import { jest } from '@jest/globals';
import { CertificatesController } from './certificates.controller';

describe('Verificação pública via QR (3C)', () => {
  it('escapa os dados retornados pela API e não insere scripts inline', async () => {
    const service = {
      validateCode: jest.fn().mockResolvedValue({
        valid: true,
        certificate: {
          scope: 'EVENT', participantName: '<script>alert(1)</script>',
          eventTitle: 'Evento <IFCE>', certifiedHours: 2,
          validationCode: 'SIGE-DEMO',
        },
      } as never),
    };
    const response = {
      set: jest.fn(), status: jest.fn(), send: jest.fn(),
    };
    response.status.mockReturnValue(response as never);
    await new CertificatesController(service as never).verifyPage('SIGE-DEMO', response as never);
    const html = response.send.mock.calls[0][0] as string;
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('Evento &lt;IFCE&gt;');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('Certificado válido');
  });

  it.each([
    ['Certificado não encontrado.', 'SIGE-NAO-ENCONTRADO'],
    ['Este certificado foi revogado.', 'SIGE-REVOGADO'],
  ])('mostra estado inválido sem dados de participante: %s', async (message, code) => {
    const service = { validateCode: jest.fn().mockResolvedValue({ valid: false, message } as never) };
    const response = { set: jest.fn(), status: jest.fn(), send: jest.fn() };
    response.status.mockReturnValue(response as never);
    await new CertificatesController(service as never).verifyPage(code, response as never);
    const html = response.send.mock.calls[0][0] as string;
    expect(response.status).toHaveBeenCalledWith(200);
    expect(response.set).toHaveBeenCalledWith(expect.objectContaining({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }));
    expect(html).toContain('Certificado inválido');
    expect(html).toContain(message);
    expect(html).not.toContain('<dt>Participante</dt>');
  });

  it('identifica explicitamente certificado válido de ação (legado)', async () => {
    const service = { validateCode: jest.fn().mockResolvedValue({ valid: true, certificate: { scope: 'ACTION', participantName: 'Pessoa de teste', eventTitle: 'Evento de teste', certifiedHours: 1, validationCode: 'SIGE-LEGADO' } } as never) };
    const response = { set: jest.fn(), status: jest.fn(), send: jest.fn() };
    response.status.mockReturnValue(response as never);
    await new CertificatesController(service as never).verifyPage('SIGE-LEGADO', response as never);
    const html = response.send.mock.calls[0][0] as string;
    expect(html).toContain('Certificado válido');
    expect(html).toContain('Certificado de ação (legado)');
    expect(html).toContain('1 horas');
  });
});
