/**
 * Especificación «Módulo de gastos indirectos por proyecto» §13: casos obligatorios 1–6 y 8 (el caso 7, duplicación,
 * se verifica aquí en su regla pura y en la API con la revisión obligatoria). Valores en guaraníes calculados a mano.
 */
import { describe, expect, it } from 'vitest';
import { calcularDesdePrecioBruto, resolverPrecio, type EntradaAnalisis, type ParametrosFinancieros } from '../finanzas/motor';
import {
  convertirIndirecto,
  costoPorHora,
  desgloseTributario,
  desviacion,
  detectarHorasDuplicadas,
  ErrorIndirectos,
  importeDirecto,
  importeDistribucion,
  importeHoras,
  redondearMoneda,
  totalizarIndirectos,
} from './motor';

describe('§13 casos obligatorios', () => {
  it('caso 1 — horas: 8.000.000 / 160 h = 50.000 por hora; 30 h → 1.500.000', () => {
    const ch = costoPorHora('8000000', '160');
    expect(ch).toBe('50000.000000');
    expect(importeHoras([{ horas: '30', costoHora: ch }])).toBe('1500000.0000');
  });
  it('caso 2 — gasto legal directo de 1.200.000', () => {
    expect(importeDirecto({ importe: '1200000' })).toBe('1200000.0000');
    expect(importeDirecto({ cantidad: '2', precioUnitario: '600000' })).toBe('1200000.0000');
  });
  it('caso 3 — distribución: gasto general 20.000.000 × 10 % = 2.000.000', () => {
    const r = importeDistribucion({ base: 'POOL_PERIODO', porcentaje: '10', montoPool: '20000000' }, { costoDirecto: '100000000', costoHoras: '0' });
    expect(r.importe).toBe('2000000.0000');
    expect(r.montoBase).toBe('20000000.0000');
  });
  it('caso 4 — total indirectos estimados 1.500.000 + 1.200.000 + 2.000.000 = 4.700.000', () => {
    const t = totalizarIndirectos([
      { area: 'PREVENTA_INGENIERIA', estado: 'ESTIMADO', cobertura: 'NINGUNA', estimado: '1500000', real: null },
      { area: 'LEGAL', estado: 'ESTIMADO', cobertura: 'NINGUNA', estimado: '1200000', real: null },
      { area: 'ESTRUCTURA', estado: 'ESTIMADO', cobertura: 'NINGUNA', estimado: '2000000', real: null },
    ]);
    expect(t.estimado).toBe('4700000.0000');
    expect(t.areas.find((a) => a.area === 'LEGAL')?.estimado).toBe('1200000.0000');
    expect(t.desviacion.clasificacion).toBe('SIN_REAL');
  });
  it('caso 5 — estimado 4.700.000, real 5.200.000: desviación 500.000 (10,64 %)', () => {
    const d = desviacion('4700000', '5200000');
    expect(d.absoluta).toBe('500000.0000');
    expect(d.porcentaje).toBe('10.64');
    expect(d.clasificacion).toBe('CON_DESVIACION');
  });
  it('caso 6 — estimado 1.000.000, real 0: no ejecutado, −100 %', () => {
    const d = desviacion('1000000', '0');
    expect(d.absoluta).toBe('-1000000.0000');
    expect(d.porcentaje).toBe('-100.00');
    expect(d.clasificacion).toBe('NO_EJECUTADO');
  });
  it('caso 7 — mismo recurso y misma actividad en dos categorías: posible duplicación', () => {
    const dup = detectarHorasDuplicadas([
      { idGasto: 1, idCategoria: 10, idRecurso: 5, actividad: 'Revisión de pliego' },
      { idGasto: 2, idCategoria: 20, idRecurso: 5, actividad: '  revision DE  pliego ' },
      { idGasto: 3, idCategoria: 20, idRecurso: 6, actividad: 'Revisión de pliego' },
    ]);
    expect(dup).toHaveLength(1);
    expect(dup[0].gastos).toEqual([1, 2]);
    expect(dup[0].categorias).toEqual([10, 20]);
  });
  it('caso 8 — costo directo 100.000.000 + indirectos 8.000.000 + imprevistos 3.000.000 = 111.000.000', () => {
    const e: EntradaAnalisis = {
      moneda: 'PYG',
      fechaReferencia: '2026-12-29',
      costos: {
        costoBruto: '100000000',
        ivaIncluido: '0',
        creditoSegunComponentes: '0',
        reservaImprevistos: '3000000',
        metodoImprevistos: 'PORCENTAJE',
        indirectos: { importe: '8000000', ivaIncluido: '0', creditoPotencial: '0', creditoSegunGasto: '0' },
      },
      parametros: parametrosBase(),
      polizas: [],
    };
    const r = calcularDesdePrecioBruto(e, '150000000');
    expect(r.costos.costoBase).toBe('108000000.0000');
    expect(r.costos.costoAjustado).toBe('111000000.0000');
    expect(r.costos.costoEconomico).toBe('111000000.0000');
    expect(r.costos.gastosIndirectos).toBe('8000000.0000');
    // Los indirectos entran antes de la utilidad: precio mínimo para 20 % sobre PVN = 111.000.000 / 0,8 × 1,1
    const p = resolverPrecio(e);
    expect(p.precioBruto).toBe('152625000.0000');
    expect(r.indirectos?.porcentajeSobreCostoDirecto).toBe('8.0000');
  });
});

