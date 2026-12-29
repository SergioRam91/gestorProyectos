import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import {
  departamentoSchema,
  documentoIndirectoSchema,
  gastoEditarSchema,
  gastoIndirectoSchema,
  gastoNoEjecutadoSchema,
  gastoNoPrevistoSchema,
  gastoRealSchema,
  indCategoriaSchema,
  indConceptoSchema,
  politicaDistribucionSchema,
  reaperturaIndirectosSchema,
  recursoCostoSchema,
  recursoInternoSchema,
  revisionDuplicadoSchema,
} from '@erp/shared';
import { Prohibido } from '../../common/errores';
import { DocCuerpo, zod } from '../../common/zod';
import { RequierePermiso, UsuarioActual, UsuarioSesion } from '../security/permisos.decorator';
import { PermisosService } from '../security/permisos.service';
import { CatalogoIndirectosService } from './catalogo-indirectos.service';
import { GastosIndirectosService } from './gastos-indirectos.service';

const motivoSchema = z.object({ motivo: z.string().trim().min(1).max(1000) });
const consolidadoQuery = z.object({
  desde: z.string().regex(/^\d{4}-\d{2}(-\d{2})?$/).optional(),
  hasta: z.string().regex(/^\d{4}-\d{2}(-\d{2})?$/).optional(),
  idCategoria: z.coerce.number().int().positive().optional(),
  idDepartamento: z.coerce.number().int().positive().optional(),
  idTipoVenta: z.coerce.number().int().positive().optional(),
});
const todosQuery = z.object({ todos: z.enum(['true', 'false']).optional(), tipo: z.enum(['HUMANO', 'OPERATIVO', 'TECNICO', 'MATERIAL']).optional() });

@ApiTags('Gastos indirectos')
@Controller()
export class IndirectosController {
  constructor(
    private readonly cat: CatalogoIndirectosService,
    private readonly gastos: GastosIndirectosService,
    private readonly permisos: PermisosService,
  ) {}

  // ------------------------------------------------------------------ configuración (catálogo)
  @Get('indirectos/catalogo')
  @RequierePermiso('indirectos.ver')
  catalogo(@Query(zod(todosQuery)) q: z.infer<typeof todosQuery>) {
    return this.cat.catalogo(q.todos !== 'true');
  }

  @Post('indirectos/categorias')
  @RequierePermiso('indirectos.configurar')
  @DocCuerpo(indCategoriaSchema)
  crearCategoria(@Body(zod(indCategoriaSchema)) b: z.infer<typeof indCategoriaSchema>) {
    return this.cat.crearCategoria(b);
  }

  @Patch('indirectos/categorias/:id')
  @RequierePermiso('indirectos.configurar')
  @DocCuerpo(indCategoriaSchema)
  editarCategoria(@Param('id', ParseIntPipe) id: number, @Body(zod(indCategoriaSchema.partial())) b: Record<string, unknown>) {
    return this.cat.editarCategoria(id, b);
  }

  @Post('indirectos/conceptos')
  @RequierePermiso('indirectos.configurar')
  @DocCuerpo(indConceptoSchema)
  crearConcepto(@Body(zod(indConceptoSchema)) b: z.infer<typeof indConceptoSchema>) {
    return this.cat.crearConcepto(b);
  }

  @Patch('indirectos/conceptos/:id')
  @RequierePermiso('indirectos.configurar')
  @DocCuerpo(indConceptoSchema)
  editarConcepto(@Param('id', ParseIntPipe) id: number, @Body(zod(indConceptoSchema.partial())) b: Record<string, unknown>) {
    return this.cat.editarConcepto(id, b);
  }

  @Get('indirectos/departamentos')
  @RequierePermiso('indirectos.ver')
  departamentos() {
    return this.cat.departamentos();
  }

  @Post('indirectos/departamentos')
  @RequierePermiso('indirectos.configurar')
  @DocCuerpo(departamentoSchema)
  crearDepartamento(@Body(zod(departamentoSchema)) b: z.infer<typeof departamentoSchema>) {
    return this.cat.crearDepartamento(b);
  }

  @Patch('indirectos/departamentos/:id')
  @RequierePermiso('indirectos.configurar')
  @DocCuerpo(departamentoSchema)
  editarDepartamento(@Param('id', ParseIntPipe) id: number, @Body(zod(departamentoSchema.partial())) b: Record<string, unknown>) {
    return this.cat.editarDepartamento(id, b);
  }

