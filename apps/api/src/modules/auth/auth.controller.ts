import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { CookieOptions, Request, Response } from 'express';
import { z } from 'zod';
import {
  cambiarPasswordSchema,
  loginSchema,
  mfaCodigoSchema,
  mfaRecuperacionSchema,
  mfaTokenSchema,
} from '@erp/shared';
import { env } from '../../config/env';
import { NoEncontrado } from '../../common/errores';
import { DocCuerpo, zod } from '../../common/zod';
import { PermitirCambioPendiente, Publico, UsuarioActual, UsuarioSesion } from '../security/permisos.decorator';
import { COOKIE_ACCESO, COOKIE_REFRESH } from '../security/seguridad.guard';
import { AuthService, Tokens } from './auth.service';
import { PrismaService } from '../../prisma/prisma.service';

const LIMITE_AUTH = { default: { limit: 10, ttl: 60_000 } };
const verificarSchema = z.union([mfaCodigoSchema, mfaRecuperacionSchema]);

@ApiTags('Autenticación')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly prisma: PrismaService,
  ) {}

  private cookies(res: Response, t: Tokens) {
    const base: CookieOptions = { httpOnly: true, sameSite: 'strict', secure: env().COOKIE_SECURE };
    res.cookie(COOKIE_ACCESO, t.acceso, { ...base, path: '/', maxAge: 15 * 60 * 1000 });
    if (t.refresh) res.cookie(COOKIE_REFRESH, t.refresh, { ...base, path: '/api/auth', expires: t.expiraSesion });
  }

  private limpiarCookies(res: Response) {
    res.clearCookie(COOKIE_ACCESO, { path: '/' });
    res.clearCookie(COOKIE_REFRESH, { path: '/api/auth' });
  }

  @Post('login')
  @Publico()
  @HttpCode(200)
  @Throttle(LIMITE_AUTH)
  @DocCuerpo(loginSchema)
  login(@Body(zod(loginSchema)) b: z.infer<typeof loginSchema>) {
    return this.auth.login(b.email, b.password);
  }

  @Post('mfa/enrolar')
  @Publico()
  @HttpCode(200)
  @Throttle(LIMITE_AUTH)
  @DocCuerpo(mfaTokenSchema)
  enrolar(@Body(zod(mfaTokenSchema)) b: z.infer<typeof mfaTokenSchema>) {
    return this.auth.iniciarEnrolamiento(b.token);
  }

  @Post('mfa/activar')
  @Publico()
  @HttpCode(200)
  @Throttle(LIMITE_AUTH)
  @DocCuerpo(mfaCodigoSchema)
  async activar(@Body(zod(mfaCodigoSchema)) b: z.infer<typeof mfaCodigoSchema>, @Res({ passthrough: true }) res: Response) {
    const r = await this.auth.activarMfa(b.token, b.codigo);
    this.cookies(res, r.tokens);
    return { codigosRecuperacion: r.codigosRecuperacion };
  }

  @Post('mfa/verificar')
  @Publico()
  @HttpCode(200)
  @Throttle(LIMITE_AUTH)
  @DocCuerpo(verificarSchema)
  async verificar(@Body(zod(verificarSchema)) b: z.infer<typeof verificarSchema>, @Res({ passthrough: true }) res: Response) {
    const r = await this.auth.verificarMfa(
      b.token,
      'codigo' in b ? b.codigo : undefined,
      'codigoRecuperacion' in b ? b.codigoRecuperacion : undefined,
    );
    this.cookies(res, r.tokens);
    return { ok: true, codigosRecuperacionRestantes: r.codigosRestantes };
  }

  @Post('refresh')
  @Publico()
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    try {
      this.cookies(res, await this.auth.refrescar(req.cookies?.[COOKIE_REFRESH]));
      return { ok: true };
    } catch (e) {
      this.limpiarCookies(res);
      throw e;
    }
  }

  @Post('logout')
  @PermitirCambioPendiente()
  @HttpCode(200)
  async logout(@UsuarioActual() u: UsuarioSesion, @Res({ passthrough: true }) res: Response) {
    await this.auth.cerrarSesion(u.idSesion);
    this.limpiarCookies(res);
    return { ok: true };
  }

  @Get('me')
  @PermitirCambioPendiente()
  me(@UsuarioActual() u: UsuarioSesion) {
    return this.auth.perfil(u.id);
  }

  @Post('password')
  @PermitirCambioPendiente()
  @HttpCode(200)
  @Throttle(LIMITE_AUTH)
  @DocCuerpo(cambiarPasswordSchema)
  async password(@UsuarioActual() u: UsuarioSesion, @Body(zod(cambiarPasswordSchema)) b: z.infer<typeof cambiarPasswordSchema>) {
    await this.auth.cambiarPassword(u.id, u.idSesion, b.actual, b.nueva);
    return { ok: true };
  }

  @Get('sesiones')
  @PermitirCambioPendiente()
  sesiones(@UsuarioActual() u: UsuarioSesion) {
    return this.auth.listarSesiones(u.id).then((s) => s.map((x) => ({ ...x, actual: x.id === u.idSesion })));
  }

  @Delete('sesiones/:sid')
  @PermitirCambioPendiente()
  async revocar(@UsuarioActual() u: UsuarioSesion, @Param('sid', ParseUUIDPipe) sid: string) {
    const s = await this.prisma.sesion.findFirst({ where: { id: sid, idUsuario: u.id } });
    if (!s) throw new NoEncontrado('Sesión', sid);
    await this.auth.cerrarSesion(sid, 'REVOCADA_POR_USUARIO');
    return { ok: true };
  }

  @Post('codigos-recuperacion')
  @HttpCode(200)
  @Throttle(LIMITE_AUTH)
  async regenerar(@UsuarioActual() u: UsuarioSesion, @Body(zod(z.object({ codigo: z.string().regex(/^\d{6}$/) }))) b: { codigo: string }) {
    return { codigosRecuperacion: await this.auth.regenerarCodigos(u.id, b.codigo) };
  }
}
