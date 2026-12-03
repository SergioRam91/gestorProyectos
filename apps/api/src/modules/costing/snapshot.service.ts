import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import Decimal from 'decimal.js';
import { convertirAUsd, costoLinea } from '@erp/shared';
import { NoEncontrado, ReglaNegocio } from '../../common/errores';
import { Tx } from '../../prisma/prisma.service';
import { CostosCatalogoService } from '../catalog/costos-catalogo.service';

export interface Snapshot {
  linea: Omit<Prisma.ItemComponenteUncheckedCreateInput, 'idItem' | 'cantidad' | 'costoTotal' | 'orden'>;
  recursos: Omit<Prisma.ItemComponenteRecursoUncheckedCreateInput, 'idItemComponente'>[];
}

/**
 * Construye la copia histórica (snapshot) de un componente del catálogo al incorporarlo a una
 * planilla: descripción, marca, modelo, distribuidor, unidad y costo vigente (original + USD).
 * Cambios futuros en el catálogo NO alteran esta copia.
 */
@Injectable()
export class SnapshotService {
  constructor(private readonly costos: CostosCatalogoService) {}

  async construir(tx: Tx, idComponente: number, idDistribuidor: number | null | undefined, tipoCambio: string, usarReferencia = false): Promise<Snapshot> {
    const c = await tx.componente.findUnique({
      where: { id: idComponente },
      include: { marca: true, unidadMedida: true, distribuidor: true, precios: { include: { distribuidor: true } } },
    });
    if (!c) throw new NoEncontrado('Componente', idComponente);
    if (c.estado !== 'ACTIVO') throw new ReglaNegocio(`El componente ${c.codigoComponente} está inactivo`);

    const base = {
      idComponente: c.id,
      codigoSnapshot: c.codigoComponente,
      tipoSnapshot: c.tipoComponente,
      descripcionSnapshot: c.descripcion,
      marcaSnapshot: c.marca?.nombre ?? null,
      modeloSnapshot: c.modelo,
      unidadMedidaSnapshot: c.unidadMedida.abreviatura,
      costoModificado: false,
      fechaCosto: new Date(),
      // Snapshot tributario: el costo del catálogo ya incluye IVA
      rubroCosto: c.rubroCosto,
      condicionIva: c.condicionIva,
      tasaIva: c.tasaIva,
      porcentajeCreditoFiscal: c.porcentajeCreditoFiscal,
    };

    if (c.modoCosto === 'POR_RECURSOS') {
      if (idDistribuidor) throw new ReglaNegocio('Un servicio por recursos no se asocia a un distribuidor');
      const hojas = await this.costos.hojas(tx, c.id);
      if (!hojas.length) throw new ReglaNegocio(`El servicio ${c.codigoComponente} no tiene recursos definidos`);
      const recursos = hojas.map((h) => {
        const usd = convertirAUsd(h.componente.costoUnitarioReferencia.toString(), h.componente.monedaReferencia, tipoCambio);
        return {
          idRecurso: h.componente.id,
          codigoSnapshot: h.componente.codigoComponente,
          descripcionSnapshot: h.componente.descripcion,
          unidadMedidaSnapshot: h.componente.unidadMedida.abreviatura,
          cantidad: h.cantidad,
          monedaOriginal: h.componente.monedaReferencia,
          costoUnitarioOriginal: h.componente.costoUnitarioReferencia.toString(),
          costoUnitarioUsd: usd,
          costoTotalUsd: costoLinea(h.cantidad, usd),
        };
      });
      const unitario = this.sumarRecursos(recursos);
      return {
        linea: {
          ...base,
          idDistribuidor: null,
          distribuidorSnapshot: null,
          monedaOriginal: 'USD',
          costoUnitarioOriginal: unitario,
          costoUnitarioSnapshot: unitario,
          monedaCatalogo: 'USD',
          costoUnitarioCatalogo: unitario,
        },
        recursos,
      };
    }

    // Precio por distribuidor: el elegido, o el del distribuidor preferido si tiene precio activo.
    if (usarReferencia && idDistribuidor) throw new ReglaNegocio('Indique un distribuidor o el costo de referencia, no ambos');
    // Un precio es utilizable si está activo, su distribuidor está activo (DEF-014) y la cotización
    // no está vencida (DEF-017). El preferido no utilizable cae al costo de referencia del catálogo.
    const hoy = new Date().toISOString().slice(0, 10);
    const motivoNoUtilizable = (p: (typeof c.precios)[number]) =>
      p.estado !== 'ACTIVO'
        ? 'el precio está inactivo'
        : p.distribuidor.estado !== 'ACTIVO'
          ? `el distribuidor ${p.distribuidor.razonSocial} está inactivo`
          : p.vigenteHasta && p.vigenteHasta.toISOString().slice(0, 10) < hoy
            ? `la cotización venció el ${p.vigenteHasta.toISOString().slice(0, 10)}`
            : null;
    const idDist = usarReferencia ? null : (idDistribuidor ?? c.idDistribuidor);
    const candidato = idDist ? c.precios.find((p) => p.idDistribuidor === idDist) : undefined;
    const motivo = candidato ? motivoNoUtilizable(candidato) : 'no tiene precio registrado';
    const precio = candidato && !motivo ? candidato : undefined;
    if (idDistribuidor && !precio) {
      throw new ReglaNegocio(`No se puede usar el precio de ${c.codigoComponente} con ese distribuidor: ${motivo}`, 'SIN_PRECIO_DISTRIBUIDOR');
    }
    const moneda = precio?.moneda ?? c.monedaReferencia;
    const costo = (precio?.costoAdquisicion ?? c.costoUnitarioReferencia).toString();
    // Si se usa el costo de referencia, la línea no queda asociada a ningún distribuidor
    const distribuidor = precio ? precio.distribuidor : null;
    return {
      linea: {
        ...base,
        idDistribuidor: distribuidor?.id ?? null,
        distribuidorSnapshot: distribuidor?.razonSocial ?? null,
        monedaOriginal: moneda,
        costoUnitarioOriginal: costo,
        costoUnitarioSnapshot: convertirAUsd(costo, moneda, tipoCambio),
        monedaCatalogo: moneda,
        costoUnitarioCatalogo: costo,
      },
      recursos: [],
    };
  }

  sumarRecursos(recursos: { costoTotalUsd: string | Prisma.Decimal | Decimal }[]) {
    return recursos.reduce((a, r) => a.add(r.costoTotalUsd.toString()), new Decimal(0)).toFixed(6);
  }
}
