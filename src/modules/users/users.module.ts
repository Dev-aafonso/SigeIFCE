import { Module } from '@nestjs/common';
import { PrismaModule } from '../../database/prisma.module';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';
import { EmailChangeController } from './email-change.controller';
import { EmailChangeService } from './email-change.service';

@Module({
  imports: [PrismaModule],
  controllers: [UsersController, EmailChangeController],
  providers: [UsersService, EmailChangeService],
  exports: [UsersService],
})
export class UsersModule {}
