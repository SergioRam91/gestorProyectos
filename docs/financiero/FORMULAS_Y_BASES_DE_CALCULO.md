# Fórmulas y bases de cálculo

Implementación única: `packages/shared/src/finanzas/motor.ts` (función pura, decimal.js, sin punto flotante). El backend la ejecuta dentro de transacciones y persiste el resultado; el frontend **no** recalcula: muestra lo que devuelve la API (incluido el simulador, que llama a `POST /analisis/simular`).

## 0. Convenciones
- Porcentajes se ingresan como número de por ciento: `1.5` = 1,5 %.
- Importes internos con 4 decimales, redondeo *half-up*. Presentación según la moneda (₲ 0 decimales, USD 2).
- Moneda del análisis `M` ∈ {PYG, USD}. Los costos de la planilla (USD) se convierten con el tipo de cambio del análisis: `importe_M = round4(importe_USD × TC)` (si `M = USD`, sin conversión).

## 1. Costos de ejecución (planilla) — con IVA incluido
Para cada línea ℓ de ítems ACTIVOS (costo bruto `CBℓ` ya incluye IVA; **no se suma IVA**):

| Concepto | Fórmula |
|---|---|
| Base imponible | `BIℓ = round4(CBℓ / (1 + tℓ/100))` |
| IVA incluido | `IVAℓ = CBℓ − BIℓ` |
| Crédito fiscal recuperable | `CFℓ = round4(IVAℓ × aℓ/100)` (aℓ = % acreditable; **nulo ⇒ 0 y advertencia**) |
| Crédito no recuperable | `NRℓ = IVAℓ − CFℓ` |
| Costo económico | `CEℓ = CBℓ − CFℓ` |

Condición tributaria: `GRAVADO` (tℓ = tasa), `EXENTO` y `NO_GRAVADO` (tℓ = 0 ⇒ IVA 0). Ejemplo del requerimiento: CB 11.000.000, t 10 % ⇒ BI 10.000.000, IVA 1.000.000; aℓ = 100/50/0 ⇒ CF 1.000.000/500.000/0.

Agregados de la planilla: `CB = Σ CBℓ` (= **costo total del proyecto**), con apertura por grupo de rubro: *componentes* (bien, equipo, hardware, licencia), *servicios* (servicio, mano de obra, instalación, configuración) y *otros costos de ejecución* (transporte, viáticos, consumibles, otro).

Tratamiento del crédito en el escenario (configurable): `SEGUN_COMPONENTES` (CF = Σ CFℓ) · `PORCENTAJE_UNIFORME p` (CF = round4(Σ IVAℓ × p/100)) · `SIN_CREDITO` (CF = 0).

**Costo económico del proyecto:** `C = CB − CF`.

## 2. Precio de venta
| Concepto | Fórmula |
|---|---|
| Precio neto | `PVN = round4(PVB / (1 + τ/100))` |
| Precio bruto | `PVB = PVN × (1 + τ/100)` (presentado al cliente; incluye IVA) |
| IVA débito | `IVA_D = PVB − PVN` |

τ = tasa de IVA de la venta (configurable). Ejemplo: PVB 110.000.000, τ 10 ⇒ PVN 100.000.000, IVA_D 10.000.000.

## 3. Administración (reglas invariables)
| Concepto | Base | Fórmula |
|---|---|---|
| Administración interna | **PV bruto** | `AI = round4(PVB × ai/100)` |
| Administración externa | **PV neto** | `AE = round4(PVN × ae/100)` |

Las bases están fijadas por restricción `CHECK` en la base de datos (`base_admin_interno = 'PRECIO_VENTA_BRUTO'`, `base_admin_externo = 'PRECIO_VENTA_NETO'`) y por el motor. Los porcentajes son independientes y configurables; cada concepto puede desactivarse. Ejemplo: 110.000.000 × 1,5 % = 1.650.000; 100.000.000 × 20 % = 20.000.000.

## 4. Pólizas (cada una con su modalidad)
| Modalidad | Monto asegurado (MA) | Costo |
|---|---|---|
| `PCT_PRECIO_BRUTO` | `round4(PVB × b/100)` | `round4(MA × r/100)` |
| `PCT_PRECIO_NETO` | `round4(PVN × b/100)` | `round4(MA × r/100)` |
| `PCT_MONTO_ASEGURADO` | ingresado (moneda de cobertura → M) | `round4(MA × r/100)` |
| `IMPORTE_FIJO` | opcional | importe (moneda → M) |
| `COTIZACION` | ingresado, independiente | costo cotizado (moneda → M con su TC) |
| `MANUAL` | opcional | importe con observación obligatoria |

b = % de base asegurada, r = tarifa de la aseguradora. `POL = Σ costos` de pólizas activas. **El monto asegurado nunca se suma como costo.** Ejemplos: 110.000.000 × 5 % × 0,7 % = 38.500; 110.000.000 × 30 % × 0,4 % = 132.000; cobertura USD 100.000 cotizada en USD 450 con TC 7.300 ⇒ ₲ 3.285.000.
Advertencias: cotización con vigencia vencida. Al cambiar el precio solo se recalculan las modalidades sobre precio; las cotizadas/fijas/manuales conservan su importe.

