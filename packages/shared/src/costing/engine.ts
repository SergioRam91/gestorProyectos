/**
 * Motor de cálculo de planillas de costos.
 *
 * Función PURA y determinística: la única implementación de las fórmulas económicas.
 *  - El backend la ejecuta dentro de una transacción y persiste el resultado (fuente de verdad).
 *  - El frontend puede usarla solo para mostrar una vista previa inmediata.
 *
 * Todos los importes entran y salen como string decimal; internamente se usa decimal.js
 * (sin punto flotante). Moneda de cálculo: USD.
 */
import Decimal from 'decimal.js';
import type {
  CategoriaCostoAdmin,
  EstadoItem,
  EstrategiaBase,
  RegistroOportunidadItem,
  TipoCalculoAdmin,
  TipoComponente,
} from '../enums';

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
  cantidad: string;
  costoUnitarioUsd: string;
  registroOportunidad: boolean;
}

export interface ItemInput {
  estado: EstadoItem;
  componentes: LineaComponenteInput[];
}

export interface CostoAdminInput {
  categoria: CategoriaCostoAdmin;
  tipoCalculo: TipoCalculoAdmin;
  porcentaje?: string | null;
  estrategiaBase?: EstrategiaBase | null;
  /** Solo para estrategia MONTO_MANUAL: monto base ingresado por el usuario (USD). */
  montoBaseManual?: string | null;
  /** Importe ingresado para IMPORTE_FIJO y MANUAL (USD). */
  importe?: string | null;
}

export interface PlanillaInput {
  tipoCambio: string;
  /** Monto referencial de la venta ya convertido a USD (null si no hay venta o monto). */
  montoReferencialVentaUsd?: string | null;
  items: ItemInput[];
  costosAdmin: CostoAdminInput[];
}

export interface ResultadoPlanilla {
  items: {
    costoTotal: string;
    registroOportunidad: RegistroOportunidadItem;
    componentes: { costoTotal: string }[];
  }[];
  costosAdmin: { montoBase: string | null; importe: string }[];
  totales: {
    costoComponentes: string;
    costoBienes: string;
    costoServicios: string;
    costoGestiones: string;
    costoAdministrativoExterno: string;
    costoAdministrativoInterno: string;
    costoTotal: string;
    costoTotalLocal: string;
  };
}

/** Orden de evaluación de las categorías: cada una solo puede usar bases ya resueltas. */
const ORDEN_CATEGORIA: Record<CategoriaCostoAdmin, number> = {
  GESTION: 0,
  ADMIN_EXTERNO: 1,
  ADMIN_INTERNO: 2,
};

