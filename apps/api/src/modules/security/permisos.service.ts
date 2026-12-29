import { Injectable } from '@nestjs/common';
import { ROL_ADMIN } from '@erp/shared';
import { NoEncontrado } from '../../common/errores';
import { PrismaService } from '../../prisma/prisma.service';
import type { AlcanceProyecto } from './permisos.decorator';

export const TODOS = '*';

/**
 * Resolución de permisos efectivos.
 *  - ADMINISTRADOR global              → TODOS.
 *  - Con proyecto P                    → globales ∪ roles del usuario en P.
 *  - Sin proyecto                      → globales ∪ permisos no-soloGlobal de cualquier rol de proyecto.
 */
@Injectable()
export class PermisosService {
  constructor(private readonly prisma: PrismaService) {}

  async globales(idUsuario: number): Promise<Set<string>> {
    const roles = await this.prisma.usuarioRol.findMany({
      where: { idUsuario },
      include: { rol: { include: { permisos: { include: { permiso: true } } } } },
    });
    if (roles.some((r) => r.rol.codigo === ROL_ADMIN)) return new Set([TODOS]);
    return new Set(roles.flatMap((r) => r.rol.permisos.map((p) => p.permiso.codigo)));
  }

  async enProyecto(idUsuario: number, idProyecto: number): Promise<Set<string>> {
    const globales = await this.globales(idUsuario);
    if (globales.has(TODOS)) return globales;
    const asignaciones = await this.prisma.proyectoUsuario.findMany({
      where: { idUsuario, idProyecto },
      include: { rol: { include: { permisos: { include: { permiso: true } } } } },
    });
    for (const a of asignaciones) {
      for (const rp of a.rol.permisos) if (!rp.permiso.soloGlobal) globales.add(rp.permiso.codigo);
    }
    return globales;
  }

  async sinProyecto(idUsuario: number): Promise<Set<string>> {
    const globales = await this.globales(idUsuario);
    if (globales.has(TODOS)) return globales;
    const asignaciones = await this.prisma.proyectoUsuario.findMany({
      where: { idUsuario },
      include: { rol: { include: { permisos: { include: { permiso: true } } } } },
    });
    for (const a of asignaciones) {
      for (const rp of a.rol.permisos) if (!rp.permiso.soloGlobal) globales.add(rp.permiso.codigo);
    }
    return globales;
  }

  tiene(permisos: Set<string>, codigo: string) {
    return permisos.has(TODOS) || permisos.has(codigo);
  }

  /** ¿Puede listar todos los proyectos (por rol global) o solo aquellos de los que es miembro? */
  async veTodosLosProyectos(idUsuario: number) {
    return this.tiene(await this.globales(idUsuario), 'core.proyecto.ver');
  }

  /**
   * DEF-002: proyectos cuyos datos puede ver el usuario. null = todos (visión global).
   * Se usa para filtrar listados y agregados que mezclan información de varios proyectos.
   */
  async idsProyectosVisibles(idUsuario: number): Promise<number[] | null> {
    if (await this.veTodosLosProyectos(idUsuario)) return null;
    const filas = await this.prisma.proyectoUsuario.findMany({ where: { idUsuario }, select: { idProyecto: true }, distinct: ['idProyecto'] });
    return filas.map((f) => f.idProyecto);
  }

  /** Determina el proyecto dueño del recurso indicado en la ruta. */
  async proyectoDe(alcance: AlcanceProyecto, id: number): Promise<number> {
    const p = this.prisma;
    let idProyecto: number | undefined;
    switch (alcance) {
      case 'proyecto':
        idProyecto = (await p.proyecto.findUnique({ where: { id }, select: { id: true } }))?.id;
        break;
      case 'planilla':
        idProyecto = (await p.planillaCosto.findUnique({ where: { id }, select: { idProyecto: true } }))?.idProyecto;
        break;
      case 'item':
        idProyecto = (
          await p.costoItem.findUnique({ where: { id }, select: { planilla: { select: { idProyecto: true } } } })
        )?.planilla.idProyecto;
        break;
      case 'itemComponente':
        idProyecto = (
          await p.itemComponente.findUnique({
            where: { id },
            select: { item: { select: { planilla: { select: { idProyecto: true } } } } },
          })
        )?.item.planilla.idProyecto;
        break;
      case 'costoAdmin':
        idProyecto = (
          await p.costoAdministrativo.findUnique({ where: { id }, select: { planilla: { select: { idProyecto: true } } } })
        )?.planilla.idProyecto;
        break;
      case 'recursoSnapshot':
        idProyecto = (
          await p.itemComponenteRecurso.findUnique({
            where: { id },
            select: { itemComponente: { select: { item: { select: { planilla: { select: { idProyecto: true } } } } } } },
          })
        )?.itemComponente.item.planilla.idProyecto;
        break;
      case 'analisis':
        idProyecto = (await p.analisisFinanciero.findUnique({ where: { id }, select: { idProyecto: true } }))?.idProyecto;
        break;
      case 'analisisPoliza':
        idProyecto = (await p.analisisPoliza.findUnique({ where: { id }, select: { analisis: { select: { idProyecto: true } } } }))?.analisis.idProyecto;
        break;
      case 'analisisConcepto':
        idProyecto = (await p.analisisConcepto.findUnique({ where: { id }, select: { analisis: { select: { idProyecto: true } } } }))?.analisis.idProyecto;
        break;
      case 'analisisRiesgo':
        idProyecto = (await p.analisisRiesgo.findUnique({ where: { id }, select: { analisis: { select: { idProyecto: true } } } }))?.analisis.idProyecto;
        break;
      case 'gastoIndirecto':
        idProyecto = (await p.gastoIndirecto.findUnique({ where: { id }, select: { idProyecto: true } }))?.idProyecto;
        break;
      case 'documentoIndirecto':
        idProyecto = (await p.gastoIndirectoDocumento.findUnique({ where: { id }, select: { gasto: { select: { idProyecto: true } } } }))?.gasto.idProyecto;
        break;
    }
    if (idProyecto === undefined) throw new NoEncontrado('Recurso', id);
    return idProyecto;
  }

  /** Permisos que el usuario tiene en el proyecto (para que la UI muestre u oculte acciones). */
  async listaEnProyecto(idUsuario: number, idProyecto: number) {
    const s = await this.enProyecto(idUsuario, idProyecto);
    if (s.has(TODOS)) return (await this.prisma.permiso.findMany({ select: { codigo: true } })).map((x) => x.codigo);
    return [...s].sort();
  }

  async listaSinProyecto(idUsuario: number) {
    const s = await this.sinProyecto(idUsuario);
    if (s.has(TODOS)) return (await this.prisma.permiso.findMany({ select: { codigo: true } })).map((x) => x.codigo);
    return [...s].sort();
  }
}
