import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as argon2 from 'argon2';
import { ROL_ADMIN, type Paginacion } from '@erp/shared';
import { Conflicto, NoEncontrado, ReglaNegocio } from '../../common/errores';
import { pagina, skipTake } from '../../common/paginacion';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthService } from '../auth/auth.service';

/** Campos públicos: NUNCA se seleccionan passwordHash ni mfaSecretCifrado. */
export const SELECT_USUARIO = {
  id: true,
  nombre: true,
  apellido: true,
  email: true,
  estado: true,
  mfaHabilitado: true,
  debeCambiarPassword: true,
  intentosFallidos: true,
  bloqueadoHasta: true,
  ultimoAcceso: true,
  fechaCreacion: true,
  rolesGlobales: { select: { rol: { select: { id: true, codigo: true, nombre: true } } } },
} satisfies Prisma.UsuarioSelect;

@Injectable()
export class UsuariosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly auth: AuthService,
  ) {}

  async listar(p: Paginacion) {
    const where: Prisma.UsuarioWhereInput = p.q
      ? {
          OR: [
            { nombre: { contains: p.q, mode: 'insensitive' } },
            { apellido: { contains: p.q, mode: 'insensitive' } },
            { email: { contains: p.q, mode: 'insensitive' } },
          ],
        }
      : {};
    const [datos, total] = await Promise.all([
      this.prisma.usuario.findMany({ where, select: SELECT_USUARIO, orderBy: { apellido: 'asc' }, ...skipTake(p) }),
      this.prisma.usuario.count({ where }),
    ]);
    return pagina(datos, total, p);
  }

  /** Lista mínima para selectores (responsable, miembros). */
  /** DEF-002: sin visión global solo se listan los usuarios que comparten proyecto con quien consulta. */
  async opciones(idUsuario: number, visibles: number[] | null) {
    return this.prisma.usuario.findMany({
      where: {
        estado: { in: ['ACTIVO', 'PENDIENTE_MFA'] },
        ...(visibles ? { OR: [{ id: idUsuario }, { rolesEnProyectos: { some: { idProyecto: { in: visibles } } } }] } : {}),
      },
      select: { id: true, nombre: true, apellido: true, email: true },
      orderBy: [{ apellido: 'asc' }, { nombre: 'asc' }],
    });
  }

  async obtener(id: number) {
    const u = await this.prisma.usuario.findUnique({
      where: { id },
      select: {
        ...SELECT_USUARIO,
        rolesEnProyectos: {
          select: {
            rol: { select: { id: true, nombre: true } },
            proyecto: { select: { id: true, codigoProyecto: true, nombre: true } },
          },
        },
      },
    });
    if (!u) throw new NoEncontrado('Usuario', id);
    return u;
  }

  async crear(d: { nombre: string; apellido: string; email: string; passwordTemporal: string; rolesGlobales: number[] }) {
    if (await this.prisma.usuario.findUnique({ where: { email: d.email } })) {
      throw new Conflicto('Ya existe un usuario con ese correo', 'EMAIL_DUPLICADO');
    }
    return this.prisma.tx(async (tx) => {
      const u = await tx.usuario.create({
        data: {
          nombre: d.nombre,
          apellido: d.apellido,
          email: d.email,
          passwordHash: await argon2.hash(d.passwordTemporal, { type: argon2.argon2id }),
          estado: 'PENDIENTE_MFA',
          debeCambiarPassword: true,
          rolesGlobales: { create: d.rolesGlobales.map((idRol) => ({ idRol })) },
        },
        select: SELECT_USUARIO,
      });
      await this.audit.registrar(tx, { entidad: 'USUARIO', idRegistro: u.id, accion: 'CREAR', despues: u });
      return u;
    });
  }

  async editar(id: number, d: { nombre?: string; apellido?: string; estado?: 'ACTIVO' | 'INACTIVO' }, idActor: number) {
    const antes = await this.obtener(id);
    if (d.estado === 'INACTIVO' && id === idActor) throw new ReglaNegocio('No puede desactivar su propio usuario');
    if (d.estado === 'ACTIVO' && !antes.mfaHabilitado) {
      throw new ReglaNegocio('El usuario debe enrolar el doble factor antes de quedar activo', 'MFA_PENDIENTE');
    }
    return this.prisma.tx(async (tx) => {
      const u = await tx.usuario.update({ where: { id }, data: d, select: SELECT_USUARIO });
      await this.audit.registrar(tx, { entidad: 'USUARIO', idRegistro: id, accion: 'EDITAR', antes, despues: u });
      if (d.estado === 'INACTIVO') await this.auth.revocarSesionesDe(id, 'USUARIO_DESACTIVADO');
      return u;
    });
  }

  async asignarRoles(id: number, roles: number[], idActor: number) {
    const antes = await this.obtener(id);
    const admin = await this.prisma.rol.findUniqueOrThrow({ where: { codigo: ROL_ADMIN } });
    if (id === idActor && antes.rolesGlobales.some((r) => r.rol.id === admin.id) && !roles.includes(admin.id)) {
      throw new ReglaNegocio('No puede quitarse a sí mismo el rol de administrador');
    }
    const validos = await this.prisma.rol.findMany({ where: { id: { in: roles }, asignableGlobal: true } });
    if (validos.length !== new Set(roles).size) throw new ReglaNegocio('Uno o más roles no existen o no son asignables');
    return this.prisma.tx(async (tx) => {
      await tx.usuarioRol.deleteMany({ where: { idUsuario: id } });
      await tx.usuarioRol.createMany({ data: [...new Set(roles)].map((idRol) => ({ idUsuario: id, idRol, asignadoPor: idActor })) });
      await this.audit.registrar(tx, {
        entidad: 'USUARIO',
        idRegistro: id,
        accion: 'ROLES_GLOBALES',
        antes: antes.rolesGlobales.map((r) => r.rol.codigo),
        despues: validos.map((r) => r.codigo),
      });
      return this.obtener(id);
    });
  }

  /** Borra el segundo factor: el usuario deberá enrolarlo nuevamente en su próximo ingreso. */
  async restablecerMfa(id: number) {
    await this.obtener(id);
    await this.prisma.tx(async (tx) => {
      await tx.usuario.update({
        where: { id },
        data: { mfaHabilitado: false, mfaSecretCifrado: null, mfaConfirmadoEn: null, mfaUltimoPaso: null, estado: 'PENDIENTE_MFA' },
      });
      await tx.codigoRecuperacion.deleteMany({ where: { idUsuario: id } });
      await this.audit.registrar(tx, { entidad: 'USUARIO', idRegistro: id, accion: 'MFA_RESTABLECIDO' });
    });
    await this.auth.revocarSesionesDe(id, 'MFA_RESTABLECIDO');
    return this.obtener(id);
  }

  async restablecerPassword(id: number, passwordTemporal: string) {
    await this.obtener(id);
    await this.prisma.tx(async (tx) => {
      await tx.usuario.update({
        where: { id },
        data: {
          passwordHash: await argon2.hash(passwordTemporal, { type: argon2.argon2id }),
          debeCambiarPassword: true,
          intentosFallidos: 0,
          bloqueadoHasta: null,
        },
      });
      await this.audit.registrar(tx, { entidad: 'USUARIO', idRegistro: id, accion: 'PASSWORD_RESTABLECIDO' });
    });
    await this.auth.revocarSesionesDe(id, 'PASSWORD_RESTABLECIDO');
    return this.obtener(id);
  }

  async desbloquear(id: number) {
    await this.obtener(id);
    await this.prisma.tx(async (tx) => {
      await tx.usuario.update({ where: { id }, data: { intentosFallidos: 0, bloqueadoHasta: null } });
      await this.audit.registrar(tx, { entidad: 'USUARIO', idRegistro: id, accion: 'DESBLOQUEAR' });
    });
    return this.obtener(id);
  }

  async revocarSesiones(id: number) {
    await this.obtener(id);
    const n = await this.auth.revocarSesionesDe(id, 'REVOCADA_POR_ADMIN');
    await this.audit.registrar(this.prisma, { entidad: 'USUARIO', idRegistro: id, accion: 'SESIONES_REVOCADAS', despues: { cantidad: n } });
    return { revocadas: n };
  }

  intentos(id: number) {
    return this.prisma.intentoAutenticacion.findMany({
      where: { idUsuario: id },
      orderBy: { fechaHora: 'desc' },
      take: 50,
    });
  }
}
