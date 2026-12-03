# Fórmulas del costo de adquisición, la planilla y el análisis por proyecto

Implementación única: `packages/shared/src/adquisicion/motor.ts` (`calcularCostoAdquisicion`), `packages/shared/src/costing/engine.ts` (`calcularPlanilla`) y `packages/shared/src/finanzas/motor.ts`. Todo el cálculo usa `decimal.js` (precisión 50, redondeo *half-up*); los importes unitarios se guardan con 6 decimales. La interfaz **no calcula**: muestra lo que devuelve la API (`POST /alternativas/simular` para la vista previa).

> Los porcentajes (IVA 10 %, estimación 35 %, AI, AE, renta, retenciones) son **valores de referencia editables** por alternativa, proyecto o escenario. No son reglas tributarias universales.

## 1. Nivel 1: alternativa de adquisición (bien o servicio)

### 1.1 Desglose de un importe según su IVA (precio y cada concepto)

| Tratamiento | IVA incluido | IVA adicional | Total pagado |
|---|---|---|---|
| Gravado, **IVA incluido** a tasa t | `importe − importe ÷ (1 + t/100)` | 0 | `importe` |
| Gravado, **IVA adicional** a tasa t | 0 | `importe × t/100` | `importe + IVA adicional` |
| Exento / no gravado | 0 | 0 | `importe` |
| Concepto **IVA de importación** | `importe` (todo es IVA) | 0 | `importe` |

`IVA = IVA incluido + IVA adicional`. El IVA se cuenta **una sola vez**.

`Crédito reconocido = IVA × % acreditable`. El % acreditable es 100 si es TOTAL, p si es PARCIAL (0 < p < 100), y 0 si es NO_ACREDITABLE. NO_DEFINIDA también da 0 y genera una advertencia.

### 1.2 Conceptos adicionales (sin límite, en orden)

| Tipo de cálculo | Importe |
|---|---|
| `IMPORTE_MANUAL` | Importe cargado. Si su moneda es distinta de la de la alternativa, se convierte con su TC (fecha y fuente registradas). |
| `PORCENTAJE_BASE` | `base × % / 100` |
| `FORMULA` | Expresión con `+ − * /` y paréntesis sobre variables. Analizador propio, sin `eval`. El resultado no puede ser negativo. |
| `INFORMATIVO` | Se muestra, pero **no** se suma ni forma base. |

Variables y bases. Cada concepto ve **solo los anteriores**, por lo que no hay circularidad:

| Variable | Base | Definición |
|---|---|---|
| `ORIGEN` | `PRECIO_ORIGEN` | Precio bruto de origen |
| `TRANSPORTE` | — | Σ transporte internacional |
| `SEGURO` | — | Σ seguro internacional |
| `CIF` | `VALOR_CIF` | `ORIGEN + TRANSPORTE + SEGURO` |
| `ARANCELES` | — | Σ aranceles |
| `TASAS` | — | Σ tasas aduaneras |
| `ADUANA` | `VALOR_ADUANA` | `CIF + ARANCELES + TASAS` |
| `ACUMULADO` | `SUBTOTAL_ACUMULADO` | Precio pagado + Σ totales de los conceptos anteriores |

Estados de los conceptos:
- `CONFIRMADO` y `ESTIMADO` se suman.
- `DESCARTADO` no se suma ni forma base.

### 1.3 Totales

```
COSTO_TOTAL_BRUTO  = total del precio + Σ total de los conceptos computados (+ ESTIMACIÓN si está activa)
IVA_TOTAL          = Σ IVA (precio + conceptos computados)
CRÉDITO_RECONOCIDO = Σ crédito (precio + conceptos computados)
COSTO_ECONÓMICO    = COSTO_TOTAL_BRUTO − CRÉDITO_RECONOCIDO
IMPORTE_ESTIMADO   = ESTIMACIÓN activa + Σ conceptos computados en estado ESTIMADO
```

### 1.4 Estimación porcentual (sugerida 35 %)

- Con el método `ESTIMACION_PORCENTUAL`:
  - `ESTIMACIÓN = ORIGEN × % / 100`.
  - Los conceptos cargados se conservan, pero **no se suman** ("cubierto por la estimación").
  - No reconoce crédito fiscal (criterio conservador, con advertencia).
- Con el método `DETALLADO`:
  - El % queda como referencia: se informan el importe y `diferencia = Σ detalle − estimación`.
  - **Nunca** se suman estimación y detalle.
- La sugerencia se toma de `parametro_estimacion_importacion`: el parámetro activo más específico. El peso de cada criterio es proveedor 8, país 4, modalidad 2, rubro 1. El usuario puede editarla.

