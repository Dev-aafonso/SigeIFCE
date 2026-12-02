import { Body, Controller, Header, HttpCode, Post, Req, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../../common/decorators/public.decorator';
import { ConfirmEmailChangeDto, RequestEmailChangeDto } from './dto/email-change.dto';
import { EmailChangeService } from './email-change.service';

@Controller('users/me/email-change')
export class EmailChangeController {
  constructor(private readonly service: EmailChangeService) {}

  @Post()
  @Header('Cache-Control', 'no-store')
  @HttpCode(202)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  request(@Req() request: Request & { user?: { sub?: string } }, @Body() dto: RequestEmailChangeDto) {
    const id = request.user?.sub;
    if (typeof id !== 'string' || !id.trim()) throw new UnauthorizedException('Entre na sua conta novamente.');
    return this.service.request(id, dto);
  }

  @Public()
  @Post('confirm')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  confirm(@Body() dto: ConfirmEmailChangeDto) {
    return this.service.confirm(dto.token);
  }
}
