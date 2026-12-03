# Informe de pruebas matemáticas

Fecha: 2026-12-02 · Motor: `packages/shared/src/finanzas/motor.ts` · Pruebas unitarias: `motor.test.ts` (32) y `costing/engine.test.ts` (9) · Pruebas de integración contra PostgreSQL: `apps/api/test/integration/finanzas.spec.ts` (20)

**Resultado: 41/41 pruebas unitarias y 20/20 de integración aprobadas.** Cada valor esperado se calculó a mano y está escrito en la prueba; las de integración verifican además lo persistido en las tablas.

## Pruebas obligatorias (§16)

| # | Escenario | Valores verificados | Unidad | Integración (API + BD) |
|---|---|---|---|---|
| 1 | Administración interna y externa | PVB 110.000.000 → PVN 100.000.000; AI 1,5 % s/ **bruto** = **1.650.000**; AE 20 % s/ **neto** = **20.000.000**; se comprueba que no se usan las bases cruzadas ni el costo | ✓ | ✓ `administracion_financiera` guarda base y base utilizada |
| 2 | Mantenimiento de oferta | 110.000.000 × 5 % × 0,7 % = **38.500** (asegurado 5.500.000) | ✓ | ✓ |
| 3 | Fiel cumplimiento | 110.000.000 × 30 % × 0,4 % = **132.000** (asegurado 33.000.000) | ✓ | ✓ |
| 4 | Póliza independiente | Cobertura USD 100.000, cotización USD 450 × TC 7.300 = **₲ 3.285.000**; en análisis USD: **USD 450**; el monto asegurado no suma | ✓ | ✓ |
| 5 | Presupuesto ₲110.000.000 con IVA | PVN 100.000.000; IVA débito 10.000.000; AI 1.650.000; AE 20.000.000; pólizas 500.000 (ver tabla siguiente) | ✓ | ✓ |
| 6 | Utilidad deseada 35 % | Precio resuelto y verificado hacia adelante (ver tabla siguiente) | ✓ | ✓ |
| 7 | Porcentajes variables | 4 combinaciones de IVA (0/5/10 %), AI, AE, retención (0–100 %), renta y utilidad; cada importe se recalcula con su base | ✓ | ✓ (cambio de configuración por API) |
| 8 | Actualización del precio | 110 → 132 millones: AI **1.980.000**, AE **24.000.000**, fiel cumplimiento **158.400**; cotización sin cambio; auditoría con precio anterior | ✓ | ✓ |
| 9 | Retenciones | Ret. IVA 30 % del IVA débito = **3.000.000**; DNCP 0,5 % del neto = **500.000**; **utilidad idéntica** con y sin retenciones; cobrado 106.500.000; flujo + pendiente = utilidad (diferencia 0) | ✓ | ✓ |
| 10 | IVA | Costo 11.000.000 → base 10.000.000, IVA 1.000.000; crédito 100 % / 50 % / 0 % = 1.000.000 / 500.000 / 0; tasa 5 %; IVA neto = débito − crédito; costo no se incrementa | ✓ | ✓ (cambio de acreditabilidad de la línea) |
| 11 | Versionado | v1 aprobada; v2 con AE 25 %; resultado de v1 idéntico byte a byte; v1 → REEMPLAZADO al aprobar v2; trigger impide modificar v1 por SQL | — | ✓ |

### Prueba 5 — desarrollo
| Paso | Sin acreditabilidad configurada | Con IVA de costos 100 % acreditable |
|---|---|---|
| Costo de ejecución (con IVA) | 60.000.000 | 60.000.000 |
| IVA incluido en costos | 5.454.545,4545 | 5.454.545,4545 |
| Crédito fiscal reconocido | **0** (no se asume) | 5.454.545,4545 |
| Costo económico | 60.000.000 | 54.545.454,5455 |
| Resultado antes de impuestos = 100.000.000 − C − 1.650.000 − 20.000.000 − 500.000 | 17.850.000 | 23.304.545,4545 |
| Impuesto a la renta 10 % | 1.785.000 | 2.330.454,5455 |
| Utilidad neta | **16.065.000** | **20.974.090,9090** |
| Margen neto (s/ PVN) | 16,065 % (no alcanza el 35 % → advertencia) | 20,97 % |
| Precio mínimo aceptable (utilidad 0) | 84.939.375 | 77.281.430 |
| Precio para utilidad 35 % | 168.647.051 | 153.442.208 |

### Prueba 6 — cálculo inverso
Despeje (sin crédito): 0,9·(PVN·(1 − 0,0165 − 0,20) − 60.500.000) = 0,35·PVN ⇒ PVN = 54.450.000 / 0,35515 = 153.315.500,49.

| Concepto | Valor del motor |
|---|---|
| PV bruto (redondeado ↑ a ₲1) | 168.647.051 |
| PV neto | 153.315.500,9091 |
| Adm. interna (1,5 % × PVB) | 2.529.705,7650 |
| Adm. externa (20 % × PVN) | 30.663.100,1818 |
| Resultado antes de impuestos | 59.622.694,9623 |
| Impuesto a la renta | 5.962.269,4962 |
| Utilidad neta | 53.660.425,4661 |
| Objetivo (35 % × PVN) | 53.660.425,3182 |
| Exceso por redondeo | 0,15 (menor a ₲1) |
| Método | Directo (tramo lineal) |

Verificación independiente: recalcular hacia adelante desde el PVB da la misma utilidad, y el resultado antes de impuestos coincide con la suma manual de sus componentes (prueba unitaria y prueba de integración con los importes persistidos).

## Pruebas adicionales
- Criterios de utilidad: % s/ PV bruto, % s/ costo económico (25 % × 60.000.000 = 15.000.000) y utilidad absoluta.
- Escenario imposible (AE 60 % + utilidad 45 %): error explicativo; por API el análisis se guarda sin resultado y con el mensaje.
- Respaldo numérico: con un ajuste fiscal que coloca la solución en el tramo sin impuesto, la resolución directa no converge y la bisección encuentra el precio (método NUMERICO; un guaraní menos no alcanza el objetivo).
- Saldo de IVA a favor (retención 100 %): IVA a pagar 0, saldo 5.454.545,4545, utilidad sin cambios, conciliación exacta.
- DNCP como gasto definitivo: reduce la utilidad exactamente una vez (500.000).
- Validaciones: porcentajes fuera de 0–100, importes negativos, póliza manual sin observación, presupuesto cero; sin división por cero (márgenes nulos).
- Planilla: el costo total es solo ejecución; desglose de IVA por línea (redondeo por línea), sin asumir acreditabilidad; regla de redondeo única para servicios por recursos (DEF-020).

## Precisión
Aritmética decimal exacta (decimal.js, 50 dígitos) y `DECIMAL` en PostgreSQL; importes a 4 decimales con redondeo half-up; el precio bruto final se redondea hacia arriba a la unidad de la moneda (₲1 / US$0,01).
