import { Injectable } from '@nestjs/common';
import { calcularPlanilla, convertirAUsd } from '@erp/shared';
import { Conflicto, NoEncontrado } from '../../common/errores';
import { Tx } from '../../prisma/prisma.service';

/**
 * Orquesta el recálculo de una planilla dentro de la transacción de cada operación.
 * La fórmula vive en @erp/shared (calcularPlanilla); aquí solo se cargan datos y se persisten resultados.
 */
@Injectable()
export class CalculoService {
  /** Bloquea la fila de la planilla (SELECT … FOR UPDATE) y verifica que sea editable. */
  async bloquear(tx: Tx, idPlanilla: number, exigirBorrador = true) {
    const filas = await tx.$queryRaw<{ estado: string; codigo_planilla: string; version: number }[]>`
      SELECT estado, codigo_planilla, version FROM planilla_costo WHERE id_planilla = ${idPlanilla} FOR UPDATE`;
    const p = filas[0];
    if (!p) throw new NoEncontrado('Planilla', idPlanilla);
    if (exigirBorrador && p.estado !== 'BORRADOR') {
      throw new Conflicto(
        `La planilla ${p.codigo_planilla} v${p.version} está en estado ${p.estado}: solo se editan borradores. Genere una nueva versión.`,
        'PLANILLA_NO_EDITABLE',
      );
    }
    return p;
  }

  async recalcular(tx: Tx, idPlanilla: number) {
    const p = await tx.planillaCosto.findUniqueOrThrow({
      where: { id: idPlanilla },
      include: {
        items: { orderBy: { numeroItem: 'asc' }, include: { componentes: { orderBy: [{ orden: 'asc' }, { id: 'asc' }] } } },
        costosAdmin: { orderBy: [{ orden: 'asc' }, { id: 'asc' }], include: { baseCalculo: true } },
        proyecto: { include: { venta: true } },
      },
    });
    const tc = p.tipoCambio.toString();
    const venta = p.proyecto.venta;
    const montoVentaUsd =
      venta?.montoReferencial && venta.monedaMonto
        ? convertirAUsd(venta.montoReferencial.toString(), venta.monedaMonto, tc)
        : null;

    const r = calcularPlanilla({
      tipoCambio: tc,
      montoReferencialVentaUsd: montoVentaUsd,
      items: p.items.map((i) => ({
        estado: i.estado,
        componentes: i.componentes.map((c) => ({
          tipo: c.tipoSnapshot,
          cantidad: c.cantidad.toString(),
          costoUnitarioUsd: c.costoUnitarioSnapshot.toString(),
          registroOportunidad: c.registroOportunidad,
        })),
      })),
      costosAdmin: p.costosAdmin.map((a) => ({
        categoria: a.categoria,
        tipoCalculo: a.tipoCalculo,
        porcentaje: a.porcentaje?.toString() ?? null,
        estrategiaBase: a.baseCalculo?.estrategia ?? null,
        montoBaseManual: a.baseCalculo?.estrategia === 'MONTO_MANUAL' ? (a.montoBase?.toString() ?? null) : null,
        importe: a.importe.toString(),
      })),
    });

    // Persistir solo lo que cambió
    for (const [i, item] of p.items.entries()) {
      const ri = r.items[i];
      for (const [j, c] of item.componentes.entries()) {
        if (!c.costoTotal.equals(ri.componentes[j].costoTotal)) {
          await tx.itemComponente.update({ where: { id: c.id }, data: { costoTotal: ri.componentes[j].costoTotal } });
        }
      }
      if (!item.costoTotal.equals(ri.costoTotal) || item.registroOportunidad !== ri.registroOportunidad) {
        await tx.costoItem.update({
          where: { id: item.id },
          data: { costoTotal: ri.costoTotal, registroOportunidad: ri.registroOportunidad },
        });
      }
    }
    for (const [k, a] of p.costosAdmin.entries()) {
      const ra = r.costosAdmin[k];
      const base = ra.montoBase ?? (a.baseCalculo?.estrategia === 'MONTO_MANUAL' ? a.montoBase?.toString() : null) ?? null;
      if (!a.importe.equals(ra.importe) || (a.montoBase?.toString() ?? null) !== base) {
        await tx.costoAdministrativo.update({ where: { id: a.id }, data: { importe: ra.importe, montoBase: base } });
      }
    }
    const t = r.totales;
    return tx.planillaCosto.update({
      where: { id: idPlanilla },
      data: {
        costoComponentes: t.costoComponentes,
        costoGestiones: t.costoGestiones,
        costoAdministrativoExterno: t.costoAdministrativoExterno,
        costoAdministrativoInterno: t.costoAdministrativoInterno,
        costoTotal: t.costoTotal,
        costoTotalLocal: t.costoTotalLocal,
        revision: { increment: 1 },
      },
    });
  }
}
