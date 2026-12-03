import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service';
import { PasswordRecoveryService } from './password-recovery.service';
import { RequestPasswordRecoveryDto, ResetPasswordDto } from './dto/password-recovery.dto';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { Public } from '../../common/decorators/public.decorator';
import { Throttle } from '@nestjs/throttler';

const COOKIE_NAME = 'access_token';
const COOKIE_MAX_AGE = 24 * 60 * 60 * 1000;

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly passwordRecovery: PasswordRecoveryService,
  ) {}

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Header('Cache-Control', 'no-store')
  @HttpCode(202)
  @Post('forgot-password')
  requestPasswordRecovery(@Body() dto: RequestPasswordRecoveryDto) {
    return this.passwordRecovery.request(dto.email);
  }

  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Header('Cache-Control', 'no-store')
  @HttpCode(202)
  @Post('password-change/request')
  requestPasswordChange(@Req() request: Request & { user?: { sub?: string } }) {
    const id = request.user?.sub;
    if (typeof id !== 'string' || !id.trim()) throw new UnauthorizedException('Entre na sua conta novamente.');
    return this.passwordRecovery.requestForUser(id);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  @Post('reset-password')
  async resetPassword(@Body() dto: ResetPasswordDto, @Res({ passthrough: true }) response: Response) {
    const result = await this.passwordRecovery.reset(dto);
    response.clearCookie(COOKIE_NAME, {
      httpOnly: true, sameSite: 'lax', secure: this.isSecureCookie(), path: '/',
    });
    return result;
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Post('register')
  async register(
    @Body() dto: RegisterDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.authService.register(dto);
    this.setAuthCookie(response, result.accessToken);
    return result.user;
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Post('login')
  async login(
    @Body() dto: LoginDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.authService.login(dto);
    this.setAuthCookie(response, result.accessToken);
    return result.user;
  }

  @Post('logout')
  async logout(
    @Req() request: Request & { user?: { sub?: string } },
    @Res({ passthrough: true }) response: Response,
  ) {
    const id = request.user?.sub;
    if (typeof id !== 'string' || !id.trim()) {
      throw new UnauthorizedException('Usuario nao identificado.');
    }
    // Persistente no PostgreSQL: invalida tambem tokens enviados via Bearer.
    await this.authService.logoutEverywhere(id);
    response.clearCookie(COOKIE_NAME, {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.isSecureCookie(),
      path: '/',
    });
    return { message: 'Logout realizado com sucesso.' };
  }

  @Get('me')
  me(@Req() request: Request & { user?: unknown }) {
    return request.user;
  }

  private isSecureCookie(): boolean {
    const configured = process.env.COOKIE_SECURE?.trim().toLowerCase();

    if (configured === 'true') return true;
    if (configured === 'false') return false;

    return process.env.NODE_ENV === 'production';
  }
  private setAuthCookie(response: Response, token: string) {
    response.cookie(COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.isSecureCookie(),
      maxAge: COOKIE_MAX_AGE,
      path: '/',
    });
  }
}
