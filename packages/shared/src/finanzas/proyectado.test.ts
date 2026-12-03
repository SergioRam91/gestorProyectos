/**
 * Análisis financiero PROYECTADO a nivel de proyecto — casos obligatorios 4 a 8 de la especificación
 * "Reingeniería del costo de adquisición y análisis financiero proyectado". Valores calculados a mano.
 *
 * Base común: costo consolidado ₲55.000.000 con IVA 10 % contenido (₲5.000.000; base 50.000.000),
 * IVA 10 %, adm. interna 1,5 % s/ PVB, adm. externa 20 % s/ PVN, póliza fija ₲500.000, renta 10 % s/ RAI.
 */
import Decimal from 'decimal.js';
import { describe, expect, it } from 'vitest';
import { calcularAnalisis, calcularDesdePrecioBruto, type ConceptoEntrada, type EntradaAnalisis, type ParametrosFinancieros } from './motor';

const M = (n: number) => String(n * 1_000_000);

function parametros(extra: Partial<ParametrosFinancieros> = {}): ParametrosFinancieros {
  return {
    tasaIva: '10',
    adminInterno: { activo: true, porcentaje: '1.5' },
    adminExterno: { activo: true, porcentaje: '20' },
    credito: { tratamiento: 'PORCENTAJE_UNIFORME', porcentajeUniforme: '100' },
    retencionIva: { aplica: false, porcentaje: '30', base: 'IVA_DEBITO' },
    renta: { aplica: true, tasa: '10', base: 'RESULTADO_ANTES_IMPUESTOS' },
    retencionDncp: { aplica: false, porcentaje: '0.5', base: 'PRECIO_VENTA_NETO', tratamiento: 'RETENCION_RECUPERABLE' },
    utilidad: { criterio: 'NETO_SOBRE_PRECIO_NETO', porcentaje: '25' },
    ...extra,
  };
}
const CON_RETENCIONES: Partial<ParametrosFinancieros> = {
  retencionIva: { aplica: true, porcentaje: '30', base: 'IVA_DEBITO' },
  retencionDncp: { aplica: true, porcentaje: '0.5', base: 'PRECIO_VENTA_NETO', tratamiento: 'RETENCION_RECUPERABLE' },
  retencionRenta: { aplica: true, porcentaje: '3', base: 'PRECIO_VENTA_NETO' },
};
const OTRA_RECUPERABLE: ConceptoEntrada = { nombre: 'Retención municipal', modalidad: 'IMPORTE_FIJO', clasificacion: 'RETENCION_RECUPERABLE', valor: '1000000' };

function entrada(extra: Partial<EntradaAnalisis> = {}, p: Partial<ParametrosFinancieros> = {}): EntradaAnalisis {
  return {
    moneda: 'PYG',
    fechaReferencia: '2026-12-03',
    costos: { costoBruto: M(55), ivaIncluido: M(5), creditoSegunComponentes: '0', lineasSinCreditoConfigurado: 3 },
    parametros: parametros(p),
    polizas: [{ nombre: 'Pólizas', modalidad: 'IMPORTE_FIJO', importe: '500000' }],
    ...extra,
  };
}

