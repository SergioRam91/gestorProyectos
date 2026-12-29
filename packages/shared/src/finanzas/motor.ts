/**
 * Motor financiero: IVA de costos, formación del precio, administración, pólizas, impuestos,
 * retenciones, utilidad y flujo de caja.
 *
 * Función PURA y determinística (decimal.js, sin punto flotante). Es la ÚNICA implementación de
 * las fórmulas financieras: el backend la ejecuta y persiste el resultado; el frontend muestra lo
 * que devuelve la API. Documentación: docs/financiero/FORMULAS_Y_BASES_DE_CALCULO.md
 *
 * Reglas invariables (requerimiento §21):
 *   ADMINISTRACIÓN INTERNA = PRECIO DE VENTA BRUTO × PORCENTAJE INTERNO
 *   ADMINISTRACIÓN EXTERNA = PRECIO DE VENTA NETO  × PORCENTAJE EXTERNO
 * Porcentajes: se expresan como "por ciento" (1.5 = 1,5 %).
 */
import Decimal from 'decimal.js';
import {
  BASE_ADMIN_EXTERNO,
  BASE_ADMIN_INTERNO,
  type BaseRenta,
  type BaseRetencionDncp,
  type BaseRetencionIva,
  type ClasificacionConcepto,
  type CondicionIva,
  type CriterioUtilidad,
  GRUPO_DE_RUBRO,
  type GrupoCosto,
  type ModalidadConcepto,
  type ModalidadPoliza,
  type ModoAnalisis,
  type RubroCosto,
  type BaseRiesgo,
  type EstadoRiesgo,
  type MetodoImprevistos,
  type TipoImpactoRiesgo,
  type TratamientoCredito,
  type TratamientoDncp,
  EscenarioPrecio,
} from '../enums';

const D = Decimal.clone({ precision: 50, rounding: Decimal.ROUND_HALF_UP });
type Dec = InstanceType<typeof D>;

export const ESCALA_FIN = 4;
const CIEN = new D(100);

export class ErrorFinanciero extends Error {
  constructor(
    message: string,
    public readonly codigo: string,
  ) {
    super(message);
    this.name = 'ErrorFinanciero';
  }
}

// ------------------------------------------------------------------ utilidades
function num(valor: string | number | null | undefined, campo: string): Dec {
  if (valor === null || valor === undefined || valor === '') throw new ErrorFinanciero(`El campo ${campo} es obligatorio`, 'VALOR_REQUERIDO');
  let d: Dec;
  try {
    d = new D(valor);
  } catch {
    throw new ErrorFinanciero(`El campo ${campo} no es un número válido: ${valor}`, 'VALOR_INVALIDO');
  }
  if (!d.isFinite()) throw new ErrorFinanciero(`El campo ${campo} no es un número válido`, 'VALOR_INVALIDO');
  return d;
}
function pct(valor: string | number | null | undefined, campo: string, max: number | null = 100): Dec {
  const d = num(valor, campo);
  if (d.lt(0) || (max !== null && d.gt(max))) {
    throw new ErrorFinanciero(`${campo} debe estar entre 0 y ${max ?? '∞'} %`, 'PORCENTAJE_INVALIDO');
  }
  return d;
}
function noNeg(valor: string | number | null | undefined, campo: string): Dec {
  const d = num(valor, campo);
  if (d.lt(0)) throw new ErrorFinanciero(`${campo} no puede ser negativo`, 'IMPORTE_NEGATIVO');
  return d;
}
const r4 = (d: Dec) => d.toDecimalPlaces(ESCALA_FIN, D.ROUND_HALF_UP);
const s4 = (d: Dec) => r4(d).toFixed(ESCALA_FIN);
const aplicarPct = (base: Dec, porcentaje: Dec) => r4(base.mul(porcentaje).div(CIEN));
const NOMBRE_BASE: Record<string, string> = {
  IVA_DEBITO: 'IVA débito',
  PRECIO_VENTA_NETO: 'PV neto',
  PRECIO_VENTA_BRUTO: 'PV bruto',
  MONTO_MANUAL: 'Monto base',
  RESULTADO_ANTES_IMPUESTOS: 'Resultado antes de impuestos',
};

/** Decimales de presentación / unidad mínima de cada moneda. */
export const DECIMALES_MONEDA: Record<string, number> = { PYG: 0, USD: 2 };
export function unidadMinima(moneda: string): Dec {
  const dec = DECIMALES_MONEDA[moneda];
  if (dec === undefined) throw new ErrorFinanciero(`Moneda no soportada: ${moneda}`, 'MONEDA_NO_SOPORTADA');
  return new D(1).div(new D(10).pow(dec));
}

/**
 * Convierte un importe entre PYG y USD con un tipo de cambio expresado en PYG por 1 USD.
 */
export function convertirMoneda(importe: string, de: string, a: string, tipoCambio: string | null | undefined): string {
  const v = num(importe, 'importe');
  if (de === a) return s4(v);
  const tc = num(tipoCambio, 'tipo de cambio');
  if (tc.lte(0)) throw new ErrorFinanciero('El tipo de cambio debe ser mayor a cero', 'TC_INVALIDO');
  if (de === 'USD' && a === 'PYG') return s4(v.mul(tc));
  if (de === 'PYG' && a === 'USD') return s4(v.div(tc));
  throw new ErrorFinanciero(`Conversión no soportada: ${de} → ${a}`, 'MONEDA_NO_SOPORTADA');
}

// ------------------------------------------------------------------ IVA de costos
export interface LineaCostoIva {
  /** Costo total de la línea, CON IVA incluido. */
  costoBruto: string;
  condicion: CondicionIva;
  /** Tasa de IVA en por ciento (10, 5, 0). */
  tasaIva: string;
  /** Porcentaje del IVA incluido que es crédito fiscal recuperable. null = no configurado (se toma 0). */
  porcentajeCredito: string | null;
  rubro?: RubroCosto;
  /**
   * IVA y crédito ya determinados por la composición del costo de adquisición (IVA de compra local,
   * IVA de importación, IVA adicional…). Si se informan, NO se re-desglosa con la tasa: se usan tal cual.
   */
  ivaDeterminado?: string | null;
  creditoDeterminado?: string | null;
  /** Con IVA de la composición: false si alguna parte con IVA no tiene la acreditabilidad definida. */
  creditoDefinido?: boolean;
}

export interface DesgloseIva {
  costoBruto: string;
  baseImponible: string;
  ivaIncluido: string;
  creditoFiscal: string;
  ivaNoRecuperable: string;
  costoEconomico: string;
  creditoConfigurado: boolean;
}

/** Desglosa una línea con IVA incluido. NO agrega IVA: el costo ya lo contiene. */
export function desgloseIvaLinea(l: LineaCostoIva): DesgloseIva {
  const cb = noNeg(l.costoBruto, 'costo');
  if (l.ivaDeterminado !== null && l.ivaDeterminado !== undefined && l.ivaDeterminado !== '') {
    const iva = noNeg(l.ivaDeterminado, 'IVA de la composición');
    const credito = noNeg(l.creditoDeterminado ?? '0', 'crédito de la composición');
    if (iva.gt(cb) || credito.gt(iva)) throw new ErrorFinanciero('El IVA o el crédito de la composición superan el costo de la línea', 'DESGLOSE_INVALIDO');
    return {
      costoBruto: s4(cb),
      baseImponible: s4(cb.sub(iva)),
      ivaIncluido: s4(iva),
      creditoFiscal: s4(credito),
      ivaNoRecuperable: s4(iva.sub(credito)),
      costoEconomico: s4(cb.sub(credito)),
      creditoConfigurado: (l.creditoDefinido ?? true) || iva.isZero(),
    };
  }
  const tasa = l.condicion === 'GRAVADO' ? pct(l.tasaIva, 'tasa de IVA') : new D(0);
  const base = r4(cb.div(new D(1).add(tasa.div(CIEN))));
  const iva = cb.sub(base);
  const configurado = l.porcentajeCredito !== null && l.porcentajeCredito !== undefined && l.porcentajeCredito !== '';
  const a = configurado ? pct(l.porcentajeCredito, 'porcentaje de crédito fiscal') : new D(0);
  const credito = aplicarPct(iva, a);
  return {
    costoBruto: s4(cb),
    baseImponible: s4(base),
    ivaIncluido: s4(iva),
    creditoFiscal: s4(credito),
    ivaNoRecuperable: s4(iva.sub(credito)),
    costoEconomico: s4(cb.sub(credito)),
    creditoConfigurado: configurado || iva.isZero(),
  };
}

export interface TotalesCostoEjecucion {
  porGrupo: Record<GrupoCosto, string>;
  costoEjecucion: string;
  baseImponible: string;
  ivaIncluido: string;
  creditoFiscal: string;
  ivaNoRecuperable: string;
  costoEconomico: string;
  lineasSinCreditoConfigurado: number;
}

