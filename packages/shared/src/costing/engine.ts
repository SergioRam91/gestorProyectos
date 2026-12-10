/**
 * Motor de cálculo de planillas de costos (modelo EJECUCION_V2, reingeniería 2026-12).
 *
 * La planilla representa SOLO el costo de ejecución del proyecto, con IVA incluido y su
 * desglose (base imponible, IVA incluido, crédito fiscal recuperable/no recuperable, costo
 * económico). La administración interna/externa, las pólizas, los impuestos y la utilidad se
 * calculan en el Análisis financiero (../finanzas/motor.ts) sobre el PRECIO DE VENTA.
 *
 * Función PURA y determinística (decimal.js, sin punto flotante). Moneda de cálculo: USD.
 */
import Decimal from 'decimal.js';
import type { CondicionIva, EstadoCosto, EstadoItem, RegistroOportunidadItem, RubroCosto, TipoComponente } from '../enums';
import { type DesgloseIva, totalizarCostosEjecucion, type TotalesCostoEjecucion } from '../finanzas/motor';

const D = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });
type Dec = InstanceType<typeof D>;

export const ESCALA_IMPORTE = 4;
export const ESCALA_UNITARIO = 6;

export class ErrorCalculo extends Error {
  constructor(
    message: string,
    public readonly codigo: string,
  ) {
    super(message);
    this.name = 'ErrorCalculo';
  }
}

export interface LineaComponenteInput {
  tipo: TipoComponente;
  rubro: RubroCosto;
  cantidad: string;
  /** Costo unitario en USD, con IVA incluido. */
  costoUnitarioUsd: string;
  registroOportunidad: boolean;
  condicionIva: CondicionIva;
  tasaIva: string;
  /** % del IVA acreditable; null = no configurado (crédito 0 y advertencia). */
  porcentajeCredito: string | null;
  /**
   * IVA y crédito UNITARIOS (USD) tomados de la composición de la alternativa de adquisición.
   * Si están, el IVA de la línea = cantidad × IVA unitario (no se re-desglosa con la tasa).
   */
  ivaUnitarioUsd?: string | null;
  creditoUnitarioUsd?: string | null;
  /** false si en la composición hay IVA con acreditabilidad no definida (se advierte como "sin crédito configurado"). */
  creditoDefinido?: boolean;
  /**
   * Calidad del costo de la línea: CONFIRMADO / ESTIMADO (de la alternativa de adquisición) o
   * PENDIENTE_REVISION. null = sin alternativa (costo de referencia, servicio por recursos, override
   * manual): se informa como pendiente de confirmación.
   */
  estadoCosto?: EstadoCosto | null;
  /** Parte ESTIMADA del costo unitario (USD): estimación porcentual + conceptos en estado estimado. */
  estimadoUnitarioUsd?: string | null;
  /**
   * Moneda y costo unitario ORIGINALES de la línea (para consolidar en guaraníes sin ida y vuelta por USD).
   * Si la moneda original es PYG, el subtotal en Gs = cantidad × costo original; si es USD, = subtotal USD × TC.
   */
  monedaOriginal?: string | null;
  costoUnitarioOriginal?: string | null;
  /** IVA, crédito y parte estimada UNITARIOS en la moneda original (de la composición de la alternativa). */
  ivaUnitarioOriginal?: string | null;
  creditoUnitarioOriginal?: string | null;
  estimadoUnitarioOriginal?: string | null;
}

export interface ItemInput {
  estado: EstadoItem;
  componentes: LineaComponenteInput[];
}

export interface PlanillaInput {
  tipoCambio: string;
  items: ItemInput[];
}

/** Moneda de consolidación del proyecto (los costos de cada línea se convierten ANTES de consolidar). */
export const MONEDA_CONSOLIDACION = 'PYG';

/** Totales consolidados en la moneda local: suma exacta de los subtotales de línea ya convertidos (0 decimales). */
export type TotalesLocales = TotalesCostoEjecucion & { moneda: string; costoConfirmado: string; costoEstimado: string; costoPendiente: string };

export interface ResultadoPlanilla {
  items: {
    costoTotal: string;
    /** Σ subtotales en guaraníes de las líneas del ítem. */
    costoTotalLocal: string;
    registroOportunidad: RegistroOportunidadItem;
    componentes: ({ costoTotal: string; costoTotalLocal: string; ivaIncluidoLocal: string } & DesgloseIva)[];
  }[];
  local: TotalesLocales;
  totales: TotalesCostoEjecucion & {
    /** = costoEjecucion: costo total del proyecto (con IVA incluido). */
    costoTotal: string;
    costoTotalLocal: string;
    /** costoEjecucion = costoConfirmado + costoEstimado + costoPendiente (solo ítems activos). */
    costoConfirmado: string;
    costoEstimado: string;
    costoPendiente: string;
  };
}

