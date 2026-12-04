import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import {
  alternativaAdquisicionSchema,
  incotermSchema,
  parametroEstimacionSchema,
  simularAdquisicionSchema,
  sugerenciaEstimacionSchema,
  componenteEditarSchema,
  componenteFiltroSchema,
  componenteSchema,
  distribuidorSchema,
  historialCostosFiltroSchema,
  marcaSchema,
  paisSchema,
  perfilEntidadSchema,
  presentacionSchema,
  precioDistribuidorSchema,
  recursosServicioSchema,
  tipoCambioSchema,
  unidadSchema,
} from '@erp/shared';
import { ReglaNegocio } from '../../common/errores';
import { DocCuerpo, zod } from '../../common/zod';
import { RequierePermiso, UsuarioActual, UsuarioSesion } from '../security/permisos.decorator';
import { AlternativasService } from './alternativas.service';
import { ComponentesService } from './componentes.service';
import { ImportExportService } from './import-export.service';
import { MaestrosService, TipoMaestro } from './maestros.service';
import { TrazabilidadService } from './trazabilidad.service';

const ESQUEMAS: Record<TipoMaestro, z.ZodTypeAny> = {
  marcas: marcaSchema,
  unidades: unidadSchema,
  distribuidores: distribuidorSchema,
  paises: paisSchema,
  presentaciones: presentacionSchema,
};
const tipoMaestro = z.enum(['marcas', 'unidades', 'distribuidores', 'paises', 'presentaciones']);
const importarQuery = z.object({
  confirmar: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  crearFaltantes: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
});
const exportarQuery = componenteFiltroSchema.omit({ page: true, pageSize: true }).extend({ formato: z.enum(['xlsx', 'csv']).default('xlsx') });

@ApiTags('Catálogo de componentes')
@Controller('componentes')
export class ComponentesController {
  constructor(
    private readonly svc: ComponentesService,
    private readonly traza: TrazabilidadService,
    private readonly io: ImportExportService,
    private readonly alt: AlternativasService,
  ) {}

  @Get()
  @RequierePermiso('catalogo.componente.ver')
  listar(@Query(zod(componenteFiltroSchema)) f: z.infer<typeof componenteFiltroSchema>) {
    return this.svc.listar(f);
  }

  @Get('exportar')
  @RequierePermiso('catalogo.componente.exportar')
  async exportar(@Query(zod(exportarQuery)) f: z.infer<typeof exportarQuery>, @Res() res: Response) {
    const buf = await this.io.exportar(f, f.formato);
    const fecha = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Disposition', `attachment; filename="catalogo-componentes-${fecha}.${f.formato}"`);
    res.type(f.formato === 'csv' ? 'text/csv' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.send(buf);
  }

  @Get('plantilla-importacion')
  @RequierePermiso('catalogo.componente.importar')
  async plantilla(@Res() res: Response) {
    res.setHeader('Content-Disposition', 'attachment; filename="plantilla-componentes.xlsx"');
    res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.send(await this.io.plantilla());
  }

  @Post('importar')
  @RequierePermiso('catalogo.componente.importar')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('archivo', { limits: { fileSize: 10 * 1024 * 1024 } }))
  importar(
    @UploadedFile() archivo: Express.Multer.File | undefined,
    @Query(zod(importarQuery)) q: z.infer<typeof importarQuery>,
    @UsuarioActual() u: UsuarioSesion,
  ) {
    if (!archivo) throw new ReglaNegocio('Adjunte un archivo .xlsx o .csv en el campo "archivo"');
    if (!/\.(xlsx|csv)$/i.test(archivo.originalname)) throw new ReglaNegocio('Formato no soportado: use .xlsx o .csv');
    return this.io.importar(archivo.buffer, archivo.originalname, q.confirmar, q.crearFaltantes, u.id);
  }

  @Get(':id')
  @RequierePermiso('catalogo.componente.ver')
  obtener(@Param('id', ParseIntPipe) id: number) {
    return this.svc.obtener(id);
  }

  @Post()
  @RequierePermiso('catalogo.componente.crear')
  @DocCuerpo(componenteSchema)
  crear(@Body(zod(componenteSchema)) b: z.infer<typeof componenteSchema>, @UsuarioActual() u: UsuarioSesion) {
    return this.svc.crear(b, u.id);
  }