/** Agrega el costo de ejecución (todas las líneas activas) y su desglose de IVA. */
export function totalizarCostosEjecucion(lineas: LineaCostoIva[]): { lineas: DesgloseIva[]; totales: TotalesCostoEjecucion } {
  const porGrupo: Record<GrupoCosto, Dec> = { COMPONENTES: new D(0), SERVICIOS: new D(0), OTROS: new D(0) };
  const t = { cb: new D(0), bi: new D(0), iva: new D(0), cf: new D(0), nr: new D(0), ce: new D(0) };
  let sinConfig = 0;
  const res = lineas.map((l) => {
    const d = desgloseIvaLinea(l);
    porGrupo[GRUPO_DE_RUBRO[l.rubro ?? 'BIEN']] = porGrupo[GRUPO_DE_RUBRO[l.rubro ?? 'BIEN']].add(d.costoBruto);
    t.cb = t.cb.add(d.costoBruto);
    t.bi = t.bi.add(d.baseImponible);
    t.iva = t.iva.add(d.ivaIncluido);
    t.cf = t.cf.add(d.creditoFiscal);
    t.nr = t.nr.add(d.ivaNoRecuperable);
    t.ce = t.ce.add(d.costoEconomico);
    if (!d.creditoConfigurado) sinConfig++;
    return d;
  });
  return {
    lineas: res,
    totales: {
      porGrupo: { COMPONENTES: s4(porGrupo.COMPONENTES), SERVICIOS: s4(porGrupo.SERVICIOS), OTROS: s4(porGrupo.OTROS) },
      costoEjecucion: s4(t.cb),
      baseImponible: s4(t.bi),
      ivaIncluido: s4(t.iva),
      creditoFiscal: s4(t.cf),
      ivaNoRecuperable: s4(t.nr),
      costoEconomico: s4(t.ce),
      lineasSinCreditoConfigurado: sinConfig,
    },
  };
}

// ------------------------------------------------------------------ entradas del análisis
export interface CostosDelAnalisis {
  /** Costo total del proyecto (ejecución) con IVA incluido, en la moneda del análisis. */
  costoBruto: string;
  /** IVA incluido en esos costos. */
  ivaIncluido: string;
  /** Crédito fiscal recuperable según la configuración de cada componente (criterio SEGUN_COMPONENTES, datos anteriores). */
  creditoSegunComponentes: string;
  lineasSinCreditoConfigurado?: number;
  /** IVA contenido por rubro (criterio PERSONALIZADO: el crédito se calcula por rubro y luego se consolida). */
  ivaPorRubro?: { rubro: RubroCosto; iva: string }[];
  /** Reserva de imprevistos (ver calcularImprevistos): se suma al costo directo para obtener el costo ajustado. */
  reservaImprevistos?: string;
  /** Método con que se obtuvo la reserva (solo descriptivo, para los pasos). */
  metodoImprevistos?: MetodoImprevistos;
  /** Gastos indirectos estimados del proyecto (módulo de indirectos), ya convertidos a la moneda del análisis. */
  indirectos?: IndirectosDelAnalisis;
}

/**
 * Gastos indirectos que integran el costo económico. Se suman al costo directo ANTES de la reserva de imprevistos
 * (que conserva su propia base) y antes de la utilidad deseada. Su IVA se integra al cálculo general de IVA: el crédito
 * se proyecta con el mismo criterio del análisis sobre el crédito POTENCIAL (solo gastos con comprobante fiscal).
 */
export interface IndirectosDelAnalisis {
  /** Importe con IVA de los gastos cuyo monto no depende del precio. */
  importe: string;
  ivaIncluido: string;
  creditoPotencial: string;
  /** Crédito según el % acreditable de cada gasto (criterio SEGUN_COMPONENTES). */
  creditoSegunGasto: string;
  /** Σ % del precio de venta neto de las distribuciones con base PVN (se resuelven con el precio). */
  pctPrecioNeto?: string | null;
  /** Informativo: gastos excluidos por estar cubiertos por la administración porcentual. */
  excluidoPorAdministracion?: string | null;
  /**
   * Parte de los gastos (importe económico, sin el crédito proyectado) marcada como NO deducible para el impuesto a
   * la renta: reduce la utilidad pero se suma a la base imponible (base = resultado antes de impuestos).
   */
  noDeducibleRenta?: string | null;
}

export interface ParametrosFinancieros {
  tasaIva: string;
  adminInterno: { activo: boolean; porcentaje: string };
  adminExterno: { activo: boolean; porcentaje: string };
  /**
   * Criterio de acreditabilidad del IVA (proyección): AUTOMATICO = 100 % del IVA contenido; PORCENTAJE_UNIFORME
   * (conservador) = % general; PERSONALIZADO = % general (100 % si no se indica) con excepciones por rubro.
   */
  credito: { tratamiento: TratamientoCredito; porcentajeUniforme?: string | null; excepciones?: { rubro: RubroCosto; porcentaje: string }[] };
  retencionIva: { aplica: boolean; porcentaje: string; base: BaseRetencionIva; montoBase?: string | null };
  renta: { aplica: boolean; tasa: string; base: BaseRenta; montoBase?: string | null; ajusteFiscal?: string | null; deducciones?: string | null };
  /** Retención del impuesto a la renta sufrida en el cobro: se imputa al impuesto proyectado (no es gasto). */
  retencionRenta?: { aplica: boolean; porcentaje: string; base: BaseRetencionDncp; montoBase?: string | null };
  retencionDncp: { aplica: boolean; porcentaje: string; base: BaseRetencionDncp; montoBase?: string | null; tratamiento: TratamientoDncp };
  utilidad: { criterio: CriterioUtilidad; porcentaje?: string | null; absoluta?: string | null };
  /**
   * Formación del precio (§7). DIRECTO: el precio se forma sobre los costos directos y el margen objetivo; los
   * gastos indirectos NO integran la base del precio y se descuentan después (resultado después de indirectos).
   * INTEGRAL: el precio también recupera los indirectos. En ambos los indirectos se restan una sola vez.
   * Sin valor = INTEGRAL (comportamiento de los análisis calculados antes de los escenarios).
   */
  escenarioPrecio?: EscenarioPrecio;
}

export interface PolizaEntrada {
  nombre: string;
  modalidad: ModalidadPoliza;
  activa?: boolean;
  /** % de base asegurada (PCT_PRECIO_BRUTO / PCT_PRECIO_NETO). */
  porcentajeBaseAsegurada?: string | null;
  /** Tarifa de la aseguradora en % (modalidades porcentuales). */
  tarifa?: string | null;
  /** Monto asegurado (cobertura) en su moneda; obligatorio en PCT_MONTO_ASEGURADO. */
  montoAsegurado?: string | null;
  monedaCobertura?: string | null;
  /** Costo cotizado / importe fijo / importe manual en su moneda. */
  importe?: string | null;
  monedaImporte?: string | null;
  /** Tipo de cambio (PYG por USD) para convertir cobertura e importe a la moneda del análisis. */
  tipoCambio?: string | null;
  vigenciaHasta?: string | null;
  observaciones?: string | null;
}

export interface ConceptoEntrada {
  nombre: string;
  modalidad: ModalidadConcepto;
  clasificacion: ClasificacionConcepto;
  valor: string;
  activo?: boolean;
}

export interface EntradaAnalisis {
  moneda: string;
  /** Fecha de referencia (AAAA-MM-DD) para advertir cotizaciones vencidas. */
  fechaReferencia: string;
  costos: CostosDelAnalisis;
  parametros: ParametrosFinancieros;
  polizas: PolizaEntrada[];
  conceptos?: ConceptoEntrada[];
}

// ------------------------------------------------------------------ resultado
export interface PasoCalculo {
  concepto: string;
  formula: string;
  valor: string;
  grupo: 'PRECIO' | 'COSTO' | 'ADMINISTRACION' | 'POLIZA' | 'IVA' | 'IMPUESTO' | 'RETENCION' | 'UTILIDAD' | 'FLUJO';
}

export interface ResultadoPoliza {
  nombre: string;
  modalidad: ModalidadPoliza;
  activa: boolean;
  montoAsegurado: string | null;
  costo: string;
  formula: string;
  advertencias: string[];
}