### 1.5 Estado del costo
- `PENDIENTE_REVISION`: dato migrado sin revisar.
- `ESTIMADO`: `IMPORTE_ESTIMADO > 0` o estimación activa.
- `CONFIRMADO`: en cualquier otro caso.

### 1.6 Ejemplo verificado (prueba E2E por la interfaz)

Importación directa EXW Miami, en USD:

| Concepto | Cálculo | Importe | IVA | Crédito |
|---|---|---|---|---|
| Precio de origen (no gravado) | — | 1.000,00 | 0 | 0 |
| Flete aéreo (confirmado) | manual | 120,00 | 0 | 0 |
| Seguro internacional (estimado) | 1,5 % × ORIGEN | 15,00 | 0 | 0 |
| IVA de importación (100 % acreditable) | `CIF * 10 / 100` = 1.135 × 10 % | 113,50 | 113,50 | 113,50 |
| **Costo total bruto** | | **1.248,50** | | |
| **Costo económico** | 1.248,50 − 113,50 | **1.135,00** | | |

Estado: ESTIMADO (parte estimada 15,00). Con la sugerencia del 35 % y el método detallado, la estimación es de 350,00 como referencia y **no se suma**.

## 2. Nivel 2: planilla (consolidación sin duplicar)

Cada línea guarda una **copia congelada** de la alternativa elegida:
- Columnas `precio_origen_snapshot`, `modalidad_snapshot`, `incoterm_snapshot`, `iva_unitario_snapshot`, `credito_unitario_snapshot`, `costo_economico_unitario_snapshot`, `estado_costo`.
- JSON `composicion_snapshot` con los conceptos, el TC de la planilla y la fecha.

Valores unitarios en la moneda original; la planilla los convierte a USD con su TC:

```
subtotal bruto      = cantidad × costo total bruto unitario (USD)
IVA línea           = cantidad × IVA unitario de la composición        ← no se vuelve a desglosar con la tasa del componente
crédito línea       = cantidad × crédito unitario de la composición
subtotal económico  = subtotal bruto − crédito línea
```

- Las líneas **sin** alternativa siguen la regla anterior: el IVA está incluido a la tasa del componente.
- Totales de la planilla:
  - Bienes, servicios y otros costos directos.
  - `costo_ejecucion` (bruto), IVA, crédito y `costo_economico`.
  - Calidad del costo:
    ```
    costo_estimado   = Σ cantidad × importe estimado unitario (USD)
    costo_confirmado = Σ subtotal − estimado, de líneas con alternativa CONFIRMADA o ESTIMADA
    pendiente        = costo_ejecucion − confirmado − estimado
    ```
    Son pendientes las líneas con costo de referencia, los servicios por recursos, los costos modificados a mano y las alternativas migradas sin revisar.
- Una línea con composición no admite editar el IVA a mano (`TRIBUTO_DE_COMPOSICION`). Si se modifica el costo a mano, se descarta la composición y la línea queda pendiente.

Ejemplo E2E: 2 × EXW Miami, con TC 7.300 y costos en USD.

| Concepto | Importe |
|---|---|
| Bruto | 2.497,00 |
| Crédito | 227,00 |
| Económico | 2.270,00 |
| Estimado | 30,00 |
| Confirmado | 2.467,00 |

Al cambiar a la alternativa local (1.400 con IVA incluido): bruto 2.800,00 y económico 2.545,45. Todo queda confirmado.

## 3. Nivel 3: análisis financiero del proyecto

Sin rentabilidad por componente. Toma el costo consolidado de la planilla y usa las mismas fórmulas ya verificadas (`docs/financiero/FORMULAS_Y_BASES_DE_CALCULO.md`):

```
PVB = PVN × (1 + IVA%)
AI  = PVB × %AI          (administración interna, sobre el precio bruto)
AE  = PVN × %AE          (administración externa, sobre el precio neto)
IVA débito  = PVB − PVN
IVA neto    = IVA débito − crédito fiscal reconocido
Resultado antes de impuestos = PVN − costo económico − AI − AE − pólizas − otros
```

- Cálculo inverso, `UTILIDAD_OBJETIVO`: resuelve el PVN para el % de utilidad deseado.
- Presupuesto del cliente: resuelve el resultado para un PVB dado.

Escenarios ligados a una versión de planilla:
- El escenario guarda su `id_planilla`.
- `vinculoPlanilla` vale `DESACTUALIZADO` en estos casos:
  - la planilla fue reemplazada o anulada;
  - existe una versión posterior;
  - los costos cambiaron después del último cálculo.
- Los resultados históricos **no se recalculan**.
- `POST /analisis/:id/proyectar-version-vigente` crea un escenario **nuevo**, con la misma configuración, sobre la versión vigente: la aprobada, o si no la más reciente.
