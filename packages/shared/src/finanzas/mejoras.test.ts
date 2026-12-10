/**
 * Especificación «Mejoras y reingeniería del módulo de costeo, planillas y análisis financiero»:
 * casos §23 (IVA y crédito fiscal proyectado) y §24 (imprevistos), más la integración del costo ajustado
 * con la formación del precio (§8). Valores calculados a mano.
 */
import { describe, expect, it } from 'vitest';
import { calcularAnalisis, calcularDesdePrecioBruto, calcularImprevistos, type EntradaAnalisis, type EntradaImprevistos, type ParametrosFinancieros, totalizarCostosEjecucion } from './motor';

const M = (n: number) => String(n * 1_000_000);

function parametros(extra: Partial<ParametrosFinancieros> = {}): ParametrosFinancieros {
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

describe('§23 — IVA contenido y crédito fiscal proyectado (cámara de ₲110.000 con IVA 10 % incluido)', () => {
  // La línea NO tiene acreditabilidad configurada (porcentajeCredito null): el análisis igual proyecta crédito.
  const { totales } = totalizarCostosEjecucion([{ costoBruto: '110000', condicion: 'GRAVADO', tasaIva: '10', porcentajeCredito: null, rubro: 'EQUIPO' }]);
  const entrada = (credito: ParametrosFinancieros['credito'], ivaPorRubro?: { rubro: 'EQUIPO' | 'SERVICIO'; iva: string }[]): EntradaAnalisis => ({
    moneda: 'PYG',
    fechaReferencia: '2026-12-04',
    costos: { costoBruto: totales.costoEjecucion, ivaIncluido: totales.ivaIncluido, creditoSegunComponentes: totales.creditoFiscal, ivaPorRubro },
    parametros: parametros({ credito }),
    polizas: [],
  });

  it('base imponible ₲100.000 e IVA contenido ₲10.000 (no 10 % de ₲110.000 = ₲11.000)', () => {
    expect(totales.baseImponible).toBe('100000.0000');
    expect(totales.ivaIncluido).toBe('10000.0000');
    expect(totales.creditoFiscal).toBe('0.0000'); // el componente no fue marcado como acreditable
  });
  it('criterio automático (100 %): crédito proyectado ₲10.000 sin acreditar manualmente el componente', () => {
    const r = calcularDesdePrecioBruto(entrada({ tratamiento: 'AUTOMATICO' }), '220000');
    expect(r.costos.creditoFiscal).toBe('10000.0000');
    expect(r.costos.ivaNoRecuperable).toBe('0.0000');
    expect(r.costos.costoEconomico).toBe('100000.0000');
    // IVA débito 20.000 − crédito 10.000 = IVA neto 10.000
    expect(r.fiscal.ivaDebito).toBe('20000.0000');
    expect(r.fiscal.ivaNeto).toBe('10000.0000');
    expect(r.fiscal.ivaAPagar).toBe('10000.0000');
  });
  it('criterio conservador (60 %): crédito ₲6.000; IVA no acreditable estimado ₲4.000', () => {
    const r = calcularDesdePrecioBruto(entrada({ tratamiento: 'PORCENTAJE_UNIFORME', porcentajeUniforme: '60' }), '220000');
    expect(r.costos.creditoFiscal).toBe('6000.0000');
    expect(r.costos.ivaNoRecuperable).toBe('4000.0000');
    expect(r.costos.costoEconomico).toBe('104000.0000');
    expect(r.pasos.find((p) => p.concepto === 'IVA no acreditable estimado')?.valor).toBe('4000.0000');
  });
  it('sin acreditabilidad: crédito 0 y todo el IVA contenido es costo', () => {
    const r = calcularDesdePrecioBruto(entrada({ tratamiento: 'SIN_CREDITO' }), '220000');
    expect(r.costos.creditoFiscal).toBe('0.0000');
    expect(r.costos.costoEconomico).toBe('110000.0000');
    expect(r.fiscal.ivaAPagar).toBe('20000.0000');
  });
  it('personalizado: cálculo por rubro y consolidación (equipos 100 %, servicios 0 %)', () => {
    const e = entrada({ tratamiento: 'PERSONALIZADO', porcentajeUniforme: '100', excepciones: [{ rubro: 'SERVICIO', porcentaje: '0' }] }, [
      { rubro: 'EQUIPO', iva: '7000' },
      { rubro: 'SERVICIO', iva: '3000' },
    ]);
    const r = calcularDesdePrecioBruto(e, '220000');
    expect(r.costos.creditoFiscal).toBe('7000.0000');
    expect(r.costos.ivaNoRecuperable).toBe('3000.0000');
  });
  it('personalizado sin % general: los rubros sin excepción usan 100 %', () => {
    const e = entrada({ tratamiento: 'PERSONALIZADO', excepciones: [{ rubro: 'EQUIPO', porcentaje: '50' }] }, [
      { rubro: 'EQUIPO', iva: '7000' },
      { rubro: 'SERVICIO', iva: '3000' },
    ]);
    expect(calcularDesdePrecioBruto(e, '220000').costos.creditoFiscal).toBe('6500.0000'); // 3.500 + 3.000
  });
  it('el crédito nunca se descuenta dos veces del costo: costo económico = costo − crédito una sola vez', () => {
    const r = calcularDesdePrecioBruto(entrada({ tratamiento: 'AUTOMATICO' }), '220000');
    // UN = PVN 200.000 − costo económico 100.000 = 100.000 (sin renta ni administración)
    expect(r.resultados.utilidadNeta).toBe('100000.0000');
    expect(r.flujo.conciliacion.diferencia).toBe('0.0000');
  });
});

describe('§24 — imprevistos', () => {
  const bases = { COSTO_DIRECTO: M(100), BIENES: M(70), SERVICIOS: M(25), OTROS_COSTOS: M(5), IMPORTADOS: M(50), items: { '001': M(60), '002': M(40) } };
  const RIESGOS: EntradaImprevistos['riesgos'] = [
    { nombre: 'Riesgo cambiario', probabilidad: '30', tipoImpacto: 'IMPORTE_FIJO', importeImpacto: M(5), monedaImpacto: 'PYG', baseAfectada: 'COSTO_DIRECTO' },
    { nombre: 'Riesgo logístico', probabilidad: '20', tipoImpacto: 'IMPORTE_FIJO', importeImpacto: M(3), monedaImpacto: 'PYG', baseAfectada: 'COSTO_DIRECTO' },
  ];
  const base: Omit<EntradaImprevistos, 'metodo'> = { moneda: 'PYG', tipoCambio: '7000', bases, riesgos: RIESGOS };

  it('porcentaje manual: ₲100.000.000 × 5 % = ₲5.000.000; costo ajustado ₲105.000.000', () => {
    const r = calcularImprevistos({ ...base, metodo: 'PORCENTAJE', porcentaje: '5' });
    expect(r.reserva).toBe('5000000.0000');
    expect(r.costoAjustado).toBe('105000000.0000');
    expect(r.porcentajeAplicado).toBe('5.0000');
  });
  it('matriz: cambiario 30 % × ₲5M = ₲1,5M; logístico 20 % × ₲3M = ₲0,6M; reserva recomendada ₲2,1M', () => {
    const r = calcularImprevistos({ ...base, metodo: 'MATRIZ_RIESGOS' });
    expect(r.riesgos.map((x) => x.exposicion)).toEqual(['1500000.0000', '600000.0000']);
    expect(r.exposicionTotal).toBe('2100000.0000');
    expect(r.reserva).toBe('2100000.0000');
    expect(r.porcentajeEquivalenteMatriz).toBe('2.1000');
    expect(r.costoAjustado).toBe('102100000.0000');
  });
  it('los métodos NO se suman: con porcentaje activo la matriz solo se informa', () => {
    const r = calcularImprevistos({ ...base, metodo: 'PORCENTAJE', porcentaje: '5' });
    expect(r.exposicionTotal).toBe('2100000.0000'); // informativo
    expect(r.reserva).toBe('5000000.0000'); // no 7.100.000
  });
  it('impacto como % de una base afectada: importados ₲50M × 10 % = ₲5M; probabilidad 30 % → ₲1,5M', () => {
    const r = calcularImprevistos({
      ...base,
      metodo: 'MATRIZ_RIESGOS',
      riesgos: [{ nombre: 'Variación cambiaria de importados', probabilidad: '30', tipoImpacto: 'PORCENTAJE_BASE', porcentajeImpacto: '10', baseAfectada: 'IMPORTADOS' }],
    });
    expect(r.riesgos[0]).toMatchObject({ base: '50000000.0000', impacto: '5000000.0000', exposicion: '1500000.0000' });
    // no se aplica al costo total: 10 % × 100M daría 3M de exposición
    expect(r.reserva).toBe('1500000.0000');
  });
  it('base = un ítem de la planilla; los riesgos no activos no suman', () => {
    const r = calcularImprevistos({
      ...base,
      metodo: 'MATRIZ_RIESGOS',
      riesgos: [
        { nombre: 'Instalación ítem 002', probabilidad: '50', tipoImpacto: 'PORCENTAJE_BASE', porcentajeImpacto: '5', baseAfectada: 'ITEM', codigoItem: '002' },
        { nombre: 'Mitigado', probabilidad: '90', tipoImpacto: 'IMPORTE_FIJO', importeImpacto: M(9), monedaImpacto: 'PYG', baseAfectada: 'COSTO_DIRECTO', estado: 'MITIGADO' },
      ],
    });
    expect(r.riesgos[0].exposicion).toBe('1000000.0000'); // 40M × 5 % × 50 %
    expect(r.riesgos[1].activo).toBe(false);
    expect(r.reserva).toBe('1000000.0000');
  });
  it('impacto fijo en USD se convierte con el tipo de cambio de la planilla', () => {
    const r = calcularImprevistos({ ...base, metodo: 'MATRIZ_RIESGOS', riesgos: [{ nombre: 'Flete', probabilidad: '10', tipoImpacto: 'IMPORTE_FIJO', importeImpacto: '1000', monedaImpacto: 'USD', baseAfectada: 'COSTO_DIRECTO' }] });
    expect(r.riesgos[0].impacto).toBe('7000000.0000');
    expect(r.reserva).toBe('700000.0000');
  });
  it('ajuste manual: se conserva la reserva calculada y se registra el ajuste', () => {
    const r = calcularImprevistos({ ...base, metodo: 'MATRIZ_RIESGOS', reservaAjustada: '2500000' });
    expect(r.reservaCalculada).toBe('2100000.0000');
    expect(r.ajusteManual).toBe('400000.0000');
    expect(r.reserva).toBe('2500000.0000');
  });
  it('sin método: reserva 0 aunque haya riesgos cargados', () => {
    const r = calcularImprevistos({ ...base, metodo: 'NINGUNO', reservaAjustada: '999' });
    expect(r.reserva).toBe('0.0000');
    expect(r.costoAjustado).toBe('100000000.0000');
  });
  it('un ítem inexistente como base es un error explícito', () => {
    expect(() => calcularImprevistos({ ...base, metodo: 'MATRIZ_RIESGOS', riesgos: [{ nombre: 'X', probabilidad: '10', tipoImpacto: 'PORCENTAJE_BASE', porcentajeImpacto: '1', baseAfectada: 'ITEM', codigoItem: '999' }] })).toThrow(/no existe/);
  });
});

describe('§8 — el costo ajustado es la base de la formación del precio', () => {
  // Costo directo ₲100M exento de IVA, reserva ₲5M, utilidad 20 % s/ PVN, sin administración ni renta.
  const entrada = (reserva?: string): EntradaAnalisis => ({
    moneda: 'PYG',
    fechaReferencia: '2026-12-04',
    costos: { costoBruto: M(100), ivaIncluido: '0', creditoSegunComponentes: '0', reservaImprevistos: reserva, metodoImprevistos: reserva ? 'PORCENTAJE' : 'NINGUNO' },
    parametros: parametros(),
    polizas: [],
  });
  it('con reserva: PVN = 105M / 0,8 = 131,25M; PVB = 144,375M; UN = 26,25M', () => {
    const r = calcularAnalisis(entrada(M(5)), { modo: 'UTILIDAD_DESEADA' });
    expect(r.costos.costoProyecto).toBe('100000000.0000');
    expect(r.costos.reservaImprevistos).toBe('5000000.0000');
    expect(r.costos.costoAjustado).toBe('105000000.0000');
    expect(r.precio.neto).toBe('131250000.0000');
    expect(r.precio.bruto).toBe('144375000.0000');
    expect(r.resultados.utilidadNeta).toBe('26250000.0000');
    expect(r.objetivo.cumple).toBe(true);
    // Efectivo: 144,375M − (100M proveedores + 5M imprevistos + 13,125M IVA) = 26,25M
    expect(r.flujo.egresos.imprevistos).toBe('5000000.0000');
    expect(r.flujo.flujoCaja).toBe('26250000.0000');
    // Resumen ejecutivo: costo total = directo + reserva (+ administración, pólizas y otros, aquí 0)
    expect(r.resumen).toMatchObject({ costoTotal: '105000000.0000', egresosOperativos: '105000000.0000' });
    expect(r.resumen.desglose).toMatchObject({ costoDirecto: '100000000.0000', reserva: '5000000.0000', administracion: '0.0000' });
    expect(r.flujo.conciliacion.diferencia).toBe('0.0000');
  });
  it('sin reserva el precio es menor (PVN 125M): la reserva no queda fuera de la utilidad deseada', () => {
    const r = calcularAnalisis(entrada(), { modo: 'UTILIDAD_DESEADA' });
    expect(r.precio.neto).toBe('125000000.0000');
    expect(r.costos.costoAjustado).toBe('100000000.0000');
  });
  it('presupuesto del cliente: la utilidad se mide contra el costo ajustado', () => {
    const r = calcularAnalisis(entrada(M(5)), { modo: 'PRESUPUESTO_CLIENTE', presupuesto: M(132), presupuestoIncluyeIva: true });
    // PVN 120M − 105M = 15M; margen 12,5 % < 20 % deseado
    expect(r.resultados.utilidadNeta).toBe('15000000.0000');
    expect(r.resultados.margenNeto).toBe('12.5000');
    expect(r.objetivo.cumple).toBe(false);
  });
});
