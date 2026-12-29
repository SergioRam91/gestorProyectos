import { Module } from '@nestjs/common';
import { CoreModule } from '../core/core.module';
import { IndirectosModule } from '../indirectos/indirectos.module';
import { AnalisisService } from './analisis.service';
import { ConfiguracionService } from './configuracion.service';
import { FinanzasController } from './finanzas.controller';

@Module({
  imports: [CoreModule, IndirectosModule],
  controllers: [FinanzasController],
  providers: [AnalisisService, ConfiguracionService],
  exports: [AnalisisService],
})
export class FinanzasModule {}
