import { Injectable } from '@nestjs/common';
import { ROL_ADMIN } from '@erp/shared';
import { NoEncontrado, ReglaNegocio } from '../../common/errores';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

@Injectable()
export class RolesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async listar() {
    const roles = await this.prisma.rol.findMany({
      orderBy: { id: 'asc' },
      include: {
        permisos: { select: { permiso: { select: { codigo: true } } } },
        _count: { select: { usuarios: true, asignacionesProy: true } },
      },
    });
    return roles.map((r) => ({ ...r, permisos: r.permisos.map((p) => p.permiso.codigo) }));
  }

  permisos() {
    return this.prisma.permiso.findMany({ orderBy: [{ modulo: 'asc' }, { codigo: 'asc' }] });
  }

  async actualizarPermisos(id: number, codigos: string[]) {
    const rol = await this.prisma.rol.findUnique({ where: { id }, include: { permisos: { include: { permiso: true } } } });
    if (!rol) throw new NoEncontrado('Rol', id);
    if (rol.codigo === ROL_ADMIN) throw new ReglaNegocio('El rol Administrador siempre tiene todos los permisos');
    const permisos = await this.prisma.permiso.findMany({ where: { codigo: { in: codigos } } });
    if (permisos.length !== new Set(codigos).size) throw new ReglaNegocio('Uno o más permisos no existen');
    return this.prisma.tx(async (tx) => {
      await tx.rolPermiso.deleteMany({ where: { idRol: id } });
      await tx.rolPermiso.createMany({ data: permisos.map((p) => ({ idRol: id, idPermiso: p.id })) });
      await this.audit.registrar(tx, {
        entidad: 'ROL',
        idRegistro: id,
        accion: 'PERMISOS',
        antes: rol.permisos.map((p) => p.permiso.codigo).sort(),
        despues: permisos.map((p) => p.codigo).sort(),
      });
      return (await this.listar()).find((r) => r.id === id);
    });
  }
}