## 5. Conceptos adicionales (sin modificar código)
Cada concepto: modalidad `IMPORTE_FIJO` / `PCT_PRECIO_BRUTO` / `PCT_PRECIO_NETO` y clasificación `COSTO_DEFINITIVO` (resta antes de impuestos, deducible) o `IMPUESTO_DEFINITIVO` (resta después de impuestos).

## 6. Retenciones (afectan el flujo, no la utilidad)
| Concepto | Bases configurables | Fórmula |
|---|---|---|
| Retención de IVA | `IVA_DEBITO` (predeterminada), `PRECIO_VENTA_NETO`, `PRECIO_VENTA_BRUTO`, `MONTO_MANUAL` | `RI = round4(base × ri/100)` si aplica, si no 0 |
| Retención DNCP | `PRECIO_VENTA_NETO` (predeterminada), `PRECIO_VENTA_BRUTO`, `MONTO_MANUAL` | `RD = round4(base × d/100)` si aplica, si no 0 |

Tratamiento de la retención DNCP (configurable): `RETENCION_RECUPERABLE` (predeterminado; solo flujo) o `GASTO_DEFINITIVO` (pasa a resultados como costo definitivo). *Nota:* en la práctica paraguaya la contribución a la DNCP suele ser un gasto no recuperable; se deja configurable para que el área contable lo defina por proyecto.

## 7. Estado de resultados económico
```
RAI  = PVN − C − AI − AE − POL − Σ costos definitivos adicionales − (RD si GASTO_DEFINITIVO)
BIR  = (RAI | PVN | monto manual, según base_renta) + ajuste_fiscal
IR   = round4(max(0, BIR) × r/100)            (0 si no aplica)
UN   = RAI − IR − Σ impuestos definitivos adicionales
Margen neto (s/ PVN)         = UN / PVN
Margen (s/ PVB)              = UN / PVB
Rentabilidad sobre costo     = UN / C
```
No se resta el IVA débito (no es ingreso propio), no se resta el IVA crédito dos veces (ya está en C) y no se restan retenciones recuperables.

## 8. Flujo financiero y fiscal
```
Precio facturado            = PVB
Importe a cobrar            = PVB
Importe efectivamente cobrado = PVB − RI − RD
IVA neto                    = IVA_D − CF
Posición IVA                = IVA_D − CF − RI   → a pagar = max(0, pos); saldo a favor = max(0, −pos)
Egresos                     = CB + AI + AE + POL + Σ adicionales + IVA a pagar + IR (+ nada por RD: ya retenida)
Flujo de caja estimado      = cobrado − egresos
Pendiente de recuperar      = saldo a favor IVA + (RD si RETENCION_RECUPERABLE)
Conciliación (se verifica)  : Flujo de caja + Pendiente de recuperar = UN
```

## 9. Formación del precio (modo A: utilidad deseada)
Objetivo según criterio: `NETO_SOBRE_PRECIO_NETO` (UN = u·PVN), `NETO_SOBRE_PRECIO_BRUTO` (UN = u·PVB), `SOBRE_COSTO_ECONOMICO` (UN = u·C), `UTILIDAD_ABSOLUTA` (UN = U).
Se resuelve `f(PVN) = UN(PVN) − objetivo(PVN) = 0`:
1. **Resolución directa:** f es lineal por tramos (el único quiebre es `max(0, BIR)`). Se evalúa en dos puntos del tramo con resultado positivo y se despeja; se acepta si |f| ≤ tolerancia.
2. **Respaldo numérico:** bisección sobre un intervalo acotado por duplicación (máx. 200 iteraciones, tolerancia 0,0001).
3. **Escenario imposible:** si la pendiente es ≤ 0 (los porcentajes sobre el precio más la utilidad igualan o superan el 100 % del precio neto) o no hay cambio de signo, se informa el motivo con los porcentajes involucrados.
4. El PVB se **redondea hacia arriba** a la unidad mínima de la moneda y todo se recalcula hacia adelante desde ese PVB; se verifica que UN ≥ objetivo.

## 10. Presupuesto del cliente (modo B)
Presupuesto P con IVA (predeterminado) ⇒ PVB = P; sin IVA ⇒ PVN = P, PVB = P × (1 + τ/100). Se calcula todo hacia adelante y además:
| Indicador | Definición |
|---|---|
| Precio mínimo aceptable | PVB que da UN = 0 (punto de equilibrio), redondeado hacia arriba |
| Precio para la utilidad objetivo | PVB del modo A con los mismos parámetros |
| Reducción máxima admisible | `max(0, PVB − precio objetivo)` (descuento posible manteniendo la utilidad objetivo) |
| Margen de negociación disponible | `PVB − precio mínimo` (si es negativo, el presupuesto no cubre costos) |
| Cumple objetivo | `UN ≥ objetivo`; si no, advertencia con la diferencia |
