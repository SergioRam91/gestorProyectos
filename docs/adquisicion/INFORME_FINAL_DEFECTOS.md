# Informe final de defectos: costo de adquisición y análisis por proyecto

Fecha: 2026-12-03 · Rama `adquisicion-y-analisis-proyecto`

## 1. Defectos del sistema anterior corregidos por la reingeniería

| # | Severidad | Defecto | Corrección | Prueba |
|---|---|---|---|---|
| R1 | **Crítica** | La planilla re-desglosaba el IVA con la tasa del componente sobre el costo total. En una importación, el IVA real (el de importación, una parte del costo) quedaba mal calculado y el crédito fiscal también. | Con alternativa, el IVA y el crédito de la línea salen de su composición (snapshot unitario). Sin alternativa se mantiene la regla anterior. | Caso 5 (`adquisicion.spec.ts`), E2E paso 5 |
| R2 | Alta | Un único importe por componente y proveedor (`UNIQUE`). No se podían comparar alternativas (local frente a importación) ni registrar costos adicionales. | Varias alternativas por componente con composición ilimitada | Casos 1–4, E2E pasos 3–4 |
| R3 | Alta | No existía modalidad, Incoterm, precio de origen ni estimación | Campos y catálogos nuevos; estimación del 35 % como referencia editable que no se suma | Casos 2 y 4 |
| R4 | Media | Los escenarios no avisaban cuando la planilla cambiaba de versión | `vinculoPlanilla` (vigente / desactualizado y motivos) y "proyectar con la versión vigente" | Caso 10, E2E paso 7 |
| R5 | Media | No se distinguían costos confirmados, estimados y pendientes | Estado del costo por alternativa y por línea; totales en la planilla y el análisis | Casos 5 y 9, E2E pasos 5–6 |

## 2. Defectos encontrados y corregidos durante esta implementación

| # | Severidad | Defecto | Causa | Corrección |
|---|---|---|---|---|
| D1 | Alta | Las líneas con composición y acreditabilidad "no definida" se contaban como líneas con crédito configurado (`lineasSinCredito` 2 en lugar de 4) | El desglose consideraba configurado todo snapshot con composición | `creditoDefinido` en el snapshot; solo cuenta si la acreditabilidad está definida o no hay IVA |
| D2 | Alta | "Sugerir porcentaje" cambiaba el método a estimación aunque hubiera costos detallados, y dejaba de sumar los costos reales cargados | La acción fijaba siempre `ESTIMACION_PORCENTUAL` | Con detalle cargado, el % queda como referencia (no se suma). Sin detalle, pasa a ser el método. Detectado por la prueba E2E. |
| D3 | Media | En pantallas de 1.366–1.440 px, la columna "Subtotal económico" de la planilla quedaba oculta tras el desplazamiento horizontal | El panel lateral de totales reducía el ancho de la tabla | El panel lateral se muestra al costado desde 1.536 px; debajo en pantallas menores. Columnas más compactas. |
| D4 | Baja | Porcentajes de calidad del costo con punto decimal ("100.00 %") | Se mostraba el texto crudo | `formatPorcentaje` (es-PY) |
| D5 | Baja | Importes partidos en dos líneas en la tabla de alternativas | Columnas estrechas | `whitespace-nowrap` |
| D6 | Baja (pruebas) | El parámetro general del 35 % se perdía en la base de pruebas por `TRUNCATE … CASCADE` | Limpieza de pruebas | La semilla y el ayudante de pruebas lo reinsertan de forma idempotente |
| D7 | Baja (pruebas) | Tres textos de la suite de aceptación quedaron obsoletos por el rediseño | Cambio de interfaz intencional | Se actualizaron los selectores; no se cambió ningún valor esperado |

## 3. Regresión completa

| Suite | Resultado |
|---|---|
| Motores (`@erp/shared`) | 66 / 66 |
| Integración API + PostgreSQL | 114 / 114 |
| E2E adquisición y análisis | 7 / 7 pasos |
| Aceptación existente | 23 / 23 pasos |
| Auditoría: funcional | 151 / 151 |
| Auditoría: técnica | 39 / 39 |
| Auditoría: rendimiento | 8 / 8 |
| Auditoría: adversarial | 18 / 18 |
| Auditoría: interfaz | 18 / 18 |
| Auditoría: sonda de venta y verificaciones adicionales | 6 / 7 (X07, despliegue Docker en el Windows 11 del usuario, **no ejecutado**: no hay un equipo Windows en este entorno) |

## 4. Defectos abiertos: ninguno conocido

## 5. Riesgos residuales y limitaciones (no son defectos)

1. **Alternativas migradas pendientes de revisión.** Los precios existentes se migraron con IVA incluido según el componente y sin costos adicionales, porque así se registraban. Mientras nadie las revise, las líneas que las usen figuran como *pendientes* en la calidad del costo. Es intencional: no se inventan fletes ni impuestos.
2. **Porcentajes de referencia.**
   - El 35 % de estimación, el IVA 10 %, la renta y las retenciones son valores editables por alternativa, proyecto o escenario.
   - El área contable debe validar los valores predeterminados.
   - Los parámetros de estimación se administran por API (`/parametros-estimacion`). No hay todavía una pantalla de administración propia.
3. **Exportación PDF.** El Excel incorpora por línea la modalidad, el Incoterm, el crédito, el subtotal económico y la calidad del costo. El PDF mantiene el formato anterior, con el costo económico solo en el resumen.
4. **Docker en Windows.** Los cambios incluyen una migración nueva. Hay que aplicarla con `prisma migrate deploy` y luego ejecutar la semilla (Incoterms y parámetro del 35 %). Ver el README.
5. **Proyección automática.** Cuando la planilla cambia, los escenarios **no** se recalculan solos (se conservan como históricos). El usuario decide proyectar uno nuevo.
