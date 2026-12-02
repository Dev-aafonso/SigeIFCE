import {
  Controller,
  Delete,
  Get,
  Header,
  Query,
  Param,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';

import { RegistrationsService } from './registrations.service';
import { RegistrationQueryDto } from './dto/registration-query.dto';
import { WaitlistQueryDto } from './dto/waitlist-query.dto';

type AuthenticatedRequest = Request & {
  user?: {
    id?: string;
    userId?: string;
    sub?: string;
  };
};

@Controller('registrations')
export class RegistrationsController {
  constructor(
    private readonly registrationsService: RegistrationsService,
  ) {}

  /** Nunca aceita um userId do navegador: o histórico pertence ao JWT. */
  @Get('me')
  listMine(
    @Req() request: AuthenticatedRequest,
    @Query() query: RegistrationQueryDto,
  ) {
    return this.registrationsService.listMine(
      this.userId(request), query,
    );
  }

  private userId(request: AuthenticatedRequest): string {
    const userId = request.user?.sub ?? request.user?.id ?? request.user?.userId;
    if (!userId) {
      throw new UnauthorizedException('Usuário autenticado não identificado.');
    }
    return userId;
  }

  @Get('waitlist/me')
  @Header('Cache-Control', 'no-store')
  listWaitlist(@Req() request: AuthenticatedRequest, @Query() query: WaitlistQueryDto) {
    return this.registrationsService.listWaitlistMine(this.userId(request), query);
  }

  @Post('actions/:actionId/waitlist')
  joinWaitlist(@Param('actionId') actionId: string, @Req() request: AuthenticatedRequest) {
    return this.registrationsService.joinWaitlist(this.userId(request), actionId);
  }

  @Delete('actions/:actionId/waitlist')
  leaveWaitlist(@Param('actionId') actionId: string, @Req() request: AuthenticatedRequest) {
    return this.registrationsService.leaveWaitlist(this.userId(request), actionId);
  }

  @Post('actions/:actionId')
  async create(
    @Param('actionId') actionId: string,
    @Req() request: AuthenticatedRequest,
  ) {
    const userId = this.userId(request);

    return this.registrationsService.createForAction(userId, actionId);
  }
  @Delete('actions/:actionId')
  async cancelForAction(
    @Param('actionId') actionId: string,
    @Req() request: AuthenticatedRequest,
  ) {
    const userId = this.userId(request);

    return this.registrationsService.cancelForAction(userId, actionId);
  }
}