function parametrosBase(extra: Partial<ParametrosFinancieros> = {}): ParametrosFinancieros {
  return {
    tasaIva: '10',
    adminInterno: { activo: false, porcentaje: '0' },
    adminExterno: { activo: false, porcentaje: '0' },
    credito: { tratamiento: 'AUTOMATICO' },
    retencionIva: { aplica: false, porcentaje: '0', base: 'IVA_DEBITO' },
    renta: { aplica: false, tasa: '0', base: 'RESULTADO_ANTES_IMPUESTOS' },
    retencionDncp: { aplica: false, porcentaje: '0', base: 'PRECIO_VENTA_NETO', tratamiento: 'RETENCION_RECUPERABLE' },
    utilidad: { criterio: 'NETO_SOBRE_PRECIO_NETO', porcentaje: '20' },
    ...extra,
  };
}

describe('tratamiento tributario (§7.1): sin doble cómputo de IVA', () => {
  it('IVA incluido: 1.100.000 → base 1.000.000, IVA 100.000, crédito potencial 100.000', () => {
    const d = desgloseTributario('1100000', 'IVA_INCLUIDO', '10');
    expect(d).toMatchObject({ bruto: '1100000.0000', baseImponible: '1000000.0000', iva: '100000.0000', creditoPotencial: '100000.0000' });
  });
  it('IVA discriminado: neto 1.000.000 → bruto 1.100.000 (el IVA se agrega una sola vez)', () => {
    const d = desgloseTributario('1000000', 'IVA_DISCRIMINADO', '10');
    expect(d).toMatchObject({ bruto: '1100000.0000', baseImponible: '1000000.0000', iva: '100000.0000' });
  });
  it('sin comprobante, exento y no gravado: sin IVA ni crédito; todo es costo', () => {
    for (const c of ['SIN_COMPROBANTE', 'EXENTO', 'NO_GRAVADO'] as const) {
      expect(desgloseTributario('500000', c, '10')).toMatchObject({ bruto: '500000.0000', iva: '0.0000', creditoPotencial: '0.0000' });
    }
  });
  it('% acreditable del gasto: 50 % del IVA contenido', () => {
    expect(desgloseTributario('1100000', 'IVA_INCLUIDO', '10', '50').creditoSegunGasto).toBe('50000.0000');
  });
  it('IVA 5 % incluido', () => {
    expect(desgloseTributario('1050000', 'IVA_INCLUIDO', '5').iva).toBe('50000.0000');
  });
});

describe('integración del IVA de indirectos con el criterio del análisis', () => {
  const entrada = (credito: ParametrosFinancieros['credito']): EntradaAnalisis => ({
    moneda: 'PYG',
    fechaReferencia: '2026-12-29',
    costos: { costoBruto: '0', ivaIncluido: '0', creditoSegunComponentes: '0', indirectos: { importe: '1100000', ivaIncluido: '100000', creditoPotencial: '100000', creditoSegunGasto: '0' } },
    parametros: parametrosBase({ credito }),
    polizas: [],
  });
  it('automático: el crédito de los indirectos reduce el costo económico una sola vez', () => {
    const r = calcularDesdePrecioBruto(entrada({ tratamiento: 'AUTOMATICO' }), '2200000');
    expect(r.costos.creditoIndirectos).toBe('100000.0000');
    expect(r.costos.creditoFiscal).toBe('100000.0000');
    expect(r.costos.ivaIncluido).toBe('100000.0000');
    expect(r.costos.costoEconomico).toBe('1000000.0000');
    // IVA débito 200.000 − crédito 100.000
    expect(r.fiscal.ivaAPagar).toBe('100000.0000');
  });
  it('conservador 60 %: crédito 60.000', () => {
    expect(calcularDesdePrecioBruto(entrada({ tratamiento: 'PORCENTAJE_UNIFORME', porcentajeUniforme: '60' }), '2200000').costos.creditoIndirectos).toBe('60000.0000');
  });
  it('sin crédito: todo el IVA es costo', () => {
    const r = calcularDesdePrecioBruto(entrada({ tratamiento: 'SIN_CREDITO' }), '2200000');
    expect(r.costos.creditoIndirectos).toBe('0.0000');
    expect(r.costos.costoEconomico).toBe('1100000.0000');
  });
  it('según componentes: usa el % acreditable de cada gasto (0 si no se indicó)', () => {
    expect(calcularDesdePrecioBruto(entrada({ tratamiento: 'SEGUN_COMPONENTES' }), '2200000').costos.creditoIndirectos).toBe('0.0000');
  });
  it('personalizado: excepción del rubro OTRO', () => {
    const r = calcularDesdePrecioBruto(entrada({ tratamiento: 'PERSONALIZADO', porcentajeUniforme: '100', excepciones: [{ rubro: 'OTRO', porcentaje: '25' }] }), '2200000');
    expect(r.costos.creditoIndirectos).toBe('25000.0000');
  });
});

