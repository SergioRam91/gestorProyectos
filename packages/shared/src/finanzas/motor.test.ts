/**
 * Pruebas matemáticas obligatorias (requerimiento §16). Cada valor esperado se calculó a mano;
 * la fórmula se documenta junto a la aserción.
 */
import Decimal from 'decimal.js';
import { describe, expect, it } from 'vitest';
import {
  calcularAnalisis,
  calcularDesdePrecioBruto,
  convertirMoneda,
  desgloseIvaLinea,
  type EntradaAnalisis,
  ErrorFinanciero,
  type ParametrosFinancieros,
  type PolizaEntrada,
  resolverPrecio,
  totalizarCostosEjecucion,
} from './motor';

const MILLONES = (n: number) => String(n * 1_000_000);

/** Parámetros del ejemplo del requerimiento: IVA 10 %, AI 1,5 %, AE 20 %, sin renta ni retenciones. */
function parametros(extra: Partial<ParametrosFinancieros> = {}): ParametrosFinancieros {
  return {
    tasaIva: '10',
    adminInterno: { activo: true, porcentaje: '1.5' },
    adminExterno: { activo: true, porcentaje: '20' },
    credito: { tratamiento: 'SEGUN_COMPONENTES' },
    retencionIva: { aplica: false, porcentaje: '30', base: 'IVA_DEBITO' },
    renta: { aplica: false, tasa: '10', base: 'RESULTADO_ANTES_IMPUESTOS' },
    retencionDncp: { aplica: false, porcentaje: '0.5', base: 'PRECIO_VENTA_NETO', tratamiento: 'RETENCION_RECUPERABLE' },
    utilidad: { criterio: 'NETO_SOBRE_PRECIO_NETO', porcentaje: '35' },
    ...extra,
  };
}

/** Costo de ejecución de ₲60.000.000 con IVA 10 % incluido. Crédito según % acreditable. */
function costos60(porcentajeCredito: string | null) {
  const { totales } = totalizarCostosEjecucion([{ costoBruto: MILLONES(60), condicion: 'GRAVADO', tasaIva: '10', porcentajeCredito }]);
  return { costoBruto: totales.costoEjecucion, ivaIncluido: totales.ivaIncluido, creditoSegunComponentes: totales.creditoFiscal, lineasSinCreditoConfigurado: totales.lineasSinCreditoConfigurado };
}

const polizaFija500: PolizaEntrada = { nombre: 'Pólizas', modalidad: 'IMPORTE_FIJO', importe: '500000' };

function entrada(extra: Partial<EntradaAnalisis> = {}): EntradaAnalisis {
  return { moneda: 'PYG', fechaReferencia: '2026-12-02', costos: costos60(null), parametros: parametros(), polizas: [], ...extra };
}

describe('PRUEBA 1 — administración interna sobre PV bruto y externa sobre PV neto', () => {
  it('PVB 110.000.000, IVA 10 % → PVN 100.000.000; AI 1,5 % = 1.650.000; AE 20 % = 20.000.000', () => {
    const r = calcularDesdePrecioBruto(entrada(), MILLONES(110));
    expect(r.precio.neto).toBe('100000000.0000');
    expect(r.precio.ivaDebito).toBe('10000000.0000');
    expect(r.administracion.interna.importe).toBe('1650000.0000'); // 110.000.000 × 1,5 %
    expect(r.administracion.interna.base).toBe('PRECIO_VENTA_BRUTO');
    expect(r.administracion.interna.baseUtilizada).toBe('110000000.0000');
    expect(r.administracion.externa.importe).toBe('20000000.0000'); // 100.000.000 × 20 %
    expect(r.administracion.externa.base).toBe('PRECIO_VENTA_NETO');
    expect(r.administracion.externa.baseUtilizada).toBe('100000000.0000');
  });
  it('cada porcentaje usa SU base (no la otra ni el costo)', () => {
    const r = calcularDesdePrecioBruto(entrada(), MILLONES(110));
    expect(r.administracion.interna.importe).not.toBe('1500000.0000'); // sería PVN × 1,5 %
    expect(r.administracion.externa.importe).not.toBe('22000000.0000'); // sería PVB × 20 %
    expect(r.administracion.externa.importe).not.toBe('12000000.0000'); // sería costo × 20 %
  });
});

