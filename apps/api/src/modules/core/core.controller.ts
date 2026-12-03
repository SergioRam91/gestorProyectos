import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  EstadoProyecto,
  EstadoRegistro,
  EstadoVenta,
  PrioridadProyecto,
  empresaEditarSchema,
  empresaSchema,
  entidadLicitanteSchema,
  paginacionSchema,
  proyectoEditarSchema,
  proyectoMiembroSchema,
  proyectoSchema,
  ventaEditarSchema,
  ventaSchema,
} from '@erp/shared';
import { DocCuerpo, zod } from '../../common/zod';
import { RequierePermiso, UsuarioActual, UsuarioSesion } from '../security/permisos.decorator';
import { EmpresasService } from './empresas.service';
import { ProyectosService } from './proyectos.service';
import { VentasService } from './ventas.service';

const filtroEmpresas = paginacionSchema.extend({ estado: z.enum(EstadoRegistro).optional() });
const filtroProyectos = paginacionSchema.extend({
  idEmpresa: z.coerce.number().int().optional(),
  estado: z.enum(EstadoProyecto).optional(),
  prioridad: z.enum(PrioridadProyecto).optional(),
  idResponsable: z.coerce.number().int().optional(),
  idTipoVenta: z.coerce.number().int().optional(),
  sinVenta: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
});
const filtroVentas = paginacionSchema.extend({
  idTipoVenta: z.coerce.number().int().optional(),
  idEntidad: z.coerce.number().int().optional(),
  estado: z.enum(EstadoVenta).optional(),
});
const miembroQuitar = z.object({ idUsuario: z.coerce.number().int(), idRol: z.coerce.number().int() });

@ApiTags('Empresas')
@Controller('empresas')
export class EmpresasController {
  constructor(private readonly svc: EmpresasService) {}

  @Get()
  @RequierePermiso('core.empresa.ver')
  listar(@Query(zod(filtroEmpresas)) f: z.infer<typeof filtroEmpresas>) {
    return this.svc.listar(f);
  }

  @Get('opciones')
  @RequierePermiso('core.empresa.ver')
  opciones() {
    return this.svc.opciones();
  }

  @Get(':id')
  @RequierePermiso('core.empresa.ver')
  obtener(@Param('id', ParseIntPipe) id: number, @UsuarioActual() u: UsuarioSesion) {
    return this.svc.obtener(id, u.id);
  }

  @Post()
  @RequierePermiso('core.empresa.crear')
  @DocCuerpo(empresaSchema)
  crear(@Body(zod(empresaSchema)) b: z.infer<typeof empresaSchema>) {
    return this.svc.crear(b);
  }

  @Patch(':id')
  @RequierePermiso('core.empresa.editar')
  @DocCuerpo(empresaEditarSchema)
  editar(@Param('id', ParseIntPipe) id: number, @Body(zod(empresaEditarSchema)) b: z.infer<typeof empresaEditarSchema>) {
    return this.svc.editar(id, b);
  }
}

@ApiTags('Proyectos')
@Controller('proyectos')
export class ProyectosController {
  constructor(private readonly svc: ProyectosService) {}

  @Get()
  @RequierePermiso('core.proyecto.ver')
  listar(@Query(zod(filtroProyectos)) f: z.infer<typeof filtroProyectos>, @UsuarioActual() u: UsuarioSesion) {
    return this.svc.listar(f, u.id);
  }

  @Get('opciones')
  @RequierePermiso('core.proyecto.ver')
  opciones(@UsuarioActual() u: UsuarioSesion) {
    return this.svc.opciones(u.id);
  }

  @Get(':id')
  @RequierePermiso('core.proyecto.ver', 'proyecto')
  ficha(@Param('id', ParseIntPipe) id: number, @UsuarioActual() u: UsuarioSesion) {
    return this.svc.ficha(id, u.id);
  }

