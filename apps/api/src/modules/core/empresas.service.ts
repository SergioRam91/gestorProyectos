import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { EmpresaInput, Paginacion } from '@erp/shared';
import { NoEncontrado } from '../../common/errores';
import { orden, pagina, skipTake } from '../../common/paginacion';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService, diferencias } from '../audit/audit.service';

@Injectable()
export class EmpresasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async listar(p: Paginacion & { estado?: 'ACTIVO' | 'INACTIVO' }) {
    const where: Prisma.EmpresaWhereInput = {
      estado: p.estado,
      ...(p.q
        ? {
            OR: [
              { razonSocial: { contains: p.q, mode: 'insensitive' } },
              { nombreComercial: { contains: p.q, mode: 'insensitive' } },
              { ruc: { contains: p.q } },
            ],
          }
        : {}),
    };
    const [datos, total] = await Promise.all([
      this.prisma.empresa.findMany({
        where,
        orderBy: orden(p, ['razonSocial', 'ruc', 'fechaCreacion', 'estado'] as const, 'razonSocial'),
        ...skipTake(p),
        include: { _count: { select: { proyectos: true } } },
      }),
      this.prisma.empresa.count({ where }),
    ]);
    // Proyectos activos por empresa (para la tabla)
    const activos = await this.prisma.proyecto.groupBy({
      by: ['idEmpresa'],
      where: { idEmpresa: { in: datos.map((d) => d.id) }, estado: { notIn: ['CERRADO', 'PERDIDO', 'CANCELADO'] } },
      _count: true,
    });
    const mapa = new Map(activos.map((a) => [a.idEmpresa, a._count]));
    return pagina(
      datos.map((d) => ({ ...d, proyectosActivos: mapa.get(d.id) ?? 0 })),
      total,
      p,
    );
  }

  opciones() {
    return this.prisma.empresa.findMany({
      where: { estado: 'ACTIVO' },
      select: { id: true, razonSocial: true, nombreComercial: true, ruc: true },
      orderBy: { razonSocial: 'asc' },
    });
  }

  async obtener(id: number) {
    const e = await this.prisma.empresa.findUnique({
      where: { id },
      include: {
        proyectos: {
          orderBy: { fechaActualizacion: 'desc' },
          select: {
            id: true,
            codigoProyecto: true,
            nombre: true,
            estado: true,
            prioridad: true,
            fechaActualizacion: true,
            venta: { select: { tipoVenta: { select: { nombre: true } } } },
          },
        },
      },
    });
    if (!e) throw new NoEncontrado('Empresa', id);
    return e;
  }

  crear(d: EmpresaInput) {
    return this.prisma.tx(async (tx) => {
      const e = await tx.empresa.create({ data: d });
      await this.audit.registrar(tx, { entidad: 'EMPRESA', idRegistro: e.id, accion: 'CREAR', despues: e });
      return e;
    });
  }

  async editar(id: number, d: Partial<EmpresaInput> & { estado?: 'ACTIVO' | 'INACTIVO' }) {
    const antes = await this.prisma.empresa.findUnique({ where: { id } });
    if (!antes) throw new NoEncontrado('Empresa', id);
    return this.prisma.tx(async (tx) => {
      const e = await tx.empresa.update({ where: { id }, data: d });
      const dif = diferencias(antes, e);
      if (dif.hayCambios) {
        await this.audit.registrar(tx, {
          entidad: 'EMPRESA',
          idRegistro: id,
          accion: d.estado && d.estado !== antes.estado ? 'CAMBIO_ESTADO' : 'EDITAR',
          antes: dif.antes,
          despues: dif.despues,
        });
      }
      return e;
    });
  }
}