describe('distribución por bases y precio de venta neto', () => {
  const bases = { costoDirecto: '100000000', costoHoras: '3000000' };
  it('cada concepto usa su propia base', () => {
    expect(importeDistribucion({ base: 'COSTO_DIRECTO', porcentaje: '2' }, bases).importe).toBe('2000000.0000');
    expect(importeDistribucion({ base: 'COSTO_HORAS', porcentaje: '10' }, bases).importe).toBe('300000.0000');
    expect(importeDistribucion({ base: 'IMPORTE_FIJO', importe: '750000' }, bases).importe).toBe('750000.0000');
    // participación: 20.000.000 × 100M / 1.000M = 2.000.000
    expect(importeDistribucion({ base: 'VOLUMEN_PROYECTOS', montoPool: '20000000', volumenTotal: '1000000000' }, bases).importe).toBe('2000000.0000');
  });
  it('base PVN sin precio: queda como % para el cálculo inverso', () => {
    const r = importeDistribucion({ base: 'PRECIO_VENTA_NETO', porcentaje: '1.5' }, bases);
    expect(r.importe).toBeNull();
    expect(r.pctPrecioNeto).toBe('1.5');
  });
  it('el motor financiero resuelve la base PVN junto con el precio (sin circularidad)', () => {
    const e: EntradaAnalisis = {
      moneda: 'PYG',
      fechaReferencia: '2026-12-29',
      costos: { costoBruto: '100000000', ivaIncluido: '0', creditoSegunComponentes: '0', indirectos: { importe: '0', ivaIncluido: '0', creditoPotencial: '0', creditoSegunGasto: '0', pctPrecioNeto: '5' } },
      parametros: parametrosBase(),
      polizas: [],
    };
    // PVN × (1 − 0,05 − 0,20) = 100.000.000 → PVN 133.333.333,33 → PVB = 146.666.667 (redondeado hacia arriba)
    const p = resolverPrecio(e);
    const r = calcularDesdePrecioBruto(e, p.precioBruto);
    expect(Number(r.resultados.utilidadNeta)).toBeGreaterThanOrEqual(Number(r.objetivo.utilidadObjetivo));
    expect(r.indirectos?.sobrePrecioNeto).toBe(String((Number(r.precio.neto) * 0.05).toFixed(4)));
    expect(p.precioBruto).toBe('146666667.0000');
  });
  it('rechaza un % mayor a 100 y un volumen nulo', () => {
    expect(() => importeDistribucion({ base: 'COSTO_DIRECTO', porcentaje: '150' }, bases)).toThrow(ErrorIndirectos);
    expect(() => importeDistribucion({ base: 'VOLUMEN_PROYECTOS', montoPool: '1', volumenTotal: '0' }, bases)).toThrow(ErrorIndirectos);
  });
});

describe('desviación, totales y moneda', () => {
  it('estimado 0 y real > 0: no previsto, % no aplica', () => {
    expect(desviacion('0', '300000')).toEqual({ absoluta: '300000.0000', porcentaje: null, clasificacion: 'NO_PREVISTO' });
  });
  it('sin real registrado: desviación no calculada', () => {
    expect(desviacion('100', null).clasificacion).toBe('SIN_REAL');
  });
  it('categorías cubiertas por la administración porcentual se excluyen del total', () => {
    const t = totalizarIndirectos([
      { area: 'ADMINISTRACION', estado: 'ESTIMADO', cobertura: 'INTERNA', estimado: '900000', real: null },
      { area: 'LEGAL', estado: 'ESTIMADO', cobertura: 'NINGUNA', estimado: '1200000', real: null },
      { area: 'LEGAL', estado: 'CANCELADO', cobertura: 'NINGUNA', estimado: '50000', real: null },
    ]);
    expect(t.estimado).toBe('1200000.0000');
    expect(t.excluidoPorAdministracion).toBe('900000.0000');
  });
  it('conversión USD → Gs con el TC de la planilla y redondeo a la unidad', () => {
    expect(convertirIndirecto('150.25', 'USD', 'PYG', '7300.5')).toBe('1096900.0000');
    expect(redondearMoneda('1234.5', 'PYG')).toBe('1235.0000');
  });
  it('costo por hora: horas cero o imposibles se rechazan', () => {
    expect(() => costoPorHora('8000000', '0')).toThrow(ErrorIndirectos);
    expect(() => costoPorHora('8000000', '800')).toThrow(ErrorIndirectos);
  });
});
