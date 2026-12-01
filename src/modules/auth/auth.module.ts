import 'dotenv/config';
import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { PasswordRecoveryService } from './password-recovery.service';
import { PrismaModule } from '../../database/prisma.module';

const jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret || jwtSecret.length < 32 || jwtSecret === 'sige-ifce-dev-secret-change-me') {
  throw new Error('ConfiguraÃ§Ã£o insegura: defina JWT_SECRET com pelo menos 32 caracteres aleatÃ³rios.');
}

@Module({
  imports: [
    PrismaModule,
    JwtModule.register({
      secret: jwtSecret,
      signOptions: { expiresIn: '1d' },
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, PasswordRecoveryService],
  exports: [AuthService, JwtModule],
})
export class AuthModule {}