describe('Caso 4 — análisis financiero proyectado completo (PVB ₲110.000.000)', () => {
  const r = calcularDesdePrecioBruto(entrada({ conceptos: [OTRA_RECUPERABLE] }, CON_RETENCIONES), M(110));
  it('precio, IVA débito y crédito proyectado sobre el IVA contenido', () => {
    expect(r.precio.neto).toBe('100000000.0000');
    expect(r.precio.ivaDebito).toBe('10000000.0000'); // PVB − PVN
    expect(r.costos.ivaIncluido).toBe('5000000.0000');
    expect(r.costos.creditoFiscal).toBe('5000000.0000'); // 5.000.000 × 100 % proyectado
    expect(r.costos.costoEconomico).toBe('50000000.0000');
  });
  it('IVA a pagar = débito − crédito − retención de IVA', () => {
    expect(r.fiscal.retencionIva).toBe('3000000.0000'); // 10.000.000 × 30 %
    expect(r.fiscal.ivaNeto).toBe('5000000.0000');
    expect(r.fiscal.ivaAPagar).toBe('2000000.0000');
    expect(r.fiscal.saldoIvaAFavor).toBe('0.0000');
  });
  it('utilidad neta proyectada: 100M − 50M − 1,65M − 20M − 0,5M = 27,85M; renta 2,785M; UN 25,065M', () => {
    expect(r.resultados.utilidadAntesImpuestos).toBe('27850000.0000');
    expect(r.resultados.impuestoRenta).toBe('2785000.0000');
    expect(r.resultados.utilidadNeta).toBe('25065000.0000');
    expect(r.resultados.margenNeto).toBe('25.0650'); // % sobre PVN
    expect(r.resultados.rentabilidadSobreCosto).toBe('50.1300'); // / costo económico 50M
    expect(r.objetivo.utilidadObjetivo).toBe('25000000.0000'); // 25 % × PVN
    expect(r.objetivo.diferencia).toBe('65000.0000');
  });
  it('retenciones: DNCP 500.000, renta 3.000.000 (imputada al impuesto), otras 1.000.000', () => {
    expect(r.fiscal.retencionDncp).toBe('500000.0000');
    expect(r.fiscal.retencionRenta).toBe('3000000.0000');
    expect(r.fiscal.rentaAPagar).toBe('0.0000'); // max(0, 2.785.000 − 3.000.000)
    expect(r.fiscal.saldoRentaAFavor).toBe('215000.0000');
    expect(r.flujo.retenciones).toEqual({ iva: '3000000.0000', renta: '3000000.0000', dncp: '500000.0000', otras: '1000000.0000', total: '7500000.0000' });
  });
  it('efectivo disponible proyectado: cobrado 102,5M − egresos 79,15M = 23,35M; recuperable 1,715M', () => {
    expect(r.flujo.importeCobrado).toBe('102500000.0000');
    expect(r.flujo.totalEgresos).toBe('79150000.0000'); // 55M + 21,65M + 0,5M + IVA 2M + renta 0
    expect(r.flujo.impuestosYPagos).toBe('2000000.0000');
    expect(r.flujo.flujoCaja).toBe('23350000.0000');
    expect(r.flujo.pendienteRecuperar).toBe('1715000.0000'); // DNCP 0,5M + renta 0,215M + otra 1M
    expect(r.flujo.conciliacion.diferencia).toBe('0.0000'); // efectivo + recuperable = utilidad neta
  });
  it('por cálculo inverso: el precio alcanza la utilidad deseada (25 % del PVN) con retenciones', () => {
    const c = calcularAnalisis(entrada({ conceptos: [OTRA_RECUPERABLE] }, CON_RETENCIONES), { modo: 'UTILIDAD_DESEADA' });
    expect(c.objetivo.cumple).toBe(true);
    expect(new Decimal(c.objetivo.diferencia).lt(1)).toBe(true); // a menos de ₲1 del objetivo
    expect(new Decimal(c.precio.bruto).eq(new Decimal(c.precio.neto).mul('1.1').toDecimalPlaces(0, Decimal.ROUND_CEIL)) || new Decimal(c.precio.bruto).sub(new Decimal(c.precio.neto).mul('1.1')).abs().lt(1)).toBe(true);
    expect(c.flujo.conciliacion.diferencia).toBe('0.0000');
  });
});

describe('Crédito fiscal proyectado: no se asume que todo el IVA contenido sea acreditable', () => {
  it('60 % proyectado: crédito 3.000.000, costo económico 52.000.000', () => {
    const r = calcularDesdePrecioBruto(entrada({}, { credito: { tratamiento: 'PORCENTAJE_UNIFORME', porcentajeUniforme: '60' } }), M(110));
    expect(r.costos.creditoFiscal).toBe('3000000.0000');
    expect(r.costos.ivaNoRecuperable).toBe('2000000.0000');
    expect(r.costos.costoEconomico).toBe('52000000.0000');
    expect(r.fiscal.ivaAPagar).toBe('7000000.0000'); // 10M − 3M
  });
  it('sin acreditabilidad registrada en las adquisiciones: crédito 0 y advertencia para definirlo en el escenario', () => {
    const r = calcularDesdePrecioBruto(entrada({}, { credito: { tratamiento: 'SEGUN_COMPONENTES' } }), M(110));
    expect(r.costos.creditoFiscal).toBe('0.0000');
    expect(r.advertencias.join(' ')).toMatch(/Defina en la configuración del escenario/);
  });
  it('el saldo de IVA a favor no es costo: no reduce la utilidad, queda como recuperable', () => {
    // Retención de IVA del 100 % del débito: posición −5.000.000 → saldo a favor
    const r = calcularDesdePrecioBruto(entrada({}, { retencionIva: { aplica: true, porcentaje: '100', base: 'IVA_DEBITO' } }), M(110));
    expect(r.fiscal.saldoIvaAFavor).toBe('5000000.0000');
    expect(r.resultados.utilidadNeta).toBe('25065000.0000');
    expect(r.flujo.creditosFiscalesPendientes).toBe('5000000.0000');
    expect(r.flujo.conciliacion.diferencia).toBe('0.0000');
  });
});

describe('Caso 5 — cambio del precio de venta', () => {
  it('recalcula las proyecciones dependientes del precio sin tocar los costos', () => {
    const e = entrada();
    const antes = JSON.stringify(e);
    const a = calcularDesdePrecioBruto(e, M(110));
    const b = calcularDesdePrecioBruto(e, M(121));
    expect(JSON.stringify(e)).toBe(antes); // la entrada (costos originales) no se modifica
    expect(b.costos).toEqual(a.costos);
    expect(b.precio.ivaDebito).toBe('11000000.0000');
    expect(b.administracion.interna.importe).toBe('1815000.0000');
  });
});

