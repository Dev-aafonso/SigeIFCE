import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { IS_PUBLIC_KEY } from '../../common/decorators/public.decorator';
import { UserRole } from '../../generated/prisma/client';
import { CertificatesController } from './certificates.controller';

describe('CertificatesController — contratos HTTP de certificação', () => {
  const service = { issueForRegistration: jest.fn(), getEventEligibility: jest.fn(), listEventCandidates: jest.fn(), issueForEvent: jest.fn(), findMine: jest.fn(), validateCode: jest.fn(), download: jest.fn(), findOneForRequester: jest.fn() };
  const controller = new CertificatesController(service as never);
  const requester = { id: 'user-test', role: UserRole.ALUNO };
  const request = { user: { sub: requester.id, role: requester.role } } as never;

  beforeEach(() => jest.clearAllMocks());

  it('torna públicas somente as rotas de validação por código e página QR', () => {
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, controller.validate)).toBe(true);
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, controller.verifyPage)).toBe(true);
    for (const method of [controller.issueForRegistration, controller.eligibility, controller.candidates, controller.issueForEvent, controller.findMine, controller.download, controller.findOne]) {
      expect(Reflect.getMetadata(IS_PUBLIC_KEY, method)).toBeUndefined();
    }
  });

  it('delega emissão, elegibilidade, candidatos e consulta com identidade da sessão', () => {
    controller.issueForRegistration('registration-test', request);
    controller.eligibility('event-test', 'user-test', request);
    controller.candidates('event-test', request);
    controller.issueForEvent('event-test', { userId: 'user-test' }, request);
    controller.findMine(request);
    controller.findOne('certificate-test', request);
    expect(service.issueForRegistration).toHaveBeenCalledWith('registration-test', requester);
    expect(service.getEventEligibility).toHaveBeenCalledWith('event-test', requester, 'user-test');
    expect(service.listEventCandidates).toHaveBeenCalledWith('event-test', requester);
    expect(service.issueForEvent).toHaveBeenCalledWith('event-test', requester, 'user-test');
    expect(service.findMine).toHaveBeenCalledWith('user-test');
    expect(service.findOneForRequester).toHaveBeenCalledWith('certificate-test', requester);
  });

  it('encaminha o código público de validação sem dados do usuário', () => {
    controller.validate('SIGE-CODE-TEST');
    expect(service.validateCode).toHaveBeenCalledWith('SIGE-CODE-TEST');
  });

  it('transmite PDF com anexo e cabeçalhos para impedir armazenamento compartilhado', async () => {
    const buffer = Buffer.from('%PDF-test');
    service.download.mockResolvedValue({ buffer, filename: 'certificado-SIGE-TEST.pdf' } as never);
    const response = { set: jest.fn(), end: jest.fn() };
    await controller.download('certificate-test', request, response as never);
    expect(service.download).toHaveBeenCalledWith('certificate-test', requester);
    expect(response.set).toHaveBeenCalledWith({ 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="certificado-SIGE-TEST.pdf"', 'Content-Length': String(buffer.length), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    expect(response.end).toHaveBeenCalledWith(buffer);
  });
});