  /** Recursos internos. El costo laboral (sensible) solo se devuelve con indirectos.costo_laboral.ver. */
  @Get('indirectos/recursos')
  @RequierePermiso('indirectos.ver')
  async recursos(@Query(zod(todosQuery)) q: z.infer<typeof todosQuery>, @UsuarioActual() u: UsuarioSesion) {
    const verCosto = this.permisos.tiene(await this.permisos.globales(u.id), 'indirectos.costo_laboral.ver');
    return this.cat.recursos(verCosto, q.todos !== 'true', q.tipo);
  }

  @Post('indirectos/recursos')
  @RequierePermiso('indirectos.configurar')
  @DocCuerpo(recursoInternoSchema)
  crearRecurso(@Body(zod(recursoInternoSchema)) b: z.infer<typeof recursoInternoSchema>, @UsuarioActual() u: UsuarioSesion) {
    return this.cat.crearRecurso(b, u.id);
  }

  @Patch('indirectos/recursos/:id')
  @RequierePermiso('indirectos.configurar')
  @DocCuerpo(recursoInternoSchema)
  editarRecurso(@Param('id', ParseIntPipe) id: number, @Body(zod(recursoInternoSchema.partial())) b: Record<string, unknown>) {
    return this.cat.editarRecurso(id, b);
  }

  @Post('indirectos/recursos/:id/costos')
  @RequierePermiso('indirectos.costo_laboral.ver')
  @DocCuerpo(recursoCostoSchema)
  registrarCosto(@Param('id', ParseIntPipe) id: number, @Body(zod(recursoCostoSchema)) b: z.infer<typeof recursoCostoSchema>, @UsuarioActual() u: UsuarioSesion) {
    return this.cat.registrarCosto(id, b, u.id);
  }

  @Get('indirectos/politicas')
  @RequierePermiso('indirectos.ver')
  politicas(@Query('idConcepto') idConcepto?: string) {
    return this.cat.politicas(idConcepto ? Number(idConcepto) : undefined);
  }

  @Post('indirectos/politicas')
  @RequierePermiso('indirectos.politica.aprobar')
  @DocCuerpo(politicaDistribucionSchema)
  crearPolitica(@Body(zod(politicaDistribucionSchema)) b: z.infer<typeof politicaDistribucionSchema>, @UsuarioActual() u: UsuarioSesion) {
    return this.cat.crearPolitica(b, u.id);
  }

  @Patch('indirectos/politicas/:id')
  @RequierePermiso('indirectos.politica.aprobar')
  editarPolitica(@Param('id', ParseIntPipe) id: number, @Body(zod(politicaDistribucionSchema.innerType().partial())) b: Record<string, unknown>) {
    return this.cat.editarPolitica(id, b);
  }

  @Post('indirectos/politicas/:id/aprobar')
  @RequierePermiso('indirectos.politica.aprobar')
  aprobarPolitica(@Param('id', ParseIntPipe) id: number, @UsuarioActual() u: UsuarioSesion) {
    return this.cat.aprobarPolitica(id, u.id);
  }

  @Get('indirectos/consolidado')
  @RequierePermiso('indirectos.reporte.ver')
  async consolidado(@Query(zod(consolidadoQuery)) q: z.infer<typeof consolidadoQuery>, @UsuarioActual() u: UsuarioSesion) {
    return this.gastos.consolidado(await this.permisos.idsProyectosVisibles(u.id), q);
  }

  // ------------------------------------------------------------------ por proyecto
  @Get('proyectos/:id/indirectos')
  @RequierePermiso('indirectos.ver', 'proyecto')
  delProyecto(@Param('id', ParseIntPipe) id: number, @UsuarioActual() u: UsuarioSesion) {
    return this.gastos.delProyecto(id, u.id);
  }

  @Get('proyectos/:id/indirectos/comparacion')
  @RequierePermiso('indirectos.ver', 'proyecto')
  comparacion(@Param('id', ParseIntPipe) id: number) {
    return this.gastos.comparacion(id);
  }

  /** Registro (estimación). El permiso del área del concepto se valida en el servicio. */
  @Post('proyectos/:id/indirectos')
  @RequierePermiso('indirectos.ver', 'proyecto')
  @DocCuerpo(gastoIndirectoSchema)
  crear(@Param('id', ParseIntPipe) id: number, @Body(zod(gastoIndirectoSchema)) b: z.infer<typeof gastoIndirectoSchema>, @UsuarioActual() u: UsuarioSesion) {
    return this.gastos.crear(id, b, u.id);
  }

  @Post('proyectos/:id/indirectos/no-previstos')
  @RequierePermiso('indirectos.ver', 'proyecto')
  @DocCuerpo(gastoNoPrevistoSchema)
  noPrevisto(@Param('id', ParseIntPipe) id: number, @Body(zod(gastoNoPrevistoSchema)) b: z.infer<typeof gastoNoPrevistoSchema>, @UsuarioActual() u: UsuarioSesion) {
    return this.gastos.registrarNoPrevisto(id, b, u.id);
  }