describe('Caso 6 — las retenciones recuperables no se descuentan dos veces de la utilidad', () => {
  it('la utilidad neta es la misma con y sin retenciones; el efecto aparece en el efectivo', () => {
    const sin = calcularDesdePrecioBruto(entrada(), M(110));
    const con = calcularDesdePrecioBruto(entrada({ conceptos: [OTRA_RECUPERABLE] }, CON_RETENCIONES), M(110));
    expect(sin.resultados.utilidadNeta).toBe('25065000.0000');
    expect(con.resultados.utilidadNeta).toBe(sin.resultados.utilidadNeta);
    expect(sin.flujo.flujoCaja).toBe('25065000.0000'); // sin retenciones el efectivo coincide con la utilidad
    expect(con.flujo.flujoCaja).toBe('23350000.0000');
    expect(new Decimal(sin.flujo.flujoCaja).sub(con.flujo.flujoCaja).toFixed(4)).toBe(con.flujo.pendienteRecuperar);
  });
  it('la retención de IVA se imputa al IVA a pagar una sola vez', () => {
    const con = calcularDesdePrecioBruto(entrada({}, CON_RETENCIONES), M(110));
    expect(con.flujo.egresos.ivaAPagar).toBe('2000000.0000'); // 5M − 3M, no 5M
  });
  it('una retención definitiva (no recuperable) sí reduce la utilidad', () => {
    const r = calcularDesdePrecioBruto(entrada({ conceptos: [{ ...OTRA_RECUPERABLE, clasificacion: 'RETENCION_DEFINITIVA' }] }), M(110));
    expect(r.resultados.retencionesDefinitivas).toBe('1000000.0000');
    expect(r.resultados.utilidadNeta).toBe('24065000.0000');
    expect(r.flujo.conciliacion.diferencia).toBe('0.0000');
  });
  it('las deducciones reducen la base de la renta: (27,85M − 0,85M) × 10 % = 2,7M', () => {
    const r = calcularDesdePrecioBruto(entrada({}, { renta: { aplica: true, tasa: '10', base: 'RESULTADO_ANTES_IMPUESTOS', deducciones: '850000' } }), M(110));
    expect(r.fiscal.baseImponibleRenta).toBe('27000000.0000');
    expect(r.resultados.impuestoRenta).toBe('2700000.0000');
    expect(r.resultados.utilidadNeta).toBe('25150000.0000');
  });
});

describe('Caso 7 — utilidad neta proyectada y efectivo disponible proyectado son indicadores distintos', () => {
  it('con retenciones temporales la utilidad no cambia y el efectivo es menor; ambos se informan por separado', () => {
    const r = calcularDesdePrecioBruto(entrada({ conceptos: [OTRA_RECUPERABLE] }, CON_RETENCIONES), M(110));
    expect(r.resultados.utilidadNeta).toBe('25065000.0000');
    expect(r.flujo.flujoCaja).toBe('23350000.0000');
    expect(r.resultados.utilidadNeta).not.toBe(r.flujo.flujoCaja);
    expect(r.pasos.find((p) => p.concepto === 'Utilidad neta proyectada')?.valor).toBe('25065000.0000');
    expect(r.pasos.find((p) => p.concepto === 'Efectivo disponible proyectado')?.valor).toBe('23350000.0000');
  });
});

describe('Caso 8 — escenarios con precios distintos no mezclan resultados', () => {
  it('₲110M y ₲121M conservan su propia utilidad y su propio efectivo', () => {
    const e = entrada({ conceptos: [OTRA_RECUPERABLE] }, CON_RETENCIONES);
    const a = calcularDesdePrecioBruto(e, M(110));
    const b = calcularDesdePrecioBruto(e, M(121));
    const a2 = calcularDesdePrecioBruto(e, M(110));
    expect(a2).toEqual(a); // calcular B no altera A
    // B: PVN 110M; RAI = 110 − 50 − 1,815 − 22 − 0,5 = 35,685M; renta 3,5685M; UN 32,1165M
    expect(b.resultados.utilidadNeta).toBe('32116500.0000');
    expect(a.resultados.utilidadNeta).toBe('25065000.0000');
    // B: cobrado 121 − 3,3 − 3,3 − 0,55 − 1 = 112,85M; egresos 55 + 23,815 + 0,5 + IVA 2,7 + renta 0,2685 = 82,2835M
    expect(b.flujo.flujoCaja).toBe('30566500.0000');
    expect(a.flujo.flujoCaja).toBe('23350000.0000');
  });
});
