/**
 * Motor de gastos indirectos por proyecto: asignación directa, por horas y por distribución de gastos generales,
 * desglose tributario, conversión de moneda y comparación entre lo estimado y lo real.
 *
 * Función PURA y determinística (decimal.js, sin punto flotante): es la única implementación de estas fórmulas.
 * El backend la ejecuta y persiste el resultado; la interfaz muestra lo que devuelve la API.
 * Documentación: docs/indirectos/DIAGNOSTICO_Y_DISENO.md §3.
 *
 * Porcentajes en "por ciento" (10 = 10 %). Importes a 4 decimales; en guaraníes, 0 decimales (HALF_UP) por gasto.
 */
import Decimal from 'decimal.js';
import type { AreaIndirecto, BaseDistribucionIndirecto, CondicionTributariaIndirecto, CoberturaAdministracion, EstadoGastoIndirecto } from '../enums';

const D = Decimal.clone({ precision: 50, rounding: Decimal.ROUND_HALF_UP });
type Dec = InstanceType<typeof D>;
const CIEN = new D(100);
export const ESCALA_COSTO_HORA = 6;

export class ErrorIndirectos extends Error {
  constructor(
    message: string,
    public readonly codigo: string,
  ) {
    super(message);
    this.name = 'ErrorIndirectos';
  }
}

function num(v: string | number | null | undefined, campo: string): Dec {
  if (v === null || v === undefined || v === '') throw new ErrorIndirectos(`El campo ${campo} es obligatorio`, 'VALOR_REQUERIDO');
  let d: Dec;
  try {
    d = new D(v);
  } catch {
    throw new ErrorIndirectos(`El campo ${campo} no es un número válido: ${v}`, 'VALOR_INVALIDO');
  }
  if (!d.isFinite()) throw new ErrorIndirectos(`El campo ${campo} no es un número válido`, 'VALOR_INVALIDO');
  return d;
}
function noNeg(v: string | number | null | undefined, campo: string): Dec {
  const d = num(v, campo);
  if (d.lt(0)) throw new ErrorIndirectos(`${campo} no puede ser negativo`, 'IMPORTE_NEGATIVO');
  return d;
}
function pct(v: string | number | null | undefined, campo: string): Dec {
  const d = num(v, campo);
  if (d.lt(0) || d.gt(100)) throw new ErrorIndirectos(`${campo} debe estar entre 0 y 100 %`, 'PORCENTAJE_INVALIDO');
  return d;
}
const r4 = (d: Dec) => d.toDecimalPlaces(4, D.ROUND_HALF_UP);
const s4 = (d: Dec) => r4(d).toFixed(4);
const vacio = (v: unknown) => v === null || v === undefined || v === '';

/** Decimales de la unidad mínima de cada moneda (Gs sin decimales). */
const DECIMALES: Record<string, number> = { PYG: 0, USD: 2 };
/** Redondea un importe a la unidad mínima de su moneda (resultado con 4 decimales de escala). */
export function redondearMoneda(importe: string, moneda: string): string {
  return new D(importe).toDecimalPlaces(DECIMALES[moneda] ?? 2, D.ROUND_HALF_UP).toFixed(4);
}

// ----------------------------------------------------------------------------------------------- 3.2 horas
/** Costo por hora = costo laboral mensual total / horas productivas mensuales (6 decimales). */
export function costoPorHora(costoLaboralMensual: string, horasProductivas: string): string {
  const c = noNeg(costoLaboralMensual, 'costo laboral mensual');
  const h = noNeg(horasProductivas, 'horas productivas mensuales');
  if (h.isZero()) throw new ErrorIndirectos('Las horas productivas mensuales deben ser mayores que cero', 'HORAS_CERO');
  if (h.gt(744)) throw new ErrorIndirectos('Las horas productivas mensuales no pueden superar las horas del mes', 'HORAS_INVALIDAS');
  return c.div(h).toDecimalPlaces(ESCALA_COSTO_HORA, D.ROUND_HALF_UP).toFixed(ESCALA_COSTO_HORA);
}

