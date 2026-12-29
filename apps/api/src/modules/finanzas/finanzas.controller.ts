import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  analisisCrearSchema,
  analisisEditarSchema,
  anularSchema,
  conceptoSchema,
  configuracionFinancieraSchema,
  guardarEscenarioSchema,
  parametroFiscalSchema,
  polizaSchema,
  riesgoSchema,
  simularSchema,
  tipoPolizaSchema,
  TipoEscenario,
} from '@erp/shared';
import { DocCuerpo, zod } from '../../common/zod';
import { RequierePermiso, UsuarioActual, UsuarioSesion } from '../security/permisos.decorator';
import { AnalisisService } from './analisis.service';
import { ConfiguracionService } from './configuracion.service';

const editarConfSchema = z.object({ revision: z.number().int().min(0).optional() }).passthrough();
const duplicarAnalisisSchema = z.object({
  nombreEscenario: z.string().trim().min(1).max(200).optional(),
  tipoEscenario: z.enum(TipoEscenario).optional(),
  idPlanilla: z.coerce.number().int().positive().optional(),
});

@ApiTags('Análisis financiero')
@Controller()
export class FinanzasController {
  constructor(
    private readonly analisis: AnalisisService,
    private readonly conf: ConfiguracionService,
  ) {}

  // ------------------------------------------------------------ configuración
  @Get('finanzas/configuracion')
  @RequierePermiso('finanzas.analisis.ver')
  async predeterminada() {
    return { vigente: await this.conf.predeterminada(), historial: await this.conf.historial(null) };
  }

  @Post('finanzas/configuracion')
  @RequierePermiso('finanzas.configuracion.administrar')
  @DocCuerpo(configuracionFinancieraSchema)
  nuevaPredeterminada(@Body() b: Record<string, unknown>, @UsuarioActual() u: UsuarioSesion) {
    return this.conf.nueva(null, b, u.id);
  }

  @Get('proyectos/:id/configuracion-financiera')
  @RequierePermiso('finanzas.analisis.ver', 'proyecto')
  async deProyecto(@Param('id', ParseIntPipe) id: number) {
    return this.conf.deProyecto(id);
  }

  @Post('proyectos/:id/configuracion-financiera')
  @RequierePermiso('finanzas.analisis.editar', 'proyecto')
  @DocCuerpo(configuracionFinancieraSchema)
  nuevaDeProyecto(@Param('id', ParseIntPipe) id: number, @Body() b: Record<string, unknown>, @UsuarioActual() u: UsuarioSesion) {
    return this.conf.nueva(id, b, u.id);
  }

  @Get('finanzas/tipos-poliza')
  @RequierePermiso('finanzas.analisis.ver')
  tipos(@Query('todos') todos?: string) {
    return this.conf.tiposPoliza(todos === 'true');
  }

  @Post('finanzas/tipos-poliza')
  @RequierePermiso('finanzas.configuracion.administrar')
  @DocCuerpo(tipoPolizaSchema)
  crearTipo(@Body(zod(tipoPolizaSchema)) b: z.infer<typeof tipoPolizaSchema>) {
    return this.conf.crearTipoPoliza(b);
  }

  @Patch('finanzas/tipos-poliza/:id')
  @RequierePermiso('finanzas.configuracion.administrar')
  @DocCuerpo(tipoPolizaSchema)
  editarTipo(@Param('id', ParseIntPipe) id: number, @Body(zod(tipoPolizaSchema.partial())) b: Partial<z.infer<typeof tipoPolizaSchema>>) {
    return this.conf.editarTipoPoliza(id, b);
  }

  @Get('finanzas/parametros-fiscales')
  @RequierePermiso('finanzas.analisis.ver')
  parametros() {
    return this.conf.parametrosFiscales();
  }

  @Post('finanzas/parametros-fiscales')
  @RequierePermiso('finanzas.configuracion.administrar')
  @DocCuerpo(parametroFiscalSchema)
  nuevoParametro(@Body(zod(parametroFiscalSchema)) b: z.infer<typeof parametroFiscalSchema>) {
    return this.conf.nuevoParametroFiscal(b);
  }

  // ------------------------------------------------------------ análisis
  @Get('analisis')
  @RequierePermiso('finanzas.analisis.ver')
  listar(@UsuarioActual() u: UsuarioSesion, @Query('estado') estado?: string) {
    return this.analisis.listar(u.id, { estado });
  }

