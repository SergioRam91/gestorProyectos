import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import Decimal from 'decimal.js';
import { ESTADOS_PREVENTA, ESTADOS_PROYECTO_INACTIVO } from '@erp/shared';
import { planillaActiva } from '../../common/planilla-activa';
import { PrismaService } from '../../prisma/prisma.service';
import { ProyectosService } from '../core/proyectos.service';

export interface FiltroDashboard {
  idEmpresa?: number;
  estado?: string;
  idResponsable?: number;
  idTipoVenta?: number;
  idEntidad?: number;
  desde?: string;
  hasta?: string;
}

/** Indicadores calculados con consultas reales sobre los proyectos visibles para el usuario. */
@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly proyectos: ProyectosService,
  ) {}

  async indicadores(f: FiltroDashboard, idUsuario: number) {
    const where: Prisma.ProyectoWhereInput = {
      AND: [
        await this.proyectos.filtroVisibilidad(idUsuario),
        {
          idEmpresa: f.idEmpresa,
          estado: f.estado as Prisma.ProyectoWhereInput['estado'],
          idResponsable: f.idResponsable,
          ...(f.idTipoVenta || f.idEntidad ? { venta: { idTipoVenta: f.idTipoVenta, idEntidad: f.idEntidad } } : {}),
          ...(f.desde || f.hasta
            ? { fechaCreacion: { gte: f.desde ? new Date(f.desde) : undefined, lte: f.hasta ? new Date(`${f.hasta}T23:59:59.999Z`) : undefined } }
            : {}),
        },
      ],
    };
    const proyectos = await this.prisma.proyecto.findMany({
      where,
      select: {
        id: true,
        codigoProyecto: true,
        nombre: true,
        estado: true,
        prioridad: true,
        fechaActualizacion: true,
        empresa: { select: { razonSocial: true } },
        venta: { select: { fechaCierre: true, nombreProceso: true, tipoVenta: { select: { codigo: true } }, entidad: { select: { nombre: true } } } },
        planillas: { select: { id: true, codigoPlanilla: true, version: true, nombre: true, estado: true, costoTotal: true, fechaAprobacion: true, fechaActualizacion: true } },
      },
    });
    const activos = proyectos.filter((p) => !ESTADOS_PROYECTO_INACTIVO.includes(p.estado));
    const planillas = proyectos.flatMap((p) => p.planillas.map((pl) => ({ ...pl, proyecto: p })));

    let costoAprobado = new Decimal(0);
    let costoEnCurso = new Decimal(0);
    for (const p of proyectos) {
      const a = planillaActiva(p.planillas);
      if (!a) continue;
      if (a.estado === 'APROBADA') costoAprobado = costoAprobado.add(a.costoTotal.toString());
      else costoEnCurso = costoEnCurso.add(a.costoTotal.toString());
    }

    const porEstado = new Map<string, number>();
    for (const p of proyectos) porEstado.set(p.estado, (porEstado.get(p.estado) ?? 0) + 1);

    const hoy = new Date();
    const proximosCierres = proyectos
      .filter((p) => p.venta?.fechaCierre && p.venta.fechaCierre >= hoy && !ESTADOS_PROYECTO_INACTIVO.includes(p.estado))
      .sort((a, b) => a.venta!.fechaCierre!.getTime() - b.venta!.fechaCierre!.getTime())
      .slice(0, 6)
      .map((p) => ({ id: p.id, codigo: p.codigoProyecto, nombre: p.nombre, empresa: p.empresa.razonSocial, proceso: p.venta!.nombreProceso, entidad: p.venta!.entidad?.nombre ?? null, fechaCierre: p.venta!.fechaCierre }));

    return {
      kpis: {
        totalProyectos: proyectos.length,
        proyectosActivos: activos.length,
        enPreventa: proyectos.filter((p) => ESTADOS_PREVENTA.includes(p.estado)).length,
        licitaciones: proyectos.filter((p) => p.venta?.tipoVenta.codigo === 'LICITACION').length,
        ventasPrivadas: proyectos.filter((p) => p.venta?.tipoVenta.codigo === 'VENTA_PRIVADA').length,
        sinVenta: proyectos.filter((p) => !p.venta).length,
        pendientesCosteo: activos.filter((p) => !p.planillas.some((pl) => pl.estado !== 'ANULADA')).length,
        planillasBorrador: planillas.filter((p) => p.estado === 'BORRADOR').length,
        planillasEnRevision: planillas.filter((p) => p.estado === 'EN_REVISION').length,
        planillasAprobadas: planillas.filter((p) => p.estado === 'APROBADA').length,
        costoTotalAprobadoUsd: costoAprobado.toFixed(2),
        costoTotalEnCursoUsd: costoEnCurso.toFixed(2),
      },
      proyectosPorEstado: [...porEstado.entries()].map(([estado, cantidad]) => ({ estado, cantidad })),
      planillasEnRevision: planillas
        .filter((p) => p.estado === 'EN_REVISION')
        .sort((a, b) => b.fechaActualizacion.getTime() - a.fechaActualizacion.getTime())
        .slice(0, 6)
        .map((p) => ({ id: p.id, codigo: `${p.codigoPlanilla} v${p.version}`, nombre: p.nombre, costoTotal: p.costoTotal, proyecto: p.proyecto.codigoProyecto, empresa: p.proyecto.empresa.razonSocial })),
      proximosCierres,
      actividadReciente: await this.prisma.auditoria.findMany({
        where: { idProyecto: { in: proyectos.map((p) => p.id) } },
        orderBy: { fechaHora: 'desc' },
        take: 8,
        select: { id: true, entidad: true, accion: true, fechaHora: true, idProyecto: true, usuario: { select: { nombre: true, apellido: true } } },
      }),
    };
  }
}
