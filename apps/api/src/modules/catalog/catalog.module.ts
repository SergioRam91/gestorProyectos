import { Module } from '@nestjs/common';
import { AlternativasController, ComponentesController, MaestrosController, TrazabilidadController } from './catalog.controller';
import { AlternativasService } from './alternativas.service';
import { ComponentesService } from './componentes.service';
import { CostosCatalogoService } from './costos-catalogo.service';
import { ImportExportService } from './import-export.service';
import { MaestrosService } from './maestros.service';
import { TrazabilidadService } from './trazabilidad.service';
import { RecursosModule } from '../recursos/recursos.module';

@Module({
  imports: [RecursosModule],
  controllers: [ComponentesController, AlternativasController, TrazabilidadController, MaestrosController],
  providers: [AlternativasService, ComponentesService, CostosCatalogoService, ImportExportService, MaestrosService, TrazabilidadService],
  exports: [CostosCatalogoService, AlternativasService],
})
export class CatalogModule {}
