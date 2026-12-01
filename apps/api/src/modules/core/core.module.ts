import { Module } from '@nestjs/common';
import { EmpresasController, ProyectosController, VentasController } from './core.controller';
import { EmpresasService } from './empresas.service';
import { ProyectosService } from './proyectos.service';
import { VentasService } from './ventas.service';

@Module({
  controllers: [EmpresasController, ProyectosController, VentasController],
  providers: [EmpresasService, ProyectosService, VentasService],
  exports: [ProyectosService],
})
export class CoreModule {}
