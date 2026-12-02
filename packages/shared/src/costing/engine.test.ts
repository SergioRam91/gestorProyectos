import { describe, expect, it } from 'vitest';
import {
  calcularPlanilla,
  consolidarRegistroOportunidad,
  convertirAUsd,
  costoLinea,
  costoServicioPorRecursos,
  ErrorCalculo,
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

  it('planilla vacía da cero', () => {
    const r = calcularPlanilla({ tipoCambio: '7000', items: [] });
    expect(r.totales.costoTotal).toBe('0.0000');
    expect(r.totales.costoTotalLocal).toBe('0');
  });
});
