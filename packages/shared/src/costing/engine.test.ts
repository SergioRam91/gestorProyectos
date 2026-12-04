import Decimal from 'decimal.js';
import { describe, expect, it } from 'vitest';
import {
  calcularPlanilla,
  consolidarRegistroOportunidad,
  convertirAUsd,
  costoLinea,
  costoServicioPorRecursos,
  ErrorCalculo,
  aGuaranies,
} from './engine';

describe('costoLinea', () => {
  it('multiplica cantidad × unitario con 4 decimales y redondeo half-up', () => {
    expect(costoLinea('3', '0.1')).toBe('0.3000'); // en float daría 0.30000000000000004
    expect(costoLinea('2', '650.00005')).toBe('1300.0001');
    expect(costoLinea('1.5', '0.00003')).toBe('0.0000');
    expect(costoLinea('1', '0.00005')).toBe('0.0001');
  });
  it('rechaza cantidad cero o negativa y costo negativo', () => {
    expect(() => costoLinea('0', '10')).toThrow(ErrorCalculo);
    expect(() => costoLinea('1', '-1')).toThrow(ErrorCalculo);
    expect(() => costoLinea('abc', '1')).toThrow(ErrorCalculo);
  });
});

describe('convertirAUsd', () => {
  it('USD queda igual; PYG se divide por el tipo de cambio', () => {
    expect(convertirAUsd('100', 'USD', '7500')).toBe('100.000000');
    expect(convertirAUsd('750000', 'PYG', '7500')).toBe('100.000000');
    expect(convertirAUsd('100000', 'PYG', '7300')).toBe('13.698630');
  });
  it('rechaza tipo de cambio cero y monedas desconocidas', () => {
    expect(() => convertirAUsd('1', 'PYG', '0')).toThrow(/tipo de cambio/);
    expect(() => convertirAUsd('1', 'EUR', '1')).toThrow(/Moneda/);
  });
});

describe('costoServicioPorRecursos', () => {
  it('suma cantidad × costo de cada recurso, redondeando cada recurso como una línea (DEF-020)', () => {
    expect(
      costoServicioPorRecursos([
        { cantidad: '8', costoUnitarioUsd: '25' }, // horas ingeniero
        { cantidad: '16', costoUnitarioUsd: '12.5' }, // horas técnico
        { cantidad: '1', costoUnitarioUsd: '40.333333' }, // viáticos
      ]),
    ).toBe('440.333300'); // 200 + 200 + 40,3333 (cada recurso a 4 decimales, igual que en la planilla)
  });
});

describe('consolidarRegistroOportunidad', () => {
  it('NINGUNO / PARCIAL / TOTAL', () => {
    expect(consolidarRegistroOportunidad([])).toBe('NINGUNO');
    expect(consolidarRegistroOportunidad([false, false])).toBe('NINGUNO');
    expect(consolidarRegistroOportunidad([true, false])).toBe('PARCIAL');
    expect(consolidarRegistroOportunidad([true, true])).toBe('TOTAL');
  });
});

