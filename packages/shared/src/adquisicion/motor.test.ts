/**
 * Pruebas del costo de adquisición (casos obligatorios 1, 2, 3, 4 y 8 del requerimiento).
 * Cada valor esperado se calculó a mano; la cuenta figura junto a la aserción.
 */
import Decimal from 'decimal.js';
import { describe, expect, it } from 'vitest';
import {
  type AlternativaAdquisicionInput,
  calcularCostoAdquisicion,
  type ConceptoAdquisicionInput,
  ErrorAdquisicion,
  evaluarFormula,
  type TratamientoIvaInput,
} from './motor';

const SIN_IVA: TratamientoIvaInput = { condicion: 'NO_GRAVADO', tasa: '0', modo: 'INCLUIDO', acreditabilidad: 'NO_ACREDITABLE' };
const IVA10_INCL = (acreditabilidad: TratamientoIvaInput['acreditabilidad'] = 'TOTAL', porcentajeAcreditable?: string): TratamientoIvaInput => ({
  condicion: 'GRAVADO',
  tasa: '10',
  modo: 'INCLUIDO',
  acreditabilidad,
  porcentajeAcreditable,
});
const manual = (categoria: ConceptoAdquisicionInput['categoria'], importe: string, extra: Partial<ConceptoAdquisicionInput> = {}): ConceptoAdquisicionInput => ({
  descripcion: categoria,
  categoria,
  tipoCalculo: 'IMPORTE_MANUAL',
  importe,
  moneda: 'USD',
  iva: SIN_IVA,
  estado: 'CONFIRMADO',
  ...extra,
});
const alternativa = (p: Partial<AlternativaAdquisicionInput>): AlternativaAdquisicionInput => ({
  moneda: 'USD',
  precioOrigen: '90',
  ivaPrecio: SIN_IVA,
  metodo: 'DETALLADO',
  conceptos: [],
  ...p,
});
/** Caso 3: conceptos reales de una compra EXW Miami (todos independientes). */
const DETALLE_EXW = (transporte = '8'): ConceptoAdquisicionInput[] => [
  manual('TRANSPORTE_INTERNACIONAL', transporte),
  manual('SEGURO_INTERNACIONAL', '2'),
  manual('DESPACHO_ADUANERO', '5'),
  manual('ARANCELES', '6'),
  manual('IVA_IMPORTACION', '10.5', { iva: { ...SIN_IVA, acreditabilidad: 'TOTAL' } }),
];

describe('Caso 1 — compra a distribuidor local, USD 100 con IVA incluido', () => {
  it('no agrega importación ni IVA: costo total bruto 100', () => {
    const r = calcularCostoAdquisicion(alternativa({ precioOrigen: '100', ivaPrecio: IVA10_INCL('TOTAL') }));
    expect(r.precioOrigen).toBe('100.000000');
    expect(r.totalAdicionales).toBe('0.000000');
    expect(r.costoTotalBruto).toBe('100.000000');
    // IVA contenido = 100 − 100 / 1,10 = 9,090909 (se desglosa, no se suma)
    expect(r.ivaContenido).toBe('9.090909');
    expect(r.ivaAdicional).toBe('0.000000');
    expect(r.creditoReconocido).toBe('9.090909');
    expect(r.costoEconomico).toBe('90.909091');
    expect(r.estadoCosto).toBe('CONFIRMADO');
  });
  it('con IVA no acreditable el costo económico es el bruto', () => {
    const r = calcularCostoAdquisicion(alternativa({ precioOrigen: '100', ivaPrecio: IVA10_INCL('NO_ACREDITABLE') }));
    expect(r.creditoReconocido).toBe('0.000000');
    expect(r.costoEconomico).toBe('100.000000');
  });
  it('sin acreditabilidad (ya no se pide en la adquisición): crédito 0, sin advertencia; el IVA contenido se conserva para el análisis', () => {
    const r = calcularCostoAdquisicion(alternativa({ precioOrigen: '100', ivaPrecio: IVA10_INCL('NO_DEFINIDA') }));
    expect(r.creditoReconocido).toBe('0.000000');
    expect(r.advertencias).toEqual([]);
    // Nueva especificación, caso 1: base imponible 90,91 · IVA contenido 9,09 · costo bruto 100 · sin importación
    expect(r.precio.importe).toBe('100.000000');
    expect(new Decimal(r.precio.importe).sub(r.ivaContenido).toFixed(2)).toBe('90.91');
    expect(new Decimal(r.ivaContenido).toFixed(2)).toBe('9.09');
    expect(r.costoTotalBruto).toBe('100.000000');
    expect(r.totalAdicionales).toBe('0.000000');
  });
  it('IVA adicional (precio sin IVA): se suma una sola vez', () => {
    const r = calcularCostoAdquisicion(alternativa({ precioOrigen: '100', ivaPrecio: { ...IVA10_INCL('TOTAL'), modo: 'ADICIONAL' } }));
    expect(r.ivaAdicional).toBe('10.000000'); // 100 × 10 %
    expect(r.ivaContenido).toBe('0.000000');
    expect(r.costoTotalBruto).toBe('110.000000');
    expect(r.costoEconomico).toBe('100.000000');
  });
});