  @Patch(':id')
  @RequierePermiso('catalogo.componente.editar')
  @DocCuerpo(componenteEditarSchema)
  editar(
    @Param('id', ParseIntPipe) id: number,
    @Body(zod(componenteEditarSchema)) b: z.infer<typeof componenteEditarSchema>,
    @UsuarioActual() u: UsuarioSesion,
  ) {
    return this.svc.editar(id, b, u.id);
  }

  @Put(':id/precios')
  @RequierePermiso('catalogo.precio.editar')
  @DocCuerpo(precioDistribuidorSchema)
  precio(
    @Param('id', ParseIntPipe) id: number,
    @Body(zod(precioDistribuidorSchema)) b: z.infer<typeof precioDistribuidorSchema>,
    @UsuarioActual() u: UsuarioSesion,
  ) {
    return this.alt.guardarPrecioSimple(id, b, u.id);
  }

  /** Alternativas de adquisición del componente (precio + composición del costo + impuestos). */
  @Get(':id/alternativas')
  @RequierePermiso('catalogo.componente.ver')
  alternativas(@Param('id', ParseIntPipe) id: number) {
    return this.alt.listar(id);
  }

  @Post(':id/alternativas')
  @RequierePermiso('catalogo.precio.editar')
  @DocCuerpo(alternativaAdquisicionSchema)
  crearAlternativa(
    @Param('id', ParseIntPipe) id: number,
    @Body(zod(alternativaAdquisicionSchema)) b: z.infer<typeof alternativaAdquisicionSchema>,
    @UsuarioActual() u: UsuarioSesion,
  ) {
    return this.alt.crear(id, b, u.id);
  }

  @Put(':id/recursos')
  @RequierePermiso('catalogo.componente.editar')
  @DocCuerpo(recursosServicioSchema)
  recursos(
    @Param('id', ParseIntPipe) id: number,
    @Body(zod(recursosServicioSchema)) b: z.infer<typeof recursosServicioSchema>,
    @UsuarioActual() u: UsuarioSesion,
  ) {
    return this.svc.definirRecursos(id, b.recursos, u.id);
  }

  @Get(':id/historial-precios')
  @RequierePermiso('catalogo.historial.ver')
  historialPrecios(@Param('id', ParseIntPipe) id: number) {
    return this.svc.historialPrecios(id);
  }

  /** Motor de trazabilidad: uso y costo histórico del componente en todos los proyectos. */
  @Get(':id/trazabilidad')
  @RequierePermiso('catalogo.historial.ver')
  trazabilidad(
    @Param('id', ParseIntPipe) id: number,
    @Query(zod(historialCostosFiltroSchema)) f: z.infer<typeof historialCostosFiltroSchema>,
    @UsuarioActual() u: UsuarioSesion,
  ) {
    return this.traza.historialComponente(id, f, u.id);
  }
}

@ApiTags('Trazabilidad de costos')
@Controller('trazabilidad')
export class TrazabilidadController {
  constructor(private readonly traza: TrazabilidadService) {}

  @Get('componentes')
  @RequierePermiso('catalogo.historial.ver')
  buscar(@UsuarioActual() u: UsuarioSesion, @Query('q') q?: string) {
    return this.traza.buscar(q?.slice(0, 100), u.id);
  }
}

@ApiTags('Maestros del catálogo')
@Controller()
export class MaestrosController {
  constructor(private readonly svc: MaestrosService) {}

  @Get('maestros/:tipo')
  @RequierePermiso('catalogo.componente.ver')
  listar(@Param('tipo', zod(tipoMaestro)) tipo: TipoMaestro, @Query('q') q?: string) {
    return this.svc.listar(tipo, q);
  }

  @Post('maestros/:tipo')
  @RequierePermiso('catalogo.maestros.administrar')
  crear(@Param('tipo', zod(tipoMaestro)) tipo: TipoMaestro, @Body() body: unknown) {
    return this.svc.guardar(tipo, null, ESQUEMAS[tipo].parse(body));
  }

  @Patch('maestros/:tipo/:id')
  @RequierePermiso('catalogo.maestros.administrar')
  editar(@Param('tipo', zod(tipoMaestro)) tipo: TipoMaestro, @Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    return this.svc.guardar(tipo, id, (ESQUEMAS[tipo] as z.AnyZodObject).partial().parse(body));
  }

  @Get('perfiles-entidad')
  @RequierePermiso('catalogo.componente.ver')
  perfiles() {
    return this.svc.perfiles();
  }

