import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Paginacion } from '@erp/shared';
import { NoEncontrado, ReglaNegocio } from '../../common/errores';
import { orden, pagina, skipTake } from '../../common/paginacion';
import { PrismaService } from '../../prisma/prisma.service';
import { PermisosService } from '../security/permisos.service';
import { AuditService, diferencias } from '../audit/audit.service';

export interface VentaInput {
  idTipoVenta: number;
  idEntidad: number | null;
  numeroReferencia: string | null;
  nombreProceso: string;
  fechaPublicacion: string | null;
  fechaCierre: string | null;
  montoReferencial: string | null;
  monedaMonto?: 'USD' | 'PYG' | null;
  estado: string;
  observaciones: string | null;
}

const fecha = (v: string | null | undefined) => (v === undefined ? undefined : v ? new Date(v) : null);

@Injectable()
export class VentasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly permisos: PermisosService,
  ) {}

  private async validar(d: Partial<VentaInput>, actual?: { idTipoVenta: number; idEntidad: number | null; monedaMonto?: string | null }) {
    const idTipo = d.idTipoVenta ?? actual?.idTipoVenta;
    const idEntidad = d.idEntidad !== undefined ? d.idEntidad : actual?.idEntidad;
    const tipo = await this.prisma.tipoVenta.findUnique({ where: { id: idTipo } });
    if (!tipo) throw new ReglaNegocio('Tipo de venta inexistente');
    if (tipo.codigo === 'LICITACION' && !idEntidad) {
      throw new ReglaNegocio('Una licitación requiere una entidad licitante', 'ENTIDAD_REQUERIDA');
    }
    if (idEntidad) {
      const ent = await this.prisma.entidadLicitante.findUnique({ where: { id: idEntidad } });
      if (!ent || ent.estado !== 'ACTIVO') throw new ReglaNegocio('Entidad licitante inexistente o inactiva');
    }
    // DEF-032: en una edición parcial vale la moneda ya registrada
    const moneda = d.monedaMonto !== undefined ? d.monedaMonto : actual?.monedaMonto;
    if (d.montoReferencial && !moneda) throw new ReglaNegocio('Indique la moneda del monto referencial');
  }

  async listar(p: Paginacion & { idTipoVenta?: number; idEntidad?: number; estado?: string }, idUsuario: number) {
    const visibles = await this.permisos.idsProyectosVisibles(idUsuario);
    const where: Prisma.VentaWhereInput = {
      // DEF-002: sin visión global solo se ven ventas de los proyectos propios
      ...(visibles ? { proyectos: { some: { id: { in: visibles } } } } : {}),
      idTipoVenta: p.idTipoVenta,
      idEntidad: p.idEntidad,
      estado: p.estado as Prisma.VentaWhereInput['estado'],
      ...(p.q
        ? {
            OR: [
              { nombreProceso: { contains: p.q, mode: 'insensitive' } },
              { numeroReferencia: { contains: p.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [datos, total] = await Promise.all([
      this.prisma.venta.findMany({
        where,
        orderBy: orden(p, ['fechaCierre', 'fechaPublicacion', 'nombreProceso', 'estado', 'fechaCreacion'] as const, 'fechaCreacion'),
        ...skipTake(p),
        include: {
          tipoVenta: true,
          entidad: true,
          proyectos: { where: visibles ? { id: { in: visibles } } : {}, select: { id: true, codigoProyecto: true, nombre: true } },
        },
      }),
      this.prisma.venta.count({ where }),
    ]);
    return pagina(datos, total, p);
  }

  async obtener(id: number, idUsuario: number) {
    const visibles = await this.permisos.idsProyectosVisibles(idUsuario);
    const v = await this.prisma.venta.findUnique({
      where: { id },
      include: { tipoVenta: true, entidad: true, proyectos: { where: visibles ? { id: { in: visibles } } : {}, include: { empresa: { select: { razonSocial: true } } } } },
    });
    if (!v || (visibles && v.proyectos.length === 0)) throw new NoEncontrado('Venta', id);
    return v;
  }

  async crear(d: VentaInput) {
    await this.validar(d);
    return this.prisma.tx(async (tx) => {
      const v = await tx.venta.create({
        data: {
          ...d,
          monedaMonto: d.montoReferencial ? d.monedaMonto : null,
          fechaPublicacion: fecha(d.fechaPublicacion),
          fechaCierre: fecha(d.fechaCierre),
          estado: d.estado as Prisma.VentaCreateInput['estado'],
        },
        include: { tipoVenta: true, entidad: true },
      });
      await this.audit.registrar(tx, { entidad: 'VENTA', idRegistro: v.id, accion: 'CREAR', despues: v });
      return v;
    });
  }

  async editar(id: number, d: Partial<VentaInput>) {
    const antes = await this.prisma.venta.findUnique({ where: { id } });
    if (!antes) throw new NoEncontrado('Venta', id);
    await this.validar(d, antes);
    return this.prisma.tx(async (tx) => {
      const v = await tx.venta.update({
        where: { id },
        data: {
          ...d,
          fechaPublicacion: fecha(d.fechaPublicacion),
          fechaCierre: fecha(d.fechaCierre),
          estado: d.estado as Prisma.VentaUpdateInput['estado'],
        },
        include: { tipoVenta: true, entidad: true },
      });
      const dif = diferencias(antes, v);
      if (dif.hayCambios) {
        await this.audit.registrar(tx, {
          entidad: 'VENTA',
          idRegistro: id,
          accion: d.estado && d.estado !== antes.estado ? 'CAMBIO_ESTADO' : 'EDITAR',
          antes: dif.antes,
          despues: dif.despues,
        });
      }
      return v;
    });
  }

  tipos() {
    return this.prisma.tipoVenta.findMany({ orderBy: { id: 'asc' } });
  }

  entidades(soloActivas = false) {
    return this.prisma.entidadLicitante.findMany({
      where: soloActivas ? { estado: 'ACTIVO' } : {},
      orderBy: { nombre: 'asc' },
      include: { _count: { select: { ventas: true } } },
    });
  }

  async guardarEntidad(id: number | null, d: { nombre: string; estado: 'ACTIVO' | 'INACTIVO' }) {
    return this.prisma.tx(async (tx) => {
      const antes = id ? await tx.entidadLicitante.findUnique({ where: { id } }) : null;
      if (id && !antes) throw new NoEncontrado('Entidad licitante', id);
      const e = id ? await tx.entidadLicitante.update({ where: { id }, data: d }) : await tx.entidadLicitante.create({ data: d });
      await this.audit.registrar(tx, { entidad: 'ENTIDAD_LICITANTE', idRegistro: e.id, accion: id ? 'EDITAR' : 'CREAR', antes, despues: e });
      return e;
    });
  }
}
