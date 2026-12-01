import { Global, Module } from '@nestjs/common';
import { PermisosService } from './permisos.service';
import { RolesService } from './roles.service';
import { RolesController, UsuariosController } from './security.controller';
import { UsuariosService } from './usuarios.service';

@Global()
@Module({
  controllers: [UsuariosController, RolesController],
  providers: [PermisosService, UsuariosService, RolesService],
  exports: [PermisosService],
})
export class SecurityModule {}
