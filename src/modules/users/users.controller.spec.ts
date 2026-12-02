import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { UnauthorizedException } from '@nestjs/common';
import { UserRole } from '../../generated/prisma/client';
import { ROLES_KEY } from '../../common/decorators/roles.decorator';
import { UsersController } from './users.controller';

describe('UsersController — contratos de perfil e administração', () => {
  const service = { findMyProfile: jest.fn(), updateMyProfile: jest.fn(), changeMyPassword: jest.fn(), findAll: jest.fn(), findById: jest.fn(), updateRole: jest.fn(), updateStatus: jest.fn(), remove: jest.fn() };
  const controller = new UsersController(service as never);
  const request = { user: { sub: 'user-test' } } as never;

  beforeEach(() => jest.clearAllMocks());

  it('permite autogestão aos perfis reconhecidos e mantém administração restrita a ADMIN', () => {
    expect(Reflect.getMetadata(ROLES_KEY, UsersController)).toEqual([UserRole.ADMIN]);
    const allowed = [UserRole.ADMIN, UserRole.ORGANIZADOR, UserRole.PROFESSOR, UserRole.ALUNO];
    for (const method of [controller.findMyProfile, controller.updateMyProfile, controller.changeMyPassword]) {
      expect(Reflect.getMetadata(ROLES_KEY, method)).toEqual(allowed);
    }
  });

  it('encaminha a identidade da sessão para as operações do próprio usuário', () => {
    const profile = { name: 'Pessoa de teste', email: 'account@example.test' };
    const password = { currentPassword: 'fixture-original', newPassword: 'fixture-nova', passwordConfirmation: 'fixture-nova' };
    controller.findMyProfile(request);
    controller.updateMyProfile(request, profile);
    controller.changeMyPassword(request, password);
    expect(service.findMyProfile).toHaveBeenCalledWith('user-test');
    expect(service.updateMyProfile).toHaveBeenCalledWith('user-test', profile);
    expect(service.changeMyPassword).toHaveBeenCalledWith('user-test', password);
  });

  it('rejeita ausência de identidade antes de delegar operações de autogestão', () => {
    expect(() => controller.findMyProfile({} as never)).toThrow(UnauthorizedException);
    expect(() => controller.updateMyProfile({ user: { sub: ' ' } } as never, { name: 'Pessoa', email: 'account@example.test' })).toThrow(UnauthorizedException);
    expect(service.findMyProfile).not.toHaveBeenCalled();
    expect(service.updateMyProfile).not.toHaveBeenCalled();
  });

  it('delega operações de administração com o identificador e solicitante corretos', () => {
    controller.findAll();
    controller.findById('target-test');
    controller.updateRole('target-test', { role: UserRole.PROFESSOR });
    controller.updateStatus('target-test', { isActive: false }, request);
    controller.remove('target-test');
    expect(service.findAll).toHaveBeenCalledTimes(1);
    expect(service.findById).toHaveBeenCalledWith('target-test');
    expect(service.updateRole).toHaveBeenCalledWith('target-test', UserRole.PROFESSOR);
    expect(service.updateStatus).toHaveBeenCalledWith('target-test', false, 'user-test');
    expect(service.remove).toHaveBeenCalledWith('target-test');
  });
});