export interface LineaHoras {
  horas: string;
  costoHora: string;
}
/** Gasto por horas = Σ horas × costo por hora (snapshot). Cada línea se redondea a 4 decimales. */
export function importeHoras(lineas: LineaHoras[]): string {
  return s4(lineas.reduce((t, l) => t.add(r4(noNeg(l.horas, 'horas').mul(noNeg(l.costoHora, 'costo por hora')))), new D(0)));
}

// ----------------------------------------------------------------------------------------------- 3.1 directo
/** Asignación directa: cantidad × precio unitario cuando se indican; si no, el importe ingresado. */
export function importeDirecto(d: { cantidad?: string | null; precioUnitario?: string | null; importe?: string | null }): string {
  if (!vacio(d.precioUnitario)) {
    const q = vacio(d.cantidad) ? new D(1) : noNeg(d.cantidad, 'cantidad');
    return s4(q.mul(noNeg(d.precioUnitario, 'precio unitario')));
  }
  return s4(noNeg(d.importe, 'importe'));
}

// ----------------------------------------------------------------------------------------------- 3.3 distribución
export interface PoliticaDistribucion {
  base: BaseDistribucionIndirecto;
  /** % de asignación (todas las bases salvo IMPORTE_FIJO y MANUAL). */
  porcentaje?: string | null;
  /** Gasto general del período a distribuir (POOL_PERIODO y VOLUMEN_PROYECTOS). */
  montoPool?: string | null;
  /** Volumen total de proyectos del período (VOLUMEN_PROYECTOS). */
  volumenTotal?: string | null;
  /** IMPORTE_FIJO o MANUAL. */
  importe?: string | null;
}
export interface BasesDistribucion {
  /** Costo directo del proyecto en la moneda del gasto. */
  costoDirecto: string;
  /** Costo de las horas indirectas asignadas al proyecto, en la moneda del gasto. */
  costoHoras: string;
  /** Solo si se conoce (comparación real): si falta, la base PVN se resuelve dentro del cálculo inverso del precio. */
  precioVentaNeto?: string | null;
}
export interface ResultadoDistribucion {
  /** Importe asignado; null si depende del precio (PVN sin precio conocido). */
  importe: string | null;
  /** % sobre el precio de venta neto que debe resolver el motor financiero. */
  pctPrecioNeto: string | null;
  /** Monto de la base resuelta (snapshot). */
  montoBase: string | null;
  formula: string;
}

