import { Injectable } from '@nestjs/common';
import { calcularPlanilla, convertirAUsd } from '@erp/shared';
import { Conflicto, NoEncontrado } from '../../common/errores';
import { Tx } from '../../prisma/prisma.service';

/**
 * Orquesta el recálculo de una planilla dentro de la transacción de cada operación.
 * La fórmula vive en @erp/shared (calcularPlanilla): la planilla es SOLO costo de ejecución con
 * IVA incluido y su desglose. Administración, pólizas, impuestos y utilidad se calculan en el
 * Análisis financiero sobre el precio de venta.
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

  async recalcular(tx: Tx, idPlanilla: number, idUsuario?: number) {
    const p = await tx.planillaCosto.findUniqueOrThrow({
      where: { id: idPlanilla },
      include: {
        items: {
          orderBy: { numeroItem: 'asc' },
          include: { componentes: { orderBy: [{ orden: 'asc' }, { id: 'asc' }], include: { componente: true } } },
        },
      },
    });

    // Un borrador del modelo anterior (p. ej. devuelto desde revisión) pasa al modelo de ejecución
    const convertir = p.modeloCalculo === 'LEGACY_V1';
    if (convertir && p.estado !== 'BORRADOR') return p;

    // Snapshot tributario de líneas que aún no lo tienen (planillas anteriores a la reingeniería)
    for (const item of p.items) {
      for (const c of item.componentes) {
        if (c.componente && (c.tasaIva === null || c.condicionIva === null || c.rubroCosto === null)) {
          const datos = {
            rubroCosto: c.rubroCosto ?? c.componente.rubroCosto,
            condicionIva: c.condicionIva ?? c.componente.condicionIva,
            tasaIva: c.tasaIva ?? c.componente.tasaIva,
            porcentajeCreditoFiscal: c.tasaIva === null ? c.componente.porcentajeCreditoFiscal : c.porcentajeCreditoFiscal,
          };
          Object.assign(c, datos);
          await tx.itemComponente.update({ where: { id: c.id }, data: datos });
        }
      }
    }

    const tc = p.tipoCambio.toString();
    // IVA, crédito y parte estimada de la composición: unitarios en la moneda de la alternativa → USD
    const usd = (v: { toString(): string } | null | undefined, moneda: string) => (v === null || v === undefined ? null : convertirAUsd(v.toString(), moneda, tc));
    const deComposicion = (j: unknown, k: string) => (j && typeof j === 'object' ? (j as Record<string, unknown>)[k] : undefined);
    const estimadoUnitario = (j: unknown) => {
      const v = deComposicion(j, 'importeEstimadoUnitario');
      return typeof v === 'string' ? v : null;
    };
    const r = calcularPlanilla({
      tipoCambio: tc,
      items: p.items.map((i) => ({
        estado: i.estado,
        componentes: i.componentes.map((c) => ({
          tipo: c.tipoSnapshot,
          rubro: c.rubroCosto!,
          cantidad: c.cantidad.toString(),
          costoUnitarioUsd: c.costoUnitarioSnapshot.toString(),
          registroOportunidad: c.registroOportunidad,
          condicionIva: c.condicionIva!,
          tasaIva: c.tasaIva!.toString(),
          porcentajeCredito: c.porcentajeCreditoFiscal?.toString() ?? null,
          ivaUnitarioUsd: usd(c.ivaUnitarioSnapshot, c.monedaOriginal),
          creditoUnitarioUsd: usd(c.creditoUnitarioSnapshot, c.monedaOriginal),
          estadoCosto: c.estadoCosto,
          creditoDefinido: deComposicion(c.composicionSnapshot, 'creditoDefinido') !== false,
          estimadoUnitarioUsd: usd(estimadoUnitario(c.composicionSnapshot), c.monedaOriginal),
          // Originales: la consolidación en guaraníes convierte cada línea desde su moneda (sin ida y vuelta por USD)
          monedaOriginal: c.monedaOriginal,
          costoUnitarioOriginal: c.costoUnitarioOriginal.toString(),
          ivaUnitarioOriginal: c.ivaUnitarioSnapshot?.toString() ?? null,
          creditoUnitarioOriginal: c.creditoUnitarioSnapshot?.toString() ?? null,
          estimadoUnitarioOriginal: estimadoUnitario(c.composicionSnapshot),
        })),
      })),
    });

    // Persistir solo lo que cambió
    for (const [i, item] of p.items.entries()) {
      const ri = r.items[i];
      for (const [j, c] of item.componentes.entries()) {
        const rc = ri.componentes[j];
        if (
          !c.costoTotal.equals(rc.costoTotal) ||
          c.baseImponible?.toFixed(4) !== rc.baseImponible ||
          c.creditoFiscal?.toFixed(4) !== rc.creditoFiscal ||
          c.costoEconomico?.toFixed(4) !== rc.costoEconomico ||
          c.costoTotalLocal?.toFixed(0) !== rc.costoTotalLocal ||
          c.ivaIncluidoLocal?.toFixed(4) !== rc.ivaIncluidoLocal
        ) {
          await tx.itemComponente.update({
            where: { id: c.id },
            data: {
              costoTotal: rc.costoTotal,
              baseImponible: rc.baseImponible,
              ivaIncluido: rc.ivaIncluido,
              creditoFiscal: rc.creditoFiscal,
              costoEconomico: rc.costoEconomico,
              costoTotalLocal: rc.costoTotalLocal,
              ivaIncluidoLocal: rc.ivaIncluidoLocal,
            },
          });
        }
      }
      if (!item.costoTotal.equals(ri.costoTotal) || item.registroOportunidad !== ri.registroOportunidad || item.costoTotalLocal?.toFixed(0) !== ri.costoTotalLocal) {
        await tx.costoItem.update({
          where: { id: item.id },
          data: { costoTotal: ri.costoTotal, registroOportunidad: ri.registroOportunidad, costoTotalLocal: ri.costoTotalLocal },
        });
      }
    }
    const t = r.totales;
    if (convertir) {
      await tx.auditoria.create({
        data: {
          idUsuario: idUsuario ?? null,
          entidad: 'PLANILLA_COSTO',
          idRegistro: String(p.id),
          idProyecto: p.idProyecto,
          accion: 'REINGENIERIA_COSTEO',
          valorAnterior: { modelo: 'LEGACY_V1', costoTotal: p.costoTotal.toString() },
          valorNuevo: { modelo: 'EJECUCION_V2', costoTotal: t.costoTotal, nota: 'Administración y pólizas pasan al Análisis financiero' },
        },
      });
    }
    return tx.planillaCosto.update({
      where: { id: idPlanilla },
      data: {
        ...(convertir ? { modeloCalculo: 'EJECUCION_V2', costoGestiones: 0, costoAdministrativoExterno: 0, costoAdministrativoInterno: 0 } : {}),
        costoComponentes: t.costoEjecucion,
        costoEjecucion: t.costoEjecucion,
        costoGrupoComponentes: t.porGrupo.COMPONENTES,
        costoGrupoServicios: t.porGrupo.SERVICIOS,
        costoGrupoOtros: t.porGrupo.OTROS,
        baseImponible: t.baseImponible,
        ivaIncluido: t.ivaIncluido,
        creditoFiscal: t.creditoFiscal,
        ivaNoRecuperable: t.ivaNoRecuperable,
        costoEconomico: t.costoEconomico,
        costoConfirmado: t.costoConfirmado,
        costoEstimado: t.costoEstimado,
        lineasSinCredito: t.lineasSinCreditoConfigurado,
        costoTotal: t.costoTotal,
        costoTotalLocal: t.costoTotalLocal,
        // Consolidación en guaraníes: suma de los subtotales de línea convertidos individualmente
        monedaConsolidacion: r.local.moneda,
        costoEjecucionLocal: r.local.costoEjecucion,
        costoGrupoComponentesLocal: r.local.porGrupo.COMPONENTES,
        costoGrupoServiciosLocal: r.local.porGrupo.SERVICIOS,
        costoGrupoOtrosLocal: r.local.porGrupo.OTROS,
        baseImponibleLocal: r.local.baseImponible,
        ivaIncluidoLocal: r.local.ivaIncluido,
        creditoFiscalLocal: r.local.creditoFiscal,
        ivaNoRecuperableLocal: r.local.ivaNoRecuperable,
        costoEconomicoLocal: r.local.costoEconomico,
        costoConfirmadoLocal: r.local.costoConfirmado,
        costoEstimadoLocal: r.local.costoEstimado,
        revision: { increment: 1 },
      },
    });
  }
}