  @Get(':id/actividad')
  @RequierePermiso('core.proyecto.ver', 'proyecto')
  actividad(@Param('id', ParseIntPipe) id: number) {
    return this.svc.actividad(id);
  }

  @Post()
  @RequierePermiso('core.proyecto.crear')
  @DocCuerpo(proyectoSchema)
  crear(@Body(zod(proyectoSchema)) b: z.infer<typeof proyectoSchema>, @UsuarioActual() u: UsuarioSesion) {
    return this.svc.crear(b, u.id);
  }

  @Patch(':id')
  @RequierePermiso('core.proyecto.editar', 'proyecto')
  @DocCuerpo(proyectoEditarSchema)
  editar(@Param('id', ParseIntPipe) id: number, @Body(zod(proyectoEditarSchema)) b: z.infer<typeof proyectoEditarSchema>) {
    return this.svc.editar(id, b);
  }

  @Post(':id/miembros')
  @RequierePermiso('core.proyecto.asignar_miembros', 'proyecto')
  @DocCuerpo(proyectoMiembroSchema)
  agregarMiembro(
    @Param('id', ParseIntPipe) id: number,
    @Body(zod(proyectoMiembroSchema)) b: z.infer<typeof proyectoMiembroSchema>,
    @UsuarioActual() u: UsuarioSesion,
  ) {
    return this.svc.agregarMiembro(id, b.idUsuario, b.idRol, u.id);
  }

  @Delete(':id/miembros')
  @RequierePermiso('core.proyecto.asignar_miembros', 'proyecto')
  quitarMiembro(@Param('id', ParseIntPipe) id: number, @Query(zod(miembroQuitar)) q: z.infer<typeof miembroQuitar>) {
    return this.svc.quitarMiembro(id, q.idUsuario, q.idRol);
  }
}

@ApiTags('Ventas y licitaciones')
@Controller()
export class VentasController {
  constructor(private readonly svc: VentasService) {}

  @Get('ventas')
  @RequierePermiso('core.venta.ver')
  listar(@Query(zod(filtroVentas)) f: z.infer<typeof filtroVentas>, @UsuarioActual() u: UsuarioSesion) {
    return this.svc.listar(f, u.id);
  }

  @Get('ventas/:id')
  @RequierePermiso('core.venta.ver')
  obtener(@Param('id', ParseIntPipe) id: number, @UsuarioActual() u: UsuarioSesion) {
    return this.svc.obtener(id, u.id);
  }

  @Post('ventas')
  @RequierePermiso('core.venta.crear')
  @DocCuerpo(ventaSchema)
  crear(@Body(zod(ventaSchema)) b: z.infer<typeof ventaSchema>) {
    return this.svc.crear(b);
  }

  @Patch('ventas/:id')
  @RequierePermiso('core.venta.editar')
  @DocCuerpo(ventaEditarSchema)
  editar(@Param('id', ParseIntPipe) id: number, @Body(zod(ventaEditarSchema)) b: z.infer<typeof ventaEditarSchema>) {
    return this.svc.editar(id, b);
  }

  @Get('tipos-venta')
  tipos() {
    return this.svc.tipos();
  }

  @Get('entidades-licitantes')
  entidades(@Query('activas') activas?: string) {
    return this.svc.entidades(activas === 'true');
  }

  @Post('entidades-licitantes')
  @RequierePermiso('core.entidad.administrar')
  @DocCuerpo(entidadLicitanteSchema)
  crearEntidad(@Body(zod(entidadLicitanteSchema)) b: z.infer<typeof entidadLicitanteSchema>) {
    return this.svc.guardarEntidad(null, b);
  }

  @Patch('entidades-licitantes/:id')
  @RequierePermiso('core.entidad.administrar')
  @DocCuerpo(entidadLicitanteSchema)
  editarEntidad(@Param('id', ParseIntPipe) id: number, @Body(zod(entidadLicitanteSchema)) b: z.infer<typeof entidadLicitanteSchema>) {
    return this.svc.guardarEntidad(id, b);
  }
}