describe('PRUEBAS 2 y 3 — pólizas sobre el precio de venta bruto', () => {
  const polizas: PolizaEntrada[] = [
    { nombre: 'Mantenimiento de oferta', modalidad: 'PCT_PRECIO_BRUTO', porcentajeBaseAsegurada: '5', tarifa: '0.7' },
    { nombre: 'Fiel cumplimiento', modalidad: 'PCT_PRECIO_BRUTO', porcentajeBaseAsegurada: '30', tarifa: '0.4' },
  ];
  it('110.000.000 × 5 % × 0,7 % = 38.500 y 110.000.000 × 30 % × 0,4 % = 132.000', () => {
    const r = calcularDesdePrecioBruto(entrada({ polizas }), MILLONES(110));
    expect(r.polizas[0].costo).toBe('38500.0000');
    expect(r.polizas[0].montoAsegurado).toBe('5500000.0000');
    expect(r.polizas[1].costo).toBe('132000.0000');
    expect(r.polizas[1].montoAsegurado).toBe('33000000.0000');
    expect(r.costoPolizas).toBe('170500.0000'); // los montos asegurados NO se suman
  });
  it('modalidad sobre precio neto usa PVN', () => {
    const r = calcularDesdePrecioBruto(entrada({ polizas: [{ nombre: 'N', modalidad: 'PCT_PRECIO_NETO', porcentajeBaseAsegurada: '5', tarifa: '0.7' }] }), MILLONES(110));
    expect(r.polizas[0].costo).toBe('35000.0000'); // 100.000.000 × 5 % × 0,7 %
  });
});

describe('PRUEBA 4 — póliza independiente del precio (cotización)', () => {
  const ap: PolizaEntrada = {
    nombre: 'Accidentes personales',
    modalidad: 'COTIZACION',
    montoAsegurado: '100000',
    monedaCobertura: 'USD',
    importe: '450',
    monedaImporte: 'USD',
    tipoCambio: '7300',
    vigenciaHasta: '2027-01-31',
  };
  it('costo = USD 450 × TC 7.300 = ₲ 3.285.000; el monto asegurado no es costo', () => {
    const r = calcularDesdePrecioBruto(entrada({ polizas: [ap] }), MILLONES(110));
    expect(r.polizas[0].costo).toBe('3285000.0000');
    expect(r.polizas[0].montoAsegurado).toBe('730000000.0000');
    expect(r.costoPolizas).toBe('3285000.0000');
  });
  it('en un análisis en USD el costo queda en USD 450', () => {
    const r = calcularDesdePrecioBruto(entrada({ moneda: 'USD', costos: { costoBruto: '1000', ivaIncluido: '0', creditoSegunComponentes: '0' }, polizas: [ap] }), '20000');
    expect(r.polizas[0].costo).toBe('450.0000');
  });
  it('advierte cotizaciones vencidas', () => {
    const r = calcularDesdePrecioBruto(entrada({ polizas: [{ ...ap, vigenciaHasta: '2026-11-30' }] }), MILLONES(110));
    expect(r.advertencias.join(' ')).toMatch(/venció el 2026-11-30/);
  });
});

