import { Module } from '@nestjs/common';
import { ComponentesController, MaestrosController, TrazabilidadController } from './catalog.controller';
import { ComponentesService } from './componentes.service';
import { CostosCatalogoService } from './costos-catalogo.service';
import { ImportExportService } from './import-export.service';
import { MaestrosService } from './maestros.service';
import { TrazabilidadService } from './trazabilidad.service';

@Module({
  controllers: [ComponentesController, TrazabilidadController, MaestrosController],
  providers: [ComponentesService, CostosCatalogoService, ImportExportService, MaestrosService, TrazabilidadService],
  exports: [CostosCatalogoService],
})
export class CatalogModule {}