describe('calcularPlanilla (costo de ejecución con IVA incluido)', () => {
  const linea = (extra: Partial<Parameters<typeof calcularPlanilla>[0]['items'][0]['componentes'][0]>) => ({
    tipo: 'BIEN' as const,
    rubro: 'HARDWARE' as const,
    cantidad: '1',
    costoUnitarioUsd: '0',
    registroOportunidad: false,
    condicionIva: 'GRAVADO' as const,
    tasaIva: '10',
    porcentajeCredito: '100' as string | null,
    ...extra,
  });
  const base = {
    tipoCambio: '7500',
    items: [
      // Ítem 1: FortiGate 50G + FortiCare 3 años
      {
        estado: 'ACTIVO' as const,
        componentes: [
          linea({ cantidad: '2', costoUnitarioUsd: '650', registroOportunidad: true }),
          linea({ cantidad: '2', costoUnitarioUsd: '310.5', rubro: 'LICENCIA' }),
        ],
      },
      // Ítem 2: servicio de instalación (crédito no configurado) y viáticos exentos
      {
        estado: 'ACTIVO' as const,
        componentes: [
          linea({ tipo: 'SERVICIO', rubro: 'INSTALACION', costoUnitarioUsd: '440', porcentajeCredito: null }),
          linea({ tipo: 'SERVICIO', rubro: 'VIATICOS', costoUnitarioUsd: '110', condicionIva: 'EXENTO' }),
        ],
      },
      // Ítem 3: excluido, no suma
      { estado: 'EXCLUIDO' as const, componentes: [linea({ cantidad: '10', costoUnitarioUsd: '1000' })] },
    ],
  };

  it('el costo total es solo ejecución (sin administración ni pólizas) y no suma IVA', () => {
    const r = calcularPlanilla(base);
    expect(r.items[0].costoTotal).toBe('1921.0000');
    expect(r.items[0].registroOportunidad).toBe('PARCIAL');
    expect(r.items[1].costoTotal).toBe('550.0000');
    expect(r.items[2].costoTotal).toBe('10000.0000'); // se informa pero no suma
    expect(r.totales.costoEjecucion).toBe('2471.0000');
    expect(r.totales.costoTotal).toBe('2471.0000');
    expect(r.totales.costoTotalLocal).toBe('18532500');
    expect(r.totales.porGrupo).toEqual({ COMPONENTES: '1921.0000', SERVICIOS: '440.0000', OTROS: '110.0000' });
  });

  it('desglosa el IVA incluido y el crédito fiscal sin asumir acreditabilidad', () => {
    const r = calcularPlanilla(base);
    // Por línea: 1300 / 1,1 → IVA 118,1818; 621 / 1,1 → IVA 56,4545 (100 % acreditable); 440 / 1,1 → IVA 40 (no configurado → 0)
    expect(r.items[0].componentes[0]).toMatchObject({ costoTotal: '1300.0000', baseImponible: '1181.8182', ivaIncluido: '118.1818', creditoFiscal: '118.1818' });
    expect(r.items[1].componentes[0]).toMatchObject({ ivaIncluido: '40.0000', creditoFiscal: '0.0000', creditoConfigurado: false });
    expect(r.items[1].componentes[1]).toMatchObject({ ivaIncluido: '0.0000', costoEconomico: '110.0000' });
    expect(r.totales.ivaIncluido).toBe('214.6363');
    expect(r.totales.creditoFiscal).toBe('174.6363');
    expect(r.totales.ivaNoRecuperable).toBe('40.0000');
    expect(r.totales.costoEconomico).toBe('2296.3637');
    expect(r.totales.lineasSinCreditoConfigurado).toBe(1);
  });

  it('línea con alternativa de adquisición: usa el IVA y el crédito de la composición (no re-desglosa)', () => {
    // 2 cámaras importadas EXW: unitario 121,50 con IVA de importación 10,50 (100 % acreditable)
    const r = calcularPlanilla({
      tipoCambio: '7300',
      items: [
        {
          estado: 'ACTIVO',
          componentes: [
            { tipo: 'BIEN', rubro: 'BIEN', cantidad: '2', costoUnitarioUsd: '121.5', registroOportunidad: false, condicionIva: 'GRAVADO', tasaIva: '10', porcentajeCredito: null, ivaUnitarioUsd: '10.5', creditoUnitarioUsd: '10.5' },
          ],
        },
      ],
    });
    // Con la tasa daría 243 − 243/1,1 = 22,0909: incorrecto para una importación. La composición da 2 × 10,50 = 21
    expect(r.items[0].componentes[0]).toMatchObject({ costoTotal: '243.0000', ivaIncluido: '21.0000', creditoFiscal: '21.0000', costoEconomico: '222.0000', creditoConfigurado: true });
    expect(r.totales.costoEconomico).toBe('222.0000');
  });

  it('caso 5: consolida bienes locales, importados, servicios y otros sin duplicar IVA; separa confirmado / estimado / pendiente', () => {
    const r = calcularPlanilla({
      tipoCambio: '7300',
      items: [
        {
          estado: 'ACTIVO',
          componentes: [
            // Bien local confirmado: 2 × 110 IVA incluido 10 → IVA 2 × 10 (100 % acreditable)
            { tipo: 'BIEN', rubro: 'BIEN', cantidad: '2', costoUnitarioUsd: '110', registroOportunidad: false, condicionIva: 'GRAVADO', tasaIva: '10', porcentajeCredito: '100', ivaUnitarioUsd: '10', creditoUnitarioUsd: '10', estadoCosto: 'CONFIRMADO', estimadoUnitarioUsd: '0' },
            // Importado con estimación del 35 %: 1 × 121,50, de los cuales 31,50 estimados; sin crédito
            { tipo: 'BIEN', rubro: 'BIEN', cantidad: '1', costoUnitarioUsd: '121.5', registroOportunidad: false, condicionIva: 'GRAVADO', tasaIva: '10', porcentajeCredito: null, ivaUnitarioUsd: '0', creditoUnitarioUsd: '0', estadoCosto: 'ESTIMADO', estimadoUnitarioUsd: '31.5' },
          ],
        },
        {
          estado: 'ACTIVO',
          componentes: [
            // Servicio sin alternativa (costo de referencia): pendiente de confirmación, IVA por tasa
            { tipo: 'SERVICIO', rubro: 'SERVICIO', cantidad: '1', costoUnitarioUsd: '220', registroOportunidad: false, condicionIva: 'GRAVADO', tasaIva: '10', porcentajeCredito: '100' },
            // Otro costo directo exento, migrado sin revisar
            { tipo: 'SERVICIO', rubro: 'VIATICOS', cantidad: '1', costoUnitarioUsd: '50', registroOportunidad: false, condicionIva: 'EXENTO', tasaIva: '0', porcentajeCredito: null, ivaUnitarioUsd: '0', creditoUnitarioUsd: '0', estadoCosto: 'PENDIENTE_REVISION' },
          ],
        },
        { estado: 'EXCLUIDO', componentes: [{ tipo: 'BIEN', rubro: 'BIEN', cantidad: '1', costoUnitarioUsd: '999', registroOportunidad: false, condicionIva: 'GRAVADO', tasaIva: '10', porcentajeCredito: '100', estadoCosto: 'CONFIRMADO' }] },
      ],
    });
    const t = r.totales;
    expect(t.costoEjecucion).toBe('611.5000'); // 220 + 121,5 + 220 + 50
    expect(t.ivaIncluido).toBe('40.0000'); // 20 (local) + 0 (importado sin IVA desglosado) + 20 (servicio por tasa) + 0
    expect(t.creditoFiscal).toBe('40.0000');
    expect(t.costoEconomico).toBe('571.5000');
    expect(t.costoConfirmado).toBe('310.0000'); // 220 + (121,5 − 31,5)
    expect(t.costoEstimado).toBe('31.5000');
    expect(t.costoPendiente).toBe('270.0000'); // 220 + 50
    expect(new Decimal(t.costoConfirmado).add(t.costoEstimado).add(t.costoPendiente).toFixed(4)).toBe(t.costoEjecucion);
  });

  it('planilla vacía da cero', () => {
    const r = calcularPlanilla({ tipoCambio: '7000', items: [] });
    expect(r.totales.costoTotal).toBe('0.0000');
    expect(r.totales.costoTotalLocal).toBe('0');
  });
});