describe('PRUEBA 5 — presupuesto del cliente ₲110.000.000 con IVA', () => {
  it('sin acreditabilidad configurada: no se asume crédito (costo económico = 60.000.000)', () => {
    const r = calcularAnalisis(entrada({ polizas: [polizaFija500] }), { modo: 'PRESUPUESTO_CLIENTE', presupuesto: MILLONES(110), presupuestoIncluyeIva: true });
    expect(r.precio.bruto).toBe('110000000.0000');
    expect(r.precio.neto).toBe('100000000.0000');
    expect(r.precio.ivaDebito).toBe('10000000.0000');
    expect(r.administracion.interna.importe).toBe('1650000.0000');
    expect(r.administracion.externa.importe).toBe('20000000.0000');
    expect(r.costoPolizas).toBe('500000.0000');
    expect(r.costos.creditoFiscal).toBe('0.0000');
    expect(r.costos.costoEconomico).toBe('60000000.0000');
    // 100.000.000 − 60.000.000 − 1.650.000 − 20.000.000 − 500.000
    expect(r.resultados.utilidadAntesImpuestos).toBe('17850000.0000');
    expect(r.advertencias.join(' ')).toMatch(/no tienen configurada la acreditabilidad/);
  });
  it('con IVA de costos 100 % acreditable: se separa el crédito antes del costo económico', () => {
    const r = calcularAnalisis(entrada({ costos: costos60('100'), polizas: [polizaFija500] }), { modo: 'PRESUPUESTO_CLIENTE', presupuesto: MILLONES(110) });
    // IVA incluido = 60.000.000 − 60.000.000 / 1,1 = 5.454.545,4545
    expect(r.costos.ivaIncluido).toBe('5454545.4545');
    expect(r.costos.creditoFiscal).toBe('5454545.4545');
    expect(r.costos.costoEconomico).toBe('54545454.5455');
    // 100.000.000 − 54.545.454,5455 − 1.650.000 − 20.000.000 − 500.000
    expect(r.resultados.utilidadAntesImpuestos).toBe('23304545.4545');
    // IVA neto = 10.000.000 − 5.454.545,4545
    expect(r.fiscal.ivaNeto).toBe('4545454.5455');
  });
  it('con impuesto a la renta 10 % sobre el resultado: utilidad, margen y negociación', () => {
    const r = calcularAnalisis(entrada({ polizas: [polizaFija500], parametros: parametros({ renta: { aplica: true, tasa: '10', base: 'RESULTADO_ANTES_IMPUESTOS' } }) }), {
      modo: 'PRESUPUESTO_CLIENTE',
      presupuesto: MILLONES(110),
    });
    expect(r.resultados.impuestoRenta).toBe('1785000.0000'); // 17.850.000 × 10 %
    expect(r.resultados.utilidadNeta).toBe('16065000.0000');
    expect(r.resultados.margenNeto).toBe('16.0650'); // 16.065.000 / 100.000.000
    expect(r.objetivo.cumple).toBe(false); // deseada 35 % del precio neto = 35.000.000
    expect(r.advertencias.join(' ')).toMatch(/inferior a la deseada/);
    // Precio mínimo (utilidad 0): PVN·(1 − 0,0165 − 0,20) = 60.500.000 → PVN 77.217.613,27 → PVB 84.939.375 (redondeado ↑)
    expect(r.negociacion.precioMinimoAceptable).toBe('84939375.0000');
    expect(r.negociacion.margenNegociacion).toBe('25060625.0000');
    expect(new Decimal(r.negociacion.precioObjetivo!).gt(MILLONES(110))).toBe(true);
    expect(r.negociacion.reduccionMaximaAdmisible).toBe('0.0000');
  });
  it('presupuesto expresado sin IVA', () => {
    const r = calcularAnalisis(entrada(), { modo: 'PRESUPUESTO_CLIENTE', presupuesto: MILLONES(100), presupuestoIncluyeIva: false });
    expect(r.precio.bruto).toBe('110000000.0000');
    expect(r.precio.neto).toBe('100000000.0000');
  });
});

