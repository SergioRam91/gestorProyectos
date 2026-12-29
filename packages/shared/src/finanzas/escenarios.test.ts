/**
 * Escenarios de formación del precio (§7) y casos §13 C, D y E. Costos no gravados (sin IVA en las compras), sin
 * administración, pólizas, renta ni retenciones: así cada valor se verifica a mano. IVA de venta 10 %.
 *
 *   Caso C  PVN 150 M, directos 100 M, indirectos 12 M → margen de contribución 50 M; resultado después de indirectos 38 M
 *   Caso D  utilidad absoluta 30 M: integral → PVN = 100 + 12 + 30 = 142 M; directo → PVN = 100 + 30 = 130 M
 *   Caso E  en el integral los indirectos se restan una sola vez (la utilidad neta es exactamente el objetivo)
 */
import { describe, expect, it } from 'vitest';
import { calcularAnalisis, calcularDesdePrecioBruto, compararEscenarios, type EntradaAnalisis, type ParametrosFinancieros } from './motor';

const M = (n: number) => String(n * 1_000_000);

function parametros(extra: Partial<ParametrosFinancieros> = {}): ParametrosFinancieros {
  return {
    tasaIva: '10',
    adminInterno: { activo: false, porcentaje: '0' },
    adminExterno: { activo: false, porcentaje: '0' },
    credito: { tratamiento: 'AUTOMATICO' },
    retencionIva: { aplica: false, porcentaje: '0', base: 'IVA_DEBITO' },
    renta: { aplica: false, tasa: '10', base: 'RESULTADO_ANTES_IMPUESTOS' },
    retencionDncp: { aplica: false, porcentaje: '0', base: 'PRECIO_VENTA_NETO', tratamiento: 'RETENCION_RECUPERABLE' },
    utilidad: { criterio: 'UTILIDAD_ABSOLUTA', absoluta: M(30) },
    ...extra,
  };
}

function entrada(extra: Partial<ParametrosFinancieros> = {}, indirectos = M(12)): EntradaAnalisis {
  return {
    moneda: 'PYG',
    fechaReferencia: '2026-12-30',
    costos: {
      costoBruto: M(100),
      ivaIncluido: '0',
      creditoSegunComponentes: '0',
      indirectos: { importe: indirectos, ivaIncluido: '0', creditoPotencial: '0', creditoSegunGasto: '0' },
    },
    parametros: parametros(extra),
    polizas: [],
  };
}

describe('Caso C — cascada de resultado', () => {
  it('PVN 150 M − directos 100 M = margen 50 M; − indirectos 12 M = resultado 38 M (en ambos escenarios)', () => {
    for (const escenarioPrecio of ['DIRECTO', 'INTEGRAL'] as const) {
      const r = calcularDesdePrecioBruto(entrada({ escenarioPrecio }), M(165)); // PVB 165 M → PVN 150 M
      expect(r.cascada).toMatchObject({
        precioNeto: '150000000.0000',
        costosDirectosEconomicos: '100000000.0000',
        margenContribucion: '50000000.0000',
        resultadoAntesIndirectos: '50000000.0000',
        gastosIndirectosEconomicos: '12000000.0000',
        resultadoDespuesIndirectos: '38000000.0000',
        utilidadNeta: '38000000.0000',
      });
      expect(r.resultados.utilidadAntesImpuestos).toBe('38000000.0000');
    }
  });
});

describe('Caso D — precio requerido por escenario', () => {
  it('integral: PVN = 100 + 12 + 30 = 142 M (PVB 156,2 M)', () => {
    const r = calcularAnalisis(entrada({ escenarioPrecio: 'INTEGRAL' }), { modo: 'UTILIDAD_DESEADA' });
    expect(r.precio.neto).toBe('142000000.0000');
    expect(r.precio.bruto).toBe('156200000.0000');
    expect(r.escenario).toEqual({ tipo: 'INTEGRAL', indirectosEnPrecio: true });
    expect(r.objetivo).toMatchObject({ base: 'DESPUES_DE_INDIRECTOS', cumple: true });
  });

  it('directo (predeterminado de los análisis nuevos): PVN = 100 + 30 = 130 M; los indirectos reducen el resultado a 18 M', () => {
    const r = calcularAnalisis(entrada({ escenarioPrecio: 'DIRECTO' }), { modo: 'UTILIDAD_DESEADA' });
    expect(r.precio.neto).toBe('130000000.0000');
    expect(r.cascada.margenContribucion).toBe('30000000.0000');
    expect(r.cascada.resultadoDespuesIndirectos).toBe('18000000.0000');
    expect(r.resultados.utilidadNeta).toBe('18000000.0000');
    // El objetivo (margen comercial) se mide antes de indirectos y se cumple; la advertencia informa el efecto
    expect(r.objetivo).toMatchObject({ base: 'ANTES_DE_INDIRECTOS', cumple: true, utilidadComparada: '30000000.0000' });
    expect(r.advertencias.join(' ')).toMatch(/no integran la base del precio/);
    expect(r.escenario.indirectosEnPrecio).toBe(false);
  });

  it('sin indirectos ambos escenarios dan el mismo precio', () => {
    const d = calcularAnalisis(entrada({ escenarioPrecio: 'DIRECTO' }, '0'), { modo: 'UTILIDAD_DESEADA' });
    const i = calcularAnalisis(entrada({ escenarioPrecio: 'INTEGRAL' }, '0'), { modo: 'UTILIDAD_DESEADA' });
    expect(d.precio.bruto).toBe(i.precio.bruto);
  });

  it('sin escenario indicado se mantiene el comportamiento anterior (integral)', () => {
    const r = calcularAnalisis(entrada(), { modo: 'UTILIDAD_DESEADA' });
    expect(r.precio.neto).toBe('142000000.0000');
  });
});