describe('Consolidación en guaraníes (especificación §3 y §22)', () => {
  const base = { tipo: 'BIEN' as const, rubro: 'HARDWARE' as const, registroOportunidad: false, condicionIva: 'GRAVADO' as const, tasaIva: '10', porcentajeCredito: null };
  it('USD 645 × 2 a TC 6.500 = USD 1.290 / ₲8.385.000 (unitario ₲4.192.500)', () => {
    const r = calcularPlanilla({
      tipoCambio: '6500',
      items: [{ estado: 'ACTIVO', componentes: [{ ...base, cantidad: '2', costoUnitarioUsd: '645', monedaOriginal: 'USD', costoUnitarioOriginal: '645' }] }],
    });
    const l = r.items[0].componentes[0];
    expect(l.costoTotal).toBe('1290.0000');
    expect(l.costoTotalLocal).toBe('8385000');
    expect(aGuaranies('645', '6500')).toBe('4192500');
    expect(r.items[0].costoTotalLocal).toBe('8385000');
    expect(r.totales.costoTotalLocal).toBe('8385000');
    expect(r.local.costoEjecucion).toBe('8385000.0000');
    expect(r.local.moneda).toBe('PYG');
  });
  it('una línea en PYG no hace ida y vuelta por USD: 100 × ₲1.000.000 a TC 7.350 = ₲100.000.000 exactos', () => {
    const usd = convertirAUsd('1000000', 'PYG', '7350');
    const r = calcularPlanilla({
      tipoCambio: '7350',
      items: [{ estado: 'ACTIVO', componentes: [{ ...base, cantidad: '100', costoUnitarioUsd: usd, monedaOriginal: 'PYG', costoUnitarioOriginal: '1000000' }] }],
    });
    // La reconversión del total USD daría 100.000.000,17
    expect(new Decimal(r.totales.costoTotal).mul(7350).toFixed(2)).toBe('100000000.17');
    expect(r.totales.costoTotalLocal).toBe('100000000');
    expect(r.local.ivaIncluido).toBe('9090909.0909'); // 100.000.000 − 100.000.000 / 1,1
  });
  it('monedas mixtas: cada línea se convierte individualmente y el total local es la suma exacta de las líneas', () => {
    const r = calcularPlanilla({
      tipoCambio: '7350',
      items: [
        {
          estado: 'ACTIVO',
          componentes: [
            { ...base, cantidad: '3', costoUnitarioUsd: '100.333333', monedaOriginal: 'USD', costoUnitarioOriginal: '100.333333' },
            { ...base, cantidad: '7', costoUnitarioUsd: convertirAUsd('123457', 'PYG', '7350'), monedaOriginal: 'PYG', costoUnitarioOriginal: '123457' },
          ],
        },
        { estado: 'EXCLUIDO', componentes: [{ ...base, cantidad: '1', costoUnitarioUsd: '50', monedaOriginal: 'USD', costoUnitarioOriginal: '50' }] },
      ],
    });
    const lineas = r.items[0].componentes.map((c) => c.costoTotalLocal);
    expect(lineas).toEqual(['2212350', '864199']); // USD 3 × 100,333333 = 301,0000 × 7.350; PYG 7 × 123.457 = 864.199
    expect(r.totales.costoTotalLocal).toBe(String(Number(lineas[0]) + Number(lineas[1])));
    expect(r.items[1].costoTotalLocal).toBe('367500'); // excluido: se muestra, no se consolida
  });
  it('la calidad del costo en guaraníes suma el total local', () => {
    const r = calcularPlanilla({
      tipoCambio: '7000',
      items: [{ estado: 'ACTIVO', componentes: [
        { ...base, cantidad: '1', costoUnitarioUsd: '100', monedaOriginal: 'USD', costoUnitarioOriginal: '100', estadoCosto: 'CONFIRMADO' },
        { ...base, cantidad: '2', costoUnitarioUsd: '10', monedaOriginal: 'USD', costoUnitarioOriginal: '10', estadoCosto: 'ESTIMADO' },
        { ...base, cantidad: '1', costoUnitarioUsd: '5', monedaOriginal: 'USD', costoUnitarioOriginal: '5' },
      ] }],
    });
    expect([r.local.costoConfirmado, r.local.costoEstimado, r.local.costoPendiente]).toEqual(['700000.0000', '140000.0000', '35000.0000']);
    expect(r.totales.costoTotalLocal).toBe('875000');
  });
});