describe('PRUEBA 6 — precio por utilidad deseada (cálculo inverso)', () => {
  const e = entrada({ polizas: [polizaFija500], parametros: parametros({ renta: { aplica: true, tasa: '10', base: 'RESULTADO_ANTES_IMPUESTOS' } }) });
  it('resuelve el precio y alcanza la utilidad deseada del 35 % del precio neto', () => {
    const r = calcularAnalisis(e, { modo: 'UTILIDAD_DESEADA' });
    // Despeje: 0,9·(PVN·(1 − 0,0165 − 0,20) − 60.500.000) = 0,35·PVN → PVN = 54.450.000 / 0,35515 = 153.315.500,49
    const pvn = new Decimal(r.precio.neto);
    expect(pvn.minus('153315500.49').abs().lt(1)).toBe(true);
    const un = new Decimal(r.resultados.utilidadNeta);
    const objetivo = pvn.mul('0.35');
    expect(un.gte(objetivo.toDecimalPlaces(4))).toBe(true);
    expect(un.minus(objetivo).lt(1)).toBe(true); // el exceso se debe solo al redondeo a ₲1
    expect(r.resolucion?.metodo).toBe('DIRECTO');
    expect(new Decimal(r.precio.bruto).isInteger()).toBe(true); // PVB en guaraníes enteros
    expect(r.objetivo.cumple).toBe(true);
    expect(r.resultados.margenNeto!.startsWith('35.000')).toBe(true);
  });
  it('verificación independiente: recalcular hacia adelante desde el PVB resuelto da el mismo resultado', () => {
    const r = calcularAnalisis(e, { modo: 'UTILIDAD_DESEADA' });
    const adelante = calcularDesdePrecioBruto(e, r.precio.bruto);
    expect(adelante.resultados.utilidadNeta).toBe(r.resultados.utilidadNeta);
    // Comprobación manual de la estructura
    const pvn = new Decimal(adelante.precio.neto);
    const rai = pvn.minus(60_000_000).minus(adelante.administracion.interna.importe).minus(adelante.administracion.externa.importe).minus(500_000);
    expect(rai.toFixed(4)).toBe(adelante.resultados.utilidadAntesImpuestos);
  });
  it('otros criterios de utilidad', () => {
    const sobreBruto = calcularAnalisis({ ...e, parametros: { ...e.parametros, utilidad: { criterio: 'NETO_SOBRE_PRECIO_BRUTO', porcentaje: '20' } } }, { modo: 'UTILIDAD_DESEADA' });
    expect(new Decimal(sobreBruto.resultados.utilidadNeta).gte(new Decimal(sobreBruto.precio.bruto).mul('0.2').toDecimalPlaces(4))).toBe(true);
    const sobreCosto = calcularAnalisis({ ...e, parametros: { ...e.parametros, utilidad: { criterio: 'SOBRE_COSTO_ECONOMICO', porcentaje: '25' } } }, { modo: 'UTILIDAD_DESEADA' });
    expect(new Decimal(sobreCosto.resultados.utilidadNeta).minus(15_000_000).abs().lt(1)).toBe(true); // 25 % × 60.000.000
    const absoluta = calcularAnalisis({ ...e, parametros: { ...e.parametros, utilidad: { criterio: 'UTILIDAD_ABSOLUTA', absoluta: '10000000' } } }, { modo: 'UTILIDAD_DESEADA' });
    expect(new Decimal(absoluta.resultados.utilidadNeta).minus(10_000_000).abs().lt(1)).toBe(true);
  });
  it('detecta escenarios imposibles con un mensaje explicativo', () => {
    const imposible = { ...e, parametros: { ...e.parametros, adminExterno: { activo: true, porcentaje: '60' }, utilidad: { criterio: 'NETO_SOBRE_PRECIO_NETO' as const, porcentaje: '45' } } };
    expect(() => resolverPrecio(imposible)).toThrow(ErrorFinanciero);
    expect(() => resolverPrecio(imposible)).toThrow(/Escenario imposible/);
  });
  it('usa respaldo numérico cuando la solución cae en el tramo sin impuesto (quiebre de max(0, base))', () => {
    // Deducción fiscal de 10.000.000: base renta = RAI − 10.000.000. Objetivo absoluto 5.000.000 → en ese tramo la
    // base es negativa (renta 0) y UN = RAI; el despeje con la pendiente del tramo gravado no sirve.
    const eq = { ...e, parametros: { ...e.parametros, renta: { aplica: true, tasa: '10', base: 'RESULTADO_ANTES_IMPUESTOS' as const, ajusteFiscal: '-10000000' }, utilidad: { criterio: 'UTILIDAD_ABSOLUTA' as const, absoluta: '5000000' } } };
    const r = resolverPrecio(eq);
    expect(r.metodo).toBe('NUMERICO');
    expect(r.iteraciones).toBeLessThanOrEqual(400);
    const adelante = calcularDesdePrecioBruto(eq, r.precioBruto);
    expect(adelante.resultados.impuestoRenta).toBe('0.0000');
    expect(new Decimal(adelante.resultados.utilidadNeta).gte(5_000_000)).toBe(true);
    expect(new Decimal(calcularDesdePrecioBruto(eq, new Decimal(r.precioBruto).minus(1).toString()).resultados.utilidadNeta).lt(5_000_000)).toBe(true);
  });
});

