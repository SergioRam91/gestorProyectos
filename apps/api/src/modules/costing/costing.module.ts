import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module';
import { FinanzasModule } from '../finanzas/finanzas.module';
import { CalculoService } from './calculo.service';
import { CostingController } from './costing.controller';
import { DetalleService } from './detalle.service';
import { ExportService } from './export.service';
import { PlanillasService } from './planillas.service';
import { SnapshotService } from './snapshot.service';

@Module({
  imports: [CatalogModule, FinanzasModule],
  controllers: [CostingController],
  providers: [CalculoService, SnapshotService, PlanillasService, DetalleService, ExportService],
})
export class CostingModule {}