export interface ResultadoAnalisis {
  moneda: string;
  precio: { bruto: string; neto: string; ivaDebito: string; tasaIva: string };
  costos: {
    /** Costo directo consolidado de la planilla (= costoProyecto). */
    costoProyecto: string;
    /** Gastos indirectos del proyecto (incluidos los distribuidos sobre el precio neto). */
    gastosIndirectos: string;
    /** Costo económico base = costo directo + gastos indirectos. */
    costoBase: string;
    reservaImprevistos: string;
    metodoImprevistos: MetodoImprevistos;
    /** Costo base + reserva de imprevistos: base de la formación del precio. */
    costoAjustado: string;
    /** IVA contenido en costos directos e indirectos. */
    ivaIncluido: string;
    ivaIndirectos: string;
    /** Crédito fiscal proyectado total (directos + indirectos). */
    creditoFiscal: string;
    creditoIndirectos: string;
    ivaNoRecuperable: string;
    costoEconomico: string;
    tratamientoCredito: TratamientoCredito;
  };
  /** Indicadores informativos de gastos indirectos (null si el análisis no los incluye). */
  indirectos: {
    importe: string;
    sobrePrecioNeto: string;
    excluidoPorAdministracion: string;
    porcentajeSobreCostoDirecto: string | null;
    porcentajeSobreCostoEconomico: string | null;
    porcentajeSobrePrecioNeto: string | null;
  } | null;
  administracion: {
    interna: { activo: boolean; porcentaje: string; base: typeof BASE_ADMIN_INTERNO; baseUtilizada: string; importe: string };
    externa: { activo: boolean; porcentaje: string; base: typeof BASE_ADMIN_EXTERNO; baseUtilizada: string; importe: string };
  };
  polizas: ResultadoPoliza[];
  costoPolizas: string;
  conceptos: { nombre: string; clasificacion: ClasificacionConcepto; importe: string }[];
  resultados: {
    ingresosNetos: string;
    costosDefinitivosAdicionales: string;
    retencionDncpComoGasto: string;
    utilidadAntesImpuestos: string;
    baseImponibleRenta: string;
    impuestoRenta: string;
    impuestosDefinitivosAdicionales: string;
    impuestosDefinitivos: string;
    deduccionesRenta: string;
    /** Otras retenciones definitivas (no recuperables): afectan la utilidad. */
    retencionesDefinitivas: string;
    utilidadNeta: string;
    /** Porcentajes con 4 decimales (35.0000 = 35 %); null si la base es cero. */
    margenNeto: string | null;
    margenSobrePrecioBruto: string | null;
    rentabilidadSobreCosto: string | null;
  };
  fiscal: {
    ivaDebito: string;
    ivaCredito: string;
    ivaNeto: string;
    retencionIva: string;
    retencionDncp: string;
    posicionIva: string;
    ivaAPagar: string;
    saldoIvaAFavor: string;
    baseImponibleRenta: string;
    impuestoRenta: string;
    retencionRenta: string;
    rentaAPagar: string;
    saldoRentaAFavor: string;
    otrasRetencionesRecuperables: string;
    otrasRetencionesDefinitivas: string;
  };
  flujo: {
    precioFacturado: string;
    importeACobrar: string;
    importeCobrado: string;
    retenciones: { iva: string; renta: string; dncp: string; otras: string; total: string };
    egresos: { proveedores: string; indirectos: string; imprevistos: string; administracion: string; polizas: string; conceptos: string; ivaAPagar: string; impuestoRenta: string };
    totalEgresos: string;
    /** Impuestos y pagos tributarios del período: IVA a pagar + renta a pagar + otros impuestos definitivos. */
    impuestosYPagos: string;
    /** Efectivo disponible proyectado (estimación consolidada, sin cronograma de cobros y pagos). */
    flujoCaja: string;
    retencionesPendientes: string;
    creditosFiscalesPendientes: string;
    pendienteRecuperar: string;
    conciliacion: { utilidadNeta: string; flujoMasPendiente: string; diferencia: string };
  };
  /**
   * Utilidad objetivo y su cumplimiento. En el escenario DIRECTO el objetivo es el margen comercial ANTES de los
   * gastos indirectos (`utilidadComparada` = utilidad neta calculada sin indirectos); en el INTEGRAL, después.
   */
  objetivo: {
    criterio: CriterioUtilidad;
    porcentaje: string | null;
    utilidadObjetivo: string;
    cumple: boolean;
    diferencia: string;
    base: 'DESPUES_DE_INDIRECTOS' | 'ANTES_DE_INDIRECTOS';
    utilidadComparada: string;
  };
  /** Escenario de formación del precio con que se calculó. */
  escenario: { tipo: EscenarioPrecio; indirectosEnPrecio: boolean };
  /**
   * Cascada de resultado (§7.1): PVN − costos directos económicos = margen de contribución; − reserva, administración,
   * pólizas y otros cargos definitivos = resultado antes de indirectos; − indirectos económicos = resultado después
   * de indirectos (= utilidad antes de impuestos).
   */
  cascada: {
    precioNeto: string;
    costosDirectosEconomicos: string;
    margenContribucion: string;
    margenContribucionPct: string | null;
    otrosCargos: string;
    resultadoAntesIndirectos: string;
    gastosIndirectosEconomicos: string;
    resultadoDespuesIndirectos: string;
    utilidadNeta: string;
    utilidadNetaPct: string | null;
  };
  /**
   * Resumen ejecutivo (calculado aquí, no en la interfaz). Costo total del proyecto = costo directo + reserva de
   * imprevistos + administración + pólizas + otros costos definitivos (importes con IVA contenido en las compras).
   */
  resumen: {
    costoTotal: string;
    desglose: { costoDirecto: string; gastosIndirectos: string; reserva: string; administracion: string; polizas: string; otrosCostos: string };
    /** Egresos sin impuestos: proveedores, imprevistos, administración, pólizas y otros conceptos. */
    egresosOperativos: string;
  };
  pasos: PasoCalculo[];
  advertencias: string[];
}

// ------------------------------------------------------------------ validación de parámetros
interface ParametrosValidados {
  tasa: Dec;
  ai: Dec;
  ae: Dec;
  aiActivo: boolean;
  aeActivo: boolean;
  credito: Dec;
  tratamientoCredito: TratamientoCredito;
  costoBruto: Dec;
  /** Gastos indirectos (sin los de base PVN). */
  indirectos: Dec;
  /** % del PVN de los indirectos distribuidos sobre el precio. */
  pctIndPvn: Dec;
  /** Costo económico base = costo directo + gastos indirectos. */
  costoBase: Dec;
  reserva: Dec;
  costoAjustado: Dec;
  iva: Dec;
  ivaIndirectos: Dec;
  creditoIndirectos: Dec;
  costoEconomico: Dec;
  ri: Dec;
  rd: Dec;
  rr: Dec;
  renta: Dec;
}

/**
 * Crédito fiscal PROYECTADO según el criterio de acreditabilidad. Se calcula sobre el IVA contenido en las
 * adquisiciones (nunca sobre el costo bruto, para no duplicar el impuesto).
 */
function creditoProyectado(e: EntradaAnalisis, iva: Dec): Dec {
  const c = e.parametros.credito;
  switch (c.tratamiento) {
    case 'SEGUN_COMPONENTES':
      return noNeg(e.costos.creditoSegunComponentes, 'crédito fiscal');
    case 'AUTOMATICO':
      return r4(iva);
    case 'PORCENTAJE_UNIFORME':
      return aplicarPct(iva, pct(c.porcentajeUniforme, 'porcentaje de crédito fiscal'));
    case 'PERSONALIZADO': {
      const general = c.porcentajeUniforme === null || c.porcentajeUniforme === undefined || c.porcentajeUniforme === '' ? CIEN : pct(c.porcentajeUniforme, 'porcentaje general de crédito fiscal');
      const exc = new Map((c.excepciones ?? []).map((x) => [x.rubro, pct(x.porcentaje, `porcentaje de crédito (${x.rubro})`)]));
      let asignado = new D(0);
      let credito = new D(0);
      for (const r of e.costos.ivaPorRubro ?? []) {
        const v = noNeg(r.iva, `IVA contenido (${r.rubro})`);
        asignado = asignado.add(v);
        credito = credito.add(aplicarPct(v, exc.get(r.rubro) ?? general));
      }
      // Diferencias de redondeo entre el detalle por rubro y el total se proyectan con el % general
      const resto = iva.sub(asignado);
      if (!resto.isZero()) credito = credito.add(aplicarPct(D.max(resto, 0), general));
      return D.min(r4(credito), iva);
    }
    default:
      return new D(0);
  }
}

/**
 * Crédito fiscal proyectado de los gastos indirectos: el mismo criterio del análisis aplicado a su crédito POTENCIAL
 * (los gastos sin comprobante fiscal no tienen). En el criterio personalizado se usa la excepción del rubro OTRO si
 * existe; si no, el % general.
 */
function creditoIndirectos(e: EntradaAnalisis): Dec {
  const ind = e.costos.indirectos;
  if (!ind) return new D(0);
  const potencial = noNeg(ind.creditoPotencial, 'crédito potencial de indirectos');
  const c = e.parametros.credito;
  switch (c.tratamiento) {
    case 'SEGUN_COMPONENTES':
      return D.min(noNeg(ind.creditoSegunGasto, 'crédito de indirectos'), potencial);
    case 'AUTOMATICO':
      return r4(potencial);
    case 'PORCENTAJE_UNIFORME':
      return aplicarPct(potencial, pct(c.porcentajeUniforme, 'porcentaje de crédito fiscal'));
    case 'PERSONALIZADO': {
      const exc = (c.excepciones ?? []).find((x) => x.rubro === 'OTRO');
      const general = c.porcentajeUniforme === null || c.porcentajeUniforme === undefined || c.porcentajeUniforme === '' ? CIEN : pct(c.porcentajeUniforme, 'porcentaje general de crédito fiscal');
      return aplicarPct(potencial, exc ? pct(exc.porcentaje, 'porcentaje de crédito (OTRO)') : general);
    }
    default:
      return new D(0);
  }
}

const DESCRIPCION_CREDITO: Record<TratamientoCredito, (p: ParametrosFinancieros['credito']) => string> = {
  AUTOMATICO: () => 'IVA contenido en las adquisiciones × 100 % (criterio automático; proyección sujeta a validación tributaria)',
  PORCENTAJE_UNIFORME: (p) => `IVA contenido en las adquisiciones × ${p.porcentajeUniforme} % (criterio conservador)`,
  PERSONALIZADO: (p) =>
    `Σ IVA contenido de cada rubro × su % (general ${p.porcentajeUniforme || '100'} %${p.excepciones?.length ? `; excepciones: ${p.excepciones.map((x) => `${x.rubro} ${x.porcentaje} %`).join(', ')}` : ''})`,
  SEGUN_COMPONENTES: () => 'Σ IVA × % acreditable registrado en cada adquisición (datos anteriores)',
  SIN_CREDITO: () => 'Sin crédito fiscal',
};