describe('PRUEBA 7 — porcentajes variables (sin valores rígidos)', () => {
  const casos = [
    { iva: '10', ai: '2', ae: '15', ret: '0', renta: '10', u: '25' },
    { iva: '5', ai: '1', ae: '10', ret: '30', renta: '0', u: '15' },
    { iva: '0', ai: '0', ae: '25', ret: '50', renta: '15', u: '10' },
    { iva: '10', ai: '3.25', ae: '0', ret: '100', renta: '10', u: '40' },
  ];
  for (const c of casos) {
    it(`IVA ${c.iva} %, AI ${c.ai} %, AE ${c.ae} %, ret. IVA ${c.ret} %, renta ${c.renta} %, utilidad ${c.u} %`, () => {
      const e = entrada({
        polizas: [polizaFija500],
        parametros: parametros({
          tasaIva: c.iva,
          adminInterno: { activo: true, porcentaje: c.ai },
          adminExterno: { activo: true, porcentaje: c.ae },
          retencionIva: { aplica: true, porcentaje: c.ret, base: 'IVA_DEBITO' },
          renta: { aplica: true, tasa: c.renta, base: 'RESULTADO_ANTES_IMPUESTOS' },
          utilidad: { criterio: 'NETO_SOBRE_PRECIO_NETO', porcentaje: c.u },
        }),
      });
      const r = calcularAnalisis(e, { modo: 'UTILIDAD_DESEADA' });
      const pvb = new Decimal(r.precio.bruto);
      const pvn = new Decimal(r.precio.neto);
      expect(pvn.toFixed(4)).toBe(pvb.div(new Decimal(1).plus(new Decimal(c.iva).div(100))).toFixed(4));
      expect(r.administracion.interna.importe).toBe(pvb.mul(c.ai).div(100).toFixed(4));
      expect(r.administracion.externa.importe).toBe(pvn.mul(c.ae).div(100).toFixed(4));
      expect(r.fiscal.retencionIva).toBe(new Decimal(r.precio.ivaDebito).mul(c.ret).div(100).toFixed(4));
      const objetivo = pvn.mul(c.u).div(100);
      const un = new Decimal(r.resultados.utilidadNeta);
      expect(un.gte(objetivo.toDecimalPlaces(4))).toBe(true);
      expect(un.minus(objetivo).lt(1)).toBe(true);
      expect(r.flujo.conciliacion.diferencia).toBe('0.0000');
    });
  }
  it('conceptos desactivados no se aplican', () => {
    const r = calcularDesdePrecioBruto(entrada({ parametros: parametros({ adminInterno: { activo: false, porcentaje: '1.5' }, adminExterno: { activo: false, porcentaje: '20' } }) }), MILLONES(110));
    expect(r.administracion.interna.importe).toBe('0.0000');
    expect(r.administracion.externa.importe).toBe('0.0000');
  });
});

describe('PRUEBA 8 — actualización del precio de venta', () => {
  const polizas: PolizaEntrada[] = [
    { nombre: 'Fiel cumplimiento', modalidad: 'PCT_PRECIO_BRUTO', porcentajeBaseAsegurada: '30', tarifa: '0.4' },
    { nombre: 'Accidentes personales', modalidad: 'COTIZACION', importe: '450', monedaImporte: 'USD', tipoCambio: '7300', montoAsegurado: '100000', monedaCobertura: 'USD' },
  ];
  it('al pasar de 110 a 132 millones se recalculan AI, AE y pólizas sobre precio; la cotizada se conserva', () => {
    const a = calcularDesdePrecioBruto(entrada({ polizas }), MILLONES(110));
    const b = calcularDesdePrecioBruto(entrada({ polizas }), MILLONES(132));
    expect(b.administracion.interna.importe).toBe('1980000.0000'); // 132.000.000 × 1,5 %
    expect(b.administracion.externa.importe).toBe('24000000.0000'); // 120.000.000 × 20 %
    expect(b.polizas[0].costo).toBe('158400.0000'); // 132.000.000 × 30 % × 0,4 %
    expect(b.polizas[1].costo).toBe(a.polizas[1].costo); // cotización directa: no cambia
    expect(a.polizas[0].costo).toBe('132000.0000');
    expect(new Decimal(b.resultados.utilidadNeta).gt(a.resultados.utilidadNeta)).toBe(true);
  });
});

