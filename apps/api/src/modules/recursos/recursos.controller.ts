import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { recursoCostoSchema, recursoInternoSchema, TipoRecurso } from '@erp/shared';
import { DocCuerpo, zod } from '../../common/zod';
import { RequierePermiso, UsuarioActual, UsuarioSesion } from '../security/permisos.decorator';
import { PermisosService } from '../security/permisos.service';
import { RecursosService } from './recursos.service';

const listaQuery = z.object({
  tipo: z.enum(TipoRecurso).optional(),
  todos: z.enum(['true', 'false']).optional(),
  q: z.string().trim().max(100).optional(),
});

/**
 * Catálogo centralizado de recursos. Consultarlo es parte de la lectura del catálogo; el costo por hora individual
 * y el costo laboral de los recursos humanos solo se devuelven con indirectos.costo_laboral.ver.
 */
@ApiTags('Recursos')
@Controller('recursos')
export class RecursosController {
  constructor(
    private readonly recursos: RecursosService,
    private readonly permisos: PermisosService,
  ) {}

  private async permisosDe(u: UsuarioSesion) {
    const g = await this.permisos.globales(u.id);
    return { costoLaboral: this.permisos.tiene(g, 'indirectos.costo_laboral.ver'), administrar: this.permisos.tiene(g, 'catalogo.recurso.administrar') };
  }

  @Get()
  @RequierePermiso('catalogo.componente.ver')
  async listar(@Query(zod(listaQuery)) q: z.infer<typeof listaQuery>, @UsuarioActual() u: UsuarioSesion) {
    return this.recursos.listar({ tipo: q.tipo, soloActivos: q.todos !== 'true', q: q.q }, await this.permisosDe(u));
  }

  @Post()
  @RequierePermiso('catalogo.recurso.administrar')
  @DocCuerpo(recursoInternoSchema)
  crear(@Body(zod(recursoInternoSchema)) b: z.infer<typeof recursoInternoSchema>, @UsuarioActual() u: UsuarioSesion) {
    return this.recursos.crear(b, u.id);
  }

  @Patch(':id')
  @RequierePermiso('catalogo.recurso.administrar')
  @DocCuerpo(recursoInternoSchema)
  editar(@Param('id', ParseIntPipe) id: number, @Body(zod(recursoInternoSchema.partial())) b: Record<string, unknown>) {
    return this.recursos.editar(id, b);
  }

  /** Recurso humano: requiere indirectos.costo_laboral.ver; otros: catalogo.recurso.administrar (se valida en el servicio). */
  @Post(':id/costos')
  @RequierePermiso('catalogo.componente.ver')
  @DocCuerpo(recursoCostoSchema)
  async registrarCosto(@Param('id', ParseIntPipe) id: number, @Body(zod(recursoCostoSchema)) b: z.infer<typeof recursoCostoSchema>, @UsuarioActual() u: UsuarioSesion) {
    return this.recursos.registrarCosto(id, b, u.id, await this.permisosDe(u));
  }
}