function validar(e: EntradaAnalisis): ParametrosValidados {
  unidadMinima(e.moneda);
  const p = e.parametros;
  const costoBruto = noNeg(e.costos.costoBruto, 'costo del proyecto');
  const iva = noNeg(e.costos.ivaIncluido, 'IVA incluido en costos');
  if (iva.gt(costoBruto)) throw new ErrorFinanciero('El IVA incluido no puede superar el costo total', 'IVA_INCONSISTENTE');
  const credito = creditoProyectado(e, iva);
  if (credito.gt(iva)) throw new ErrorFinanciero('El crédito fiscal no puede superar el IVA incluido en los costos', 'CREDITO_INCONSISTENTE');
  const reserva = e.costos.reservaImprevistos ? noNeg(e.costos.reservaImprevistos, 'reserva de imprevistos') : new D(0);
  const ind = e.costos.indirectos;
  const indirectos = ind ? noNeg(ind.importe, 'gastos indirectos') : new D(0);
  const ivaIndirectos = ind ? noNeg(ind.ivaIncluido, 'IVA de gastos indirectos') : new D(0);
  if (ivaIndirectos.gt(indirectos)) throw new ErrorFinanciero('El IVA de los gastos indirectos no puede superar su importe', 'IVA_INCONSISTENTE');
  const pctIndPvn = ind?.pctPrecioNeto ? pct(ind.pctPrecioNeto, 'Gastos indirectos sobre el precio neto') : new D(0);
  const credInd = creditoIndirectos(e);
  // Costo económico base = costo directo + gastos indirectos; la reserva de imprevistos se suma aparte (su propia base)
  const costoBase = costoBruto.add(indirectos);
  const costoAjustado = costoBase.add(reserva);
  return {
    tasa: pct(p.tasaIva, 'Tasa de IVA'),
    ai: pct(p.adminInterno.porcentaje, 'Administración interna'),
    ae: pct(p.adminExterno.porcentaje, 'Administración externa'),
    aiActivo: p.adminInterno.activo,
    aeActivo: p.adminExterno.activo,
    credito,
    tratamientoCredito: p.credito.tratamiento,
    costoBruto,
    indirectos,
    pctIndPvn,
    costoBase,
    reserva,
    costoAjustado,
    iva,
    ivaIndirectos,
    creditoIndirectos: credInd,
    // Costo económico = costo ajustado (directo + indirectos + imprevistos) − crédito fiscal proyectado (directo + indirectos)
    costoEconomico: costoAjustado.sub(credito).sub(credInd),
    ri: pct(p.retencionIva.porcentaje, 'Retención de IVA'),
    rd: pct(p.retencionDncp.porcentaje, 'Retención DNCP'),
    rr: p.retencionRenta?.aplica ? pct(p.retencionRenta.porcentaje, 'Retención de renta') : new D(0),
    renta: pct(p.renta.tasa, 'Tasa del impuesto a la renta'),
  };
}

// ------------------------------------------------------------------ pólizas y conceptos
function calcularPoliza(pz: PolizaEntrada, pvb: Dec, pvn: Dec, moneda: string, fechaRef: string): ResultadoPoliza {
  const activa = pz.activa !== false;
  const adv: string[] = [];
  const conv = (importe: string | null | undefined, de: string | null | undefined, campo: string) =>
    new D(convertirMoneda(noNeg(importe, campo).toString(), de || moneda, moneda, pz.tipoCambio));
  let ma: Dec | null = null;
  let costo: Dec;
  let formula: string;
  switch (pz.modalidad) {
    case 'PCT_PRECIO_BRUTO':
    case 'PCT_PRECIO_NETO': {
      const base = pz.modalidad === 'PCT_PRECIO_BRUTO' ? pvb : pvn;
      const b = pct(pz.porcentajeBaseAsegurada, `Base asegurada (${pz.nombre})`);
      const t = pct(pz.tarifa, `Tarifa (${pz.nombre})`);
      ma = aplicarPct(base, b);
      costo = aplicarPct(ma, t);
      formula = `${pz.modalidad === 'PCT_PRECIO_BRUTO' ? 'PV bruto' : 'PV neto'} ${s4(base)} × ${b.toString()} % × ${t.toString()} %`;
      break;
    }
    case 'PCT_MONTO_ASEGURADO': {
      ma = conv(pz.montoAsegurado, pz.monedaCobertura, `Monto asegurado (${pz.nombre})`);
      const t = pct(pz.tarifa, `Tarifa (${pz.nombre})`);
      costo = aplicarPct(ma, t);
      formula = `Monto asegurado ${s4(ma)} × ${t.toString()} %`;
      break;
    }
    case 'IMPORTE_FIJO':
    case 'COTIZACION':
    case 'MANUAL': {
      if (pz.modalidad === 'MANUAL' && !pz.observaciones?.trim()) {
        throw new ErrorFinanciero(`La póliza ${pz.nombre} es manual: la observación es obligatoria`, 'OBSERVACION_REQUERIDA');
      }
      costo = conv(pz.importe, pz.monedaImporte, `Costo (${pz.nombre})`);
      if (pz.montoAsegurado) ma = conv(pz.montoAsegurado, pz.monedaCobertura, `Monto asegurado (${pz.nombre})`);
      const origen = pz.monedaImporte && pz.monedaImporte !== moneda ? ` (${pz.importe} ${pz.monedaImporte} × TC ${pz.tipoCambio})` : '';
      formula = `${pz.modalidad === 'COTIZACION' ? 'Costo cotizado' : 'Importe'} ${s4(costo)}${origen}; el monto asegurado no se suma`;
      break;
    }
    default:
      throw new ErrorFinanciero(`Modalidad de póliza no soportada: ${String(pz.modalidad)}`, 'MODALIDAD_INVALIDA');
  }
  if (pz.vigenciaHasta && pz.vigenciaHasta < fechaRef) adv.push(`La cotización de la póliza "${pz.nombre}" venció el ${pz.vigenciaHasta}`);
  return { nombre: pz.nombre, modalidad: pz.modalidad, activa, montoAsegurado: ma ? s4(ma) : null, costo: s4(activa ? costo : new D(0)), formula, advertencias: adv };
}

function importeConcepto(c: ConceptoEntrada, pvb: Dec, pvn: Dec): Dec {
  if (c.modalidad === 'IMPORTE_FIJO') return noNeg(c.valor, `Importe (${c.nombre})`);
  const p = pct(c.valor, `Porcentaje (${c.nombre})`);
  return aplicarPct(c.modalidad === 'PCT_PRECIO_BRUTO' ? pvb : pvn, p);
}

// ------------------------------------------------------------------ cálculo hacia adelante
/** Calcula todo el análisis a partir de un precio de venta BRUTO (con IVA). */
export function calcularDesdePrecioBruto(e: EntradaAnalisis, precioBruto: string): ResultadoAnalisis {
  const v = validar(e);
  return calcularEscenario(e, v, noNeg(precioBruto, 'Precio de venta bruto'));
}

function objetivoUtilidad(e: EntradaAnalisis, pvb: Dec, pvn: Dec, costoEconomico: Dec): Dec {
  const u = e.parametros.utilidad;
  switch (u.criterio) {
    case 'NETO_SOBRE_PRECIO_NETO':
      return aplicarPct(pvn, pct(u.porcentaje, 'Utilidad deseada', 99.9999));
    case 'NETO_SOBRE_PRECIO_BRUTO':
      return aplicarPct(pvb, pct(u.porcentaje, 'Utilidad deseada', 99.9999));
    case 'SOBRE_COSTO_ECONOMICO':
      return aplicarPct(costoEconomico, pct(u.porcentaje, 'Utilidad deseada', null));
    case 'UTILIDAD_ABSOLUTA':
      return noNeg(u.absoluta, 'Utilidad absoluta deseada');
    default:
      throw new ErrorFinanciero('Criterio de utilidad no soportado', 'CRITERIO_INVALIDO');
  }
}

/** Escenario efectivo (sin valor = INTEGRAL, el comportamiento anterior). */
export function escenarioDe(e: EntradaAnalisis): EscenarioPrecio {
  return e.parametros.escenarioPrecio ?? 'INTEGRAL';
}

/** La misma entrada sin gastos indirectos: base del precio del escenario DIRECTO. */
function sinIndirectos(e: EntradaAnalisis): EntradaAnalisis {
  const { indirectos: _i, ...costos } = e.costos;
  return { ...e, costos };
}

/**
 * Cálculo a un precio dado según el escenario. En el DIRECTO, el cumplimiento del objetivo se mide con la utilidad
 * calculada SIN indirectos (margen comercial objetivo), mientras que la utilidad neta informada es la real, después de
 * indirectos. Los indirectos se restan una sola vez en ambos escenarios.
 */
function calcularEscenario(e: EntradaAnalisis, v: ParametrosValidados, pvb: Dec): ResultadoAnalisis {
  const esc = escenarioDe(e);
  if (esc === 'INTEGRAL' || !e.costos.indirectos) return calcular(e, v, pvb);
  const e0 = sinIndirectos(e);
  const r0 = calcular(e0, validar(e0), pvb);
  return calcular(e, v, pvb, new D(r0.resultados.utilidadNeta));
}

