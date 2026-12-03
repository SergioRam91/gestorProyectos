import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { TipoIntentoAuth, Usuario } from '@prisma/client';
import * as argon2 from 'argon2';
import { authenticator } from 'otplib';
import * as QRCode from 'qrcode';
import { contexto } from '../../common/contexto';
import { NoAutenticado, ReglaNegocio } from '../../common/errores';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { PermisosService } from '../security/permisos.service';
import { CryptoService } from './crypto.service';

authenticator.options = { step: 30, window: 1, digits: 6 };

export const EMISOR_TOTP = 'ERP Costeo';
const MAX_FALLOS = 5;
const BLOQUEO_BASE_MIN = 15;
const DURACION_ACCESO_S = 15 * 60;
const DURACION_SESION_MS = 8 * 60 * 60 * 1000;
const DURACION_PASO_MFA_S = 5 * 60;
const CANTIDAD_CODIGOS = 10;

export interface Tokens {
  acceso: string;
  /** Ausente cuando no hay rotación (renovación concurrente dentro del período de gracia). */
  refresh?: string;
  expiraSesion: Date;
}

/** DEF-015: segundos durante los que se acepta el refresh token recién rotado (pestañas simultáneas). */
const GRACIA_REFRESH_MS = 30_000;

/** Mensaje único para cualquier fallo del primer paso del ingreso (DEF-023). */
const MENSAJE_CREDENCIALES = 'Credenciales inválidas. Tras varios intentos fallidos la cuenta se bloquea temporalmente.';

type TipoFlujo = 'mfa_setup' | 'mfa_verify';