export function dec(valor: string | number | null | undefined, campo = 'valor'): Dec {
  if (valor === null || valor === undefined || valor === '') {
    throw new ErrorCalculo(`El campo ${campo} es obligatorio`, 'VALOR_REQUERIDO');
  }
  try {
    const d = new D(valor);
    if (!d.isFinite()) throw new Error();
    return d;
  } catch {
    throw new ErrorCalculo(`El campo ${campo} no es un número válido: ${valor}`, 'VALOR_INVALIDO');
  }
}

const fmt = (d: Dec, escala: number) => d.toDecimalPlaces(escala, D.ROUND_HALF_UP).toFixed(escala);

/** Convierte un costo unitario de su moneda original a USD usando el tipo de cambio PYG/USD. */
export function convertirAUsd(costo: string, moneda: string, tipoCambio: string): string {
  const c = dec(costo, 'costo');
  if (moneda === 'USD') return fmt(c, ESCALA_UNITARIO);
  if (moneda === 'PYG') {
    const tc = dec(tipoCambio, 'tipoCambio');
    if (tc.lte(0)) throw new ErrorCalculo('El tipo de cambio debe ser mayor a cero', 'TC_INVALIDO');
    return fmt(c.div(tc), ESCALA_UNITARIO);
  }
  throw new ErrorCalculo(`Moneda no soportada: ${moneda}`, 'MONEDA_NO_SOPORTADA');
}

/** Costo de una línea: cantidad × costo unitario (USD), redondeado a 4 decimales. */
export function costoLinea(cantidad: string, costoUnitarioUsd: string): string {
  const q = dec(cantidad, 'cantidad');
  const u = dec(costoUnitarioUsd, 'costoUnitario');
  if (q.lte(0)) throw new ErrorCalculo('La cantidad debe ser mayor a cero', 'CANTIDAD_INVALIDA');
  if (u.lt(0)) throw new ErrorCalculo('El costo unitario no puede ser negativo', 'COSTO_NEGATIVO');
  return fmt(q.mul(u), ESCALA_IMPORTE);
}

/**
 * Importe de una línea en guaraníes (0 decimales, HALF_UP). PYG: cantidad × importe unitario original
 * (sin ida y vuelta por USD); USD: subtotal USD (4 decimales) × tipo de cambio.
 */
export function importeLineaLocal(cantidad: string, monedaOriginal: string | null | undefined, unitarioOriginal: string | null | undefined, unitarioUsd: string, tipoCambio: string): string {
  if (monedaOriginal === MONEDA_CONSOLIDACION && unitarioOriginal !== null && unitarioOriginal !== undefined && unitarioOriginal !== '') {
    return fmt(dec(cantidad, 'cantidad').mul(dec(unitarioOriginal, 'costo')), 0);
  }
  return fmt(new D(costoLinea(cantidad, unitarioUsd)).mul(dec(tipoCambio, 'tipoCambio')), 0);
}

/** Equivalente en guaraníes de un importe USD (0 decimales). */
export function aGuaranies(usd: string, tipoCambio: string): string {
  return fmt(dec(usd, 'importe').mul(dec(tipoCambio, 'tipoCambio')), 0);
}

/** Costo unitario de un servicio a partir de sus recursos (ya convertidos a USD). */
/**
 * Costo unitario de un servicio por recursos. DEF-020: misma regla en el catálogo y en la planilla:
 * cada recurso se redondea como una línea (cantidad × unitario a 4 decimales) y luego se suma.
 */
export function costoServicioPorRecursos(recursos: { cantidad: string; costoUnitarioUsd: string }[]): string {
  return fmt(
    recursos.reduce((acc, r) => acc.add(costoLinea(r.cantidad, r.costoUnitarioUsd)), new D(0)),
    ESCALA_UNITARIO,
  );
}

export function consolidarRegistroOportunidad(marcas: boolean[]): RegistroOportunidadItem {
  if (marcas.length === 0) return 'NINGUNO';
  const n = marcas.filter(Boolean).length;
  if (n === 0) return 'NINGUNO';
  return n === marcas.length ? 'TOTAL' : 'PARCIAL';
}

