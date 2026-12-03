/**
 * Motor del costo de adquisición (nivel 1): cuánto cuesta realmente adquirir un bien o servicio
 * según su alternativa de compra (precio bruto de origen + conceptos adicionales + impuestos).
 *
 * Función PURA y determinística (decimal.js). Es la ÚNICA implementación de estas fórmulas: el
 * backend la ejecuta y persiste el resultado; la interfaz muestra lo que devuelve la API.
 *
 *   COSTO_TOTAL_BRUTO      = PRECIO (con su IVA adicional, si corresponde) + Σ CONCEPTOS COMPUTADOS (+ ESTIMACIÓN)
 *   CRÉDITO_RECONOCIDO     = Σ (IVA de cada importe × % acreditable de ese importe)
 *   COSTO_ECONÓMICO        = COSTO_TOTAL_BRUTO − CRÉDITO_RECONOCIDO
 *
 * Reglas para no duplicar IVA:
 *   - IVA INCLUIDO en el importe: se desglosa (importe − importe ÷ (1 + t)); no se suma.
 *   - IVA ADICIONAL: se suma una sola vez (importe × t).
 *   - Concepto "IVA de importación": todo su importe es IVA.
 *   - Exento / no gravado: IVA 0.
 *   - Con estimación porcentual activa, los conceptos detallados NO se suman (se informan como
 *     cubiertos por la estimación); con el método detallado, la estimación es solo referencia.
 * Documentación: docs/adquisicion/FORMULAS_COSTO_ADQUISICION.md
 */
import Decimal from 'decimal.js';
import {
  type AcreditabilidadIva,
  type BaseConceptoAdquisicion,
  type CategoriaConceptoAdquisicion,
  type CondicionIva,
  type EstadoConceptoAdquisicion,
  type EstadoCosto,
  GRUPO_DE_CATEGORIA,
  type GrupoConceptoAdquisicion,
  type MetodoCostosAdicionales,
  type ModoIva,
  type TipoCalculoConcepto,
} from '../enums';

const D = Decimal.clone({ precision: 50, rounding: Decimal.ROUND_HALF_UP });
type Dec = InstanceType<typeof D>;
const CIEN = new D(100);
/** Los costos unitarios se guardan con 6 decimales (NUMERIC(18,6)). */
export const ESCALA_ADQUISICION = 6;
const r6 = (d: Dec) => d.toDecimalPlaces(ESCALA_ADQUISICION, D.ROUND_HALF_UP);
const s6 = (d: Dec) => r6(d).toFixed(ESCALA_ADQUISICION);

export class ErrorAdquisicion extends Error {
  constructor(
    message: string,
    public readonly codigo: string,
  ) {
    super(message);
    this.name = 'ErrorAdquisicion';
  }
}

function num(v: string | number | null | undefined, campo: string): Dec {
  if (v === null || v === undefined || v === '') throw new ErrorAdquisicion(`${campo} es obligatorio`, 'VALOR_REQUERIDO');
  let d: Dec;
  try {
    d = new D(v);
  } catch {
    throw new ErrorAdquisicion(`${campo} no es un número válido: ${v}`, 'VALOR_INVALIDO');
  }
  if (!d.isFinite()) throw new ErrorAdquisicion(`${campo} no es un número válido: ${v}`, 'VALOR_INVALIDO');
  return d;
}
function noNeg(v: string | number | null | undefined, campo: string): Dec {
  const d = num(v, campo);
  if (d.lt(0)) throw new ErrorAdquisicion(`${campo} no puede ser negativo`, 'IMPORTE_NEGATIVO');
  return d;
}
function pct(v: string | number | null | undefined, campo: string, max = 100): Dec {
  const d = num(v, campo);
  if (d.lt(0) || d.gt(max)) throw new ErrorAdquisicion(`${campo} debe estar entre 0 y ${max} %`, 'PORCENTAJE_INVALIDO');
  return d;
}

