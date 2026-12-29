import { Module } from '@nestjs/common';
import { CatalogoIndirectosService } from './catalogo-indirectos.service';
import { GastosIndirectosService } from './gastos-indirectos.service';
import { IndirectosController } from './indirectos.controller';
import { RecursosModule } from '../recursos/recursos.module';

@Module({
  imports: [RecursosModule],
  controllers: [IndirectosController],
  providers: [CatalogoIndirectosService, GastosIndirectosService],
  exports: [GastosIndirectosService],
})
export class IndirectosModule {}
