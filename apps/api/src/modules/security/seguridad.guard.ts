import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { contexto } from '../../common/contexto';
import { ErrorDominio, NoAutenticado, Prohibido } from '../../common/errores';
import { PrismaService } from '../../prisma/prisma.service';
import {
  PERMISO_KEY,
  PUBLICO_KEY,
  RequisitoPermiso,
  SIN_CAMBIO_PASSWORD_KEY,
  UsuarioSesion,
} from './permisos.decorator';
import { PermisosService } from './permisos.service';

export const COOKIE_ACCESO = 'erp_at';
export const COOKIE_REFRESH = 'erp_rt';
export const CABECERA_CSRF = 'x-requested-with';

const METODOS_SEGUROS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Guard global: autenticación (JWT de acceso + sesión vigente en BD), protección CSRF
 * para cookies y autorización por permisos (globales o por proyecto).
 */
@Injectable()
export class SeguridadGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    private readonly permisos: PermisosService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<Request & { usuario?: UsuarioSesion }>();
    const objetivos = [ctx.getHandler(), ctx.getClass()];

    const usaCookie = !req.headers.authorization;
    // Cookies SameSite=Strict + cabecera personalizada obligatoria en métodos que modifican (anti-CSRF)
    if (usaCookie && !METODOS_SEGUROS.has(req.method) && req.headers[CABECERA_CSRF] !== 'erp-web') {
      throw new Prohibido('Solicitud rechazada (falta cabecera anti-CSRF)', 'CSRF');
    }

    if (this.reflector.getAllAndOverride<boolean>(PUBLICO_KEY, objetivos)) return true;

    const token = req.headers.authorization?.replace(/^Bearer /i, '') ?? req.cookies?.[COOKIE_ACCESO];
    if (!token) throw new NoAutenticado();
    let payload: { sub: number; sid: string; typ: string };
    try {
      payload = await this.jwt.verifyAsync(token);
    } catch {
      throw new NoAutenticado('Sesión expirada', 'TOKEN_EXPIRADO');
    }
    if (payload.typ !== 'access') throw new NoAutenticado();

    const sesion = await this.prisma.sesion.findUnique({ where: { id: payload.sid }, include: { usuario: true } });
    if (!sesion || sesion.revocadaEn || sesion.expiraEn < new Date() || sesion.idUsuario !== payload.sub) {
      throw new NoAutenticado('La sesión fue cerrada o revocada', 'SESION_REVOCADA');
    }
    const u = sesion.usuario;
    if (u.estado !== 'ACTIVO') throw new NoAutenticado('Usuario inactivo o bloqueado', 'USUARIO_INACTIVO');

    req.usuario = {
      id: u.id,
      email: u.email,
      nombre: u.nombre,
      apellido: u.apellido,
      idSesion: sesion.id,
      debeCambiarPassword: u.debeCambiarPassword,
    };
    contexto().idUsuario = u.id;

    if (u.debeCambiarPassword && !this.reflector.getAllAndOverride<boolean>(SIN_CAMBIO_PASSWORD_KEY, objetivos)) {
      throw new Prohibido('Debe cambiar su contraseña temporal antes de continuar', 'CAMBIO_PASSWORD_REQUERIDO');
    }

    const req_ = this.reflector.getAllAndOverride<RequisitoPermiso | undefined>(PERMISO_KEY, objetivos);
    if (!req_) return true;

    let efectivos: Set<string>;
    if (req_.alcance) {
      const raw = req.params[req_.param ?? 'id'];
      const id = Number(raw);
      if (!Number.isInteger(id) || id <= 0) throw new ErrorDominio('Identificador inválido', 400, 'ID_INVALIDO');
      const idProyecto = await this.permisos.proyectoDe(req_.alcance, id);
      efectivos = await this.permisos.enProyecto(u.id, idProyecto);
    } else {
      efectivos = await this.permisos.sinProyecto(u.id);
    }
    if (!this.permisos.tiene(efectivos, req_.permiso)) {
      throw new Prohibido(`No tiene el permiso requerido (${req_.permiso})`);
    }
    return true;
  }
}