  @Post('perfiles-entidad')
  @RequierePermiso('catalogo.maestros.administrar')
  @DocCuerpo(perfilEntidadSchema)
  crearPerfil(@Body(zod(perfilEntidadSchema)) b: z.infer<typeof perfilEntidadSchema>) {
    return this.svc.guardarPerfil(null, b);
  }

  @Put('perfiles-entidad/:id')
  @RequierePermiso('catalogo.maestros.administrar')
  @DocCuerpo(perfilEntidadSchema)
  editarPerfil(@Param('id', ParseIntPipe) id: number, @Body(zod(perfilEntidadSchema)) b: z.infer<typeof perfilEntidadSchema>) {
    return this.svc.guardarPerfil(id, b);
  }

  @Get('monedas')
  monedas() {
    return this.svc.monedas();
  }

  @Get('tipos-cambio')
  tiposCambio() {
    return this.svc.tiposCambio();
  }

  @Get('tipos-cambio/vigente')
  vigente() {
    return this.svc.vigente();
  }

  @Post('tipos-cambio')
  @RequierePermiso('catalogo.maestros.administrar')
  @DocCuerpo(tipoCambioSchema)
  registrar(@Body(zod(tipoCambioSchema)) b: z.infer<typeof tipoCambioSchema>, @UsuarioActual() u: UsuarioSesion) {
    return this.svc.registrarTipoCambio(b, u.id);
  }
}

@ApiTags('Costo de adquisición')
@Controller()
export class AlternativasController {
  constructor(private readonly alt: AlternativasService) {}

  /** Vista previa del cálculo del costo de adquisición (no guarda). */
  @Post('alternativas/simular')
  @RequierePermiso('catalogo.componente.ver')
  @DocCuerpo(simularAdquisicionSchema)
  simular(@Body(zod(simularAdquisicionSchema)) b: z.infer<typeof simularAdquisicionSchema>) {
    return this.alt.simular(b);
  }

  @Get('alternativas/sugerencia-estimacion')
  @RequierePermiso('catalogo.componente.ver')
  sugerencia(@Query(zod(sugerenciaEstimacionSchema)) q: z.infer<typeof sugerenciaEstimacionSchema>) {
    return this.alt.sugerirEstimacion(q);
  }

  @Get('alternativas/:id')
  @RequierePermiso('catalogo.componente.ver')
  obtener(@Param('id', ParseIntPipe) id: number) {
    return this.alt.obtener(id);
  }

  @Put('alternativas/:id')
  @RequierePermiso('catalogo.precio.editar')
  @DocCuerpo(alternativaAdquisicionSchema)
  actualizar(
    @Param('id', ParseIntPipe) id: number,
    @Body(zod(alternativaAdquisicionSchema)) b: z.infer<typeof alternativaAdquisicionSchema>,
    @UsuarioActual() u: UsuarioSesion,
  ) {
    return this.alt.actualizar(id, b, u.id);
  }

  @Post('alternativas/:id/preferida')
  @RequierePermiso('catalogo.precio.editar')
  preferida(@Param('id', ParseIntPipe) id: number, @UsuarioActual() u: UsuarioSesion) {
    return this.alt.marcarPreferida(id, u.id);
  }

  @Get('incoterms')
  @RequierePermiso('catalogo.componente.ver')
  incoterms(@Query('todos') todos?: string) {
    return this.alt.listarIncoterms(todos === 'true');
  }

  @Put('incoterms')
  @RequierePermiso('catalogo.maestros.administrar')
  @DocCuerpo(incotermSchema)
  guardarIncoterm(@Body(zod(incotermSchema)) b: z.infer<typeof incotermSchema>) {
    return this.alt.guardarIncoterm(b);
  }

  @Get('parametros-estimacion')
  @RequierePermiso('catalogo.componente.ver')
  parametros() {
    return this.alt.listarParametrosEstimacion();
  }

  @Post('parametros-estimacion')
  @RequierePermiso('catalogo.maestros.administrar')
  @DocCuerpo(parametroEstimacionSchema)
  crearParametro(@Body(zod(parametroEstimacionSchema)) b: z.infer<typeof parametroEstimacionSchema>) {
    return this.alt.guardarParametroEstimacion(null, b);
  }

  @Put('parametros-estimacion/:id')
  @RequierePermiso('catalogo.maestros.administrar')
  @DocCuerpo(parametroEstimacionSchema)
  editarParametro(@Param('id', ParseIntPipe) id: number, @Body(zod(parametroEstimacionSchema)) b: z.infer<typeof parametroEstimacionSchema>) {
    return this.alt.guardarParametroEstimacion(id, b);
  }
}
