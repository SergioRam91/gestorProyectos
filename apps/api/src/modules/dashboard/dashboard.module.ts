import { Controller, Get, Module, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { dashboardFiltroSchema } from '@erp/shared';
import { zod } from '../../common/zod';
import { CoreModule } from '../core/core.module';
import { RequierePermiso, UsuarioActual, UsuarioSesion } from '../security/permisos.decorator';
import { DashboardService } from './dashboard.service';

@ApiTags('Dashboard')
@Controller('dashboard')
class DashboardController {
  constructor(private readonly svc: DashboardService) {}

  @Get()
  @RequierePermiso('dashboard.ver')
  indicadores(@Query(zod(dashboardFiltroSchema)) f: z.infer<typeof dashboardFiltroSchema>, @UsuarioActual() u: UsuarioSesion) {
    return this.svc.indicadores(f, u.id);
  }
}

@Module({ imports: [CoreModule], controllers: [DashboardController], providers: [DashboardService] })
export class DashboardModule {}