describe('PRUEBA 9 — retenciones: afectan el flujo, no la utilidad', () => {
  const base = entrada({ costos: costos60('100'), polizas: [polizaFija500] });
  const conRet = (tratamiento: 'RETENCION_RECUPERABLE' | 'GASTO_DEFINITIVO') =>
    entrada({
      costos: costos60('100'),
      polizas: [polizaFija500],
      parametros: parametros({
        retencionIva: { aplica: true, porcentaje: '30', base: 'IVA_DEBITO' },
        retencionDncp: { aplica: true, porcentaje: '0.5', base: 'PRECIO_VENTA_NETO', tratamiento },
      }),
    });
  it('retención de IVA 30 % del IVA débito y DNCP 0,5 % del neto recuperable: utilidad igual, flujo menor', () => {
    const sin = calcularDesdePrecioBruto(base, MILLONES(110));
    const con = calcularDesdePrecioBruto(conRet('RETENCION_RECUPERABLE'), MILLONES(110));
    expect(con.fiscal.retencionIva).toBe('3000000.0000'); // 10.000.000 × 30 %
    expect(con.fiscal.retencionDncp).toBe('500000.0000'); // 100.000.000 × 0,5 %
    expect(con.resultados.utilidadNeta).toBe(sin.resultados.utilidadNeta);
    expect(con.flujo.importeCobrado).toBe('106500000.0000'); // 110.000.000 − 3.000.000 − 500.000
    // IVA: débito 10.000.000 − crédito 5.454.545,4545 − retenido 3.000.000 = 1.545.454,5455 a pagar
    expect(con.fiscal.ivaAPagar).toBe('1545454.5455');
    expect(con.flujo.pendienteRecuperar).toBe('500000.0000');
    expect(new Decimal(con.flujo.flujoCaja).lt(sin.flujo.flujoCaja)).toBe(true);
    expect(con.flujo.conciliacion.diferencia).toBe('0.0000'); // flujo + pendiente = utilidad
  });
  it('si la retención de IVA supera el IVA neto queda saldo a favor (no es costo)', () => {
    const e = entrada({ costos: costos60('100'), parametros: parametros({ retencionIva: { aplica: true, porcentaje: '100', base: 'IVA_DEBITO' } }) });
    const r = calcularDesdePrecioBruto(e, MILLONES(110));
    expect(r.fiscal.ivaAPagar).toBe('0.0000');
    expect(r.fiscal.saldoIvaAFavor).toBe('5454545.4545');
    expect(r.flujo.conciliacion.diferencia).toBe('0.0000');
    expect(r.resultados.utilidadNeta).toBe(calcularDesdePrecioBruto(entrada({ costos: costos60('100') }), MILLONES(110)).resultados.utilidadNeta);
  });
  it('DNCP configurada como gasto definitivo sí reduce la utilidad (una sola vez)', () => {
    const rec = calcularDesdePrecioBruto(conRet('RETENCION_RECUPERABLE'), MILLONES(110));
    const def = calcularDesdePrecioBruto(conRet('GASTO_DEFINITIVO'), MILLONES(110));
    expect(new Decimal(rec.resultados.utilidadNeta).minus(def.resultados.utilidadNeta).toFixed(4)).toBe('500000.0000');
    expect(def.flujo.pendienteRecuperar).toBe('0.0000');
    expect(def.flujo.conciliacion.diferencia).toBe('0.0000');
  });
});