function calcular(e: EntradaAnalisis, v: ParametrosValidados, pvb: Dec, utilidadSinIndirectos?: Dec): ResultadoAnalisis {
  const p = e.parametros;
  const escenario = escenarioDe(e);
  const pasos: PasoCalculo[] = [];
  const adv: string[] = [];
  const paso = (grupo: PasoCalculo['grupo'], concepto: string, formula: string, valor: Dec) => pasos.push({ grupo, concepto, formula, valor: s4(valor) });

  // Precio
  pvb = r4(pvb);
  const factor = new D(1).add(v.tasa.div(CIEN));
  const pvn = r4(pvb.div(factor));
  const ivaD = pvb.sub(pvn);
  paso('PRECIO', 'Precio de venta bruto (con IVA)', 'Precio presentado al cliente', pvb);
  paso('PRECIO', 'Precio de venta neto', `PV bruto / (1 + ${v.tasa} %)`, pvn);
  paso('IVA', 'IVA débito', 'PV bruto − PV neto', ivaD);

  // Costos
  const C = v.costoEconomico;
  const hayInd = !!e.costos.indirectos;
  const IVA = v.iva.add(v.ivaIndirectos);
  const CRED = v.credito.add(v.creditoIndirectos);
  paso('COSTO', 'Costo directo del proyecto (con IVA incluido)', 'Σ costos de ejecución de la planilla (versión seleccionada)', v.costoBruto);
  if (hayInd) {
    paso('COSTO', 'Gastos indirectos estimados', 'Σ gastos directos + horas × costo por hora + distribuciones (estimados, con IVA si corresponde)', v.indirectos);
    paso('COSTO', 'Costo económico base', 'Costo directo + gastos indirectos', v.costoBase);
  }
  const metodo = e.costos.metodoImprevistos ?? (v.reserva.isZero() ? 'NINGUNO' : 'PORCENTAJE');
  if (!v.reserva.isZero() || metodo !== 'NINGUNO') {
    paso('COSTO', 'Reserva de imprevistos', metodo === 'MATRIZ_RIESGOS' ? 'Σ probabilidad × impacto de los riesgos activos' : 'Costo directo × % de imprevistos', v.reserva);
    paso('COSTO', 'Costo ajustado', hayInd ? 'Costo económico base + reserva de imprevistos' : 'Costo directo + reserva de imprevistos', v.costoAjustado);
  }
  paso('IVA', 'IVA contenido en los costos', 'Σ (costo − costo / (1 + tasa)) de cada adquisición', v.iva);
  paso('IVA', 'Crédito fiscal proyectado', DESCRIPCION_CREDITO[v.tratamientoCredito](p.credito), v.credito);
  if (hayInd) {
    paso('IVA', 'IVA contenido en los gastos indirectos', 'Solo gastos con comprobante fiscal', v.ivaIndirectos);
    paso('IVA', 'Crédito fiscal proyectado de indirectos', 'Mismo criterio del análisis sobre el crédito potencial de los indirectos', v.creditoIndirectos);
  }
  paso('IVA', 'IVA no acreditable estimado', 'IVA contenido − crédito fiscal proyectado', IVA.sub(CRED));
  paso('COSTO', 'Costo económico', 'Costo ajustado − crédito fiscal proyectado', C);
  const IPVN = aplicarPct(pvn, v.pctIndPvn);
  if (!v.pctIndPvn.isZero()) paso('COSTO', 'Gastos indirectos sobre el precio neto', `PV neto ${s4(pvn)} × ${v.pctIndPvn} %`, IPVN);
  const indirectosTotal = v.indirectos.add(IPVN);
  if (v.tratamientoCredito === 'SEGUN_COMPONENTES' && (e.costos.lineasSinCreditoConfigurado ?? 0) > 0) {
    adv.push(`${e.costos.lineasSinCreditoConfigurado} línea(s) de costo no tienen acreditabilidad registrada: su crédito proyectado es 0 (no se asume que el IVA contenido sea acreditable). Defina en la configuración del escenario el % del IVA contenido que se proyecta acreditar.`);
  }

  // Administración (reglas invariables)
  const AI = v.aiActivo ? aplicarPct(pvb, v.ai) : new D(0);
  const AE = v.aeActivo ? aplicarPct(pvn, v.ae) : new D(0);
  paso('ADMINISTRACION', 'Administración interna', v.aiActivo ? `PV bruto ${s4(pvb)} × ${v.ai} %` : 'No aplica', AI);
  paso('ADMINISTRACION', 'Administración externa', v.aeActivo ? `PV neto ${s4(pvn)} × ${v.ae} %` : 'No aplica', AE);

  // Pólizas
  const polizas = e.polizas.map((pz) => calcularPoliza(pz, pvb, pvn, e.moneda, e.fechaReferencia));
  let POL = new D(0);
  for (const pz of polizas) {
    POL = POL.add(pz.costo);
    adv.push(...pz.advertencias);
    paso('POLIZA', `Póliza: ${pz.nombre}`, pz.activa ? pz.formula : 'Inactiva', new D(pz.costo));
  }

  // Conceptos adicionales
  const conceptos = (e.conceptos ?? []).filter((c) => c.activo !== false).map((c) => ({ nombre: c.nombre, clasificacion: c.clasificacion, importe: importeConcepto(c, pvb, pvn) }));
  const costosAd = conceptos.filter((c) => c.clasificacion === 'COSTO_DEFINITIVO').reduce((s, c) => s.add(c.importe), new D(0));
  const sumaClase = (k: ClasificacionConcepto) => conceptos.filter((c) => c.clasificacion === k).reduce((s, c) => s.add(c.importe), new D(0));
  const impuestosAd = sumaClase('IMPUESTO_DEFINITIVO');
  const retOtrasRec = sumaClase('RETENCION_RECUPERABLE');
  const retOtrasDef = sumaClase('RETENCION_DEFINITIVA');
  const DESC_CONCEPTO: Record<ClasificacionConcepto, [PasoCalculo['grupo'], string]> = {
    COSTO_DEFINITIVO: ['COSTO', 'Gasto definitivo adicional'],
    IMPUESTO_DEFINITIVO: ['IMPUESTO', 'Impuesto definitivo adicional'],
    RETENCION_RECUPERABLE: ['RETENCION', 'Otra retención recuperable: solo flujo'],
    RETENCION_DEFINITIVA: ['RETENCION', 'Otra retención definitiva: afecta la utilidad'],
  };
  for (const c of conceptos) paso(DESC_CONCEPTO[c.clasificacion][0], c.nombre, DESC_CONCEPTO[c.clasificacion][1], c.importe);

  // Retenciones
  let RI = new D(0);
  if (p.retencionIva.aplica) {
    const base = p.retencionIva.base === 'IVA_DEBITO' ? ivaD : p.retencionIva.base === 'PRECIO_VENTA_NETO' ? pvn : p.retencionIva.base === 'PRECIO_VENTA_BRUTO' ? pvb : noNeg(p.retencionIva.montoBase, 'Monto base de retención de IVA');
    RI = aplicarPct(base, v.ri);
    paso('RETENCION', 'Retención de IVA', `${NOMBRE_BASE[p.retencionIva.base]} ${s4(base)} × ${v.ri} %`, RI);
  }
  let RD = new D(0);
  if (p.retencionDncp.aplica) {
    const base = p.retencionDncp.base === 'PRECIO_VENTA_NETO' ? pvn : p.retencionDncp.base === 'PRECIO_VENTA_BRUTO' ? pvb : noNeg(p.retencionDncp.montoBase, 'Monto base de retención DNCP');
    RD = aplicarPct(base, v.rd);
    paso('RETENCION', 'Retención DNCP', `${NOMBRE_BASE[p.retencionDncp.base]} ${s4(base)} × ${v.rd} % (${p.retencionDncp.tratamiento === 'GASTO_DEFINITIVO' ? 'gasto definitivo' : 'recuperable: solo flujo'})`, RD);
  }
  let RR = new D(0);
  if (p.retencionRenta?.aplica) {
    const rr = p.retencionRenta;
    const base = rr.base === 'PRECIO_VENTA_NETO' ? pvn : rr.base === 'PRECIO_VENTA_BRUTO' ? pvb : noNeg(rr.montoBase, 'Monto base de retención de renta');
    RR = aplicarPct(base, v.rr);
    paso('RETENCION', 'Retención de renta', `${NOMBRE_BASE[rr.base]} ${s4(base)} × ${v.rr} % (imputable al impuesto a la renta)`, RR);
  }
  const dncpGasto = p.retencionDncp.tratamiento === 'GASTO_DEFINITIVO' ? RD : new D(0);
  const dncpRecuperable = RD.sub(dncpGasto);

  // Resultado económico
  const RAI = pvn.sub(C).sub(AI).sub(AE).sub(POL).sub(costosAd).sub(dncpGasto).sub(IPVN);
  paso('UTILIDAD', 'Utilidad antes de impuestos', `PV neto − costo económico (incluye ${hayInd ? 'indirectos e ' : ''}imprevistos) − adm. interna − adm. externa − pólizas − costos definitivos${IPVN.isZero() ? '' : ' − indirectos sobre el precio'}`, RAI);
  // Cascada (§7.1): margen de contribución y resultado después de indirectos (mismo resultado, otra lectura)
  const CDE = v.costoBruto.sub(v.credito);
  const IE = v.indirectos.sub(v.creditoIndirectos).add(IPVN);
  const MC = pvn.sub(CDE);
  const otrosCargos = v.reserva.add(AI).add(AE).add(POL).add(costosAd).add(dncpGasto);
  const RAntesInd = MC.sub(otrosCargos);
  paso('UTILIDAD', 'Margen de contribución', `PV neto − costos directos económicos (${s4(CDE)}: costo directo − su crédito fiscal proyectado)`, MC);
  if (hayInd) {
    paso('UTILIDAD', 'Resultado antes de gastos indirectos', 'Margen de contribución − imprevistos − administración − pólizas − otros cargos definitivos', RAntesInd);
    paso('UTILIDAD', 'Gastos indirectos económicos', `Gastos indirectos − su crédito fiscal proyectado${IPVN.isZero() ? '' : ' + indirectos sobre el precio'} (${escenario === 'DIRECTO' ? 'no integran la base del precio' : 'incorporados al precio'})`, IE);
    paso('UTILIDAD', 'Resultado después de gastos indirectos', 'Resultado antes de indirectos − gastos indirectos económicos', RAntesInd.sub(IE));
  }
  let BIR = new D(0);
  let IR = new D(0);
  let DED = new D(0);
  const noDeducible = e.costos.indirectos?.noDeducibleRenta ? noNeg(e.costos.indirectos.noDeducibleRenta, 'Gastos no deducibles') : new D(0);
  if (p.renta.aplica) {
    // Un gasto no deducible reduce la utilidad pero no la base del impuesto (solo con base = resultado)
    const sumaNoDed = p.renta.base === 'RESULTADO_ANTES_IMPUESTOS' ? noDeducible : new D(0);
    const base = (p.renta.base === 'RESULTADO_ANTES_IMPUESTOS' ? RAI : p.renta.base === 'PRECIO_VENTA_NETO' ? pvn : num(p.renta.montoBase, 'Monto base del impuesto a la renta')).add(sumaNoDed);
    DED = p.renta.deducciones ? noNeg(p.renta.deducciones, 'Deducciones del impuesto a la renta') : new D(0);
    const ajuste = p.renta.ajusteFiscal ? num(p.renta.ajusteFiscal, 'Ajuste fiscal') : new D(0);
    BIR = r4(base.add(ajuste).sub(DED));
    IR = aplicarPct(D.max(BIR, 0), v.renta);
    paso('IMPUESTO', 'Base imponible del impuesto a la renta', `${NOMBRE_BASE[p.renta.base]}${!sumaNoDed.isZero() ? ` + gastos no deducibles ${s4(sumaNoDed)}` : ''}${!ajuste.isZero() ? ` + ajuste ${s4(ajuste)}` : ''}${!DED.isZero() ? ` − deducciones ${s4(DED)}` : ''}`, BIR);
    paso('IMPUESTO', 'Impuesto a la renta proyectado', `max(0, base) × ${v.renta} %`, IR);
  }
  const UN = RAI.sub(IR).sub(impuestosAd).sub(retOtrasDef);
  paso('UTILIDAD', 'Utilidad neta proyectada', 'Utilidad antes de impuestos − impuesto a la renta − otros impuestos y retenciones definitivas (las retenciones recuperables no se restan)', UN);
  const ratio = (a: Dec, b: Dec) => (b.isZero() ? null : s4(a.div(b).mul(CIEN)));

  // Fiscal y flujo
  const ivaNeto = ivaD.sub(CRED);
  const posicion = ivaNeto.sub(RI);
  const ivaAPagar = D.max(posicion, 0);
  const saldoFavor = D.max(posicion.neg(), 0);
  // La retención de renta se imputa al impuesto proyectado; el excedente queda como saldo a favor (no es gasto).
  const rentaAPagar = D.max(IR.sub(RR), 0);
  const saldoRentaFavor = D.max(RR.sub(IR), 0);
  const totalRet = RI.add(RD).add(RR).add(retOtrasRec).add(retOtrasDef);
  const cobrado = pvb.sub(totalRet);
  const egresos = { proveedores: v.costoBruto, indirectos: indirectosTotal, imprevistos: v.reserva, administracion: AI.add(AE), polizas: POL, conceptos: costosAd.add(impuestosAd), ivaAPagar, impuestoRenta: rentaAPagar };
  const totalEgresos = Object.values(egresos).reduce((s, x) => s.add(x), new D(0));
  const flujoCaja = cobrado.sub(totalEgresos);
  const pendiente = saldoFavor.add(dncpRecuperable).add(saldoRentaFavor).add(retOtrasRec);
  paso('FLUJO', 'Importe efectivamente cobrado', 'PV bruto − retenciones (IVA, renta, DNCP y otras)', cobrado);
  paso('FLUJO', 'IVA a pagar', 'max(0, IVA débito − crédito fiscal proyectado − retención de IVA)', ivaAPagar);
  if (RR.gt(0)) paso('FLUJO', 'Impuesto a la renta a pagar', 'max(0, impuesto a la renta − retención de renta)', rentaAPagar);
  paso('FLUJO', 'Efectivo disponible proyectado', `Cobrado − (proveedores con IVA${indirectosTotal.isZero() ? '' : ' + gastos indirectos'}${v.reserva.isZero() ? '' : ' + imprevistos'} + administración + pólizas + otros + IVA a pagar + renta a pagar)`, flujoCaja);
  paso('FLUJO', 'Pendiente de recuperar', 'Saldo de IVA a favor + saldo de renta a favor + retenciones recuperables (DNCP y otras)', pendiente);
  const flujoMasPendiente = flujoCaja.add(pendiente);

  // En el escenario DIRECTO el objetivo (margen comercial) se mide sin indirectos y con su costo económico base
  const antesInd = utilidadSinIndirectos !== undefined;
  const UNcomp = antesInd ? utilidadSinIndirectos : UN;
  const objetivo = objetivoUtilidad(e, pvb, pvn, antesInd ? C.add(v.creditoIndirectos).sub(v.indirectos) : C);
  if (UNcomp.lt(objetivo)) {
    adv.push(`La utilidad neta proyectada${antesInd ? ' antes de gastos indirectos' : ''} (${s4(UNcomp)}) es inferior a la deseada (${s4(objetivo)}); diferencia ${s4(objetivo.sub(UNcomp))}.`);
  }
  if (antesInd) {
    adv.push(`Precio sobre costos directos: los gastos indirectos (${s4(indirectosTotal)}) no integran la base del precio y reducen la utilidad neta a ${s4(UN)}.`);
  }
  if (UN.lt(0)) adv.push('El escenario produce pérdida.');

  const otrosCostos = costosAd.add(dncpGasto);
  const costoTotal = v.costoAjustado.add(IPVN).add(AI).add(AE).add(POL).add(otrosCostos);
  const egresosOperativos = egresos.proveedores.add(egresos.indirectos).add(egresos.imprevistos).add(egresos.administracion).add(egresos.polizas).add(costosAd);

  return {
    moneda: e.moneda,
    precio: { bruto: s4(pvb), neto: s4(pvn), ivaDebito: s4(ivaD), tasaIva: s4(v.tasa) },
    costos: {
      costoProyecto: s4(v.costoBruto),
      gastosIndirectos: s4(indirectosTotal),
      costoBase: s4(v.costoBase.add(IPVN)),
      reservaImprevistos: s4(v.reserva),
      metodoImprevistos: metodo,
      costoAjustado: s4(v.costoAjustado.add(IPVN)),
      ivaIncluido: s4(IVA),
      ivaIndirectos: s4(v.ivaIndirectos),
      creditoFiscal: s4(CRED),
      creditoIndirectos: s4(v.creditoIndirectos),
      ivaNoRecuperable: s4(IVA.sub(CRED)),
      costoEconomico: s4(C.add(IPVN)),
      tratamientoCredito: v.tratamientoCredito,
    },
    indirectos: hayInd
      ? {
          importe: s4(indirectosTotal),
          sobrePrecioNeto: s4(IPVN),
          excluidoPorAdministracion: s4(new D(e.costos.indirectos?.excluidoPorAdministracion || 0)),
          porcentajeSobreCostoDirecto: ratio(indirectosTotal, v.costoBruto),
          porcentajeSobreCostoEconomico: ratio(indirectosTotal, C.add(IPVN)),
          porcentajeSobrePrecioNeto: ratio(indirectosTotal, pvn),
        }
      : null,
    administracion: {
      interna: { activo: v.aiActivo, porcentaje: v.ai.toString(), base: BASE_ADMIN_INTERNO, baseUtilizada: s4(pvb), importe: s4(AI) },
      externa: { activo: v.aeActivo, porcentaje: v.ae.toString(), base: BASE_ADMIN_EXTERNO, baseUtilizada: s4(pvn), importe: s4(AE) },
    },
    polizas,
    costoPolizas: s4(POL),
    conceptos: conceptos.map((c) => ({ ...c, importe: s4(c.importe) })),
    resultados: {
      ingresosNetos: s4(pvn),
      costosDefinitivosAdicionales: s4(costosAd),
      retencionDncpComoGasto: s4(dncpGasto),
      utilidadAntesImpuestos: s4(RAI),
      baseImponibleRenta: s4(BIR),
      impuestoRenta: s4(IR),
      impuestosDefinitivosAdicionales: s4(impuestosAd),
      impuestosDefinitivos: s4(IR.add(impuestosAd).add(retOtrasDef)),
      deduccionesRenta: s4(DED),
      retencionesDefinitivas: s4(retOtrasDef),
      utilidadNeta: s4(UN),
      margenNeto: ratio(UN, pvn),
      margenSobrePrecioBruto: ratio(UN, pvb),
      rentabilidadSobreCosto: ratio(UN, C),
    },
    fiscal: {
      ivaDebito: s4(ivaD),
      ivaCredito: s4(CRED),
      ivaNeto: s4(ivaNeto),
      retencionIva: s4(RI),
      retencionDncp: s4(RD),
      posicionIva: s4(posicion),
      ivaAPagar: s4(ivaAPagar),
      saldoIvaAFavor: s4(saldoFavor),
      baseImponibleRenta: s4(BIR),
      impuestoRenta: s4(IR),
      retencionRenta: s4(RR),
      rentaAPagar: s4(rentaAPagar),
      saldoRentaAFavor: s4(saldoRentaFavor),
      otrasRetencionesRecuperables: s4(retOtrasRec),
      otrasRetencionesDefinitivas: s4(retOtrasDef),
    },
    flujo: {
      precioFacturado: s4(pvb),
      importeACobrar: s4(pvb),
      importeCobrado: s4(cobrado),
      retenciones: { iva: s4(RI), renta: s4(RR), dncp: s4(RD), otras: s4(retOtrasRec.add(retOtrasDef)), total: s4(totalRet) },
      egresos: {
        proveedores: s4(egresos.proveedores),
        indirectos: s4(egresos.indirectos),
        imprevistos: s4(egresos.imprevistos),
        administracion: s4(egresos.administracion),
        polizas: s4(egresos.polizas),
        conceptos: s4(egresos.conceptos),
        ivaAPagar: s4(egresos.ivaAPagar),
        impuestoRenta: s4(egresos.impuestoRenta),
      },
      totalEgresos: s4(totalEgresos),
      impuestosYPagos: s4(ivaAPagar.add(rentaAPagar).add(impuestosAd)),
      flujoCaja: s4(flujoCaja),
      retencionesPendientes: s4(dncpRecuperable.add(retOtrasRec)),
      creditosFiscalesPendientes: s4(saldoFavor.add(saldoRentaFavor)),
      pendienteRecuperar: s4(pendiente),
      conciliacion: { utilidadNeta: s4(UN), flujoMasPendiente: s4(flujoMasPendiente), diferencia: s4(flujoMasPendiente.sub(UN)) },
    },
    objetivo: {
      criterio: p.utilidad.criterio,
      porcentaje: p.utilidad.criterio === 'UTILIDAD_ABSOLUTA' ? null : (p.utilidad.porcentaje ?? null),
      utilidadObjetivo: s4(objetivo),
      cumple: UNcomp.gte(objetivo),
      diferencia: s4(UNcomp.sub(objetivo)),
      base: antesInd ? 'ANTES_DE_INDIRECTOS' : 'DESPUES_DE_INDIRECTOS',
      utilidadComparada: s4(UNcomp),
    },
    escenario: { tipo: escenario, indirectosEnPrecio: escenario === 'INTEGRAL' && hayInd },
    cascada: {
      precioNeto: s4(pvn),
      costosDirectosEconomicos: s4(CDE),
      margenContribucion: s4(MC),
      margenContribucionPct: ratio(MC, pvn),
      otrosCargos: s4(otrosCargos),
      resultadoAntesIndirectos: s4(RAntesInd),
      gastosIndirectosEconomicos: s4(IE),
      resultadoDespuesIndirectos: s4(RAI),
      utilidadNeta: s4(UN),
      utilidadNetaPct: ratio(UN, pvn),
    },
    resumen: {
      costoTotal: s4(costoTotal),
      desglose: { costoDirecto: s4(v.costoBruto), gastosIndirectos: s4(indirectosTotal), reserva: s4(v.reserva), administracion: s4(AI.add(AE)), polizas: s4(POL), otrosCostos: s4(otrosCostos) },
      egresosOperativos: s4(egresosOperativos),
    },
    pasos,
    advertencias: adv,
  };
}

