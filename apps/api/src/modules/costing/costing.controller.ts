import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Put, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import {
  anularSchema,
  duplicarSchema,
  itemComponenteCrearSchema,
  itemComponenteEditarSchema,
  itemCrearSchema,
  itemEditarSchema,
  parametroSistemaSchema,
  planillaCrearSchema,
  planillaVisualizacionSchema,
  planillaEditarSchema,
  recursoPlanillaSchema,
  recursoSnapshotEditarSchema,
  reordenarSchema,
} from '@erp/shared';
import { Prohibido } from '../../common/errores';
import { DocCuerpo, zod } from '../../common/zod';
import { RequierePermiso, UsuarioActual, UsuarioSesion } from '../security/permisos.decorator';
import { PermisosService } from '../security/permisos.service';
import { DetalleService } from './detalle.service';
import { ExportService } from './export.service';
import { PlanillasService } from './planillas.service';

@ApiTags('Costeo')
@Controller()
export class CostingController {
  constructor(
    private readonly planillas: PlanillasService,
    private readonly detalle: DetalleService,
    private readonly exportar: ExportService,
    private readonly permisos: PermisosService,
  ) {}

  // ----------------------------------------------------------- por proyecto
  @Get('proyectos/:id/costeo')
  @RequierePermiso('costeo.planilla.ver', 'proyecto')
  resumen(@Param('id', ParseIntPipe) id: number) {
    return this.planillas.resumenProyecto(id);
  }

  @Post('proyectos/:id/planillas')
  @RequierePermiso('costeo.planilla.crear', 'proyecto')
  @DocCuerpo(planillaCrearSchema)
  crear(@Param('id', ParseIntPipe) id: number, @Body(zod(planillaCrearSchema)) b: z.infer<typeof planillaCrearSchema>, @UsuarioActual() u: UsuarioSesion) {
    return this.planillas.crear(id, b, u.id);
  }

  @Get('bases-calculo')
  bases() {
    return this.planillas.basesCalculo();
  }

  // --------------------------------------------------------------- planilla
  @Get('planillas/:id')
  @RequierePermiso('costeo.planilla.ver', 'planilla')
  obtener(@Param('id', ParseIntPipe) id: number, @UsuarioActual() u: UsuarioSesion) {
    return this.planillas.obtener(id, u.id);
  }

  @Patch('planillas/:id')
  @RequierePermiso('costeo.planilla.editar', 'planilla')
  @DocCuerpo(planillaEditarSchema)
  editar(@Param('id', ParseIntPipe) id: number, @Body(zod(planillaEditarSchema)) b: z.infer<typeof planillaEditarSchema>) {
    return this.planillas.editar(id, b);
  }

  @Put('planillas/:id/visualizacion-moneda')
  @RequierePermiso('costeo.planilla.ver', 'planilla')
  @DocCuerpo(planillaVisualizacionSchema)
  visualizacion(@Param('id', ParseIntPipe) id: number, @Body(zod(planillaVisualizacionSchema)) b: z.infer<typeof planillaVisualizacionSchema>) {
    return this.planillas.cambiarVisualizacion(id, b.visualizacionMoneda);
  }

  // ------------------------------------------------------ parámetros del sistema
  @Get('parametros-sistema')
  parametros() {
    return this.planillas.parametrosSistema();
  }

  @Put('parametros-sistema/:clave')
  @RequierePermiso('catalogo.maestros.administrar')
  @DocCuerpo(parametroSistemaSchema)
  guardarParametro(@Param('clave') clave: string, @Body(zod(parametroSistemaSchema)) b: z.infer<typeof parametroSistemaSchema>, @UsuarioActual() u: UsuarioSesion) {
    return this.planillas.guardarParametro(clave, b.valor, u.id);
  }

  @Post('planillas/:id/actualizar-costos')
  @RequierePermiso('costeo.planilla.editar', 'planilla')
  refrescar(@Param('id', ParseIntPipe) id: number) {
    return this.planillas.refrescarCostos(id);
  }

  @Post('planillas/:id/enviar-revision')
  @RequierePermiso('costeo.planilla.enviar_revision', 'planilla')
  enviar(@Param('id', ParseIntPipe) id: number) {
    return this.planillas.enviarRevision(id);
  }

