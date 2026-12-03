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
}

export interface ItemInput {
  estado: EstadoItem;
  componentes: LineaComponenteInput[];
}

export interface PlanillaInput {
  tipoCambio: string;
  items: ItemInput[];
}

export interface ResultadoPlanilla {
  items: {
    costoTotal: string;
    registroOportunidad: RegistroOportunidadItem;
    componentes: ({ costoTotal: string } & DesgloseIva)[];
  }[];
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

  const activas: Parameters<typeof totalizarCostosEjecucion>[0] = [];
  let confirmado = new D(0);
  let estimado = new D(0);
  let pendiente = new D(0);
  const items = input.items.map((item) => {
    let totalItem = new D(0);
    const lineas = item.componentes.map((c) => {
      const total = costoLinea(c.cantidad, c.costoUnitarioUsd);
      totalItem = totalItem.add(total);
      const deComposicion = c.ivaUnitarioUsd !== null && c.ivaUnitarioUsd !== undefined && c.ivaUnitarioUsd !== '';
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
      if (item.estado === 'ACTIVO') {
        activas.push(linea);
        const t = new D(total);
        if (c.estadoCosto === 'CONFIRMADO' || c.estadoCosto === 'ESTIMADO') {
          const hayParte = c.estimadoUnitarioUsd !== null && c.estimadoUnitarioUsd !== undefined && c.estimadoUnitarioUsd !== '';
          let e = hayParte ? new D(costoLinea(c.cantidad, c.estimadoUnitarioUsd!)) : c.estadoCosto === 'ESTIMADO' ? t : new D(0);
          if (e.gt(t)) e = t;
          estimado = estimado.add(e);
          confirmado = confirmado.add(t.sub(e));
        } else {
          pendiente = pendiente.add(t);
        }
      }
      return { costoTotal: total, ...totalizarCostosEjecucion([linea]).lineas[0] };
    });
    return {
      costoTotal: fmt(totalItem, ESCALA_IMPORTE),
      registroOportunidad: consolidarRegistroOportunidad(item.componentes.map((c) => c.registroOportunidad)),
      componentes: lineas,
    };
  });
  const { totales } = totalizarCostosEjecucion(activas);
  return {
    items,
    totales: {
      ...totales,
      costoTotal: totales.costoEjecucion,
      costoTotalLocal: fmt(new D(totales.costoEjecucion).mul(tc), 0),
      costoConfirmado: fmt(confirmado, ESCALA_IMPORTE),
      costoEstimado: fmt(estimado, ESCALA_IMPORTE),
      costoPendiente: fmt(pendiente, ESCALA_IMPORTE),
    },
  };
}
