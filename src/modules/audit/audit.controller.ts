import { Controller, Get, Header, Query } from '@nestjs/common';
import { Roles } from '../../common/decorators/roles.decorator';
import { UserRole } from '../../generated/prisma/client';
import { AuditService } from './audit.service';
import { AuditQueryDto } from './dto/audit-query.dto';

@Controller('audit-logs')
@Roles(UserRole.ADMIN)
export class AuditController {
  constructor(private readonly service: AuditService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  list(@Query() query: AuditQueryDto) {
    return this.service.list(query);
  }
}