// ------------------------------------------------------------------ resolución del precio
export interface Resolucion {
  precioBruto: string;
  metodo: 'DIRECTO' | 'NUMERICO';
  iteraciones: number;
  /** f(PVB) = utilidad neta − objetivo, en el precio final (≥ 0). */
  error: string;
}

const MAX_ITER = 200;

/**
 * Precio de venta bruto mínimo (redondeado hacia arriba a la unidad de la moneda) con el que la
 * utilidad neta alcanza el objetivo. `objetivoFijo` permite resolver otro objetivo (p. ej. 0 = equilibrio).
 */
export function resolverPrecio(e: EntradaAnalisis, objetivoFijo?: string): Resolucion {
  // Escenario DIRECTO: el precio objetivo se forma sin los indirectos (no se agregan a la base del precio). El
  // equilibrio (objetivo fijo) siempre considera los indirectos: es el precio mínimo real.
  if (objetivoFijo === undefined && escenarioDe(e) === 'DIRECTO' && e.costos.indirectos) return resolverPrecio(sinIndirectos(e));
  const v = validar(e);
  const unidad = unidadMinima(e.moneda);
  const f = (pvb: Dec): Dec => {
    const r = calcular(e, v, pvb);
    const obj = objetivoFijo !== undefined ? new D(objetivoFijo) : new D(r.objetivo.utilidadObjetivo);
    return new D(r.resultados.utilidadNeta).sub(obj);
  };

  // Acotar: duplicar hasta que f > 0
  let hi = D.max(v.costoEconomico.mul(2), 1);
  let fhi = f(hi);
  let k = 0;
  while (fhi.lte(0) && k < MAX_ITER) {
    hi = hi.mul(2);
    fhi = f(hi);
    k++;
  }
  const f2 = f(hi.mul(2));
  const pendiente = f2.sub(fhi).div(hi);
  if (fhi.lte(0) || pendiente.lte(0)) {
    throw new ErrorFinanciero(explicarImposible(e, v), 'ESCENARIO_IMPOSIBLE');
  }

  // 1) Resolución directa (tramo lineal)
  let metodo: Resolucion['metodo'] = 'DIRECTO';
  let iter = 0;
  let candidato = D.max(hi.sub(fhi.div(pendiente)), 0);
  const tolerancia = unidad;
  if (f(candidato).abs().gt(tolerancia)) {
    // 2) Respaldo numérico: bisección
    metodo = 'NUMERICO';
    let lo = new D(0);
    let alto = hi;
    if (f(lo).gte(0)) alto = lo;
    while (alto.sub(lo).gt(unidad) && iter < MAX_ITER) {
      const medio = lo.add(alto).div(2);
      if (f(medio).gte(0)) alto = medio;
      else lo = medio;
      iter++;
    }
    if (iter >= MAX_ITER) throw new ErrorFinanciero('El cálculo del precio no convergió dentro del límite de iteraciones', 'SIN_CONVERGENCIA');
    candidato = alto;
  }

  // Redondeo hacia arriba a la unidad de la moneda y ajuste fino para garantizar UN ≥ objetivo
  let pvb = candidato.div(unidad).ceil().mul(unidad);
  let ajuste = 0;
  while (f(pvb).lt(0) && ajuste < 1000) {
    pvb = pvb.add(unidad);
    ajuste++;
  }
  if (f(pvb).lt(0)) throw new ErrorFinanciero('No se encontró un precio que alcance la utilidad deseada', 'SIN_CONVERGENCIA');
  return { precioBruto: s4(pvb), metodo, iteraciones: iter + k, error: s4(f(pvb)) };
}