  @Post('proyectos/:id/indirectos/confirmar-estimacion')
  @RequierePermiso('indirectos.ver', 'proyecto')
  confirmar(@Param('id', ParseIntPipe) id: number, @UsuarioActual() u: UsuarioSesion) {
    return this.gastos.confirmarEstimacion(id, u.id);
  }

  @Post('proyectos/:id/indirectos/cerrar')
  @RequierePermiso('indirectos.cerrar', 'proyecto')
  cerrar(@Param('id', ParseIntPipe) id: number, @UsuarioActual() u: UsuarioSesion) {
    return this.gastos.cerrar(id, u.id);
  }

  @Post('proyectos/:id/indirectos/reabrir')
  @RequierePermiso('indirectos.cerrar', 'proyecto')
  @DocCuerpo(reaperturaIndirectosSchema)
  reabrir(@Param('id', ParseIntPipe) id: number, @Body(zod(reaperturaIndirectosSchema)) b: z.infer<typeof reaperturaIndirectosSchema>, @UsuarioActual() u: UsuarioSesion) {
    return this.gastos.reabrir(id, b.motivo, u.id);
  }

  @Patch('indirectos/gastos/:id')
  @RequierePermiso('indirectos.ver', 'gastoIndirecto')
  @DocCuerpo(gastoEditarSchema)
  editar(@Param('id', ParseIntPipe) id: number, @Body(zod(gastoEditarSchema)) b: z.infer<typeof gastoEditarSchema>, @UsuarioActual() u: UsuarioSesion) {
    return this.gastos.editar(id, b, u.id);
  }

  @Post('indirectos/gastos/:id/cancelar')
  @RequierePermiso('indirectos.ver', 'gastoIndirecto')
  cancelar(@Param('id', ParseIntPipe) id: number, @Body(zod(motivoSchema)) b: z.infer<typeof motivoSchema>, @UsuarioActual() u: UsuarioSesion) {
    return this.gastos.cancelar(id, b.motivo, u.id);
  }

  @Post('indirectos/gastos/:id/real')
  @RequierePermiso('indirectos.ver', 'gastoIndirecto')
  @DocCuerpo(gastoRealSchema)
  real(@Param('id', ParseIntPipe) id: number, @Body(zod(gastoRealSchema)) b: z.infer<typeof gastoRealSchema>, @UsuarioActual() u: UsuarioSesion) {
    return this.gastos.registrarReal(id, b, u.id);
  }

  @Post('indirectos/gastos/:id/no-ejecutado')
  @RequierePermiso('indirectos.ver', 'gastoIndirecto')
  @DocCuerpo(gastoNoEjecutadoSchema)
  noEjecutado(@Param('id', ParseIntPipe) id: number, @Body(zod(gastoNoEjecutadoSchema)) b: z.infer<typeof gastoNoEjecutadoSchema>, @UsuarioActual() u: UsuarioSesion) {
    return this.gastos.marcarNoEjecutado(id, b, u.id);
  }

  @Post('indirectos/gastos/:id/revision')
  @RequierePermiso('indirectos.cerrar', 'gastoIndirecto')
  @DocCuerpo(revisionDuplicadoSchema)
  revisar(@Param('id', ParseIntPipe) id: number, @Body(zod(revisionDuplicadoSchema)) b: z.infer<typeof revisionDuplicadoSchema>, @UsuarioActual() u: UsuarioSesion) {
    return this.gastos.revisarDuplicado(id, b.comentario, u.id);
  }

  @Post('indirectos/gastos/:id/documentos')
  @RequierePermiso('indirectos.ver', 'gastoIndirecto')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('archivo', { limits: { fileSize: 10 * 1024 * 1024, files: 1 } }))
  adjuntar(
    @Param('id', ParseIntPipe) id: number,
    @Body(zod(documentoIndirectoSchema)) b: z.infer<typeof documentoIndirectoSchema>,
    @UploadedFile() archivo: Express.Multer.File | undefined,
    @UsuarioActual() u: UsuarioSesion,
  ) {
    return this.gastos.adjuntar(id, b, archivo, u.id);
  }

  @Get('indirectos/documentos/:id')
  @RequierePermiso('indirectos.ver', 'documentoIndirecto')
  async descargar(@Param('id', ParseIntPipe) id: number, @Res() res: Response) {
    const d = await this.gastos.documento(id);
    if (!d) throw new Prohibido();
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(d.nombreArchivo)}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.type(d.tipoMime);
    res.send(Buffer.from(d.contenido));
  }
}