describe('Caso 2 — EXW Miami USD 90 con estimación del 35 %', () => {
  const r = calcularCostoAdquisicion(alternativa({ metodo: 'ESTIMACION_PORCENTUAL', porcentajeEstimacion: '35' }));
  it('adicional estimado 31,50 y total 121,50', () => {
    expect(r.precioOrigen).toBe('90.000000');
    expect(r.estimacion).toEqual({ activa: true, tipo: 'PORCENTAJE', porcentaje: '35', importe: '31.500000', diferenciaConDetalle: null }); // 90 × 35 %
    expect(r.totalAdicionales).toBe('31.500000');
    expect(r.costoTotalBruto).toBe('121.500000');
  });
  it('queda identificado como estimación (estado y advertencia) y sin crédito fiscal', () => {
    expect(r.estadoCosto).toBe('ESTIMADO');
    expect(r.importeEstimado).toBe('31.500000');
    expect(r.porGrupo.ESTIMACION).toBe('31.500000');
    expect(r.creditoReconocido).toBe('0.000000');
    expect(r.advertencias.join(' ')).toMatch(/no una tasa legal/);
  });
  it('el porcentaje es editable (20 % → 18)', () => {
    expect(calcularCostoAdquisicion(alternativa({ metodo: 'ESTIMACION_PORCENTUAL', porcentajeEstimacion: '20' })).costoTotalBruto).toBe('108.000000');
  });
  it('la estimación exige porcentaje', () => {
    expect(() => calcularCostoAdquisicion(alternativa({ metodo: 'ESTIMACION_PORCENTUAL' }))).toThrow(ErrorAdquisicion);
  });
});

describe('Caso 3 — EXW Miami con costos detallados', () => {
  const r = calcularCostoAdquisicion(alternativa({ conceptos: DETALLE_EXW() }));
  it('costo total bruto 121,50 = 90 + 8 + 2 + 5 + 6 + 10,50', () => {
    expect(r.totalAdicionales).toBe('31.500000');
    expect(r.costoTotalBruto).toBe('121.500000');
  });
  it('agrupa transporte y seguro, nacionalización y aranceles e impuestos', () => {
    expect(r.porGrupo.TRANSPORTE_SEGURO).toBe('10.000000');
    expect(r.porGrupo.NACIONALIZACION).toBe('5.000000');
    expect(r.porGrupo.ARANCELES_IMPUESTOS).toBe('16.500000'); // 6 + 10,5
  });
  it('el IVA de importación es IVA contenido; acreditable total → costo económico 111', () => {
    expect(r.ivaContenido).toBe('10.500000');
    expect(r.creditoReconocido).toBe('10.500000');
    expect(r.costoEconomico).toBe('111.000000');
    expect(r.estadoCosto).toBe('CONFIRMADO');
  });
});