/** Gasto asignado = base × % (cada concepto con su propia base: no se usa un % único para todo). */
export function importeDistribucion(p: PoliticaDistribucion, b: BasesDistribucion): ResultadoDistribucion {
  const conPct = (base: Dec, nombre: string): ResultadoDistribucion => {
    const k = pct(p.porcentaje, 'porcentaje de asignación');
    return { importe: s4(base.mul(k).div(CIEN)), pctPrecioNeto: null, montoBase: s4(base), formula: `${nombre} ${s4(base)} × ${k} %` };
  };
  switch (p.base) {
    case 'POOL_PERIODO':
      return conPct(noNeg(p.montoPool, 'gasto general del período'), 'Gasto general del período');
    case 'COSTO_DIRECTO':
      return conPct(noNeg(b.costoDirecto, 'costo directo'), 'Costo directo');
    case 'COSTO_HORAS':
      return conPct(noNeg(b.costoHoras, 'costo de horas asignadas'), 'Costo de horas asignadas');
    case 'PRECIO_VENTA_NETO': {
      const k = pct(p.porcentaje, 'porcentaje de asignación');
      if (vacio(b.precioVentaNeto)) return { importe: null, pctPrecioNeto: k.toString(), montoBase: null, formula: `Precio de venta neto × ${k} % (se resuelve con el precio)` };
      return conPct(noNeg(b.precioVentaNeto, 'precio de venta neto'), 'Precio de venta neto');
    }
    case 'VOLUMEN_PROYECTOS': {
      const pool = noNeg(p.montoPool, 'gasto general del período');
      const vol = noNeg(p.volumenTotal, 'volumen total de proyectos del período');
      if (vol.isZero()) throw new ErrorIndirectos('El volumen total de proyectos del período debe ser mayor que cero', 'VOLUMEN_CERO');
      const cd = noNeg(b.costoDirecto, 'costo directo');
      if (cd.gt(vol)) throw new ErrorIndirectos('El costo directo del proyecto no puede superar el volumen total del período', 'VOLUMEN_INCONSISTENTE');
      const participacion = cd.div(vol);
      return { importe: s4(pool.mul(participacion)), pctPrecioNeto: null, montoBase: s4(pool), formula: `Gasto general ${s4(pool)} × (costo directo ${s4(cd)} / volumen ${s4(vol)})` };
    }
    case 'IMPORTE_FIJO':
      return { importe: s4(noNeg(p.importe, 'importe fijo')), pctPrecioNeto: null, montoBase: null, formula: 'Importe fijo por proyecto' };
    case 'MANUAL':
      return { importe: s4(noNeg(p.importe, 'importe manual')), pctPrecioNeto: null, montoBase: null, formula: 'Distribución manual (justificada)' };
    default:
      throw new ErrorIndirectos('Base de distribución no soportada', 'BASE_INVALIDA');
  }
}

// ----------------------------------------------------------------------------------------------- 7.1 tributario
export interface DesgloseTributario {
  /** Importe total que se paga (con IVA si corresponde). */
  bruto: string;
  baseImponible: string;
  iva: string;
  /** IVA que podría acreditarse (solo con comprobante fiscal). */
  creditoPotencial: string;
  /** Crédito según el % acreditable del propio gasto (criterio SEGUN_COMPONENTES del análisis). */
  creditoSegunGasto: string;
}

/**
 * Desglose de un importe según su condición tributaria. En IVA_DISCRIMINADO el importe ingresado es el NETO y el IVA
 * se agrega; en IVA_INCLUIDO el IVA se desglosa una sola vez. Sin comprobante fiscal no hay IVA ni crédito: el
 * importe completo es costo.
 */
export function desgloseTributario(importe: string, condicion: CondicionTributariaIndirecto, tasaIva?: string | null, pctAcreditable?: string | null): DesgloseTributario {
  const m = noNeg(importe, 'importe');
  const cero = s4(new D(0));
  const sinIva = (): DesgloseTributario => ({ bruto: s4(m), baseImponible: s4(m), iva: cero, creditoPotencial: cero, creditoSegunGasto: cero });
  const tasa = () => pct(tasaIva ?? '10', 'tasa de IVA');
  const acreditable = vacio(pctAcreditable) ? CIEN : pct(pctAcreditable, '% acreditable');
  const conIva = (bruto: Dec, iva: Dec): DesgloseTributario => ({
    bruto: s4(bruto),
    baseImponible: s4(bruto.sub(iva)),
    iva: s4(iva),
    creditoPotencial: s4(iva),
    creditoSegunGasto: s4(r4(iva).mul(acreditable).div(CIEN)),
  });
  switch (condicion) {
    case 'IVA_INCLUIDO':
    case 'OTRO': {
      const t = tasa();
      if (t.isZero()) return sinIva();
      const base = r4(m.div(new D(1).add(t.div(CIEN))));
      return conIva(m, m.sub(base));
    }
    case 'IVA_DISCRIMINADO': {
      const iva = r4(m.mul(tasa()).div(CIEN));
      return conIva(m.add(iva), iva);
    }
    case 'EXENTO':
    case 'NO_GRAVADO':
    case 'SIN_COMPROBANTE':
      return sinIva();
    default:
      throw new ErrorIndirectos('Condición tributaria no soportada', 'CONDICION_INVALIDA');
  }
}