  @Post('planillas/:id/devolver')
  @RequierePermiso('costeo.planilla.enviar_revision', 'planilla')
  devolver(@Param('id', ParseIntPipe) id: number) {
    return this.planillas.devolver(id);
  }

  @Post('planillas/:id/aprobar')
  @RequierePermiso('costeo.planilla.aprobar', 'planilla')
  aprobar(@Param('id', ParseIntPipe) id: number, @UsuarioActual() u: UsuarioSesion) {
    return this.planillas.aprobar(id, u.id);
  }

  @Post('planillas/:id/anular')
  @RequierePermiso('costeo.planilla.anular', 'planilla')
  @DocCuerpo(anularSchema)
  anular(@Param('id', ParseIntPipe) id: number, @Body(zod(anularSchema)) b: z.infer<typeof anularSchema>, @UsuarioActual() u: UsuarioSesion) {
    return this.planillas.anular(id, b.motivo, u.id);
  }

  @Post('planillas/:id/nueva-version')
  @RequierePermiso('costeo.planilla.crear', 'planilla')
  nuevaVersion(@Param('id', ParseIntPipe) id: number, @UsuarioActual() u: UsuarioSesion) {
    return this.planillas.nuevaVersion(id, u.id);
  }

  @Post('planillas/:id/duplicar')
  @RequierePermiso('costeo.planilla.crear', 'planilla')
  @DocCuerpo(duplicarSchema)
  async duplicar(@Param('id', ParseIntPipe) id: number, @Body(zod(duplicarSchema)) b: z.infer<typeof duplicarSchema>, @UsuarioActual() u: UsuarioSesion) {
    if (b.idProyectoDestino) {
      // Se requiere también permiso de creación en el proyecto destino
      const destino = await this.permisos.enProyecto(u.id, b.idProyectoDestino);
      if (!this.permisos.tiene(destino, 'costeo.planilla.crear')) {
        throw new Prohibido('No tiene permiso para crear planillas en el proyecto destino');
      }
    }
    return this.planillas.duplicar(id, b, u.id);
  }

  @Get('planillas/:id/exportar/excel')
  @RequierePermiso('costeo.planilla.exportar', 'planilla')
  async excel(@Param('id', ParseIntPipe) id: number, @Res() res: Response) {
    const f = await this.exportar.excel(id);
    res.setHeader('Content-Disposition', `attachment; filename="${f.nombre}"`);
    res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').send(f.buffer);
  }

  @Get('planillas/:id/exportar/pdf')
  @RequierePermiso('costeo.planilla.exportar', 'planilla')
  async pdf(@Param('id', ParseIntPipe) id: number, @Res() res: Response) {
    const f = await this.exportar.pdf(id);
    res.setHeader('Content-Disposition', `attachment; filename="${f.nombre}"`);
    res.type('application/pdf').send(f.buffer);
  }

  // ------------------------------------------------------------------ ítems
  @Post('planillas/:id/items')
  @RequierePermiso('costeo.planilla.editar', 'planilla')
  @DocCuerpo(itemCrearSchema)
  crearItem(@Param('id', ParseIntPipe) id: number, @Body(zod(itemCrearSchema)) b: z.infer<typeof itemCrearSchema>) {
    return this.detalle.crearItem(id, b);
  }

  @Post('planillas/:id/items/reordenar')
  @RequierePermiso('costeo.planilla.editar', 'planilla')
  @DocCuerpo(reordenarSchema)
  reordenar(@Param('id', ParseIntPipe) id: number, @Body(zod(reordenarSchema)) b: z.infer<typeof reordenarSchema>) {
    return this.detalle.reordenar(id, b.orden);
  }

  @Patch('items/:id')
  @RequierePermiso('costeo.planilla.editar', 'item')
  @DocCuerpo(itemEditarSchema)
  editarItem(@Param('id', ParseIntPipe) id: number, @Body(zod(itemEditarSchema)) b: z.infer<typeof itemEditarSchema>) {
    return this.detalle.editarItem(id, b);
  }

