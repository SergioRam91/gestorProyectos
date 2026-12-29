import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';

/** Cómo obtener el proyecto al que pertenece el recurso de la ruta (para roles por proyecto). */
export type AlcanceProyecto =
  | 'proyecto'
  | 'planilla'
  | 'item'
  | 'itemComponente'
  | 'costoAdmin'
  | 'recursoSnapshot'
  | 'analisis'
  | 'analisisPoliza'
  | 'analisisConcepto'
  | 'analisisRiesgo'
  | 'gastoIndirecto'
  | 'documentoIndirecto';

export interface RequisitoPermiso {
  permiso: string;
  alcance?: AlcanceProyecto;
  /** Nombre del parámetro de ruta con el id (por defecto "id"). */
  param?: string;
}

export const PERMISO_KEY = 'erp:permiso';
export const PUBLICO_KEY = 'erp:publico';
export const SIN_CAMBIO_PASSWORD_KEY = 'erp:sin-cambio-password';

export const RequierePermiso = (permiso: string, alcance?: AlcanceProyecto, param = 'id') =>
  SetMetadata(PERMISO_KEY, { permiso, alcance, param } satisfies RequisitoPermiso);

/** Ruta accesible sin sesión (login, MFA, refresh). */
export const Publico = () => SetMetadata(PUBLICO_KEY, true);

/** Ruta accesible aunque el usuario deba cambiar su contraseña temporal. */
export const PermitirCambioPendiente = () => SetMetadata(SIN_CAMBIO_PASSWORD_KEY, true);

export interface UsuarioSesion {
  id: number;
  email: string;
  nombre: string;
  apellido: string;
  idSesion: string;
  debeCambiarPassword: boolean;
}

export const UsuarioActual = createParamDecorator(
  (_d: unknown, ctx: ExecutionContext): UsuarioSesion => ctx.switchToHttp().getRequest().usuario,
);