// ------------------------------------------------------------------ tipos de entrada
export interface TratamientoIvaInput {
  condicion: CondicionIva;
  /** Tasa en por ciento (10, 5, 0…). */
  tasa: string;
  /** El importe registrado incluye el IVA (se desglosa) o lo excluye (se agrega). */
  modo: ModoIva;
  acreditabilidad: AcreditabilidadIva;
  /** Solo para acreditabilidad PARCIAL. */
  porcentajeAcreditable?: string | null;
}

export interface ConceptoAdquisicionInput {
  descripcion: string;
  categoria: CategoriaConceptoAdquisicion;
  tipoCalculo: TipoCalculoConcepto;
  /** Importe manual (o informativo) en `moneda`. */
  importe?: string | null;
  moneda: string;
  /** PYG por 1 USD; obligatorio si `moneda` difiere de la moneda de la alternativa. */
  tipoCambio?: string | null;
  base?: BaseConceptoAdquisicion | null;
  porcentaje?: string | null;
  formula?: string | null;
  /** Para IVA_IMPORTACION solo se usa la acreditabilidad: todo el importe es IVA. */
  iva: TratamientoIvaInput;
  estado: EstadoConceptoAdquisicion;
}

export interface AlternativaAdquisicionInput {
  /** Moneda de la alternativa (USD o PYG): todo el resultado se expresa en ella. */
  moneda: string;
  precioOrigen: string;
  ivaPrecio: TratamientoIvaInput;
  metodo: MetodoCostosAdicionales;
  /** % de estimación de costos de importación/nacionalización (sugerido 35 %, editable). */
  porcentajeEstimacion?: string | null;
  /** Importe fijo estimado de importación/nacionalización (método ESTIMACION_IMPORTE_FIJO), en la moneda de la alternativa. */
  importeEstimacion?: string | null;
  conceptos: ConceptoAdquisicionInput[];
  /** Datos migrados sin revisar: el costo existe, pero su composición no fue confirmada. */
  pendienteRevision?: boolean;
}

// ------------------------------------------------------------------ tipos de resultado
export interface DesgloseImporte {
  /** Importe antes de agregar IVA adicional (si el IVA está incluido, lo contiene). */
  importe: string;
  ivaIncluido: string;
  ivaAdicional: string;
  iva: string;
  credito: string;
  /** Importe que se paga: importe + IVA adicional. */
  total: string;
}

export interface ResultadoConcepto extends DesgloseImporte {
  descripcion: string;
  categoria: CategoriaConceptoAdquisicion;
  grupo: GrupoConceptoAdquisicion;
  estado: EstadoConceptoAdquisicion;
  /** Suma al costo total. */
  computado: boolean;
  motivoNoComputado: string | null;
  /** Explicación de cómo se obtuvo el importe (base, porcentaje, fórmula, conversión). */
  origen: string;
}

export interface ResultadoAdquisicion {
  moneda: string;
  precioOrigen: string;
  precio: DesgloseImporte;
  metodo: MetodoCostosAdicionales;
  estimacion: { activa: boolean; tipo: 'PORCENTAJE' | 'IMPORTE_FIJO' | null; porcentaje: string | null; importe: string | null; diferenciaConDetalle: string | null };
  conceptos: ResultadoConcepto[];
  porGrupo: Record<GrupoConceptoAdquisicion | 'ESTIMACION', string>;
  totalAdicionales: string;
  ivaContenido: string;
  ivaAdicional: string;
  ivaTotal: string;
  creditoReconocido: string;
  costoTotalBruto: string;
  costoEconomico: string;
  /** Parte del costo total bruto que es estimada (estimación + conceptos computados en estado ESTIMADO). */
  importeEstimado: string;
  estadoCosto: EstadoCosto;
  advertencias: string[];
}

// ------------------------------------------------------------------ IVA y acreditabilidad
function porcentajeAcreditable(t: TratamientoIvaInput, campo: string): Dec {
  switch (t.acreditabilidad) {
    case 'TOTAL':
      return CIEN;
    case 'PARCIAL':
      return pct(t.porcentajeAcreditable, `% acreditable (${campo})`);
    case 'NO_ACREDITABLE':
    case 'NO_DEFINIDA':
      return new D(0);
    default:
      throw new ErrorAdquisicion(`Acreditabilidad desconocida en ${campo}`, 'ACREDITABILIDAD_INVALIDA');
  }
}

