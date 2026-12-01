import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { basesPermitidas, convertirAUsd, costoLinea, type CategoriaCostoAdmin, type TipoCalculoAdmin } from '@erp/shared';
import { NoEncontrado, Prohibido, ReglaNegocio } from '../../common/errores';
import { PrismaService, Tx } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { CalculoService } from './calculo.service';
import { PlanillasService } from './planillas.service';
import { SnapshotService } from './snapshot.service';

export interface CostoAdminInput {
  categoria: CategoriaCostoAdmin;
  descripcion: string;
  tipoCalculo: TipoCalculoAdmin;
  porcentaje: string | null;
  idBaseCalculo: number | null;
  montoBase: string | null;
  importe: string | null;
  observaciones: string | null;
}

export interface LineaEditar {
  cantidad?: string;
  registroOportunidad?: boolean;
  numeroRegistro?: string | null;
  costoUnitarioOriginal?: string;
  monedaOriginal?: 'USD' | 'PYG';
  restaurarCosto?: boolean;
  idDistribuidor?: number | null;
}

const codigo3 = (n: number) => String(n).padStart(3, '0');

@Injectable()
export class DetalleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly calculo: CalculoService,
    private readonly snapshot: SnapshotService,
    private readonly planillas: PlanillasService,
  ) {}

  /** Plantilla de toda mutación: bloquea, ejecuta, recalcula, audita y devuelve la planilla completa. */
  private async operar(
    idPlanilla: number,
    accion: string,
    fn: (tx: Tx, p: { tipoCambio: string; idProyecto: number }) => Promise<{ entidad?: string; id?: number | string; antes?: unknown; despues?: unknown }>,
  ) {
    const totalAntes = await this.prisma.planillaCosto.findUnique({ where: { id: idPlanilla }, select: { costoTotal: true } });
    return this.prisma.tx(async (tx) => {
      await this.calculo.bloquear(tx, idPlanilla);
      const p = await tx.planillaCosto.findUniqueOrThrow({ where: { id: idPlanilla }, select: { tipoCambio: true, idProyecto: true } });
      const ev = await fn(tx, { tipoCambio: p.tipoCambio.toString(), idProyecto: p.idProyecto });
      const r = await this.calculo.recalcular(tx, idPlanilla);
      await this.audit.registrar(tx, {
        entidad: ev.entidad ?? 'PLANILLA_COSTO',
        idRegistro: ev.id ?? idPlanilla,
        idProyecto: p.idProyecto,
        accion,
        antes: { ...(ev.antes as object), costoTotalPlanilla: totalAntes?.costoTotal },
        despues: { ...(ev.despues as object), idPlanilla, costoTotalPlanilla: r.costoTotal },
      });
      return this.planillas.cargarCompleta(tx, idPlanilla);
    });
  }

  private async planillaDeItem(idItem: number) {
    const i = await this.prisma.costoItem.findUnique({ where: { id: idItem }, select: { idPlanilla: true } });
    if (!i) throw new NoEncontrado('Ítem', idItem);
    return i.idPlanilla;
  }

  private async lineaYPlanilla(idLinea: number) {
    const l = await this.prisma.itemComponente.findUnique({ where: { id: idLinea }, include: { item: true } });
    if (!l) throw new NoEncontrado('Componente de ítem', idLinea);
    return l;
  }

  // -------------------------------------------------------------------- ítems
  crearItem(idPlanilla: number, d: { descripcion: string; observaciones: string | null }) {
    return this.operar(idPlanilla, 'ITEM_CREADO', async (tx) => {
      const agg = await tx.costoItem.aggregate({ where: { idPlanilla }, _max: { numeroItem: true } });
      const codigos = await tx.costoItem.findMany({ where: { idPlanilla }, select: { codigoItem: true } });
      const maxCodigo = Math.max(0, ...codigos.map((c) => Number(c.codigoItem) || 0));
      const item = await tx.costoItem.create({
        data: {
          idPlanilla,
          numeroItem: (agg._max.numeroItem ?? 0) + 1,
          codigoItem: codigo3(maxCodigo + 1),
          descripcion: d.descripcion,
          observaciones: d.observaciones,
        },
      });
      return { entidad: 'COSTO_ITEM', id: item.id, despues: item };
    });
  }

  async editarItem(idItem: number, d: { descripcion?: string; observaciones?: string | null; estado?: 'ACTIVO' | 'EXCLUIDO' }) {
    const idPlanilla = await this.planillaDeItem(idItem);
    return this.operar(idPlanilla, d.estado ? 'ITEM_ESTADO' : 'ITEM_EDITADO', async (tx) => {
      const antes = await tx.costoItem.findUniqueOrThrow({ where: { id: idItem } });
      const despues = await tx.costoItem.update({ where: { id: idItem }, data: d });
      return { entidad: 'COSTO_ITEM', id: idItem, antes, despues };
    });
  }

  async eliminarItem(idItem: number) {
    const idPlanilla = await this.planillaDeItem(idItem);
    return this.operar(idPlanilla, 'ITEM_ELIMINADO', async (tx) => {
      const antes = await tx.costoItem.findUniqueOrThrow({ where: { id: idItem }, include: { componentes: { include: { recursos: true } } } });
      await tx.costoItem.delete({ where: { id: idItem } });
      await this.renumerar(tx, idPlanilla);
      return { entidad: 'COSTO_ITEM', id: idItem, antes };
    });
  }

  reordenar(idPlanilla: number, orden: number[]) {
    return this.operar(idPlanilla, 'ITEMS_REORDENADOS', async (tx) => {
      const items = await tx.costoItem.findMany({ where: { idPlanilla }, select: { id: true, codigoItem: true } });
      const actuales = new Set(items.map((i) => i.id));
      if (orden.length !== actuales.size || !orden.every((id) => actuales.has(id))) {
        throw new ReglaNegocio('El nuevo orden debe incluir exactamente todos los ítems de la planilla');
      }
      await this.renumerar(tx, idPlanilla, orden);
      return { despues: { orden } };
    });
  }

  /** Numeración visible 1..n. Usa un desplazamiento temporal para no violar la unicidad. */
  private async renumerar(tx: Tx, idPlanilla: number, orden?: number[]) {
    const ids = orden ?? (await tx.costoItem.findMany({ where: { idPlanilla }, orderBy: { numeroItem: 'asc' }, select: { id: true } })).map((i) => i.id);
    await tx.$executeRaw`UPDATE costo_item SET numero_item = numero_item + 100000 WHERE id_planilla = ${idPlanilla}`;
    for (const [i, id] of ids.entries()) await tx.costoItem.update({ where: { id }, data: { numeroItem: i + 1 } });
  }

  // ------------------------------------------------------- componentes de ítem
  async agregarComponente(
    idItem: number,
    d: { idComponente: number; idDistribuidor: number | null; usarCostoReferencia?: boolean; cantidad: string; registroOportunidad: boolean; numeroRegistro: string | null },
  ) {
    const idPlanilla = await this.planillaDeItem(idItem);
    return this.operar(idPlanilla, 'COMPONENTE_AGREGADO', async (tx, p) => {
      const snap = await this.snapshot.construir(tx, d.idComponente, d.idDistribuidor, p.tipoCambio, d.usarCostoReferencia);
      const agg = await tx.itemComponente.aggregate({ where: { idItem }, _max: { orden: true } });
      const linea = await tx.itemComponente.create({
        data: {
          ...snap.linea,
          idItem,
          orden: (agg._max.orden ?? 0) + 1,
          cantidad: d.cantidad,
          registroOportunidad: d.registroOportunidad,
          numeroRegistro: d.registroOportunidad ? d.numeroRegistro : null,
          costoTotal: costoLinea(d.cantidad, String(snap.linea.costoUnitarioSnapshot)),
        },
      });
      if (snap.recursos.length) {
        await tx.itemComponenteRecurso.createMany({ data: snap.recursos.map((r) => ({ ...r, idItemComponente: linea.id })) });
      }
      return { entidad: 'ITEM_COMPONENTE', id: linea.id, despues: { ...linea, recursos: snap.recursos.length } };
    });
  }

  async editarLinea(idLinea: number, d: LineaEditar, puedeModificarCosto: boolean) {
    const l = await this.lineaYPlanilla(idLinea);
    const tocaCosto = d.costoUnitarioOriginal !== undefined || d.monedaOriginal !== undefined || d.restaurarCosto || d.idDistribuidor !== undefined;
    if (d.costoUnitarioOriginal !== undefined && !puedeModificarCosto) {
      throw new Prohibido('No tiene permiso para modificar el costo unitario aplicado (costeo.planilla.modificar_costo)');
    }
    const accion = d.costoUnitarioOriginal !== undefined ? 'COSTO_MODIFICADO' : tocaCosto ? 'COSTO_ACTUALIZADO' : 'COMPONENTE_EDITADO';
    return this.operar(l.item.idPlanilla, accion, async (tx, p) => {
      const antes = await tx.itemComponente.findUniqueOrThrow({ where: { id: idLinea } });
      const data: Prisma.ItemComponenteUncheckedUpdateInput = {};
      let unitario = antes.costoUnitarioSnapshot.toString();

      if (d.restaurarCosto || d.idDistribuidor !== undefined) {
        // Rehace el snapshot de costo desde el catálogo (distribuidor indicado o el actual)
        const snap = await this.snapshot.construir(
          tx,
          antes.idComponente,
          d.idDistribuidor !== undefined ? d.idDistribuidor : antes.costoModificado ? null : antes.idDistribuidor,
          p.tipoCambio,
        );
        Object.assign(data, snap.linea);
        delete (data as Record<string, unknown>).idComponente;
        unitario = String(snap.linea.costoUnitarioSnapshot);
        await tx.itemComponenteRecurso.deleteMany({ where: { idItemComponente: idLinea } });
        if (snap.recursos.length) {
          await tx.itemComponenteRecurso.createMany({ data: snap.recursos.map((r) => ({ ...r, idItemComponente: idLinea })) });
        }
      } else if (d.costoUnitarioOriginal !== undefined) {
        if ((await tx.itemComponenteRecurso.count({ where: { idItemComponente: idLinea } })) > 0) {
          throw new ReglaNegocio('El costo de un servicio por recursos se modifica ajustando sus recursos');
        }
        const moneda = d.monedaOriginal ?? antes.monedaOriginal;
        unitario = convertirAUsd(d.costoUnitarioOriginal, moneda, p.tipoCambio);
        Object.assign(data, {
          costoUnitarioOriginal: d.costoUnitarioOriginal,
          monedaOriginal: moneda,
          costoUnitarioSnapshot: unitario,
          costoModificado: true,
          fechaCosto: new Date(),
        });
      }
      const cantidad = d.cantidad ?? antes.cantidad.toString();
      if (d.cantidad !== undefined) data.cantidad = d.cantidad;
      if (d.registroOportunidad !== undefined) data.registroOportunidad = d.registroOportunidad;
      if (d.numeroRegistro !== undefined) data.numeroRegistro = d.numeroRegistro;
      if (d.registroOportunidad === false) data.numeroRegistro = null;
      data.costoTotal = costoLinea(cantidad, unitario);
      const despues = await tx.itemComponente.update({ where: { id: idLinea }, data });
      return { entidad: 'ITEM_COMPONENTE', id: idLinea, antes, despues };
    });
  }

  async eliminarLinea(idLinea: number) {
    const l = await this.lineaYPlanilla(idLinea);
    return this.operar(l.item.idPlanilla, 'COMPONENTE_QUITADO', async (tx) => {
      const antes = await tx.itemComponente.findUniqueOrThrow({ where: { id: idLinea }, include: { recursos: true } });
      await tx.itemComponente.delete({ where: { id: idLinea } });
      return { entidad: 'ITEM_COMPONENTE', id: idLinea, antes };
    });
  }

  /** Ajusta la cantidad de un recurso dentro del desglose de un servicio en esta planilla. */
  async editarRecurso(idRecursoSnap: number, cantidad: string) {
    const r = await this.prisma.itemComponenteRecurso.findUnique({
      where: { id: idRecursoSnap },
      include: { itemComponente: { include: { item: true } } },
    });
    if (!r) throw new NoEncontrado('Recurso de servicio', idRecursoSnap);
    return this.operar(r.itemComponente.item.idPlanilla, 'RECURSO_SERVICIO_EDITADO', async (tx) => {
      await tx.itemComponenteRecurso.update({
        where: { id: idRecursoSnap },
        data: { cantidad, costoTotalUsd: costoLinea(cantidad, r.costoUnitarioUsd.toString()) },
      });
      await this.recomponerServicio(tx, r.idItemComponente, true);
      return { entidad: 'ITEM_COMPONENTE', id: r.idItemComponente, antes: { recurso: r.codigoSnapshot, cantidad: r.cantidad }, despues: { recurso: r.codigoSnapshot, cantidad } };
    });
  }

  /** Recalcula el costo unitario de una línea de servicio a partir de su desglose. */
  async recomponerServicio(tx: Tx, idLinea: number, marcarModificado: boolean) {
    const linea = await tx.itemComponente.findUniqueOrThrow({ where: { id: idLinea }, include: { recursos: true } });
    const unitario = this.snapshot.sumarRecursos(linea.recursos);
    await tx.itemComponente.update({
      where: { id: idLinea },
      data: {
        costoUnitarioOriginal: unitario,
        costoUnitarioSnapshot: unitario,
        costoTotal: costoLinea(linea.cantidad.toString(), unitario),
        ...(marcarModificado ? { costoModificado: true } : {}),
      },
    });
  }

  // -------------------------------------------------------- costos administrativos
  private async validarAdmin(tx: Tx, d: CostoAdminInput) {
    if (d.tipoCalculo !== 'PORCENTAJE') return { idBaseCalculo: null, porcentaje: null, montoBase: null, importe: d.importe! };
    const base = await tx.baseCalculo.findUnique({ where: { id: d.idBaseCalculo! } });
    if (!base || base.estado !== 'ACTIVO') throw new ReglaNegocio('La base de cálculo no existe o está inactiva');
    if (!basesPermitidas(d.categoria).includes(base.estrategia)) {
      throw new ReglaNegocio(
        `La base "${base.nombre}" no puede usarse en esta categoría (generaría una referencia circular)`,
        'BASE_CIRCULAR',
      );
    }
    if (base.estrategia === 'MONTO_MANUAL' && d.montoBase === null) throw new ReglaNegocio('Ingrese el monto base');
    return {
      idBaseCalculo: base.id,
      porcentaje: d.porcentaje,
      montoBase: base.estrategia === 'MONTO_MANUAL' ? d.montoBase : null,
      importe: '0', // lo calcula el motor
    };
  }

  crearCostoAdmin(idPlanilla: number, d: CostoAdminInput) {
    return this.operar(idPlanilla, 'COSTO_ADMIN_CREADO', async (tx) => {
      const v = await this.validarAdmin(tx, d);
      const agg = await tx.costoAdministrativo.aggregate({ where: { idPlanilla, categoria: d.categoria }, _max: { orden: true } });
      const ca = await tx.costoAdministrativo.create({
        data: {
          idPlanilla,
          categoria: d.categoria,
          orden: (agg._max.orden ?? 0) + 1,
          descripcion: d.descripcion,
          tipoCalculo: d.tipoCalculo,
          observaciones: d.observaciones,
          ...v,
        },
      });
      return { entidad: 'COSTO_ADMINISTRATIVO', id: ca.id, despues: ca };
    });
  }

  async editarCostoAdmin(id: number, d: CostoAdminInput) {
    const actual = await this.prisma.costoAdministrativo.findUnique({ where: { id } });
    if (!actual) throw new NoEncontrado('Costo administrativo', id);
    return this.operar(actual.idPlanilla, 'COSTO_ADMIN_EDITADO', async (tx) => {
      const v = await this.validarAdmin(tx, d);
      const despues = await tx.costoAdministrativo.update({
        where: { id },
        data: { categoria: d.categoria, descripcion: d.descripcion, tipoCalculo: d.tipoCalculo, observaciones: d.observaciones, ...v },
      });
      return { entidad: 'COSTO_ADMINISTRATIVO', id, antes: actual, despues };
    });
  }

  async eliminarCostoAdmin(id: number) {
    const actual = await this.prisma.costoAdministrativo.findUnique({ where: { id } });
    if (!actual) throw new NoEncontrado('Costo administrativo', id);
    return this.operar(actual.idPlanilla, 'COSTO_ADMIN_ELIMINADO', async (tx) => {
      await tx.costoAdministrativo.delete({ where: { id } });
      return { entidad: 'COSTO_ADMINISTRATIVO', id, antes: actual };
    });
  }
}