function explicarImposible(e: EntradaAnalisis, v: ParametrosValidados): string {
  const p = e.parametros;
  const partes = [
    v.aiActivo ? `adm. interna ${v.ai} % del precio bruto` : null,
    v.aeActivo ? `adm. externa ${v.ae} % del precio neto` : null,
    ...e.polizas.filter((x) => x.activa !== false && (x.modalidad === 'PCT_PRECIO_BRUTO' || x.modalidad === 'PCT_PRECIO_NETO')).map((x) => `póliza ${x.nombre}`),
    p.utilidad.criterio === 'UTILIDAD_ABSOLUTA' || p.utilidad.criterio === 'SOBRE_COSTO_ECONOMICO' ? null : `utilidad deseada ${p.utilidad.porcentaje} %`,
    p.renta.aplica ? `impuesto a la renta ${v.renta} %` : null,
    v.pctIndPvn.isZero() ? null : `gastos indirectos ${v.pctIndPvn} % del precio neto`,
  ].filter(Boolean);
  return `Escenario imposible: con ${partes.join(', ')}, cada guaraní adicional de precio no aumenta la utilidad lo suficiente para alcanzar el objetivo (los porcentajes sobre el precio más la utilidad deseada igualan o superan el 100 % del precio neto). Reduzca los porcentajes o la utilidad deseada.`;
}

// ------------------------------------------------------------------ análisis completo
export interface EntradaModo {
  modo: ModoAnalisis;
  presupuesto?: string | null;
  presupuestoIncluyeIva?: boolean;
}

export interface ResultadoCompleto extends ResultadoAnalisis {
  modo: ModoAnalisis;
  resolucion: Resolucion | null;
  negociacion: {
    presupuestoBruto: string | null;
    precioMinimoAceptable: string | null;
    precioObjetivo: string | null;
    reduccionMaximaAdmisible: string | null;
    margenNegociacion: string | null;
  };
}

export function calcularAnalisis(e: EntradaAnalisis, m: EntradaModo): ResultadoCompleto {
  const v = validar(e);
  const tryResolver = (obj?: string): Resolucion | null => {
    try {
      return resolverPrecio(e, obj);
    } catch (err) {
      if (err instanceof ErrorFinanciero && (err.codigo === 'ESCENARIO_IMPOSIBLE' || err.codigo === 'SIN_CONVERGENCIA')) return null;
      throw err;
    }
  };
  if (m.modo === 'UTILIDAD_DESEADA') {
    const res = resolverPrecio(e);
    const r = calcularEscenario(e, v, new D(res.precioBruto));
    const minimo = tryResolver('0');
    return {
      ...r,
      modo: m.modo,
      resolucion: res,
      negociacion: { presupuestoBruto: null, precioMinimoAceptable: minimo?.precioBruto ?? null, precioObjetivo: res.precioBruto, reduccionMaximaAdmisible: null, margenNegociacion: null },
    };
  }
  const presupuesto = noNeg(m.presupuesto, 'Presupuesto del cliente');
  if (presupuesto.isZero()) throw new ErrorFinanciero('El presupuesto del cliente debe ser mayor a cero', 'PRESUPUESTO_INVALIDO');
  const incluyeIva = m.presupuestoIncluyeIva !== false;
  const pvb = incluyeIva ? presupuesto : r4(presupuesto.mul(new D(1).add(v.tasa.div(CIEN))));
  const r = calcularEscenario(e, v, pvb);
  const objetivo = tryResolver();
  const minimo = tryResolver('0');
  if (!objetivo) r.advertencias.push('No existe un precio que alcance la utilidad deseada con estos parámetros.');
  return {
    ...r,
    modo: m.modo,
    resolucion: null,
    negociacion: {
      presupuestoBruto: s4(pvb),
      precioMinimoAceptable: minimo?.precioBruto ?? null,
      precioObjetivo: objetivo?.precioBruto ?? null,
      reduccionMaximaAdmisible: objetivo ? s4(D.max(pvb.sub(objetivo.precioBruto), 0)) : null,
      margenNegociacion: minimo ? s4(pvb.sub(minimo.precioBruto)) : null,
    },
  };
}

