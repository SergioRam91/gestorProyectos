import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import Decimal from 'decimal.js';
import { convertirAUsd, costoLinea } from '@erp/shared';
import { NoEncontrado, ReglaNegocio } from '../../common/errores';
import { Tx } from '../../prisma/prisma.service';
import { CostosCatalogoService, HojaRecurso } from '../catalog/costos-catalogo.service';
import { RecursosService } from '../recursos/recursos.service';

export interface Snapshot {
  linea: Omit<Prisma.ItemComponenteUncheckedCreateInput, 'idItem' | 'cantidad' | 'costoTotal' | 'orden'>;
  recursos: Omit<Prisma.ItemComponenteRecursoUncheckedCreateInput, 'idItemComponente'>[];
}

/** Línea sin alternativa: sin composición; su costo queda pendiente de confirmación. */
export const SIN_COMPOSICION = {
  modalidadSnapshot: null,
  incotermSnapshot: null,
  lugarConvenidoSnapshot: null,
  precioOrigenSnapshot: null,
  costosAdicionalesSnapshot: null,
  ivaUnitarioSnapshot: null,
  creditoUnitarioSnapshot: null,
  costoEconomicoUnitarioSnapshot: null,
  estadoCosto: null,
  composicionSnapshot: Prisma.DbNull,
} as const;

/**
 * Construye la copia histórica (snapshot) de un componente del catálogo al incorporarlo a una
 * planilla: descripción, marca, modelo, distribuidor, unidad y costo vigente (original + USD).
 * Cambios futuros en el catálogo NO alteran esta copia.
 * Con una alternativa de adquisición, la copia incluye modalidad, Incoterm, precio de origen,
 * adicionales, IVA y crédito unitarios, costo económico y la composición completa (JSON inmutable).
 */
@Injectable()
export class SnapshotService {
  constructor(
    private readonly costos: CostosCatalogoService,
    private readonly recursos: RecursosService,
  ) {}

  /** Copia de un recurso de la composición estándar de un servicio (por 1 unidad de servicio, en USD). */
  recursoDeServicio(h: HojaRecurso, tipoCambio: string): Snapshot['recursos'][number] {
    const usd = convertirAUsd(h.costoOriginal, h.moneda, tipoCambio);
    return {
      idRecurso: h.idComponente,
      idRecursoInterno: h.idRecursoInterno,
      idRecursoCosto: h.idRecursoCosto,
      tipoRecursoSnapshot: h.tipoRecurso,
      origen: 'ESTANDAR',
      cantidadOriginal: h.cantidad,
      codigoSnapshot: h.codigo,
      descripcionSnapshot: h.descripcion,
      unidadMedidaSnapshot: h.unidad,
      cantidad: h.cantidad,
      monedaOriginal: h.moneda,
      costoUnitarioOriginal: h.costoOriginal,
      costoUnitarioUsd: usd,
      costoTotalUsd: costoLinea(h.cantidad, usd),
    };
  }

  /** Copia de un recurso agregado a mano a la composición de un servicio dentro de la planilla. */
  async recursoAgregado(tx: Tx, idRecurso: number, cantidad: string, tipoCambio: string): Promise<Snapshot['recursos'][number]> {
    const r = await tx.recursoInterno.findUnique({ where: { id: idRecurso }, include: { unidadMedida: true } });
    if (!r) throw new NoEncontrado('Recurso', idRecurso);
    if (r.estado !== 'ACTIVO') throw new ReglaNegocio(`El recurso ${r.codigo} · ${r.nombre} está inactivo`, 'RECURSO_INACTIVO');
    const c = await this.recursos.costoUnitario(tx, idRecurso, new Date());
    const usd = convertirAUsd(c.costoUnitario, c.moneda, tipoCambio);
    return {
      idRecurso: null,
      idRecursoInterno: r.id,
      idRecursoCosto: c.idRecursoCosto,
      tipoRecursoSnapshot: r.tipo,
      origen: 'AGREGADO',
      cantidadOriginal: null,
      codigoSnapshot: r.codigo,
      descripcionSnapshot: r.nombre,
      unidadMedidaSnapshot: r.unidadMedida?.abreviatura ?? 'u',
      cantidad,
      monedaOriginal: c.moneda,
      costoUnitarioOriginal: c.costoUnitario,
      costoUnitarioUsd: usd,
      costoTotalUsd: costoLinea(cantidad, usd),
    };
  }