/** Hash ficticio para igualar tiempos cuando el usuario no existe. */
let HASH_FICTICIO: string | null = null;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    private readonly permisos: PermisosService,
  ) {}

  // ------------------------------------------------------------------ login
  async login(email: string, password: string): Promise<{ paso: 'MFA_ENROLAR' | 'MFA_VERIFICAR'; token: string }> {
    const u = await this.prisma.usuario.findUnique({ where: { email } });
    if (!u) {
      HASH_FICTICIO ??= await argon2.hash('contraseña-ficticia', { type: argon2.argon2id });
      await argon2.verify(HASH_FICTICIO, password);
      await this.intento(null, email, 'PASSWORD', false, 'USUARIO_INEXISTENTE');
      throw new NoAutenticado(MENSAJE_CREDENCIALES, 'CREDENCIALES_INVALIDAS');
    }
    // DEF-023: una cuenta bloqueada responde igual que credenciales inválidas (no permite enumerar correos).
    // El bloqueo sigue vigente: aunque la contraseña sea correcta no se avanza al segundo factor.
    if (u.bloqueadoHasta && u.bloqueadoHasta > new Date()) {
      await argon2.verify(u.passwordHash, password);
      await this.intento(u.id, email, 'PASSWORD', false, 'CUENTA_BLOQUEADA');
      throw new NoAutenticado(MENSAJE_CREDENCIALES, 'CREDENCIALES_INVALIDAS');
    }
    if (u.estado === 'INACTIVO' || u.estado === 'BLOQUEADO') {
      await this.intento(u.id, email, 'PASSWORD', false, 'USUARIO_INACTIVO');
      throw new NoAutenticado(MENSAJE_CREDENCIALES, 'CREDENCIALES_INVALIDAS');
    }
    if (!(await argon2.verify(u.passwordHash, password))) {
      await this.registrarFallo(u, 'PASSWORD', 'PASSWORD_INVALIDO');
      throw new NoAutenticado(MENSAJE_CREDENCIALES, 'CREDENCIALES_INVALIDAS');
    }
    await this.intento(u.id, email, 'PASSWORD', true, null);
    const tipo: TipoFlujo = u.mfaHabilitado ? 'mfa_verify' : 'mfa_setup';
    const token = await this.jwt.signAsync({ sub: u.id, typ: tipo }, { expiresIn: DURACION_PASO_MFA_S });
    return { paso: u.mfaHabilitado ? 'MFA_VERIFICAR' : 'MFA_ENROLAR', token };
  }

  // ------------------------------------------------------------- enrolamiento
  async iniciarEnrolamiento(token: string) {
    const u = await this.usuarioDeFlujo(token, 'mfa_setup');
    if (u.mfaHabilitado) throw new ReglaNegocio('El doble factor ya está activado', 'MFA_YA_ACTIVO');
    const secreto = authenticator.generateSecret(20);
    await this.prisma.usuario.update({ where: { id: u.id }, data: { mfaSecretCifrado: this.crypto.cifrar(secreto) } });
    const uri = authenticator.keyuri(u.email, EMISOR_TOTP, secreto);
    return { qr: await QRCode.toDataURL(uri, { margin: 1, width: 240 }), secreto, uri };
  }

  async activarMfa(token: string, codigo: string) {
    const u = await this.usuarioDeFlujo(token, 'mfa_setup');
    this.verificarNoBloqueado(u);
    if (u.mfaHabilitado) throw new ReglaNegocio('El doble factor ya está activado', 'MFA_YA_ACTIVO');
    if (!u.mfaSecretCifrado) throw new ReglaNegocio('Primero genere el código QR', 'MFA_SIN_SECRETO');
    const paso = this.validarTotp(this.crypto.descifrar(u.mfaSecretCifrado), codigo, null);
    if (paso === null) {
      await this.registrarFallo(u, 'TOTP', 'TOTP_INVALIDO');
      throw new NoAutenticado('Código incorrecto', 'TOTP_INVALIDO');
    }
    const codigos = await this.prisma.tx(async (tx) => {
      await tx.usuario.update({
        where: { id: u.id },
        data: {
          mfaHabilitado: true,
          mfaConfirmadoEn: new Date(),
          mfaUltimoPaso: BigInt(paso),
          estado: u.estado === 'PENDIENTE_MFA' ? 'ACTIVO' : u.estado,
        },
      });
      const codigos = await this.generarCodigos(tx, u.id);
      await this.audit.registrar(tx, { entidad: 'USUARIO', idRegistro: u.id, accion: 'MFA_ACTIVADO', idUsuario: u.id });
      return codigos;
    });
    await this.intento(u.id, u.email, 'TOTP', true, 'ENROLAMIENTO');
    const tokens = await this.crearSesion(u.id);
    return { codigosRecuperacion: codigos, tokens };
  }

  // ------------------------------------------------------------ verificación
  async verificarMfa(token: string, codigo?: string, codigoRecuperacion?: string) {
    const u = await this.usuarioDeFlujo(token, 'mfa_verify');
    this.verificarNoBloqueado(u);
    if (!u.mfaHabilitado || !u.mfaSecretCifrado) throw new NoAutenticado();

    if (codigoRecuperacion) {
      const usado = await this.consumirCodigoRecuperacion(u.id, codigoRecuperacion);
      if (!usado) {
        await this.registrarFallo(u, 'CODIGO_RECUPERACION', 'CODIGO_INVALIDO');
        throw new NoAutenticado('Código de recuperación inválido', 'CODIGO_RECUPERACION_INVALIDO');
      }
      await this.intento(u.id, u.email, 'CODIGO_RECUPERACION', true, null);
    } else {
      const paso = this.validarTotp(
        this.crypto.descifrar(u.mfaSecretCifrado),
        codigo ?? '',
        u.mfaUltimoPaso === null ? null : Number(u.mfaUltimoPaso),
      );
      if (paso === null) {
        await this.registrarFallo(u, 'TOTP', 'TOTP_INVALIDO');
        throw new NoAutenticado('Código incorrecto o ya utilizado', 'TOTP_INVALIDO');
      }
      await this.prisma.usuario.update({ where: { id: u.id }, data: { mfaUltimoPaso: BigInt(paso) } });
      await this.intento(u.id, u.email, 'TOTP', true, null);
    }
    const restantes = await this.prisma.codigoRecuperacion.count({ where: { idUsuario: u.id, usadoEn: null } });
    return { tokens: await this.crearSesion(u.id), codigosRestantes: restantes };
  }

  /** Devuelve el paso de tiempo aceptado o null. Rechaza códigos ya usados (anti-replay). */
  private validarTotp(secreto: string, codigo: string, ultimoPaso: number | null): number | null {
    if (!/^\d{6}$/.test(codigo)) return null;
    const delta = authenticator.checkDelta(codigo, secreto);
    if (delta === null) return null;
    const paso = Math.floor(Date.now() / 1000 / 30) + delta;
    if (ultimoPaso !== null && paso <= ultimoPaso) return null;
    return paso;
  }

  private async generarCodigos(tx: Parameters<Parameters<PrismaService['tx']>[0]>[0], idUsuario: number) {
    await tx.codigoRecuperacion.deleteMany({ where: { idUsuario } });
    const codigos = Array.from({ length: CANTIDAD_CODIGOS }, () => this.crypto.codigoRecuperacion());
    for (const c of codigos) {
      await tx.codigoRecuperacion.create({
        data: { idUsuario, codigoHash: await argon2.hash(c, { type: argon2.argon2id }) },
      });
    }
    return codigos;
  }

  private async consumirCodigoRecuperacion(idUsuario: number, codigo: string) {
    const normal = codigo.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^(.{4})(.{4})$/, '$1-$2');
    const pendientes = await this.prisma.codigoRecuperacion.findMany({ where: { idUsuario, usadoEn: null } });
    for (const p of pendientes) {
      if (await argon2.verify(p.codigoHash, normal)) {
        const r = await this.prisma.codigoRecuperacion.updateMany({
          where: { id: p.id, usadoEn: null },
          data: { usadoEn: new Date() },
        });
        return r.count === 1;
      }
    }
    return false;
  }

  async regenerarCodigos(idUsuario: number, codigo: string) {
    const u = await this.prisma.usuario.findUniqueOrThrow({ where: { id: idUsuario } });
    const paso = this.validarTotp(
      this.crypto.descifrar(u.mfaSecretCifrado!),
      codigo,
      u.mfaUltimoPaso === null ? null : Number(u.mfaUltimoPaso),
    );
    if (paso === null) throw new NoAutenticado('Código incorrecto o ya utilizado', 'TOTP_INVALIDO');
    return this.prisma.tx(async (tx) => {
      await tx.usuario.update({ where: { id: u.id }, data: { mfaUltimoPaso: BigInt(paso) } });
      const codigos = await this.generarCodigos(tx, u.id);
      await this.audit.registrar(tx, { entidad: 'USUARIO', idRegistro: u.id, accion: 'CODIGOS_RECUPERACION_REGENERADOS' });
      return codigos;
    });
  }

  // --------------------------------------------------------------- sesiones
  private async crearSesion(idUsuario: number): Promise<Tokens> {
    const ctx = contexto();
    const secreto = this.crypto.aleatorio(32);
    const expiraSesion = new Date(Date.now() + DURACION_SESION_MS);
    const sesion = await this.prisma.sesion.create({
      data: {
        idUsuario,
        refreshTokenHash: this.crypto.sha256(secreto),
        direccionIp: ctx.ip,
        userAgent: ctx.userAgent,
        expiraEn: expiraSesion,
        ultimoUso: new Date(),
      },
    });
    await this.prisma.usuario.update({
      where: { id: idUsuario },
      data: { intentosFallidos: 0, bloqueadoHasta: null, ultimoAcceso: new Date() },
    });
    await this.audit.registrar(this.prisma, { entidad: 'SESION', idRegistro: sesion.id, accion: 'LOGIN', idUsuario });
    return {
      acceso: await this.firmarAcceso(idUsuario, sesion.id),
      refresh: `${sesion.id}.${secreto}`,
      expiraSesion,
    };
  }

  private firmarAcceso(idUsuario: number, idSesion: string) {
    return this.jwt.signAsync({ sub: idUsuario, sid: idSesion, typ: 'access' }, { expiresIn: DURACION_ACCESO_S });
  }

  /**
   * Rotación de refresh token. Si se presenta un token ya rotado de una sesión válida,
   * se asume robo y se revoca la sesión completa.
   */
  async refrescar(refresh: string | undefined): Promise<Tokens> {
    const [sid, secreto] = (refresh ?? '').split('.');
    if (!sid || !secreto || !/^[0-9a-f-]{36}$/.test(sid)) throw new NoAutenticado();
    const s = await this.prisma.sesion.findUnique({ where: { id: sid }, include: { usuario: true } });
    if (!s || s.revocadaEn || s.expiraEn < new Date()) throw new NoAutenticado('La sesión expiró', 'SESION_EXPIRADA');
    const hash = this.crypto.sha256(secreto);
    if (!this.crypto.igual(s.refreshTokenHash, hash)) {
      // Renovación concurrente desde otra pestaña: el token se acaba de rotar. Se entrega un nuevo token de
      // acceso sin rotar otra vez (la cookie de refresh vigente es la que dejó la primera renovación).
      const enGracia = !!s.refreshAnteriorHash && !!s.rotadoEn && Date.now() - s.rotadoEn.getTime() <= GRACIA_REFRESH_MS && this.crypto.igual(s.refreshAnteriorHash, hash);
      if (enGracia && s.usuario.estado === 'ACTIVO') {
        return { acceso: await this.firmarAcceso(s.idUsuario, s.id), expiraSesion: s.expiraEn };
      }
      await this.prisma.sesion.update({
        where: { id: s.id },
        data: { revocadaEn: new Date(), motivoRevocacion: 'REUTILIZACION_REFRESH' },
      });
      await this.intento(s.idUsuario, s.usuario.email, 'REFRESH', false, 'REUTILIZACION_REFRESH');
      throw new NoAutenticado('Sesión revocada por seguridad', 'SESION_REVOCADA');
    }
    if (s.usuario.estado !== 'ACTIVO') throw new NoAutenticado('Usuario inactivo', 'USUARIO_INACTIVO');
    const nuevo = this.crypto.aleatorio(32);
    // Rotación condicional: si otra solicitud rotó primero, esta queda en el período de gracia
    const rotadas = await this.prisma.sesion.updateMany({
      where: { id: s.id, refreshTokenHash: s.refreshTokenHash },
      data: { refreshTokenHash: this.crypto.sha256(nuevo), refreshAnteriorHash: s.refreshTokenHash, rotadoEn: new Date(), ultimoUso: new Date() },
    });
    if (rotadas.count === 0) return { acceso: await this.firmarAcceso(s.idUsuario, s.id), expiraSesion: s.expiraEn };
    return { acceso: await this.firmarAcceso(s.idUsuario, s.id), refresh: `${s.id}.${nuevo}`, expiraSesion: s.expiraEn };
  }

  async cerrarSesion(idSesion: string, motivo = 'LOGOUT') {
    await this.prisma.sesion.updateMany({
      where: { id: idSesion, revocadaEn: null },
      data: { revocadaEn: new Date(), motivoRevocacion: motivo },
    });
  }

  async revocarSesionesDe(idUsuario: number, motivo: string, excepto?: string) {
    const r = await this.prisma.sesion.updateMany({
      where: { idUsuario, revocadaEn: null, ...(excepto ? { id: { not: excepto } } : {}) },
      data: { revocadaEn: new Date(), motivoRevocacion: motivo },
    });
    return r.count;
  }

  listarSesiones(idUsuario: number) {
    return this.prisma.sesion.findMany({
      where: { idUsuario, revocadaEn: null, expiraEn: { gt: new Date() } },
      select: { id: true, direccionIp: true, userAgent: true, fechaCreacion: true, ultimoUso: true, expiraEn: true },
      orderBy: { fechaCreacion: 'desc' },
    });
  }

  // ----------------------------------------------------------------- perfil
  async perfil(idUsuario: number) {
    const u = await this.prisma.usuario.findUniqueOrThrow({
      where: { id: idUsuario },
      select: {
        id: true,
        nombre: true,
        apellido: true,
        email: true,
        estado: true,
        debeCambiarPassword: true,
        mfaHabilitado: true,
        ultimoAcceso: true,
        rolesGlobales: { select: { rol: { select: { id: true, codigo: true, nombre: true } } } },
        rolesEnProyectos: {
          select: { idProyecto: true, rol: { select: { codigo: true, nombre: true } } },
        },
      },
    });
    const codigosRestantes = await this.prisma.codigoRecuperacion.count({ where: { idUsuario, usadoEn: null } });
    return {
      ...u,
      rolesGlobales: u.rolesGlobales.map((r) => r.rol),
      permisos: await this.permisos.listaSinProyecto(idUsuario),
      codigosRecuperacionRestantes: codigosRestantes,
    };
  }

  async cambiarPassword(idUsuario: number, idSesion: string, actual: string, nueva: string) {
    const u = await this.prisma.usuario.findUniqueOrThrow({ where: { id: idUsuario } });
    if (!(await argon2.verify(u.passwordHash, actual))) {
      await this.registrarFallo(u, 'PASSWORD', 'PASSWORD_ACTUAL_INVALIDO');
      throw new ReglaNegocio('La contraseña actual es incorrecta', 'PASSWORD_INVALIDO');
    }
    if (await argon2.verify(u.passwordHash, nueva)) {
      throw new ReglaNegocio('La nueva contraseña debe ser distinta de la actual', 'PASSWORD_REPETIDO');
    }
    await this.prisma.tx(async (tx) => {
      await tx.usuario.update({
        where: { id: u.id },
        data: { passwordHash: await argon2.hash(nueva, { type: argon2.argon2id }), debeCambiarPassword: false },
      });
      await this.audit.registrar(tx, { entidad: 'USUARIO', idRegistro: u.id, accion: 'PASSWORD_CAMBIADO' });
    });
    // Cierra las demás sesiones del usuario
    await this.revocarSesionesDe(u.id, 'CAMBIO_PASSWORD', idSesion);
  }

  // ------------------------------------------------------- fuerza bruta
  private verificarNoBloqueado(u: Usuario) {
    if (u.bloqueadoHasta && u.bloqueadoHasta > new Date()) {
      const min = Math.ceil((u.bloqueadoHasta.getTime() - Date.now()) / 60000);
      throw new NoAutenticado(
        `Cuenta bloqueada temporalmente por intentos fallidos. Intente en ${min} min.`,
        'CUENTA_BLOQUEADA',
      );
    }
  }

  private async registrarFallo(u: Usuario, tipo: TipoIntentoAuth, motivo: string) {
    // Incremento atómico: intentos concurrentes no pueden evadir el contador
    const { intentosFallidos: fallos } = await this.prisma.usuario.update({
      where: { id: u.id },
      data: { intentosFallidos: { increment: 1 } },
      select: { intentosFallidos: true },
    });
    let bloqueado = false;
    if (fallos % MAX_FALLOS === 0) {
      const factor = 2 ** (fallos / MAX_FALLOS - 1);
      const minutos = Math.min(BLOQUEO_BASE_MIN * factor, 24 * 60);
      await this.prisma.usuario.update({
        where: { id: u.id },
        data: { bloqueadoHasta: new Date(Date.now() + minutos * 60000) },
      });
      bloqueado = true;
    }
    await this.intento(u.id, u.email, tipo, false, bloqueado ? `${motivo}+BLOQUEO` : motivo);
  }

  private async intento(
    idUsuario: number | null,
    email: string,
    tipo: TipoIntentoAuth,
    exito: boolean,
    motivo: string | null,
  ) {
    const ctx = contexto();
    await this.prisma.intentoAutenticacion.create({
      data: {
        idUsuario,
        emailIntento: email.slice(0, 150),
        tipo,
        exito,
        motivo,
        direccionIp: ctx.ip,
        userAgent: ctx.userAgent,
      },
    });
  }

  private async usuarioDeFlujo(token: string, tipo: TipoFlujo): Promise<Usuario> {
    let payload: { sub: number; typ: string };
    try {
      payload = await this.jwt.verifyAsync(token);
    } catch {
      throw new NoAutenticado('El paso de verificación expiró; vuelva a ingresar', 'FLUJO_EXPIRADO');
    }
    if (payload.typ !== tipo) throw new NoAutenticado('Paso de verificación inválido', 'FLUJO_INVALIDO');
    const u = await this.prisma.usuario.findUnique({ where: { id: payload.sub } });
    if (!u || u.estado === 'INACTIVO') throw new NoAutenticado();
    return u;
  }
}