/** Bases permitidas por categoría (evita referencias circulares). */
export function basesPermitidas(categoria: CategoriaCostoAdmin): EstrategiaBase[] {
  const comunes: EstrategiaBase[] = [
    'COSTO_COMPONENTES',
    'COSTO_BIENES',
    'COSTO_SERVICIOS',
    'MONTO_REFERENCIAL_VENTA',
    'MONTO_MANUAL',
  ];
  if (categoria === 'GESTION') return comunes;
  if (categoria === 'ADMIN_EXTERNO') return [...comunes, 'SUBTOTAL_CON_GESTIONES'];
  return [...comunes, 'SUBTOTAL_CON_GESTIONES', 'SUBTOTAL_CON_EXTERNOS'];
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
export function costoServicioPorRecursos(recursos: { cantidad: string; costoUnitarioUsd: string }[]): string {
  return fmt(
    recursos.reduce((acc, r) => acc.add(dec(r.cantidad, 'cantidad').mul(dec(r.costoUnitarioUsd, 'costo'))), new D(0)),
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

  let costoComponentes = new D(0);
  let costoBienes = new D(0);
  let costoServicios = new D(0);

  const items = input.items.map((item) => {
    let totalItem = new D(0);
    const componentes = item.componentes.map((c) => {
      const total = new D(costoLinea(c.cantidad, c.costoUnitarioUsd));
      totalItem = totalItem.add(total);
      if (item.estado === 'ACTIVO') {
        if (c.tipo === 'BIEN') costoBienes = costoBienes.add(total);
        else costoServicios = costoServicios.add(total);
      }
      return { costoTotal: fmt(total, ESCALA_IMPORTE) };
    });
    if (item.estado === 'ACTIVO') costoComponentes = costoComponentes.add(totalItem);
    return {
      costoTotal: fmt(totalItem, ESCALA_IMPORTE),
      registroOportunidad: consolidarRegistroOportunidad(item.componentes.map((c) => c.registroOportunidad)),
      componentes,
    };
  });

  const sumas: Record<CategoriaCostoAdmin, Dec> = {
    GESTION: new D(0),
    ADMIN_EXTERNO: new D(0),
    ADMIN_INTERNO: new D(0),
  };
  const resultadosAdmin: { montoBase: string | null; importe: string }[] = new Array(input.costosAdmin.length);

  // Se evalúan por categoría en orden: gestiones → externos → internos.
  const indices = input.costosAdmin
    .map((c, i) => ({ c, i }))
    .sort((a, b) => ORDEN_CATEGORIA[a.c.categoria] - ORDEN_CATEGORIA[b.c.categoria] || a.i - b.i);

  // Los subtotales usados como base se toman de las categorías COMPLETAS anteriores,
  // por eso se calculan todas las líneas de una categoría antes de pasar a la siguiente.
  for (const { c, i } of indices) {
    let montoBase: Dec | null = null;
    let importe: Dec;
    if (c.tipoCalculo === 'PORCENTAJE') {
      if (!c.estrategiaBase) throw new ErrorCalculo('Debe seleccionar una base de cálculo', 'BASE_REQUERIDA');
      if (!basesPermitidas(c.categoria).includes(c.estrategiaBase)) {
        throw new ErrorCalculo(
          `La base ${c.estrategiaBase} no está permitida para la categoría ${c.categoria}`,
          'BASE_CIRCULAR',
        );
      }
      const pct = dec(c.porcentaje, 'porcentaje');
      if (pct.lt(0) || pct.gt(100)) throw new ErrorCalculo('El porcentaje debe estar entre 0 y 100', 'PCT_INVALIDO');
      switch (c.estrategiaBase) {
        case 'COSTO_COMPONENTES':
          montoBase = costoComponentes;
          break;
        case 'COSTO_BIENES':
          montoBase = costoBienes;
          break;
        case 'COSTO_SERVICIOS':
          montoBase = costoServicios;
          break;
        case 'SUBTOTAL_CON_GESTIONES':
          montoBase = costoComponentes.add(sumas.GESTION);
          break;
        case 'SUBTOTAL_CON_EXTERNOS':
          montoBase = costoComponentes.add(sumas.GESTION).add(sumas.ADMIN_EXTERNO);
          break;
        case 'MONTO_REFERENCIAL_VENTA':
          if (!input.montoReferencialVentaUsd) {
            throw new ErrorCalculo(
              'El proyecto no tiene una venta con monto referencial; no se puede usar esa base',
              'SIN_MONTO_REFERENCIAL',
            );
          }
          montoBase = dec(input.montoReferencialVentaUsd, 'montoReferencial');
          break;
        case 'MONTO_MANUAL':
          montoBase = dec(c.montoBaseManual, 'montoBase');
          if (montoBase.lt(0)) throw new ErrorCalculo('El monto base no puede ser negativo', 'BASE_NEGATIVA');
          break;
      }
      montoBase = montoBase.toDecimalPlaces(ESCALA_IMPORTE, D.ROUND_HALF_UP);
      importe = montoBase.mul(pct).div(100);
    } else {
      importe = dec(c.importe, 'importe');
      if (importe.lt(0)) throw new ErrorCalculo('El importe no puede ser negativo', 'IMPORTE_NEGATIVO');
    }
    importe = importe.toDecimalPlaces(ESCALA_IMPORTE, D.ROUND_HALF_UP);
    sumas[c.categoria] = sumas[c.categoria].add(importe);
    resultadosAdmin[i] = {
      montoBase: montoBase ? fmt(montoBase, ESCALA_IMPORTE) : null,
      importe: fmt(importe, ESCALA_IMPORTE),
    };
  }

  const costoTotal = costoComponentes.add(sumas.GESTION).add(sumas.ADMIN_EXTERNO).add(sumas.ADMIN_INTERNO);

  return {
    items,
    costosAdmin: resultadosAdmin,
    totales: {
      costoComponentes: fmt(costoComponentes, ESCALA_IMPORTE),
      costoBienes: fmt(costoBienes, ESCALA_IMPORTE),
      costoServicios: fmt(costoServicios, ESCALA_IMPORTE),
      costoGestiones: fmt(sumas.GESTION, ESCALA_IMPORTE),
      costoAdministrativoExterno: fmt(sumas.ADMIN_EXTERNO, ESCALA_IMPORTE),
      costoAdministrativoInterno: fmt(sumas.ADMIN_INTERNO, ESCALA_IMPORTE),
      costoTotal: fmt(costoTotal, ESCALA_IMPORTE),
      costoTotalLocal: fmt(costoTotal.mul(tc), 0),
    },
  };
}
