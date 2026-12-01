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
  it('suma cantidad × costo de cada recurso', () => {
    expect(
      costoServicioPorRecursos([
        { cantidad: '8', costoUnitarioUsd: '25' }, // horas ingeniero
        { cantidad: '16', costoUnitarioUsd: '12.5' }, // horas técnico
        { cantidad: '1', costoUnitarioUsd: '40.333333' }, // viáticos
      ]),
    ).toBe('440.333333');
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

describe('calcularPlanilla', () => {
  const base = {
    tipoCambio: '7500',
    items: [
      // Ítem 1: FortiGate 50G + FortiCare 3 años
      {
        estado: 'ACTIVO' as const,
        componentes: [
          { tipo: 'BIEN' as const, cantidad: '2', costoUnitarioUsd: '650', registroOportunidad: true },
          { tipo: 'BIEN' as const, cantidad: '2', costoUnitarioUsd: '310.5', registroOportunidad: false },
        ],
      },
      // Ítem 2: servicio de instalación
      {
        estado: 'ACTIVO' as const,
        componentes: [{ tipo: 'SERVICIO' as const, cantidad: '1', costoUnitarioUsd: '440', registroOportunidad: false }],
      },
      // Ítem 3: excluido, no suma
      {
        estado: 'EXCLUIDO' as const,
        componentes: [{ tipo: 'BIEN' as const, cantidad: '10', costoUnitarioUsd: '1000', registroOportunidad: false }],
      },
    ],
    costosAdmin: [],
  };

  it('calcula ítems, consolidado de oportunidad y total de componentes', () => {
    const r = calcularPlanilla(base);
    expect(r.items[0].costoTotal).toBe('1921.0000');
    expect(r.items[0].registroOportunidad).toBe('PARCIAL');
    expect(r.items[1].costoTotal).toBe('440.0000');
    expect(r.items[2].costoTotal).toBe('10000.0000'); // se informa pero no suma
    expect(r.totales.costoComponentes).toBe('2361.0000');
    expect(r.totales.costoBienes).toBe('1921.0000');
    expect(r.totales.costoServicios).toBe('440.0000');
    expect(r.totales.costoTotal).toBe('2361.0000');
    expect(r.totales.costoTotalLocal).toBe('17707500');
  });

  it('aplica costos administrativos en orden y con distintas bases', () => {
    const r = calcularPlanilla({
      ...base,
      montoReferencialVentaUsd: '10000',
      costosAdmin: [
        // Declarado primero pero es INTERNO: debe usar el subtotal con externos completo
        { categoria: 'ADMIN_INTERNO', tipoCalculo: 'PORCENTAJE', porcentaje: '5', estrategiaBase: 'SUBTOTAL_CON_EXTERNOS' },
        { categoria: 'GESTION', tipoCalculo: 'PORCENTAJE', porcentaje: '1', estrategiaBase: 'MONTO_MANUAL', montoBaseManual: '3000' },
        { categoria: 'GESTION', tipoCalculo: 'PORCENTAJE', porcentaje: '2', estrategiaBase: 'MONTO_REFERENCIAL_VENTA' },
        { categoria: 'ADMIN_EXTERNO', tipoCalculo: 'PORCENTAJE', porcentaje: '3', estrategiaBase: 'SUBTOTAL_CON_GESTIONES' },
        { categoria: 'ADMIN_EXTERNO', tipoCalculo: 'IMPORTE_FIJO', importe: '15.5' },
        { categoria: 'ADMIN_INTERNO', tipoCalculo: 'MANUAL', importe: '20' },
      ],
    });
    // Gestiones: 30 + 200 = 230
    expect(r.costosAdmin[1]).toEqual({ montoBase: '3000.0000', importe: '30.0000' });
    expect(r.costosAdmin[2]).toEqual({ montoBase: '10000.0000', importe: '200.0000' });
    expect(r.totales.costoGestiones).toBe('230.0000');
    // Externo: (2361 + 230) × 3 % = 77.73 ; + 15.5 = 93.23
    expect(r.costosAdmin[3]).toEqual({ montoBase: '2591.0000', importe: '77.7300' });
    expect(r.totales.costoAdministrativoExterno).toBe('93.2300');
    // Interno: (2361 + 230 + 93.23) × 5 % = 134.2115 ; + 20 = 154.2115
    expect(r.costosAdmin[0]).toEqual({ montoBase: '2684.2300', importe: '134.2115' });
    expect(r.totales.costoAdministrativoInterno).toBe('154.2115');
    expect(r.totales.costoTotal).toBe('2838.4415');
    expect(r.totales.costoTotalLocal).toBe('21288311');
  });

  it('impide bases circulares', () => {
    expect(() =>
      calcularPlanilla({
        ...base,
        costosAdmin: [{ categoria: 'GESTION', tipoCalculo: 'PORCENTAJE', porcentaje: '1', estrategiaBase: 'SUBTOTAL_CON_GESTIONES' }],
      }),
    ).toThrow(/no está permitida/);
    expect(() =>
      calcularPlanilla({
        ...base,
        costosAdmin: [{ categoria: 'ADMIN_EXTERNO', tipoCalculo: 'PORCENTAJE', porcentaje: '1', estrategiaBase: 'SUBTOTAL_CON_EXTERNOS' }],
      }),
    ).toThrow(/no está permitida/);
  });

  it('exige monto referencial si se usa esa base', () => {
    expect(() =>
      calcularPlanilla({
        ...base,
        costosAdmin: [{ categoria: 'GESTION', tipoCalculo: 'PORCENTAJE', porcentaje: '1', estrategiaBase: 'MONTO_REFERENCIAL_VENTA' }],
      }),
    ).toThrow(/monto referencial/);
  });

  it('planilla vacía da cero', () => {
    const r = calcularPlanilla({ tipoCambio: '7000', items: [], costosAdmin: [] });
    expect(r.totales.costoTotal).toBe('0.0000');
    expect(r.totales.costoTotalLocal).toBe('0');
  });
});