/** Desglose de un importe según su tratamiento de IVA (sin duplicar el IVA). */
export function desglosarImporte(importe: string, t: TratamientoIvaInput, campo = 'importe'): DesgloseImporte {
  const imp = noNeg(importe, campo);
  const gravado = t.condicion === 'GRAVADO';
  const tasa = gravado ? pct(t.tasa, `tasa de IVA (${campo})`) : new D(0);
  let incl = new D(0);
  let adic = new D(0);
  if (gravado && tasa.gt(0)) {
    if (t.modo === 'INCLUIDO') incl = r6(imp.sub(imp.div(new D(1).add(tasa.div(CIEN)))));
    else adic = r6(imp.mul(tasa).div(CIEN));
  }
  const iva = incl.add(adic);
  const credito = r6(iva.mul(porcentajeAcreditable(t, campo)).div(CIEN));
  return { importe: s6(imp), ivaIncluido: s6(incl), ivaAdicional: s6(adic), iva: s6(iva), credito: s6(credito), total: s6(imp.add(adic)) };
}

/** Desglose de un concepto cuyo importe completo es IVA (IVA de importación). */
function desgloseIvaPuro(importe: Dec, t: TratamientoIvaInput, campo: string): DesgloseImporte {
  const credito = r6(importe.mul(porcentajeAcreditable(t, campo)).div(CIEN));
  return { importe: s6(importe), ivaIncluido: s6(importe), ivaAdicional: s6(new D(0)), iva: s6(importe), credito: s6(credito), total: s6(importe) };
}

// ------------------------------------------------------------------ conversión de moneda
/** Convierte entre USD y PYG con un tipo de cambio en PYG por 1 USD. */
export function convertirImporte(importe: Dec, de: string, a: string, tipoCambio: string | null | undefined, campo: string): Dec {
  if (de === a) return importe;
  const tc = num(tipoCambio, `tipo de cambio (${campo})`);
  if (tc.lte(0)) throw new ErrorAdquisicion(`El tipo de cambio de ${campo} debe ser mayor a cero`, 'TC_INVALIDO');
  if (de === 'USD' && a === 'PYG') return importe.mul(tc);
  if (de === 'PYG' && a === 'USD') return importe.div(tc);
  throw new ErrorAdquisicion(`Conversión no soportada: ${de} → ${a}`, 'MONEDA_NO_SOPORTADA');
}

// ------------------------------------------------------------------ fórmulas seguras
export const VARIABLES_FORMULA = ['ORIGEN', 'TRANSPORTE', 'SEGURO', 'CIF', 'ARANCELES', 'TASAS', 'ADUANA', 'ACUMULADO'] as const;
export type VariableFormula = (typeof VARIABLES_FORMULA)[number];

/**
 * Evalúa una expresión aritmética (+ − × ÷, paréntesis, números con punto decimal y las variables
 * de VARIABLES_FORMULA). Analizador descendente propio: no usa eval ni Function.
 */
