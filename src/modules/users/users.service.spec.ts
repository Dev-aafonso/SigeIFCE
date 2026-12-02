import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { BadRequestException, ConflictException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { UserRole } from '../../generated/prisma/client';
import { UsersService } from './users.service';

describe('UsersService — perfil e integridade da conta', () => {
  const account = { id: 'user-test', name: 'Pessoa de teste', email: 'account@example.test', role: UserRole.ALUNO, isActive: true };
  const prisma = { user: { findMany: jest.fn(), findUnique: jest.fn(), update: jest.fn(), delete: jest.fn() } };
  const service = new UsersService(prisma as never);

  beforeEach(() => {
    jest.resetAllMocks();
    prisma.user.findUnique.mockResolvedValue(account as never);
    prisma.user.findMany.mockResolvedValue([account] as never);
    prisma.user.update.mockResolvedValue(account as never);
    prisma.user.delete.mockResolvedValue(account as never);
  });

  it('consulta listagem apenas com campos de perfil, nunca com credenciais', async () => {
    expect(await service.findAll()).toEqual([account]);
    expect(prisma.user.findMany).toHaveBeenCalledWith({
      select: { id: true, name: true, email: true, role: true, isActive: true, lastAccessAt: true, enrollmentNumber: true, course: true, campus: true },
      orderBy: { email: 'asc' },
    });
  });

  it('consulta a identidade e informa ausência de usuário', async () => {
    expect(await service.findById(account.id)).toBe(account);
    expect(prisma.user.findUnique).toHaveBeenCalledWith({ where: { id: account.id }, select: { id: true, email: true, role: true } });
    prisma.user.findUnique.mockResolvedValue(null as never);
    await expect(service.findById('missing')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('consulta o próprio perfil selecionando somente dados permitidos', async () => {
    expect(await service.findMyProfile(account.id)).toBe(account);
    expect(prisma.user.findUnique).toHaveBeenCalledWith({
      where: { id: account.id },
      select: { id: true, name: true, email: true, role: true, isActive: true, lastAccessAt: true, enrollmentNumber: true, course: true, campus: true },
    });
    prisma.user.findUnique.mockResolvedValue(null as never);
    await expect(service.findMyProfile('missing')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('normaliza nome, email e campos acadêmicos, inclusive valores vazios', async () => {
    const dto = { name: '  Pessoa  ', email: ' ACCOUNT@EXAMPLE.TEST ', enrollmentNumber: ' 123 ', course: ' ', campus: ' Cedro ' };
    expect(await service.updateMyProfile(account.id, dto)).toBe(account);
    expect(prisma.user.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: account.id }, data: { name: 'Pessoa', enrollmentNumber: '123', course: null, campus: 'Cedro' } }));
  });

  it('preserva campos opcionais não informados', async () => {
    await service.updateMyProfile(account.id, { name: 'Pessoa', email: 'account@example.test' });
    expect(prisma.user.update).toHaveBeenCalledWith(expect.objectContaining({ data: { name: 'Pessoa' } }));
  });

  it('não altera um perfil cujo nome está incompleto', async () => {
    await expect(service.updateMyProfile(account.id, { name: '  P  ', email: 'account@example.test' })).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('mantém respostas de domínio quando o banco encontra concorrência ou registro ausente', async () => {
    const dto = { name: 'Pessoa', email: 'account@example.test' };
    prisma.user.update.mockRejectedValueOnce({ code: 'P2002' } as never);
    await expect(service.updateMyProfile(account.id, dto)).rejects.toBeInstanceOf(ConflictException);
    prisma.user.update.mockRejectedValueOnce({ code: 'P2025' } as never);
    await expect(service.updateMyProfile(account.id, dto)).rejects.toBeInstanceOf(NotFoundException);
    const underlying = new Error('Falha simulada');
    prisma.user.update.mockRejectedValueOnce(underlying as never);
    await expect(service.updateMyProfile(account.id, dto)).rejects.toBe(underlying);
  });

  it('exige a senha atual válida para alterar o endereço de recuperação', async () => {
    const dto = { name: account.name, email: 'new@example.test' };
    await expect(service.updateMyProfile(account.id, dto)).rejects.toBeInstanceOf(UnauthorizedException);
    const password = await argon2.hash('fixture-original');
    prisma.user.findUnique.mockResolvedValueOnce({ ...account, password } as never);
    await expect(service.updateMyProfile(account.id, { ...dto, currentPassword: 'fixture-incorreta' })).rejects.toBeInstanceOf(UnauthorizedException);
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('altera o e-mail com a senha correta e invalida as sessões anteriores', async () => {
    const currentPassword = 'fixture-original';
    const email = 'new@example.test';
    prisma.user.findUnique.mockResolvedValue({ ...account, sessionVersion: 2, password: await argon2.hash(currentPassword) } as never);
    await service.updateMyProfile(account.id, { name: account.name, email, currentPassword });
    expect(prisma.user.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: account.id, email: account.email, sessionVersion: 2, isActive: true },
      data: { name: account.name, email, sessionVersion: { increment: 1 } },
    }));
    prisma.user.update.mockRejectedValueOnce({ code: 'P2025' } as never);
    await expect(service.updateMyProfile(account.id, { name: account.name, email, currentPassword })).rejects.toBeInstanceOf(ConflictException);
  });

  it('invalida sessões quando o perfil administrativo modifica papel ou status', async () => {
    await service.updateRole(account.id, UserRole.PROFESSOR);
    expect(prisma.user.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: account.id }, data: { role: UserRole.PROFESSOR, sessionVersion: { increment: 1 } } }));
    await service.updateStatus(account.id, false, 'admin-test');
    expect(prisma.user.update).toHaveBeenCalledWith({ where: { id: account.id }, data: { isActive: false, sessionVersion: { increment: 1 } }, select: { id: true, isActive: true } });
  });

  it('não executa atualização ou remoção quando o registro não existe', async () => {
    prisma.user.findUnique.mockResolvedValue(null as never);
    await expect(service.updateRole('missing', UserRole.ALUNO)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.updateStatus('missing', false, 'admin-test')).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.remove('missing')).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(prisma.user.delete).not.toHaveBeenCalled();
  });

  it('remove o usuário localizado e retorna apenas uma mensagem de resultado', async () => {
    expect(await service.remove(account.id)).toEqual({ message: 'Usuário removido com sucesso.' });
    expect(prisma.user.delete).toHaveBeenCalledWith({ where: { id: account.id } });
  });
});