describe('PRUEBA 10 — IVA', () => {
  it('costo ₲11.000.000 con IVA 10 % incluido: totalmente, 50 % y no acreditable', () => {
    const l = (a: string | null) => desgloseIvaLinea({ costoBruto: '11000000', condicion: 'GRAVADO', tasaIva: '10', porcentajeCredito: a });
    expect(l('100')).toMatchObject({ baseImponible: '10000000.0000', ivaIncluido: '1000000.0000', creditoFiscal: '1000000.0000', costoEconomico: '10000000.0000' });
    expect(l('50')).toMatchObject({ creditoFiscal: '500000.0000', ivaNoRecuperable: '500000.0000', costoEconomico: '10500000.0000' });
    expect(l('0')).toMatchObject({ creditoFiscal: '0.0000', costoEconomico: '11000000.0000', creditoConfigurado: true });
    expect(l(null)).toMatchObject({ creditoFiscal: '0.0000', creditoConfigurado: false });
  });
  it('el costo con IVA incluido no se incrementa (no se suma IVA dos veces)', () => {
    const { totales } = totalizarCostosEjecucion([
      { costoBruto: '11000000', condicion: 'GRAVADO', tasaIva: '10', porcentajeCredito: '100', rubro: 'HARDWARE' },
      { costoBruto: '1050000', condicion: 'GRAVADO', tasaIva: '5', porcentajeCredito: '100', rubro: 'SERVICIO' },
      { costoBruto: '500000', condicion: 'EXENTO', tasaIva: '10', porcentajeCredito: null, rubro: 'VIATICOS' },
    ]);
    expect(totales.costoEjecucion).toBe('12550000.0000');
    expect(totales.ivaIncluido).toBe('1050000.0000'); // 1.000.000 + 50.000 + 0
    expect(totales.porGrupo).toEqual({ COMPONENTES: '11000000.0000', SERVICIOS: '1050000.0000', OTROS: '500000.0000' });
    expect(totales.lineasSinCreditoConfigurado).toBe(0); // la exenta no tiene IVA
  });
  it('precio con IVA incluido, IVA débito e IVA neto (débito − crédito); tasa configurable', () => {
    const r = calcularDesdePrecioBruto(entrada({ costos: costos60('50') }), MILLONES(110));
    expect(r.precio.ivaDebito).toBe('10000000.0000');
    expect(r.fiscal.ivaCredito).toBe('2727272.7273'); // 5.454.545,4545 × 50 %
    expect(r.fiscal.ivaNeto).toBe('7272727.2727');
    const r5 = calcularDesdePrecioBruto(entrada({ parametros: parametros({ tasaIva: '5' }) }), '105000000');
    expect(r5.precio.neto).toBe('100000000.0000');
    expect(r5.precio.ivaDebito).toBe('5000000.0000');
  });
  it('tratamiento uniforme y sin crédito a nivel de escenario', () => {
    const uni = calcularDesdePrecioBruto(entrada({ costos: costos60('100'), parametros: parametros({ credito: { tratamiento: 'PORCENTAJE_UNIFORME', porcentajeUniforme: '50' } }) }), MILLONES(110));
    expect(uni.costos.creditoFiscal).toBe('2727272.7273');
    const sin = calcularDesdePrecioBruto(entrada({ costos: costos60('100'), parametros: parametros({ credito: { tratamiento: 'SIN_CREDITO' } }) }), MILLONES(110));
    expect(sin.costos.costoEconomico).toBe('60000000.0000');
  });
  it('conversión de moneda', () => {
    expect(convertirMoneda('450', 'USD', 'PYG', '7300')).toBe('3285000.0000');
    expect(convertirMoneda('7300', 'PYG', 'USD', '7300')).toBe('1.0000');
    expect(() => convertirMoneda('1', 'USD', 'PYG', '0')).toThrow(/tipo de cambio/);
  });
});

describe('Validaciones', () => {
  it('rechaza porcentajes fuera de rango, importes negativos y póliza manual sin observación', () => {
    expect(() => calcularDesdePrecioBruto(entrada({ parametros: parametros({ adminExterno: { activo: true, porcentaje: '120' } }) }), '1')).toThrow(/entre 0 y 100/);
    expect(() => calcularDesdePrecioBruto(entrada(), '-1')).toThrow(/negativo/);
    expect(() => calcularDesdePrecioBruto(entrada({ polizas: [{ nombre: 'X', modalidad: 'MANUAL', importe: '1' }] }), '1')).toThrow(/observación/);
    expect(() => calcularAnalisis(entrada(), { modo: 'PRESUPUESTO_CLIENTE', presupuesto: '0' })).toThrow(/mayor a cero/);
  });
  it('sin división por cero: márgenes nulos con precio cero y rentabilidad nula con costo cero', () => {
    const r = calcularDesdePrecioBruto(entrada({ costos: { costoBruto: '0', ivaIncluido: '0', creditoSegunComponentes: '0' } }), '0');
    expect(r.resultados.margenNeto).toBeNull();
    expect(r.resultados.rentabilidadSobreCosto).toBeNull();
  });
});