describe('Caso 4 — sustitución de la estimación por los costos reales', () => {
  const conceptos = DETALLE_EXW('10'); // costos reales: transporte 10 → detalle 33,50
  it('con estimación activa los conceptos cargados NO se suman', () => {
    const r = calcularCostoAdquisicion(alternativa({ metodo: 'ESTIMACION_PORCENTUAL', porcentajeEstimacion: '35', conceptos }));
    expect(r.costoTotalBruto).toBe('121.500000'); // 90 + 31,50, no 90 + 31,50 + 33,50
    expect(r.conceptos.every((c) => !c.computado && c.motivoNoComputado === 'Cubierto por la estimación')).toBe(true);
  });
  it('al pasar a detallado, el detalle reemplaza la estimación (que queda como referencia)', () => {
    const r = calcularCostoAdquisicion(alternativa({ metodo: 'DETALLADO', porcentajeEstimacion: '35', conceptos }));
    expect(r.costoTotalBruto).toBe('123.500000'); // 90 + 33,50
    expect(r.estimacion).toEqual({ activa: false, tipo: 'PORCENTAJE', porcentaje: '35', importe: '31.500000', diferenciaConDetalle: '2.000000' });
    expect(r.porGrupo.ESTIMACION).toBe('0.000000');
    expect(r.estadoCosto).toBe('CONFIRMADO');
  });
});

describe('Estimación por importe fijo (nueva especificación §3.3)', () => {
  const conceptos: ConceptoAdquisicionInput[] = [
    { descripcion: 'Flete', categoria: 'TRANSPORTE_INTERNACIONAL', tipoCalculo: 'IMPORTE_MANUAL', moneda: 'USD', importe: '20', iva: SIN_IVA, estado: 'CONFIRMADO' },
  ];
  it('USD 90 + importe fijo estimado USD 25 = 115; el detalle cargado no se suma', () => {
    const r = calcularCostoAdquisicion(alternativa({ metodo: 'ESTIMACION_IMPORTE_FIJO', importeEstimacion: '25', conceptos }));
    expect(r.totalAdicionales).toBe('25.000000');
    expect(r.costoTotalBruto).toBe('115.000000');
    expect(r.estimacion).toMatchObject({ activa: true, tipo: 'IMPORTE_FIJO', importe: '25.000000' });
    expect(r.conceptos[0].computado).toBe(false);
    expect(r.estadoCosto).toBe('ESTIMADO');
    expect(r.importeEstimado).toBe('25.000000');
  });
  it('sin importe: error claro', () => {
    expect(() => calcularCostoAdquisicion(alternativa({ metodo: 'ESTIMACION_IMPORTE_FIJO', conceptos: [] }))).toThrow(/importe estimado/);
  });
  it('importe negativo: rechazado', () => {
    expect(() => calcularCostoAdquisicion(alternativa({ metodo: 'ESTIMACION_IMPORTE_FIJO', importeEstimacion: '-1', conceptos: [] }))).toThrow();
  });
});

describe('Caso 8 — crédito fiscal total, parcial y no acreditable', () => {
  const r = calcularCostoAdquisicion(
    alternativa({
      precioOrigen: '110',
      ivaPrecio: IVA10_INCL('TOTAL'), // IVA 10 → crédito 10
      conceptos: [
        manual('TRANSPORTE_LOCAL', '22', { iva: IVA10_INCL('PARCIAL', '50') }), // IVA 2 → crédito 1
        manual('OTROS_GASTOS', '11', { iva: IVA10_INCL('NO_ACREDITABLE') }), // IVA 1 → crédito 0
      ],
    }),
  );
  it('el costo económico descuenta solo el crédito reconocido', () => {
    expect(r.costoTotalBruto).toBe('143.000000');
    expect(r.ivaContenido).toBe('13.000000');
    expect(r.creditoReconocido).toBe('11.000000');
    expect(r.costoEconomico).toBe('132.000000');
  });
  it('acreditabilidad parcial exige porcentaje', () => {
    expect(() => calcularCostoAdquisicion(alternativa({ precioOrigen: '10', ivaPrecio: IVA10_INCL('PARCIAL') }))).toThrow(/acreditable/);
  });
});

