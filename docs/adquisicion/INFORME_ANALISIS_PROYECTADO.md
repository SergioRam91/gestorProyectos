# Informe de pruebas: costo de adquisición simplificado y análisis financiero proyectado

Fecha: 2026-12-03 · Rama `analisis-proyectado-simplificado` · Auditoría previa: [`AUDITORIA_ANALISIS_PROYECTADO.md`](AUDITORIA_ANALISIS_PROYECTADO.md).

Todos los resultados del análisis son **proyecciones**: no son una liquidación tributaria definitiva.

## 1. Fórmulas

### Adquisición (por alternativa)

| Concepto | Fórmula |
|---|---|
| IVA incluido | base imponible = precio / (1 + tasa); IVA contenido = precio − base |
| IVA adicional | IVA = precio × tasa; precio con IVA = precio + IVA (se suma una sola vez) |
| Importación y nacionalización | Uno de tres métodos, **excluyentes**: % sobre el precio, **importe fijo** o detalle de conceptos |
| Costo total de adquisición | precio con IVA + importación y nacionalización |

No se pide crédito fiscal. Se conserva el IVA contenido para el análisis.

### Análisis del proyecto

| Concepto | Fórmula |
|---|---|
| Crédito fiscal proyectado | IVA contenido de la planilla × % proyectado del escenario (`PORCENTAJE_UNIFORME`). Los análisis anteriores con `SEGUN_COMPONENTES` usan la acreditabilidad registrada. |
| IVA a pagar / saldo a favor | máx(débito − crédito − retención IVA, 0) / máx(crédito + retención IVA − débito, 0) |
| Base de renta | RAI + ajuste fiscal − deducciones |
| Renta a pagar / saldo a favor | máx(IR − retención de renta, 0) / máx(retención de renta − IR, 0) |
| Utilidad neta proyectada | RAI − IR − impuestos definitivos − retenciones definitivas |
| Cobrado | PVB − (ret. IVA + ret. DNCP + ret. renta + otras retenciones recuperables y definitivas) |
| Efectivo disponible proyectado | cobrado − costos − pagos de impuestos |
| Pendiente de recuperar | saldo IVA + DNCP recuperable + saldo renta + otras retenciones recuperables |
| Conciliación | efectivo disponible + pendiente de recuperar = utilidad neta proyectada |

## 2. Casos obligatorios

| Caso | Descripción | Valores verificados a mano | Dónde se verifica |
|---|---|---|---|
| 1 | Adquisición con IVA incluido, sin crédito | base imponible e IVA contenido desglosados; costo total = precio + importación | `packages/shared/src/adquisicion/motor.test.ts`, `analisis-proyectado.spec.ts`, E2E `adquisicion` |
| 2 | Estimación por importe fijo | 1.000 + 300 = 1.300; no se suma con el detalle | motor, API, E2E |
| 3 | Planilla consolidada | 45M bienes + 11M servicio = 56M; IVA contenido 4M | `analisis-proyectado.spec.ts` |
| 4 | Crédito proyectado e IVA a pagar | costos 55M brutos, IVA 5M | `packages/shared/src/finanzas/proyectado.test.ts` |
| 5 | Escenario esperado | PVB ₲110M: UN 25.065.000; efectivo 23.350.000; pendiente 1.715.000. API: UN 23.715.000; efectivo 22.215.000 | `proyectado.test.ts`, `analisis-proyectado.spec.ts` |
| 6 | Retenciones (IVA, renta, DNCP, otras) | recuperables solo afectan el efectivo; definitivas reducen la utilidad; la retención de IVA se imputa una sola vez | `proyectado.test.ts`, API, E2E (retención agregada desde la interfaz) |
| 7 | Utilidad frente a efectivo | conciliación exacta en todos los escenarios | `proyectado.test.ts`, API |
| 8 | Escenarios independientes y trazabilidad | optimista PVB 121M: UN 32.116.500 / efectivo 30.566.500. API a 121M: UN 30.766.500 / efectivo 29.216.500; a 132M: UN 37.818.000. Versión de planilla vinculada. | `proyectado.test.ts`, API, E2E (versión anterior) |

## 3. Resultados de regresión

| Suite | Resultado |
|---|---|
| Paquete compartido (motores) | 85/85 |
| API (integración) | 121/121 |
| E2E `adquisicion` | 7/7 |
| E2E `aceptacion` | 23/23 |
| Auditoría funcional | 151/151 |
| Auditoría técnica | 39/39 |

Todo se ejecutó solo en bases aisladas (`erp_test`, `erp_e2e`, `erp_auditoria`).

## 4. Riesgos residuales

- **Acreditabilidad anterior**: los datos cargados antes se conservan. Los análisis con `SEGUN_COMPONENTES` la siguen usando, así que no cambia ningún resultado existente.
- **Configuraciones sin %**: con `SEGUN_COMPONENTES` y componentes nuevos (acreditabilidad `NO_DEFINIDA`), el crédito proyectado es 0 y se muestra una advertencia. Esto se mantiene hasta que el escenario define el % del IVA contenido que se proyecta acreditar. Es intencional: no se asume que todo IVA sea acreditable.
- **Exportaciones**: el Excel y el PDF de la planilla muestran «IVA contenido» en lugar de crédito y costo económico. Un proceso externo que lea esas columnas debe ajustarse.
- **Migración**: `20261204120000_analisis_proyectado` debe aplicarse (`prisma migrate deploy`) antes de usar la nueva versión. Solo agrega cosas.