// ----------------------------------------------------------------------------------------------- moneda
/** Convierte a la moneda destino con el TC (PYG por USD) y redondea a su unidad mínima. */
export function convertirIndirecto(importe: string, de: string, a: string, tipoCambio: string | null | undefined): string {
  const m = num(importe, 'importe');
  if (de === a) return redondearMoneda(s4(m), a);
  const tc = noNeg(tipoCambio, 'tipo de cambio');
  if (tc.isZero()) throw new ErrorIndirectos('El tipo de cambio debe ser mayor que cero', 'TC_CERO');
  if (de === 'USD' && a === 'PYG') return redondearMoneda(s4(m.mul(tc)), a);
  if (de === 'PYG' && a === 'USD') return redondearMoneda(s4(m.div(tc)), a);
  throw new ErrorIndirectos(`Conversión no soportada: ${de} → ${a}`, 'MONEDA_NO_SOPORTADA');
}

// ----------------------------------------------------------------------------------------------- 6 / 8 desviación
export type ClasificacionDesviacion = 'SIN_REAL' | 'NO_PREVISTO' | 'NO_EJECUTADO' | 'CON_DESVIACION' | 'SIN_DESVIACION';
export interface Desviacion {
  absoluta: string | null;
  /** % con 2 decimales; null si no aplica (estimado = 0 o sin real). */
  porcentaje: string | null;
  clasificacion: ClasificacionDesviacion;
}

/**
 * Desviación = real − estimado; % = (real − estimado) / estimado × 100. Si el estimado es 0 la variación no aplica y
 * el real es un gasto no previsto; si el estimado es > 0 y el real es 0, el gasto no se ejecutó (−100 %).
 */
export function desviacion(estimado: string | null | undefined, real: string | null | undefined): Desviacion {
  if (vacio(real)) return { absoluta: null, porcentaje: null, clasificacion: 'SIN_REAL' };
  const e = vacio(estimado) ? new D(0) : noNeg(estimado, 'importe estimado');
  const r = noNeg(real, 'importe real');
  const abs = r.sub(e);
  if (e.isZero()) return { absoluta: s4(abs), porcentaje: null, clasificacion: r.isZero() ? 'SIN_DESVIACION' : 'NO_PREVISTO' };
  const p = abs.div(e).mul(CIEN).toDecimalPlaces(2, D.ROUND_HALF_UP).toFixed(2);
  if (r.isZero()) return { absoluta: s4(abs), porcentaje: p, clasificacion: 'NO_EJECUTADO' };
  return { absoluta: s4(abs), porcentaje: p, clasificacion: abs.isZero() ? 'SIN_DESVIACION' : 'CON_DESVIACION' };
}

// ----------------------------------------------------------------------------------------------- totales
export interface GastoParaTotal {
  area: AreaIndirecto;
  estado: EstadoGastoIndirecto;
  cobertura: CoberturaAdministracion;
  /** Importes ya convertidos a la moneda del total. */
  estimado: string | null;
  real: string | null;
  iva?: string | null;
  creditoPotencial?: string | null;
  creditoSegunGasto?: string | null;
}
export interface TotalesArea {
  area: AreaIndirecto;
  estimado: string;
  real: string;
  desviacion: Desviacion;
}
export interface TotalesIndirectos {
  areas: TotalesArea[];
  estimado: string;
  real: string;
  desviacion: Desviacion;
  /** Importe estimado excluido por estar cubierto por la administración porcentual (política de exclusión). */
  excluidoPorAdministracion: string;
  iva: string;
  creditoPotencial: string;
  creditoSegunGasto: string;
  /** Hay registro real (aunque sea 0) en al menos un gasto. */
  conReal: boolean;
}

const AREAS: AreaIndirecto[] = ['ADMINISTRACION', 'LEGAL', 'PREVENTA_INGENIERIA', 'ESTRUCTURA'];