export function evaluarFormula(expresion: string, variables: Record<VariableFormula, Dec | string>): Dec {
  const texto = String(expresion ?? '').trim();
  if (!texto) throw new ErrorAdquisicion('La fórmula está vacía', 'FORMULA_INVALIDA');
  if (texto.length > 500) throw new ErrorAdquisicion('La fórmula es demasiado larga', 'FORMULA_INVALIDA');
  const tokens = texto.match(/\d+(?:\.\d+)?|[A-Za-z_]+|[()+\-*/×÷]|\S/g) ?? [];
  let i = 0;
  const ver = () => tokens[i];
  const tomar = () => tokens[i++];
  const error = (m: string) => new ErrorAdquisicion(`Fórmula inválida: ${m}`, 'FORMULA_INVALIDA');
  const expr = (): Dec => {
    let v = term();
    while (ver() === '+' || ver() === '-') v = tomar() === '+' ? v.add(term()) : v.sub(term());
    return v;
  };
  const term = (): Dec => {
    let v = factor();
    while (ver() === '*' || ver() === '/' || ver() === '×' || ver() === '÷') {
      const op = tomar();
      const f = factor();
      if (op === '*' || op === '×') v = v.mul(f);
      else {
        if (f.isZero()) throw error('división por cero');
        v = v.div(f);
      }
    }
    return v;
  };
  const factor = (): Dec => {
    const t = tomar();
    if (t === undefined) throw error('termina de forma inesperada');
    if (t === '-') return factor().neg();
    if (t === '+') return factor();
    if (t === '(') {
      const v = expr();
      if (tomar() !== ')') throw error('falta cerrar un paréntesis');
      return v;
    }
    if (/^\d/.test(t)) return new D(t);
    const nombre = t.toUpperCase();
    if ((VARIABLES_FORMULA as readonly string[]).includes(nombre)) return new D(variables[nombre as VariableFormula]);
    throw error(`"${t}" no es un número ni una variable permitida (${VARIABLES_FORMULA.join(', ')})`);
  };
  const v = expr();
  if (i < tokens.length) throw error(`sobra "${tokens[i]}"`);
  return v;
}

// ------------------------------------------------------------------ cálculo de la alternativa
const GRUPOS: (GrupoConceptoAdquisicion | 'ESTIMACION')[] = ['TRANSPORTE_SEGURO', 'NACIONALIZACION', 'ARANCELES_IMPUESTOS', 'OTROS_GASTOS', 'ESTIMACION'];