export function calcularPlanilla(input: PlanillaInput): ResultadoPlanilla {
  const tc = dec(input.tipoCambio, 'tipoCambio');
  if (tc.lte(0)) throw new ErrorCalculo('El tipo de cambio debe ser mayor a cero', 'TC_INVALIDO');
  const tcs = input.tipoCambio;

  const activas: Parameters<typeof totalizarCostosEjecucion>[0] = [];
  const activasLocal: Parameters<typeof totalizarCostosEjecucion>[0] = [];
  const calidad = { usd: { c: new D(0), e: new D(0), p: new D(0) }, local: { c: new D(0), e: new D(0), p: new D(0) } };
  const vacio = (v: string | null | undefined) => v === null || v === undefined || v === '';
  const items = input.items.map((item) => {
    let totalItem = new D(0);
    let totalItemLocal = new D(0);
    const lineas = item.componentes.map((c) => {
      const total = costoLinea(c.cantidad, c.costoUnitarioUsd);
      const totalLocal = importeLineaLocal(c.cantidad, c.monedaOriginal, c.costoUnitarioOriginal, c.costoUnitarioUsd, tcs);
      totalItem = totalItem.add(total);
      totalItemLocal = totalItemLocal.add(totalLocal);
      const deComposicion = !vacio(c.ivaUnitarioUsd);
      const linea = {
        costoBruto: total,
        condicion: c.condicionIva,
        tasaIva: c.tasaIva,
        porcentajeCredito: c.porcentajeCredito,
        rubro: c.rubro,
        ivaDeterminado: deComposicion ? costoLinea(c.cantidad, c.ivaUnitarioUsd!) : null,
        creditoDeterminado: deComposicion ? costoLinea(c.cantidad, c.creditoUnitarioUsd ?? '0') : null,
        creditoDefinido: c.creditoDefinido,
      };
      const linLocal = {
        ...linea,
        costoBruto: totalLocal,
        ivaDeterminado: deComposicion ? importeLineaLocal(c.cantidad, c.monedaOriginal, c.ivaUnitarioOriginal, c.ivaUnitarioUsd!, tcs) : null,
        creditoDeterminado: deComposicion ? importeLineaLocal(c.cantidad, c.monedaOriginal, c.creditoUnitarioOriginal, c.creditoUnitarioUsd ?? '0', tcs) : null,
      };
      const desgloseLocal = totalizarCostosEjecucion([linLocal]).lineas[0];
      if (item.estado === 'ACTIVO') {
        activas.push(linea);
        activasLocal.push(linLocal);
        const repartir = (k: 'usd' | 'local', t: Dec, parteEstimada: () => Dec) => {
          if (c.estadoCosto === 'CONFIRMADO' || c.estadoCosto === 'ESTIMADO') {
            const hayParte = !vacio(c.estimadoUnitarioUsd);
            let e = hayParte ? parteEstimada() : c.estadoCosto === 'ESTIMADO' ? t : new D(0);
            if (e.gt(t)) e = t;
            calidad[k].e = calidad[k].e.add(e);
            calidad[k].c = calidad[k].c.add(t.sub(e));
          } else {
            calidad[k].p = calidad[k].p.add(t);
          }
        };
        repartir('usd', new D(total), () => new D(costoLinea(c.cantidad, c.estimadoUnitarioUsd!)));
        repartir('local', new D(totalLocal), () => new D(importeLineaLocal(c.cantidad, c.monedaOriginal, c.estimadoUnitarioOriginal, c.estimadoUnitarioUsd!, tcs)));
      }
      return { costoTotal: total, costoTotalLocal: totalLocal, ivaIncluidoLocal: desgloseLocal.ivaIncluido, ...totalizarCostosEjecucion([linea]).lineas[0] };
    });
    return {
      costoTotal: fmt(totalItem, ESCALA_IMPORTE),
      costoTotalLocal: fmt(totalItemLocal, 0),
      registroOportunidad: consolidarRegistroOportunidad(item.componentes.map((c) => c.registroOportunidad)),
      componentes: lineas,
    };
  });
  const { totales } = totalizarCostosEjecucion(activas);
  const { totales: tl } = totalizarCostosEjecucion(activasLocal);
  return {
    items,
    totales: {
      ...totales,
      costoTotal: totales.costoEjecucion,
      // Total en guaraníes = Σ subtotales de línea convertidos (no se reconvierte el total en USD)
      costoTotalLocal: fmt(new D(tl.costoEjecucion), 0),
      costoConfirmado: fmt(calidad.usd.c, ESCALA_IMPORTE),
      costoEstimado: fmt(calidad.usd.e, ESCALA_IMPORTE),
      costoPendiente: fmt(calidad.usd.p, ESCALA_IMPORTE),
    },
    local: {
      ...tl,
      moneda: MONEDA_CONSOLIDACION,
      costoConfirmado: fmt(calidad.local.c, ESCALA_IMPORTE),
      costoEstimado: fmt(calidad.local.e, ESCALA_IMPORTE),
      costoPendiente: fmt(calidad.local.p, ESCALA_IMPORTE),
    },
  };
}