describe('Caso E — el integral no descuenta los indirectos dos veces', () => {
  it('utilidad neta = objetivo exacto (142 − 100 − 12 = 30), no 18', () => {
    const r = calcularAnalisis(entrada({ escenarioPrecio: 'INTEGRAL' }), { modo: 'UTILIDAD_DESEADA' });
    expect(r.resultados.utilidadNeta).toBe('30000000.0000');
    expect(r.resumen.desglose.gastosIndirectos).toBe('12000000.0000');
    expect(r.flujo.egresos.indirectos).toBe('12000000.0000');
  });

  it('con porcentajes sobre el precio el integral se resuelve matemáticamente (sin suma simple)', () => {
    // AE 20 % del PVN: PVN − 100 − 12 − 0,2·PVN = 30 → PVN = 142 / 0,8 = 177,5 M
    const r = calcularAnalisis(entrada({ escenarioPrecio: 'INTEGRAL', adminExterno: { activo: true, porcentaje: '20' } }), { modo: 'UTILIDAD_DESEADA' });
    expect(r.precio.neto).toBe('177500000.0000');
    expect(r.resultados.utilidadNeta).toBe('30000000.0000');
    // Directo: PVN = 130 / 0,8 = 162,5 M; utilidad después de indirectos 30 − 12 = 18 M
    const d = calcularAnalisis(entrada({ escenarioPrecio: 'DIRECTO', adminExterno: { activo: true, porcentaje: '20' } }), { modo: 'UTILIDAD_DESEADA' });
    expect(d.precio.neto).toBe('162500000.0000');
    expect(d.resultados.utilidadNeta).toBe('18000000.0000');
  });
});

describe('Comparación de escenarios (§7.3)', () => {
  it('muestra ambos lados y cuánto cambia el precio', () => {
    const c = compararEscenarios(entrada(), { modo: 'UTILIDAD_DESEADA' });
    expect(c.directo).toMatchObject({ tratamientoIndirectos: 'INFORMATIVO', precioNetoRequerido: '130000000.0000', utilidadNeta: '18000000.0000', margenContribucion: '30000000.0000' });
    expect(c.integral).toMatchObject({ tratamientoIndirectos: 'INCORPORADO', precioNetoRequerido: '142000000.0000', utilidadNeta: '30000000.0000', margenContribucion: '42000000.0000' });
    expect(c.diferenciaPrecioNeto).toBe('12000000.0000');
    expect(c.diferenciaPrecioBruto).toBe('13200000.0000');
    expect(c.directo.efectivoDisponible).toBe('18000000.0000');
  });

  it('con presupuesto del cliente el precio es el mismo y cambia el precio requerido', () => {
    const c = compararEscenarios(entrada(), { modo: 'PRESUPUESTO_CLIENTE', presupuesto: M(165), presupuestoIncluyeIva: true });
    expect(c.directo.precioBruto).toBe(c.integral.precioBruto);
    expect(c.directo.utilidadNeta).toBe(c.integral.utilidadNeta);
    expect(c.directo.precioBrutoRequerido).toBe('143000000.0000');
    expect(c.integral.precioBrutoRequerido).toBe('156200000.0000');
  });
});

describe('Deducibilidad para la renta (§9)', () => {
  it('un gasto indirecto no deducible reduce la utilidad pero se suma a la base imponible', () => {
    const base = entrada({ escenarioPrecio: 'INTEGRAL', renta: { aplica: true, tasa: '10', base: 'RESULTADO_ANTES_IMPUESTOS' } });
    const r = calcularDesdePrecioBruto(base, M(165));
    expect(r.resultados.baseImponibleRenta).toBe('38000000.0000');
    base.costos.indirectos!.noDeducibleRenta = M(2);
    const nd = calcularDesdePrecioBruto(base, M(165));
    expect(nd.resultados.baseImponibleRenta).toBe('40000000.0000');
    expect(nd.resultados.impuestoRenta).toBe('4000000.0000');
    expect(nd.resultados.utilidadNeta).toBe('34000000.0000'); // 38 − 4
  });
});