// ------------------------------------------------------------------ comparación de escenarios (§7.3)
export interface LadoComparacion {
  escenario: EscenarioPrecio;
  costosDirectos: string;
  gastosIndirectos: string;
  /** INFORMATIVO (no integran el precio) o INCORPORADO (el precio los recupera). */
  tratamientoIndirectos: 'INFORMATIVO' | 'INCORPORADO';
  /** Precio requerido para el objetivo (null si no existe uno que lo alcance). */
  precioNetoRequerido: string | null;
  precioBrutoRequerido: string | null;
  /** Indicadores al precio del análisis (el requerido en «utilidad deseada»; el presupuesto en «presupuesto»). */
  precioNeto: string;
  precioBruto: string;
  margenContribucion: string;
  resultadoDespuesIndirectos: string;
  utilidadNeta: string;
  utilidadNetaPct: string | null;
  efectivoDisponible: string;
}

export interface ComparacionEscenarios {
  directo: LadoComparacion;
  integral: LadoComparacion;
  /** Precio bruto requerido integral − directo (cuánto cambia el precio al incorporar los indirectos). */
  diferenciaPrecioBruto: string | null;
  diferenciaPrecioNeto: string | null;
  diferenciaPrecioPct: string | null;
}

/** Calcula el mismo análisis en ambos escenarios (misma configuración, mismos costos) y los compara. */
export function compararEscenarios(e: EntradaAnalisis, m: EntradaModo): ComparacionEscenarios {
  const lado = (esc: EscenarioPrecio): LadoComparacion => {
    const ee: EntradaAnalisis = { ...e, parametros: { ...e.parametros, escenarioPrecio: esc } };
    const r = calcularAnalisis(ee, m);
    const requerido = m.modo === 'UTILIDAD_DESEADA' ? r.precio.bruto : r.negociacion.precioObjetivo;
    const tasa = new D(1).add(new D(r.precio.tasaIva).div(CIEN));
    return {
      escenario: esc,
      costosDirectos: r.costos.costoProyecto,
      gastosIndirectos: r.costos.gastosIndirectos,
      tratamientoIndirectos: esc === 'INTEGRAL' ? 'INCORPORADO' : 'INFORMATIVO',
      precioBrutoRequerido: requerido,
      precioNetoRequerido: requerido === null ? null : s4(r4(new D(requerido).div(tasa))),
      precioNeto: r.precio.neto,
      precioBruto: r.precio.bruto,
      margenContribucion: r.cascada.margenContribucion,
      resultadoDespuesIndirectos: r.cascada.resultadoDespuesIndirectos,
      utilidadNeta: r.resultados.utilidadNeta,
      utilidadNetaPct: r.cascada.utilidadNetaPct,
      efectivoDisponible: r.flujo.flujoCaja,
    };
  };
  const directo = lado('DIRECTO');
  const integral = lado('INTEGRAL');
  const dif = (a: string | null, b: string | null) => (a === null || b === null ? null : s4(new D(a).sub(b)));
  const difBruto = dif(integral.precioBrutoRequerido, directo.precioBrutoRequerido);
  return {
    directo,
    integral,
    diferenciaPrecioBruto: difBruto,
    diferenciaPrecioNeto: dif(integral.precioNetoRequerido, directo.precioNetoRequerido),
    diferenciaPrecioPct:
      difBruto === null || directo.precioBrutoRequerido === null || new D(directo.precioBrutoRequerido).isZero()
        ? null
        : s4(new D(difBruto).div(directo.precioBrutoRequerido).mul(CIEN)),
  };
}

// ------------------------------------------------------------------ imprevistos y matriz de riesgos
export interface RiesgoEntrada {
  nombre: string;
  probabilidad: string;
  tipoImpacto: TipoImpactoRiesgo;
  importeImpacto?: string | null;
  monedaImpacto?: string | null;
  porcentajeImpacto?: string | null;
  baseAfectada: BaseRiesgo;
  codigoItem?: string | null;
  estado?: EstadoRiesgo;
}

/** Bases afectables (en la moneda del análisis). Los ítems se identifican por su código. */
export interface BasesRiesgo {
  COSTO_DIRECTO: string;
  BIENES: string;
  SERVICIOS: string;
  OTROS_COSTOS: string;
  IMPORTADOS: string;
  items: Record<string, string>;
}

export interface EntradaImprevistos {
  metodo: MetodoImprevistos;
  /** % sobre el costo directo (modalidad PORCENTAJE). */
  porcentaje?: string | null;
  moneda: string;
  /** PYG por 1 USD, para convertir impactos fijos expresados en otra moneda. */
  tipoCambio: string;
  bases: BasesRiesgo;
  riesgos: RiesgoEntrada[];
  /** Reserva modificada manualmente (null = se usa la calculada). */
  reservaAjustada?: string | null;
}

export interface ResultadoImprevistos {
  metodo: MetodoImprevistos;
  costoDirecto: string;
  riesgos: { nombre: string; activo: boolean; base: string | null; impacto: string; exposicion: string; formula: string }[];
  /** Σ exposiciones de los riesgos activos (reserva recomendada por la matriz). */
  exposicionTotal: string;
  /** Exposición total / costo directo × 100. */
  porcentajeEquivalenteMatriz: string | null;
  /** Reserva según el método activo, antes de un ajuste manual. */
  reservaCalculada: string;
  ajusteManual: string | null;
  /** Reserva aplicada al costo (calculada o ajustada). */
  reserva: string;
  porcentajeAplicado: string | null;
  costoAjustado: string;
}

/**
 * Reserva de contingencia. La base es EXCLUSIVAMENTE el costo directo (o la parte afectada de él): nunca la
 * administración, los impuestos ni el precio. El porcentaje manual y la matriz son alternativas: solo se aplica el
 * método activo (no se suman).
 */
export function calcularImprevistos(e: EntradaImprevistos): ResultadoImprevistos {
  const costoDirecto = noNeg(e.bases.COSTO_DIRECTO, 'costo directo');
  const riesgos = e.riesgos.map((r) => {
    const activo = (r.estado ?? 'ACTIVO') === 'ACTIVO';
    const prob = pct(r.probabilidad, `Probabilidad (${r.nombre})`);
    let impacto: Dec;
    let base: Dec | null = null;
    let formula: string;
    if (r.tipoImpacto === 'IMPORTE_FIJO') {
      const de = r.monedaImpacto || e.moneda;
      impacto = r4(new D(convertirMoneda(noNeg(r.importeImpacto, `Impacto (${r.nombre})`).toString(), de, e.moneda, e.tipoCambio)));
      formula = `${prob} % × impacto ${s4(impacto)}${de !== e.moneda ? ` (${r.importeImpacto} ${de} × TC ${e.tipoCambio})` : ''}`;
    } else {
      const clave = r.baseAfectada;
      const valorBase = clave === 'ITEM' ? e.bases.items[r.codigoItem ?? ''] : e.bases[clave];
      if (valorBase === undefined) throw new ErrorFinanciero(`El riesgo "${r.nombre}" afecta a un ítem que no existe en la planilla (${r.codigoItem})`, 'RIESGO_BASE_INVALIDA');
      base = noNeg(valorBase, `Base (${r.nombre})`);
      const v = pct(r.porcentajeImpacto, `Variación (${r.nombre})`);
      impacto = aplicarPct(base, v);
      formula = `${prob} % × (base ${s4(base)} × ${v} %)`;
    }
    const exposicion = aplicarPct(impacto, prob);
    return { nombre: r.nombre, activo, base: base ? s4(base) : null, impacto: s4(impacto), exposicion: s4(exposicion), formula, _exp: activo ? exposicion : new D(0) };
  });
  const exposicionTotal = riesgos.reduce((s, r) => s.add(r._exp), new D(0));
  let calculada: Dec;
  if (e.metodo === 'PORCENTAJE') calculada = aplicarPct(costoDirecto, pct(e.porcentaje ?? '0', 'Porcentaje de imprevistos'));
  else if (e.metodo === 'MATRIZ_RIESGOS') calculada = r4(exposicionTotal);
  else calculada = new D(0);
  const ajustada = e.metodo !== 'NINGUNO' && e.reservaAjustada !== null && e.reservaAjustada !== undefined && e.reservaAjustada !== '' ? noNeg(e.reservaAjustada, 'Reserva ajustada') : null;
  const reserva = ajustada ?? calculada;
  const ratio = (a: Dec) => (costoDirecto.isZero() ? null : s4(a.div(costoDirecto).mul(CIEN)));
  return {
    metodo: e.metodo,
    costoDirecto: s4(costoDirecto),
    riesgos: riesgos.map(({ _exp, ...r }) => r),
    exposicionTotal: s4(exposicionTotal),
    porcentajeEquivalenteMatriz: ratio(exposicionTotal),
    reservaCalculada: s4(calculada),
    ajusteManual: ajustada ? s4(ajustada.sub(calculada)) : null,
    reserva: s4(reserva),
    porcentajeAplicado: ratio(reserva),
    costoAjustado: s4(costoDirecto.add(reserva)),
  };
}