export function calcularCostoAdquisicion(a: AlternativaAdquisicionInput): ResultadoAdquisicion {
  const moneda = a.moneda;
  if (moneda !== 'USD' && moneda !== 'PYG') throw new ErrorAdquisicion(`Moneda no soportada: ${moneda}`, 'MONEDA_NO_SOPORTADA');
  const origen = noNeg(a.precioOrigen, 'Precio bruto de origen');
  const precio = desglosarImporte(a.precioOrigen, a.ivaPrecio, 'precio de origen');
  // El crédito fiscal no se solicita en la adquisición: se proyecta en el análisis financiero del proyecto
  // a partir del IVA contenido. Por eso una acreditabilidad no definida ya no genera advertencias aquí.
  const advertencias: string[] = [];
  const estimacionActiva = a.metodo === 'ESTIMACION_PORCENTUAL' || a.metodo === 'ESTIMACION_IMPORTE_FIJO';

  // Acumuladores para las bases (solo conceptos anteriores, computables en modo detallado)
  const acum = { TRANSPORTE: new D(0), SEGURO: new D(0), ARANCELES: new D(0), TASAS: new D(0), ACUMULADO: new D(precio.total) };
  const vars = (): Record<VariableFormula, Dec> => {
    const cif = origen.add(acum.TRANSPORTE).add(acum.SEGURO);
    return {
      ORIGEN: origen,
      TRANSPORTE: acum.TRANSPORTE,
      SEGURO: acum.SEGURO,
      CIF: cif,
      ARANCELES: acum.ARANCELES,
      TASAS: acum.TASAS,
      ADUANA: cif.add(acum.ARANCELES).add(acum.TASAS),
      ACUMULADO: acum.ACUMULADO,
    };
  };
  const VAR_DE_BASE: Record<BaseConceptoAdquisicion, VariableFormula> = {
    PRECIO_ORIGEN: 'ORIGEN',
    VALOR_CIF: 'CIF',
    VALOR_ADUANA: 'ADUANA',
    SUBTOTAL_ACUMULADO: 'ACUMULADO',
  };

  const conceptos: ResultadoConcepto[] = a.conceptos.map((c, idx) => {
    const campo = `concepto ${idx + 1} (${c.descripcion || c.categoria})`;
    let importe: Dec;
    let origenTxt: string;
    const v = vars();
    switch (c.tipoCalculo) {
      case 'IMPORTE_MANUAL':
      case 'INFORMATIVO': {
        const bruto = noNeg(c.importe, `Importe de ${campo}`);
        importe = convertirImporte(bruto, c.moneda, moneda, c.tipoCambio, campo);
        origenTxt = c.moneda === moneda ? `Importe ${c.moneda} ${s6(bruto)}` : `${c.moneda} ${s6(bruto)} con TC ${c.tipoCambio} → ${moneda} ${s6(importe)}`;
        break;
      }
      case 'PORCENTAJE_BASE': {
        if (!c.base) throw new ErrorAdquisicion(`Indique la base de ${campo}`, 'BASE_REQUERIDA');
        const p = pct(c.porcentaje, `Porcentaje de ${campo}`, 1000);
        const base = v[VAR_DE_BASE[c.base]];
        importe = base.mul(p).div(CIEN);
        origenTxt = `${s6(base)} (${c.base}) × ${p.toString()} %`;
        break;
      }
      case 'FORMULA': {
        importe = evaluarFormula(c.formula ?? '', v);
        if (importe.lt(0)) throw new ErrorAdquisicion(`La fórmula de ${campo} da un importe negativo`, 'IMPORTE_NEGATIVO');
        origenTxt = `Fórmula ${c.formula} con ${Object.entries(v)
          .filter(([k]) => (c.formula ?? '').toUpperCase().includes(k))
          .map(([k, x]) => `${k}=${s6(x)}`)
          .join(', ')}`;
        break;
      }
      default:
        throw new ErrorAdquisicion(`Tipo de cálculo desconocido en ${campo}`, 'TIPO_INVALIDO');
    }
    importe = r6(importe);
    const d = c.categoria === 'IVA_IMPORTACION' ? desgloseIvaPuro(importe, c.iva, campo) : desglosarImporte(importe.toFixed(), c.iva, campo);
    const descartado = c.estado === 'DESCARTADO';
    const informativo = c.tipoCalculo === 'INFORMATIVO';
    const existe = !descartado && !informativo; // participa de las bases
    const computado = existe && !estimacionActiva;
    if (existe) {
      const base = new D(d.importe);
      if (c.categoria === 'TRANSPORTE_INTERNACIONAL') acum.TRANSPORTE = acum.TRANSPORTE.add(base);
      if (c.categoria === 'SEGURO_INTERNACIONAL') acum.SEGURO = acum.SEGURO.add(base);
      if (c.categoria === 'ARANCELES') acum.ARANCELES = acum.ARANCELES.add(base);
      if (c.categoria === 'TASAS_ADUANERAS') acum.TASAS = acum.TASAS.add(base);
      acum.ACUMULADO = acum.ACUMULADO.add(d.total);
    }
    return {
      ...d,
      descripcion: c.descripcion,
      categoria: c.categoria,
      grupo: GRUPO_DE_CATEGORIA[c.categoria],
      estado: c.estado,
      computado,
      motivoNoComputado: descartado
        ? 'Descartado'
        : informativo
          ? 'Informativo: no afecta el costo'
          : estimacionActiva
            ? 'Cubierto por la estimación'
            : null,
      origen: origenTxt,
    };
  });

  const sumar = (f: (c: ResultadoConcepto) => string) => conceptos.filter((c) => c.computado).reduce((s, c) => s.add(f(c)), new D(0));
  const porGrupo = Object.fromEntries(GRUPOS.map((g) => [g, new D(0)])) as Record<(typeof GRUPOS)[number], Dec>;
  for (const c of conceptos.filter((x) => x.computado)) porGrupo[c.grupo] = porGrupo[c.grupo].add(c.total);

  // Estimación (herramienta de proyección; nunca se suma junto con el detalle): % del precio de origen o importe fijo
  let estimacion: ResultadoAdquisicion['estimacion'] = { activa: false, tipo: null, porcentaje: null, importe: null, diferenciaConDetalle: null };
  const dado = (x: string | null | undefined) => x !== null && x !== undefined && x !== '';
  const tieneEstimacion = dado(a.porcentajeEstimacion);
  const fijo = a.metodo === 'ESTIMACION_IMPORTE_FIJO';
  if (a.metodo === 'ESTIMACION_PORCENTUAL' && !tieneEstimacion) throw new ErrorAdquisicion('Indique el porcentaje de estimación', 'ESTIMACION_REQUERIDA');
  if (fijo && !dado(a.importeEstimacion)) throw new ErrorAdquisicion('Indique el importe estimado de importación y nacionalización', 'ESTIMACION_REQUERIDA');
  const detalle = sumar((c) => c.total);
  if (fijo) {
    const imp = r6(noNeg(a.importeEstimacion, 'Importe estimado'));
    estimacion = { activa: true, tipo: 'IMPORTE_FIJO', porcentaje: tieneEstimacion ? pct(a.porcentajeEstimacion, 'Porcentaje de estimación', 500).toString() : null, importe: s6(imp), diferenciaConDetalle: null };
    porGrupo.ESTIMACION = imp;
    advertencias.push(`Costo adicional ESTIMADO con un importe fijo de ${moneda} ${s6(imp)}: es una proyección interna. Reemplácelo por los costos reales cuando se conozcan.`);
  } else if (tieneEstimacion) {
    const p = pct(a.porcentajeEstimacion, 'Porcentaje de estimación', 500);
    const imp = r6(origen.mul(p).div(CIEN));
    estimacion = { activa: estimacionActiva, tipo: 'PORCENTAJE', porcentaje: p.toString(), importe: s6(imp), diferenciaConDetalle: estimacionActiva ? null : s6(detalle.sub(imp)) };
    if (estimacionActiva) {
      porGrupo.ESTIMACION = imp;
      advertencias.push(
        `Costo adicional ESTIMADO con el ${p.toString()} % del precio de origen: es una proyección interna, no una tasa legal. Reemplácelo por los costos reales cuando se conozcan.`,
      );
    }
  }

  const totalConceptos = sumar((c) => c.total);
  const totalAdicionales = totalConceptos.add(estimacion.activa ? estimacion.importe! : 0);
  const ivaContenido = new D(precio.ivaIncluido).add(sumar((c) => c.ivaIncluido));
  const ivaAdicional = new D(precio.ivaAdicional).add(sumar((c) => c.ivaAdicional));
  const credito = new D(precio.credito).add(sumar((c) => c.credito));
  const bruto = new D(precio.total).add(totalAdicionales);
  const importeEstimado = (estimacion.activa ? new D(estimacion.importe!) : new D(0)).add(
    conceptos.filter((c) => c.computado && c.estado === 'ESTIMADO').reduce((s, c) => s.add(c.total), new D(0)),
  );
  const estadoCosto: EstadoCosto = a.pendienteRevision ? 'PENDIENTE_REVISION' : importeEstimado.gt(0) || estimacion.activa ? 'ESTIMADO' : 'CONFIRMADO';
  if (a.pendienteRevision) advertencias.push('Costo migrado sin desglose: revise la modalidad, el Incoterm y los costos adicionales.');

  return {
    moneda,
    precioOrigen: s6(origen),
    precio,
    metodo: a.metodo,
    estimacion,
    conceptos,
    porGrupo: Object.fromEntries(Object.entries(porGrupo).map(([k, x]) => [k, s6(x)])) as ResultadoAdquisicion['porGrupo'],
    totalAdicionales: s6(totalAdicionales),
    ivaContenido: s6(ivaContenido),
    ivaAdicional: s6(ivaAdicional),
    ivaTotal: s6(ivaContenido.add(ivaAdicional)),
    creditoReconocido: s6(credito),
    costoTotalBruto: s6(bruto),
    costoEconomico: s6(bruto.sub(credito)),
    importeEstimado: s6(importeEstimado),
    estadoCosto,
    advertencias,
  };
}