/**
 * Totales por área. Un gasto CANCELADO no suma al estimado. Los gastos de categorías cubiertas por la administración
 * porcentual se excluyen y se informan aparte, para no contarlos dos veces.
 */
export function totalizarIndirectos(gastos: GastoParaTotal[]): TotalesIndirectos {
  const acc = new Map(AREAS.map((a) => [a, { e: new D(0), r: new D(0) }]));
  let excl = new D(0);
  let iva = new D(0);
  let cp = new D(0);
  let cg = new D(0);
  let conReal = false;
  for (const g of gastos) {
    if (g.cobertura !== 'NINGUNA') {
      if (g.estado !== 'CANCELADO' && !vacio(g.estimado)) excl = excl.add(noNeg(g.estimado, 'importe estimado'));
      continue;
    }
    const a = acc.get(g.area)!;
    if (g.estado !== 'CANCELADO' && !vacio(g.estimado)) {
      a.e = a.e.add(noNeg(g.estimado, 'importe estimado'));
      iva = iva.add(vacio(g.iva) ? 0 : noNeg(g.iva, 'IVA'));
      cp = cp.add(vacio(g.creditoPotencial) ? 0 : noNeg(g.creditoPotencial, 'crédito potencial'));
      cg = cg.add(vacio(g.creditoSegunGasto) ? 0 : noNeg(g.creditoSegunGasto, 'crédito'));
    }
    if (!vacio(g.real)) {
      conReal = true;
      a.r = a.r.add(noNeg(g.real, 'importe real'));
    } else if (g.estado === 'NO_EJECUTADO' || g.estado === 'CANCELADO') {
      conReal = true;
    }
  }
  const areas = AREAS.map((area) => {
    const x = acc.get(area)!;
    return { area, estimado: s4(x.e), real: s4(x.r), desviacion: desviacion(s4(x.e), conReal ? s4(x.r) : null) };
  });
  const te = areas.reduce((t, a) => t.add(a.estimado), new D(0));
  const tr = areas.reduce((t, a) => t.add(a.real), new D(0));
  return {
    areas,
    estimado: s4(te),
    real: s4(tr),
    desviacion: desviacion(s4(te), conReal ? s4(tr) : null),
    excluidoPorAdministracion: s4(excl),
    iva: s4(iva),
    creditoPotencial: s4(cp),
    creditoSegunGasto: s4(cg),
    conReal,
  };
}

// ----------------------------------------------------------------------------------------------- 9 duplicaciones
export interface HorasParaDuplicado {
  idGasto: number;
  idCategoria: number;
  idRecurso: number;
  actividad: string;
}
/** Normaliza la actividad para comparar (sin mayúsculas, acentos ni espacios repetidos). */
export function normalizarActividad(a: string): string {
  return a
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}
/**
 * Regla 9.2 / caso 7: el mismo recurso con la misma actividad en gastos distintos (en particular en categorías
 * distintas) es una posible duplicación. Devuelve los ids de gasto involucrados, por grupo.
 */
export function detectarHorasDuplicadas(lineas: HorasParaDuplicado[]): { idRecurso: number; actividad: string; gastos: number[]; categorias: number[] }[] {
  const grupos = new Map<string, HorasParaDuplicado[]>();
  for (const l of lineas) {
    const k = `${l.idRecurso}|${normalizarActividad(l.actividad)}`;
    grupos.set(k, [...(grupos.get(k) ?? []), l]);
  }
  const out: { idRecurso: number; actividad: string; gastos: number[]; categorias: number[] }[] = [];
  for (const [, g] of grupos) {
    const gastos = [...new Set(g.map((x) => x.idGasto))];
    if (gastos.length > 1) out.push({ idRecurso: g[0].idRecurso, actividad: g[0].actividad, gastos, categorias: [...new Set(g.map((x) => x.idCategoria))] });
  }
  return out;
}