  /**
   * Snapshot de un recurso incorporado DIRECTAMENTE a la planilla (§5): descripción, unidad, costo unitario (por hora
   * en humanos) con la vigencia usada, moneda, condición tributaria y fecha de referencia. Un cambio posterior del
   * costo del recurso no altera la línea.
   */
  async construirRecurso(tx: Tx, idRecurso: number, tipoCambio: string): Promise<Snapshot> {
    const r = await tx.recursoInterno.findUnique({ where: { id: idRecurso }, include: { unidadMedida: true } });
    if (!r) throw new NoEncontrado('Recurso', idRecurso);
    if (r.estado !== 'ACTIVO') throw new ReglaNegocio(`El recurso ${r.codigo} · ${r.nombre} está inactivo`, 'RECURSO_INACTIVO');
    const c = await this.recursos.costoUnitario(tx, idRecurso, new Date());
    const usd = convertirAUsd(c.costoUnitario, c.moneda, tipoCambio);
    return {
      linea: {
        tipoLinea: 'RECURSO',
        idComponente: null,
        idRecursoInterno: r.id,
        idRecursoCosto: c.idRecursoCosto,
        tipoRecursoSnapshot: r.tipo,
        codigoSnapshot: r.codigo,
        tipoSnapshot: r.tipo === 'MATERIAL' ? 'BIEN' : 'SERVICIO',
        descripcionSnapshot: r.nombre,
        marcaSnapshot: null,
        modeloSnapshot: null,
        idDistribuidor: null,
        distribuidorSnapshot: null,
        unidadMedidaSnapshot: r.unidadMedida?.abreviatura ?? 'u',
        monedaOriginal: c.moneda,
        costoUnitarioOriginal: c.costoUnitario,
        costoUnitarioSnapshot: usd,
        costoModificado: false,
        monedaCatalogo: c.moneda,
        costoUnitarioCatalogo: c.costoUnitario,
        fechaCosto: new Date(),
        rubroCosto: r.rubroCosto,
        condicionIva: r.condicionIva,
        tasaIva: r.tasaIva,
        porcentajeCreditoFiscal: null,
        idAlternativa: null,
        ...SIN_COMPOSICION,
        estadoCosto: 'CONFIRMADO',
      },
      recursos: [],
    };
  }