  @Delete('items/:id')
  @RequierePermiso('costeo.planilla.editar', 'item')
  eliminarItem(@Param('id', ParseIntPipe) id: number) {
    return this.detalle.eliminarItem(id);
  }

  @Post('items/:id/componentes')
  @RequierePermiso('costeo.planilla.editar', 'item')
  @DocCuerpo(itemComponenteCrearSchema)
  agregarComponente(@Param('id', ParseIntPipe) id: number, @Body(zod(itemComponenteCrearSchema)) b: z.infer<typeof itemComponenteCrearSchema>) {
    return this.detalle.agregarComponente(id, b);
  }

  /** Recurso del catálogo de recursos incorporado directamente al ítem (§5). */
  @Post('items/:id/recursos')
  @RequierePermiso('costeo.planilla.editar', 'item')
  @DocCuerpo(recursoPlanillaSchema)
  agregarLineaRecurso(@Param('id', ParseIntPipe) id: number, @Body(zod(recursoPlanillaSchema)) b: z.infer<typeof recursoPlanillaSchema>) {
    return this.detalle.agregarLineaRecurso(id, b);
  }

  /** Agrega un recurso a la copia de trabajo de un servicio por recursos (la composición del catálogo no cambia). */
  @Post('item-componentes/:id/recursos')
  @RequierePermiso('costeo.planilla.modificar_costo', 'itemComponente')
  @DocCuerpo(recursoPlanillaSchema)
  agregarRecursoServicio(@Param('id', ParseIntPipe) id: number, @Body(zod(recursoPlanillaSchema)) b: z.infer<typeof recursoPlanillaSchema>) {
    return this.detalle.agregarRecursoServicio(id, b);
  }

  @Patch('item-componentes/:id')
  @RequierePermiso('costeo.planilla.editar', 'itemComponente')
  @DocCuerpo(itemComponenteEditarSchema)
  async editarLinea(
    @Param('id', ParseIntPipe) id: number,
    @Body(zod(itemComponenteEditarSchema)) b: z.infer<typeof itemComponenteEditarSchema>,
    @UsuarioActual() u: UsuarioSesion,
  ) {
    const idProyecto = await this.permisos.proyectoDe('itemComponente', id);
    const puede = this.permisos.tiene(await this.permisos.enProyecto(u.id, idProyecto), 'costeo.planilla.modificar_costo');
    return this.detalle.editarLinea(id, b, puede);
  }

  @Delete('item-componentes/:id')
  @RequierePermiso('costeo.planilla.editar', 'itemComponente')
  eliminarLinea(@Param('id', ParseIntPipe) id: number) {
    return this.detalle.eliminarLinea(id);
  }

  @Patch('item-componente-recursos/:id')
  @RequierePermiso('costeo.planilla.modificar_costo', 'recursoSnapshot')
  @DocCuerpo(recursoSnapshotEditarSchema)
  editarRecurso(@Param('id', ParseIntPipe) id: number, @Body(zod(recursoSnapshotEditarSchema)) b: z.infer<typeof recursoSnapshotEditarSchema>) {
    return this.detalle.editarRecurso(id, b);
  }

  /** Quita un recurso de la copia de trabajo del servicio (los de la composición estándar se conservan marcados). */
  @Delete('item-componente-recursos/:id')
  @RequierePermiso('costeo.planilla.modificar_costo', 'recursoSnapshot')
  quitarRecurso(@Param('id', ParseIntPipe) id: number) {
    return this.detalle.quitarRecursoServicio(id);
  }

  // --------------------------------------------------- costos administrativos
  // Reemplazados por el Análisis financiero (reingeniería 2026-12): responden 422 con la explicación.
  @Post('planillas/:id/costos-admin')
  @RequierePermiso('costeo.planilla.editar', 'planilla')
  crearAdmin() {
    return this.detalle.costosAdminReemplazados();
  }

  @Patch('costos-admin/:id')
  @RequierePermiso('costeo.planilla.editar', 'costoAdmin')
  editarAdmin() {
    return this.detalle.costosAdminReemplazados();
  }

  @Delete('costos-admin/:id')
  @RequierePermiso('costeo.planilla.editar', 'costoAdmin')
  eliminarAdmin() {
    return this.detalle.costosAdminReemplazados();
  }
}
