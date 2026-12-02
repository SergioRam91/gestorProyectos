import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  paginacionSchema,
  resetPasswordSchema,
  rolPermisosSchema,
  usuarioCrearSchema,
  usuarioEditarSchema,
  usuarioRolesSchema,
} from '@erp/shared';
import { DocCuerpo, zod } from '../../common/zod';
import { RequierePermiso, UsuarioActual, UsuarioSesion } from './permisos.decorator';
import { RolesService } from './roles.service';
import { PermisosService } from './permisos.service';
import { UsuariosService } from './usuarios.service';

@ApiTags('Usuarios')
@Controller('usuarios')
export class UsuariosController {
  constructor(
    private readonly svc: UsuariosService,
    private readonly permisos: PermisosService,
  ) {}

  @Get()
  @RequierePermiso('seguridad.usuario.administrar')
  listar(@Query(zod(paginacionSchema)) p: z.infer<typeof paginacionSchema>) {
    return this.svc.listar(p);
  }

  /** Lista mínima de usuarios activos para selectores (responsable, equipo de proyecto). */
  @Get('opciones')
  @RequierePermiso('core.proyecto.ver')
  async opciones(@UsuarioActual() u: UsuarioSesion) {
    return this.svc.opciones(u.id, await this.permisos.idsProyectosVisibles(u.id));
  }

  @Get(':id')
  @RequierePermiso('seguridad.usuario.administrar')
  obtener(@Param('id', ParseIntPipe) id: number) {
    return this.svc.obtener(id);
  }

  @Get(':id/intentos')
  @RequierePermiso('seguridad.usuario.administrar')
  intentos(@Param('id', ParseIntPipe) id: number) {
    return this.svc.intentos(id);
  }

  @Post()
  @RequierePermiso('seguridad.usuario.administrar')
  @DocCuerpo(usuarioCrearSchema)
  crear(@Body(zod(usuarioCrearSchema)) b: z.infer<typeof usuarioCrearSchema>) {
    return this.svc.crear(b);
  }

  @Patch(':id')
  @RequierePermiso('seguridad.usuario.administrar')
  @DocCuerpo(usuarioEditarSchema)
  editar(
    @Param('id', ParseIntPipe) id: number,
    @Body(zod(usuarioEditarSchema)) b: z.infer<typeof usuarioEditarSchema>,
    @UsuarioActual() u: UsuarioSesion,
  ) {
    return this.svc.editar(id, b, u.id);
  }

  @Put(':id/roles')
  @RequierePermiso('seguridad.usuario.administrar')
  @DocCuerpo(usuarioRolesSchema)
  roles(
    @Param('id', ParseIntPipe) id: number,
    @Body(zod(usuarioRolesSchema)) b: z.infer<typeof usuarioRolesSchema>,
    @UsuarioActual() u: UsuarioSesion,
  ) {
    return this.svc.asignarRoles(id, b.roles, u.id);
  }

  @Post(':id/restablecer-mfa')
  @RequierePermiso('seguridad.usuario.administrar')
  restablecerMfa(@Param('id', ParseIntPipe) id: number) {
    return this.svc.restablecerMfa(id);
  }

  @Post(':id/restablecer-password')
  @RequierePermiso('seguridad.usuario.administrar')
  @DocCuerpo(resetPasswordSchema)
  restablecerPassword(@Param('id', ParseIntPipe) id: number, @Body(zod(resetPasswordSchema)) b: z.infer<typeof resetPasswordSchema>) {
    return this.svc.restablecerPassword(id, b.passwordTemporal);
  }

  @Post(':id/desbloquear')
  @RequierePermiso('seguridad.usuario.administrar')
  desbloquear(@Param('id', ParseIntPipe) id: number) {
    return this.svc.desbloquear(id);
  }

  @Post(':id/revocar-sesiones')
  @RequierePermiso('seguridad.usuario.administrar')
  revocarSesiones(@Param('id', ParseIntPipe) id: number) {
    return this.svc.revocarSesiones(id);
  }
}

@ApiTags('Roles y permisos')
@Controller()
export class RolesController {
  constructor(private readonly svc: RolesService) {}

  @Get('roles')
  listar() {
    return this.svc.listar();
  }

  @Get('permisos')
  @RequierePermiso('seguridad.rol.administrar')
  permisos() {
    return this.svc.permisos();
  }

  @Put('roles/:id/permisos')
  @RequierePermiso('seguridad.rol.administrar')
  @DocCuerpo(rolPermisosSchema)
  actualizar(@Param('id', ParseIntPipe) id: number, @Body(zod(rolPermisosSchema)) b: z.infer<typeof rolPermisosSchema>) {
    return this.svc.actualizarPermisos(id, b.permisos);
  }
}
