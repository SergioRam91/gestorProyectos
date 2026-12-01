import { Controller, Get, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { auditoriaFiltroSchema } from '@erp/shared';
import { zod } from '../../common/zod';
import { RequierePermiso } from '../security/permisos.decorator';
import { AuditService } from './audit.service';

@ApiTags('Auditoría')
@Controller('auditoria')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  @RequierePermiso('auditoria.ver')
  listar(@Query(zod(auditoriaFiltroSchema)) f: ReturnType<typeof auditoriaFiltroSchema.parse>) {
    return this.audit.listar(f);
  }
}