  async construir(
    tx: Tx,
    idComponente: number,
    idDistribuidor: number | null | undefined,
    tipoCambio: string,
    usarReferencia = false,
    idAlternativa?: number | null,
  ): Promise<Snapshot> {
    const c = await tx.componente.findUnique({
      where: { id: idComponente },
      include: { marca: true, unidadMedida: true, distribuidor: true, precios: { include: { distribuidor: true, paisOrigen: true, conceptos: { orderBy: { orden: 'asc' } } } } },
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
      if (idDistribuidor || idAlternativa) throw new ReglaNegocio('Un servicio por recursos no se asocia a un distribuidor ni a una alternativa de adquisición');
      const hojas = await this.costos.hojas(tx, c.id);
      if (!hojas.length) throw new ReglaNegocio(`El servicio ${c.codigoComponente} no tiene recursos definidos`);
      const recursos = hojas.map((h) => this.recursoDeServicio(h, tipoCambio));
      const unitario = this.sumarRecursos(recursos);
      return {
        linea: {
          ...base,
          idDistribuidor: null,
          distribuidorSnapshot: null,
          idAlternativa: null,
          ...SIN_COMPOSICION,
          monedaOriginal: 'USD',
          costoUnitarioOriginal: unitario,
          costoUnitarioSnapshot: unitario,
          monedaCatalogo: 'USD',
          costoUnitarioCatalogo: unitario,
        },
        recursos,
      };
    }

    // Alternativa de adquisición: la elegida, la única utilizable del proveedor elegido, o la preferida.
    if (usarReferencia && (idDistribuidor || idAlternativa)) throw new ReglaNegocio('Indique una alternativa de adquisición o el costo de referencia, no ambos');
    // Una alternativa es utilizable si está activa, su proveedor está activo (DEF-014) y la cotización
    // no está vencida (DEF-017). La preferida no utilizable cae al costo de referencia del catálogo.
    const hoy = new Date().toISOString().slice(0, 10);
    type Alt = (typeof c.precios)[number];
    const motivoNoUtilizable = (p: Alt) =>
      p.estado !== 'ACTIVO'
        ? 'la alternativa de adquisición está inactiva'
        : p.distribuidor.estado !== 'ACTIVO'
          ? `el distribuidor ${p.distribuidor.razonSocial} está inactivo`
          : p.vigenteHasta && p.vigenteHasta.toISOString().slice(0, 10) < hoy
            ? `la cotización venció el ${p.vigenteHasta.toISOString().slice(0, 10)}`
            : null;
    let alt: Alt | undefined;
    if (idAlternativa) {
      alt = c.precios.find((p) => p.id === idAlternativa);
      if (!alt) throw new ReglaNegocio(`La alternativa ${idAlternativa} no pertenece al componente ${c.codigoComponente}`, 'ALTERNATIVA_INVALIDA');
      const m = motivoNoUtilizable(alt);
      if (m) throw new ReglaNegocio(`No se puede usar esa alternativa de ${c.codigoComponente}: ${m}`, 'SIN_PRECIO_DISTRIBUIDOR');
    } else if (idDistribuidor) {
      const delProveedor = c.precios.filter((p) => p.idDistribuidor === idDistribuidor);
      const utilizables = delProveedor.filter((p) => !motivoNoUtilizable(p));
      if (!utilizables.length) {
        const motivo = delProveedor.length ? motivoNoUtilizable(delProveedor[0]) : 'no tiene precio registrado';
        throw new ReglaNegocio(`No se puede usar el precio de ${c.codigoComponente} con ese distribuidor: ${motivo}`, 'SIN_PRECIO_DISTRIBUIDOR');
      }
      alt = utilizables.length === 1 ? utilizables[0] : utilizables.find((p) => p.preferida);
      if (!alt) {
        throw new ReglaNegocio(
          `El proveedor tiene ${utilizables.length} alternativas de adquisición para ${c.codigoComponente}: elija cuál usar`,
          'VARIAS_ALTERNATIVAS',
          { alternativas: utilizables.map((p) => ({ id: p.id, nombre: p.nombre, modalidad: p.modalidad, costoTotalBruto: p.costoAdquisicion, moneda: p.moneda })) },
        );
      }
    } else if (!usarReferencia) {
      alt = c.precios.find((p) => p.preferida && !motivoNoUtilizable(p));
      if (!alt && c.idDistribuidor) {
        const delPreferido = c.precios.filter((p) => p.idDistribuidor === c.idDistribuidor && !motivoNoUtilizable(p));
        if (delPreferido.length === 1) alt = delPreferido[0];
      }
    }

    if (!alt) {
      // Costo de referencia del catálogo: sin composición → pendiente de confirmación
      const moneda = c.monedaReferencia;
      const costo = c.costoUnitarioReferencia.toString();
      return {
        linea: {
          ...base,
          idDistribuidor: null,
          distribuidorSnapshot: null,
          idAlternativa: null,
          monedaOriginal: moneda,
          costoUnitarioOriginal: costo,
          costoUnitarioSnapshot: convertirAUsd(costo, moneda, tipoCambio),
          monedaCatalogo: moneda,
          costoUnitarioCatalogo: costo,
          ...SIN_COMPOSICION,
        },
        recursos: [],
      };
    }

    const costo = alt.costoAdquisicion.toString();
    const precioConIva = alt.ivaCondicion === 'GRAVADO' && alt.ivaTasa.gt(0) && alt.precioBrutoOrigen.gt(0);
    const creditoDefinido =
      !(precioConIva && alt.ivaAcreditabilidad === 'NO_DEFINIDA') &&
      !alt.conceptos.some((k) => k.computado && k.ivaCalculado.gt(0) && k.ivaAcreditabilidad === 'NO_DEFINIDA');
    const ivaUnitario = alt.ivaContenido.add(alt.ivaAdicional);
    return {
      linea: {
        ...base,
        idDistribuidor: alt.distribuidor.id,
        distribuidorSnapshot: alt.distribuidor.razonSocial,
        idAlternativa: alt.id,
        monedaOriginal: alt.moneda,
        costoUnitarioOriginal: costo,
        costoUnitarioSnapshot: convertirAUsd(costo, alt.moneda, tipoCambio),
        monedaCatalogo: alt.moneda,
        costoUnitarioCatalogo: costo,
        // Snapshot de la adquisición (importes unitarios en la moneda de la alternativa)
        modalidadSnapshot: alt.modalidad,
        incotermSnapshot: alt.codigoIncoterm,
        lugarConvenidoSnapshot: alt.lugarConvenido,
        precioOrigenSnapshot: alt.precioBrutoOrigen,
        costosAdicionalesSnapshot: alt.totalAdicionales,
        ivaUnitarioSnapshot: ivaUnitario,
        creditoUnitarioSnapshot: alt.creditoReconocido,
        costoEconomicoUnitarioSnapshot: alt.costoEconomico,
        estadoCosto: alt.estadoCosto,
        composicionSnapshot: {
          idAlternativa: alt.id,
          nombre: alt.nombre,
          proveedor: alt.distribuidor.razonSocial,
          modalidad: alt.modalidad,
          incoterm: alt.codigoIncoterm,
          lugarConvenido: alt.lugarConvenido,
          paisOrigen: alt.paisOrigen?.nombre ?? null,
          moneda: alt.moneda,
          vigenteDesde: alt.vigenteDesde,
          vigenteHasta: alt.vigenteHasta,
          pendienteRevision: alt.pendienteRevision,
          metodoCostos: alt.metodoCostos,
          porcentajeEstimacion: alt.porcentajeEstimacion?.toString() ?? null,
          importeEstimacion: alt.importeEstimacion?.toString() ?? null,
          precioBrutoOrigen: alt.precioBrutoOrigen.toString(),
          totalAdicionales: alt.totalAdicionales.toString(),
          ivaUnitario: ivaUnitario.toString(),
          creditoUnitario: alt.creditoReconocido.toString(),
          costoTotalBruto: costo,
          costoEconomico: alt.costoEconomico.toString(),
          importeEstimadoUnitario: alt.importeEstimado.toString(),
          estadoCosto: alt.estadoCosto,
          creditoDefinido,
          conceptos: alt.conceptos.map((k) => ({
            orden: k.orden,
            descripcion: k.descripcion,
            categoria: k.categoria,
            tipoCalculo: k.tipoCalculo,
            moneda: k.moneda,
            tipoCambio: k.tipoCambio?.toString() ?? null,
            fechaTipoCambio: k.fechaTipoCambio,
            fuenteTipoCambio: k.fuenteTipoCambio,
            base: k.base,
            porcentaje: k.porcentaje?.toString() ?? null,
            formula: k.formula,
            ivaCondicion: k.ivaCondicion,
            ivaTasa: k.ivaTasa.toString(),
            ivaModo: k.ivaModo,
            ivaAcreditabilidad: k.ivaAcreditabilidad,
            proveedorResponsable: k.proveedorResponsable,
            documentoRespaldo: k.documentoRespaldo,
            estado: k.estado,
            importe: k.importeCalculado.toString(),
            iva: k.ivaCalculado.toString(),
            credito: k.creditoCalculado.toString(),
            total: k.totalCalculado.toString(),
            computado: k.computado,
          })),
          detalleCalculo: alt.detalleCalculo,
          tipoCambioPlanilla: tipoCambio,
          fechaSnapshot: new Date().toISOString(),
        } as Prisma.InputJsonValue,
      },
      recursos: [],
    };
  }

  /** Costo unitario de un servicio en la planilla = Σ recursos de su copia de trabajo (sin los quitados). */
  sumarRecursos(recursos: { costoTotalUsd: { toString(): string }; eliminado?: boolean }[]) {
    return recursos.filter((r) => !r.eliminado).reduce((a, r) => a.add(r.costoTotalUsd.toString()), new Decimal(0)).toFixed(6);
  }
}