describe('Bases, fórmulas, monedas y estados', () => {
  it('porcentaje sobre valor CIF: 5 % × (90 + 8 + 2) = 5', () => {
    const r = calcularCostoAdquisicion(
      alternativa({ conceptos: [manual('TRANSPORTE_INTERNACIONAL', '8'), manual('SEGURO_INTERNACIONAL', '2'), { ...manual('ARANCELES', '0'), tipoCalculo: 'PORCENTAJE_BASE', base: 'VALOR_CIF', porcentaje: '5', importe: null }] }),
    );
    expect(r.conceptos[2].importe).toBe('5.000000');
  });
  it('las bases solo consideran conceptos anteriores (sin circularidad)', () => {
    const r = calcularCostoAdquisicion(
      alternativa({ conceptos: [{ ...manual('ARANCELES', '0'), tipoCalculo: 'PORCENTAJE_BASE', base: 'VALOR_CIF', porcentaje: '5', importe: null }, manual('TRANSPORTE_INTERNACIONAL', '8')] }),
    );
    expect(r.conceptos[0].importe).toBe('4.500000'); // CIF aún = 90
  });
  it('fórmula: IVA de importación = 10 % del valor en aduana (CIF + aranceles) = 10,6', () => {
    const r = calcularCostoAdquisicion(
      alternativa({
        conceptos: [...DETALLE_EXW().slice(0, 4), { ...manual('IVA_IMPORTACION', '0'), tipoCalculo: 'FORMULA', formula: 'ADUANA * 10 / 100', importe: null, iva: { ...SIN_IVA, acreditabilidad: 'TOTAL' } }],
      }),
    );
    expect(r.conceptos[4].importe).toBe('10.600000'); // (90 + 8 + 2 + 6) × 10 %
    expect(r.costoTotalBruto).toBe('121.600000');
  });
  it('el evaluador de fórmulas rechaza código y variables desconocidas', () => {
    const v = { ORIGEN: '90', TRANSPORTE: '0', SEGURO: '0', CIF: '90', ARANCELES: '0', TASAS: '0', ADUANA: '90', ACUMULADO: '90' };
    expect(evaluarFormula('(ORIGEN + 10) * 2 - 0.5', v).toString()).toBe('199.5');
    expect(() => evaluarFormula('process.exit(1)', v)).toThrow(/no es un número ni una variable/);
    expect(() => evaluarFormula('ORIGEN / 0', v)).toThrow(/división por cero/);
    expect(() => evaluarFormula('(ORIGEN', v)).toThrow(/paréntesis/);
  });
  it('concepto en guaraníes convertido con su tipo de cambio: ₲ 73.000 / 7.300 = USD 10', () => {
    const r = calcularCostoAdquisicion(alternativa({ conceptos: [manual('DESPACHO_ADUANERO', '73000', { moneda: 'PYG', tipoCambio: '7300' })] }));
    expect(r.conceptos[0].importe).toBe('10.000000');
    expect(() => calcularCostoAdquisicion(alternativa({ conceptos: [manual('DESPACHO_ADUANERO', '73000', { moneda: 'PYG' })] }))).toThrow(/tipo de cambio/);
  });
  it('descartados e informativos no suman; estimados marcan el costo como estimado', () => {
    const r = calcularCostoAdquisicion(
      alternativa({
        conceptos: [
          manual('TRANSPORTE_INTERNACIONAL', '8', { estado: 'ESTIMADO' }),
          manual('SEGURO_INTERNACIONAL', '2', { estado: 'DESCARTADO' }),
          manual('OTROS_GASTOS', '50', { tipoCalculo: 'INFORMATIVO' }),
        ],
      }),
    );
    expect(r.costoTotalBruto).toBe('98.000000');
    expect(r.importeEstimado).toBe('8.000000');
    expect(r.estadoCosto).toBe('ESTIMADO');
  });
  it('datos migrados sin revisar: pendiente de revisión', () => {
    expect(calcularCostoAdquisicion(alternativa({ pendienteRevision: true })).estadoCosto).toBe('PENDIENTE_REVISION');
  });
  it('rechaza importes negativos', () => {
    expect(() => calcularCostoAdquisicion(alternativa({ precioOrigen: '-1' }))).toThrow(/negativo/);
  });
});
