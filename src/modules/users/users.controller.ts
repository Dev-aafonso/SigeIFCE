import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  Patch,
  Req,
  Res,
  UploadedFile,
  UnauthorizedException,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { Roles } from '../../common/decorators/roles.decorator';
import { UserRole } from '../../generated/prisma/client';
import { SelectRoleDto } from '../auth/dto/select-role.dto';
import { Throttle } from '@nestjs/throttler';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { UpdateStatusDto } from './dto/update-status.dto';
import { MAX_AVATAR_BYTES, UsersService } from './users.service';

const ACCOUNT_ROLES = [UserRole.ADMIN, UserRole.ORGANIZADOR, UserRole.PROFESSOR, UserRole.ALUNO] as const;

type AuthenticatedRequest = Request & {
  user?: {
    sub?: string;
  };
};

function getAuthenticatedUserId(request: AuthenticatedRequest): string {
  const id = request.user?.sub;

  if (typeof id !== 'string' || !id.trim()) {
    throw new UnauthorizedException(
      'Não foi possível identificar o usuário autenticado.',
    );
  }

  return id;
}

@Controller('users')
@Roles(UserRole.ADMIN)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get('me')
  @Roles(...ACCOUNT_ROLES)
  findMyProfile(@Req() request: AuthenticatedRequest) {
    return this.usersService.findMyProfile(
      getAuthenticatedUserId(request),
    );
  }

  @Patch('me')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Roles(...ACCOUNT_ROLES)
  updateMyProfile(
    @Req() request: AuthenticatedRequest,
    @Body() dto: UpdateProfileDto,
  ) {
    return this.usersService.updateMyProfile(
      getAuthenticatedUserId(request),
      dto,
    );
  }

  @Get('me/avatar')
  @Roles(...ACCOUNT_ROLES)
  @Header('Cache-Control', 'private, no-store')
  async findMyAvatar(@Req() request: AuthenticatedRequest, @Res() response: Response) {
    const bytes = await this.usersService.findMyAvatar(getAuthenticatedUserId(request));
    if (!bytes) return response.status(204).end();
    return response.type('image/jpeg').send(Buffer.from(bytes));
  }

  @Patch('me/avatar')
  @Roles(...ACCOUNT_ROLES)
  @HttpCode(204)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @UseInterceptors(FileInterceptor('avatar', { limits: { fileSize: MAX_AVATAR_BYTES, files: 1, fields: 0 } }))
  saveMyAvatar(
    @Req() request: AuthenticatedRequest,
    @UploadedFile() file?: { buffer: Buffer; mimetype: string },
  ) {
    return this.usersService.saveMyAvatar(getAuthenticatedUserId(request), file);
  }

  @Delete('me/avatar')
  @Roles(...ACCOUNT_ROLES)
  @HttpCode(204)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  removeMyAvatar(@Req() request: AuthenticatedRequest) {
    return this.usersService.removeMyAvatar(getAuthenticatedUserId(request));
  }

  @Get()
  findAll() {
    return this.usersService.findAll();
  }

  @Get(':id')
  findById(@Param('id') id: string) {
    return this.usersService.findById(id);
  }

  @Patch(':id/role')
  updateRole(@Param('id') id: string, @Body() dto: SelectRoleDto) {
    return this.usersService.updateRole(id, dto.role);
  }

  @Patch(':id/status')
  updateStatus(@Param('id') id: string, @Body() dto: UpdateStatusDto, @Req() request: AuthenticatedRequest) {
    return this.usersService.updateStatus(id, dto.isActive, getAuthenticatedUserId(request));
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.usersService.remove(id);
  }
}