  @Get('proyectos/:id/analisis')
  @RequierePermiso('finanzas.analisis.ver', 'proyecto')
  delProyecto(@Param('id', ParseIntPipe) id: number, @UsuarioActual() u: UsuarioSesion) {
    return this.analisis.listar(u.id, { idProyecto: id });
  }

  @Get('proyectos/:id/analisis-comparacion')
  @RequierePermiso('finanzas.analisis.ver', 'proyecto')
  comparar(@Param('id', ParseIntPipe) id: number, @Query('ids') ids?: string) {
    return this.analisis.comparar(id, (ids ?? '').split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0));
  }

  @Post('proyectos/:id/analisis')
  @RequierePermiso('finanzas.analisis.editar', 'proyecto')
  @DocCuerpo(analisisCrearSchema)
  crear(@Param('id', ParseIntPipe) id: number, @Body(zod(analisisCrearSchema)) b: z.infer<typeof analisisCrearSchema>, @UsuarioActual() u: UsuarioSesion) {
    return this.analisis.crear(id, b, u.id);
  }

  @Get('analisis/:id')
  @RequierePermiso('finanzas.analisis.ver', 'analisis')
  obtener(@Param('id', ParseIntPipe) id: number) {
    return this.analisis.obtener(id);
  }

  @Patch('analisis/:id')
  @RequierePermiso('finanzas.analisis.editar', 'analisis')
  @DocCuerpo(analisisEditarSchema)
  editar(@Param('id', ParseIntPipe) id: number, @Body(zod(analisisEditarSchema)) b: z.infer<typeof analisisEditarSchema>) {
    return this.analisis.editar(id, b);
  }

  @Patch('analisis/:id/configuracion')
  @RequierePermiso('finanzas.analisis.editar', 'analisis')
  @DocCuerpo(configuracionFinancieraSchema)
  configurar(@Param('id', ParseIntPipe) id: number, @Body(zod(editarConfSchema)) b: Record<string, unknown> & { revision?: number }) {
    return this.analisis.configurar(id, b);
  }

  @Post('analisis/:id/recalcular')
  @RequierePermiso('finanzas.analisis.editar', 'analisis')
  recalcular(@Param('id', ParseIntPipe) id: number) {
    return this.analisis.recalcular(id);
  }

  @Get('analisis/:id/escenarios')
  @RequierePermiso('finanzas.analisis.ver', 'analisis')
  escenarios(@Param('id', ParseIntPipe) id: number) {
    return this.analisis.escenarios(id);
  }

  @Post('analisis/:id/simular')
  @RequierePermiso('finanzas.analisis.ver', 'analisis')
  @DocCuerpo(simularSchema)
  simular(@Param('id', ParseIntPipe) id: number, @Body(zod(simularSchema)) b: z.infer<typeof simularSchema>) {
    return this.analisis.simular(id, b as never);
  }

  @Post('analisis/:id/guardar-escenario')
  @RequierePermiso('finanzas.analisis.editar', 'analisis')
  @DocCuerpo(guardarEscenarioSchema)
  guardarEscenario(@Param('id', ParseIntPipe) id: number, @Body(zod(guardarEscenarioSchema)) b: z.infer<typeof guardarEscenarioSchema>, @UsuarioActual() u: UsuarioSesion) {
    return this.analisis.guardarEscenario(id, b as never, u.id);
  }

  @Post('analisis/:id/polizas')
  @RequierePermiso('finanzas.analisis.editar', 'analisis')
  @DocCuerpo(polizaSchema)
  agregarPoliza(@Param('id', ParseIntPipe) id: number, @Body(zod(polizaSchema)) b: z.infer<typeof polizaSchema>) {
    return this.analisis.agregarPoliza(id, b);
  }

  @Patch('analisis-polizas/:id')
  @RequierePermiso('finanzas.analisis.editar', 'analisisPoliza')
  @DocCuerpo(polizaSchema)
  editarPoliza(@Param('id', ParseIntPipe) id: number, @Body(zod(polizaSchema)) b: z.infer<typeof polizaSchema>) {
    return this.analisis.editarPoliza(id, b);
  }

  @Delete('analisis-polizas/:id')
  @RequierePermiso('finanzas.analisis.editar', 'analisisPoliza')
  eliminarPoliza(@Param('id', ParseIntPipe) id: number) {
    return this.analisis.eliminarPoliza(id);
  }

  @Post('analisis/:id/conceptos')
  @RequierePermiso('finanzas.analisis.editar', 'analisis')
  @DocCuerpo(conceptoSchema)
  agregarConcepto(@Param('id', ParseIntPipe) id: number, @Body(zod(conceptoSchema)) b: z.infer<typeof conceptoSchema>) {
    return this.analisis.agregarConcepto(id, b);
  }

  @Patch('analisis-conceptos/:id')
  @RequierePermiso('finanzas.analisis.editar', 'analisisConcepto')
  @DocCuerpo(conceptoSchema)
  editarConcepto(@Param('id', ParseIntPipe) id: number, @Body(zod(conceptoSchema)) b: z.infer<typeof conceptoSchema>) {
    return this.analisis.editarConcepto(id, b);
  }

  @Delete('analisis-conceptos/:id')
  @RequierePermiso('finanzas.analisis.editar', 'analisisConcepto')
  eliminarConcepto(@Param('id', ParseIntPipe) id: number) {
    return this.analisis.eliminarConcepto(id);
  }

  @Post('analisis/:id/riesgos')
  @RequierePermiso('finanzas.analisis.editar', 'analisis')
  @DocCuerpo(riesgoSchema)
  agregarRiesgo(@Param('id', ParseIntPipe) id: number, @Body(zod(riesgoSchema)) b: z.infer<typeof riesgoSchema>) {
    return this.analisis.agregarRiesgo(id, b);
  }

  @Patch('analisis-riesgos/:id')
  @RequierePermiso('finanzas.analisis.editar', 'analisisRiesgo')
  @DocCuerpo(riesgoSchema)
  editarRiesgo(@Param('id', ParseIntPipe) id: number, @Body(zod(riesgoSchema)) b: z.infer<typeof riesgoSchema>) {
    return this.analisis.editarRiesgo(id, b);
  }

  @Delete('analisis-riesgos/:id')
  @RequierePermiso('finanzas.analisis.editar', 'analisisRiesgo')
  eliminarRiesgo(@Param('id', ParseIntPipe) id: number) {
    return this.analisis.eliminarRiesgo(id);
  }

  @Post('analisis/:id/aprobar')
  @RequierePermiso('finanzas.analisis.aprobar', 'analisis')
  aprobar(@Param('id', ParseIntPipe) id: number, @UsuarioActual() u: UsuarioSesion) {
    return this.analisis.aprobar(id, u.id);
  }

  @Post('analisis/:id/anular')
  @RequierePermiso('finanzas.analisis.aprobar', 'analisis')
  @DocCuerpo(anularSchema)
  anular(@Param('id', ParseIntPipe) id: number, @Body(zod(anularSchema)) b: z.infer<typeof anularSchema>, @UsuarioActual() u: UsuarioSesion) {
    return this.analisis.anular(id, b.motivo, u.id);
  }

  @Post('analisis/:id/nueva-version')
  @RequierePermiso('finanzas.analisis.editar', 'analisis')
  nuevaVersion(@Param('id', ParseIntPipe) id: number, @UsuarioActual() u: UsuarioSesion) {
    return this.analisis.nuevaVersion(id, u.id);
  }

  @Post('analisis/:id/duplicar')
  @RequierePermiso('finanzas.analisis.editar', 'analisis')
  @DocCuerpo(duplicarAnalisisSchema)
  duplicar(@Param('id', ParseIntPipe) id: number, @Body(zod(duplicarAnalisisSchema)) b: z.infer<typeof duplicarAnalisisSchema>, @UsuarioActual() u: UsuarioSesion) {
    return this.analisis.duplicar(id, b, u.id);
  }

  /** Nuevo escenario con la versión vigente de la planilla; el original queda como histórico. */
  @Post('analisis/:id/proyectar-version-vigente')
  @RequierePermiso('finanzas.analisis.editar', 'analisis')
  proyectar(@Param('id', ParseIntPipe) id: number, @UsuarioActual() u: UsuarioSesion) {
    return this.analisis.proyectarConVersionVigente(id, u.id);
  }
}
