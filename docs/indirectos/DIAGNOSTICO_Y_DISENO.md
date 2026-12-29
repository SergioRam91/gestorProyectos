# Gastos indirectos por proyecto: diagnóstico y diseño

Fecha: 2026-12-29. Rama `gastos-indirectos`. Base: `main` en 274383b (incluye el PR #6).

## 1. Diagnóstico de la arquitectura actual

### 1.1 Qué existe y cómo se relaciona con el nuevo módulo

| Pieza actual | Ubicación | Relación con los gastos indirectos |
|---|---|---|
| Proyecto (`proyecto`) | `schema.prisma` | Es el núcleo. Estados: IDENTIFICADO → PREVENTA → PROPUESTA_PRESENTADA → ADJUDICADO → EN_EJECUCION → CERRADO (o PERDIDO / CANCELADO). No existe un estado «ejecución finalizada» ni «cierre administrativo». |
| Planilla de costos (`planilla_costo`), por versión | `modules/costing` | Solo registra el **costo directo de ejecución**: bienes, servicios y otros. Tiene su TC con fuente y el consolidado en Gs por línea. Es la base del costo directo del análisis. |
| Costos administrativos de la planilla (`costo_administrativo`) | modelo `LEGACY_V1` | Solo histórico, de solo lectura. Las versiones nuevas no lo usan. No se toca. |
| Servicios por recursos (`servicio_recurso`, `item_componente_recurso`) | catálogo y planilla | Mano de obra **directa** de instalación y ejecución, cotizada como componente. Riesgo de duplicación con las horas internas (regla 9.2). |
| Análisis financiero (`analisis_financiero`) | `modules/finanzas` y `packages/shared/src/finanzas/motor.ts` | Escenarios por versión de planilla. Cálculo inverso del precio, IVA, renta, retenciones, pólizas e imprevistos. Los aprobados no se recalculan (triggers). |
| Conceptos del análisis (`analisis_concepto`) | análisis | La clasificación `COSTO_DEFINITIVO` («otros costos definitivos») ya permite cargar a mano un gasto adicional. Riesgo de duplicación con el nuevo módulo. |
| Administración interna y externa | motor | AI = PV bruto × %; AE = PV neto × %. Son cargos porcentuales; no se modifican. |
| Imprevistos (`analisis_riesgo`, % o matriz) | motor y análisis | Base: el **costo directo** de la planilla, o sus partes. Costo ajustado = directo + reserva. |
| Criterio de crédito fiscal | motor | Automático / conservador / personalizado sobre el IVA contenido en los costos. |
| Auditoría (`auditoria`) | transversal | Guarda antes y después en JSON, el usuario y el proyecto. Se reutiliza. |
| Permisos | `packages/shared/src/permisos.ts` | Códigos `modulo.recurso.accion`, globales o por proyecto. Roles iniciales: Administrador, Gerencia, Coordinador, Ingeniero de preventa y Asesor comercial. **No existen** los roles Administración ni Legal. |
| Archivos | — | No hay almacenamiento de documentos. Solo existe la importación de Excel/CSV (en memoria). |

### 1.2 Fórmulas actuales que intervienen (motor compartido)

```
costoAjustado   = costoDirecto + reservaImprevistos
costoEconomico  = costoAjustado − créditoFiscalProyectado
RAI             = PVN − costoEconomico − AI − AE − pólizas − costosDefinitivos − DNCP(gasto)
PVB             = PVN × (1 + tasaIVA)     (el precio se resuelve en forma inversa para la utilidad deseada)
```

Hoy la fórmula no tiene ningún término de gasto indirecto: o se omite, o se carga a mano como «otro costo definitivo», sin IVA, sin trazabilidad y sin real contra estimado.

### 1.3 Brechas respecto de la especificación

| # | Brecha | Consecuencia |
|---|---|---|
| G1 | No hay catálogo de categorías ni conceptos de gasto indirecto | Los gastos internos quedan invisibles en el costo. |
| G2 | No hay recursos internos con costo por hora ni historial de costos | No se pueden valorizar las horas de preventa, legal o administración. |
| G3 | No hay políticas de distribución con vigencia | La estructura no se asigna, o se asigna sin criterio documentado. |
| G4 | El motor no tiene un término de gasto indirecto, ni su IVA ni su crédito | El precio no cubre esos gastos y el crédito fiscal queda incompleto. |
| G5 | No hay etapa real ni comparación | No se puede medir la desviación ni aprender para la próxima oferta. |
| G6 | No hay controles contra la duplicación con conceptos manuales, mano de obra directa o administración porcentual | Riesgo de contar dos veces. |
| G7 | Faltan los roles Administración y Legal, y los permisos del módulo | No se puede delegar el registro por área. |
| G8 | No hay almacenamiento de comprobantes | Hace falta decidir cómo guardar el documento de respaldo (ver §6). |

## 2. Modelo de datos propuesto

Todas las tablas son nuevas, con columnas de creación, modificación y usuario. La migración es **no destructiva**: no modifica ninguna fila existente.

### 2.1 Configuración (catálogo)

| Tabla | Campos principales |
|---|---|
| `indirecto_categoria` | código, nombre, `area` (ADMINISTRACION, LEGAL, PREVENTA_INGENIERIA, ESTRUCTURA), `cubierta_por_administracion` (NINGUNA, INTERNA o EXTERNA: la política de exclusión de §7.2), orden, estado. |
| `indirecto_concepto` | categoría, código, nombre, `metodo` (DIRECTO, HORAS, DISTRIBUCION), tratamiento tributario predeterminado, `tipo_gasto` (ESPECIFICO o GENERAL), estado. Siembra: los 37 conceptos de §2. |
| `departamento` | nombre, estado. |
| `recurso_interno` | nombre o puesto, departamento, categoría de gasto, estado. **No** guarda el costo: lo guarda el historial. |
| `recurso_costo` (historial) | recurso, costo laboral mensual total (salario, cargas, beneficios y otros, desglosados de forma opcional), horas productivas mensuales, **costo por hora** (calculado y guardado), moneda, vigencia desde/hasta. Sin solapamientos (constraint de exclusión). Solo inserción. |
| `politica_distribucion` | concepto, `base` (ver §3.3), porcentaje o importe, importe del gasto general del período (si la base es el pool), período o vigencia desde/hasta, documento que la sustenta, estado (BORRADOR, APROBADA, REEMPLAZADA), aprobada por/en. Las versiones son de solo inserción: un cambio de política crea una versión nueva y no altera los cálculos anteriores (regla 9.10). |

### 2.2 Gastos del proyecto

| Tabla | Campos principales |
|---|---|
| `gasto_indirecto` | proyecto; planilla de origen (opcional, define el TC); categoría; concepto; método; descripción; proveedor o responsable; `origen` (ESTIMADO o NO_PREVISTO); `estado` (ESTIMADO, CONFIRMADO, EJECUTADO, NO_EJECUTADO, CANCELADO); moneda; tratamiento tributario y tasa; **estimado**: cantidad, precio unitario, importe y TC; **real**: cantidad, precio unitario, importe, TC y fecha; justificación de la diferencia; revisión de duplicado (NINGUNA, PENDIENTE o REVISADA, con su motivo); observaciones; versión (bloqueo optimista). |
| `gasto_indirecto_hora` | gasto; recurso; actividad; horas **estimadas** con un *snapshot* del costo por hora y del id de `recurso_costo`; horas **reales** con su propio *snapshot* (puede diferir del estimado: se conservan las dos referencias, §3.2). |
| `gasto_indirecto_distribucion` | gasto; *snapshot* de la versión de política aplicada: base, %, importe del pool y **monto de la base resuelta**. |
| `gasto_indirecto_documento` | gasto; etapa (ESTIMACION o REAL); tipo, número y fecha del comprobante; archivo (ver decisión §6). |
| `indirectos_cierre` | proyecto; estado (ABIERTO o CERRADO); cerrado por y fecha; totales congelados al cierre. |

Las diferencias (absoluta y %) **no se guardan como columnas editables**: se calculan siempre con el motor, para que no puedan quedar inconsistentes. Sí se congelan en `indirectos_cierre` al cerrar.

El historial de cambios se registra en la `auditoria` existente: crear, editar, confirmar, registrar el real, cerrar, aprobar la política y revisar un duplicado.

### 2.3 Vínculo con el análisis

`analisis_financiero` no necesita columnas nuevas para el vínculo, porque el análisis toma los gastos **estimados vigentes del proyecto**. Al calcular, se guarda en `resultado_financiero.detalle` el *snapshot* del total indirecto y su desglose. Se agregan columnas de resultado (`gastos_indirectos`, `iva_indirectos` y `credito_indirectos`) para los reportes.

Un análisis en borrador queda marcado «desactualizado» cuando los gastos estimados cambian después de su cálculo, con la misma mecánica que `costosDesactualizados`. Un análisis aprobado conserva su *snapshot* (regla 9.9).

## 3. Fórmulas

Todas se implementan en `packages/shared/src/indirectos/motor.ts` con decimal.js, con 4 decimales y redondeo HALF_UP. Los importes en Gs se redondean a 0 decimales al final de cada gasto.

### 3.1 Asignación directa
```
importe = cantidad × precioUnitario        (si no se indican, importe ingresado)
```

### 3.2 Horas
```
costoHora   = costoLaboralMensualTotal / horasProductivasMensuales      (guardado en recurso_costo)
gasto       = Σ horasEstimadas × costoHoraSnapshotEstimado              (oferta)
gastoReal   = Σ horasReales × costoHoraSnapshotReal                     (cierre; por defecto el snapshot estimado,
                                                                          actualizable a la vigencia del período real)
```
Caso 1: 8.000.000 / 160 = 50.000 por hora; × 30 h = **1.500.000**.

### 3.3 Distribución (cada concepto tiene su propia base)

| Base | Gasto asignado |
|---|---|
| `POOL_PERIODO` (gasto general del período) | importe del pool × %. Caso 3: 20.000.000 × 10 % = **2.000.000** |
| `COSTO_DIRECTO` | costo directo consolidado en Gs de la planilla × % |
| `COSTO_HORAS` | Σ costo de las horas indirectas asignadas al proyecto × % |
| `PRECIO_VENTA_NETO` | PVN × %. Depende del precio, así que se resuelve **dentro** del cálculo inverso, igual que la administración externa |
| `VOLUMEN_PROYECTOS` | importe del pool × (costo directo del proyecto / volumen total de proyectos del período, indicado en la política) |
| `IMPORTE_FIJO` | importe fijo por proyecto |
| `MANUAL` | importe ingresado, con justificación obligatoria |

### 3.4 Tributario (por gasto)

| Condición | Importe bruto | IVA contenido | Crédito potencial |
|---|---|---|---|
| IVA incluido | importe | importe − importe / (1 + t) | IVA contenido |
| IVA discriminado | neto × (1 + t) | neto × t | IVA |
| Exento / No gravado | importe | 0 | 0 |
| Sin comprobante fiscal | importe | 0 (el IVA que pudiera haber queda dentro del costo) | 0 |
| Otro (configurable) | importe | según la tasa configurada | según el % acreditable configurado |

Las horas internas son costo laboral: no gravadas, sin IVA.

**Crédito reconocido en la proyección** = el criterio del análisis aplicado al crédito **potencial** de los indirectos:
- automático: 100 % del potencial;
- conservador: el % general;
- personalizado: el % general, o la excepción del rubro `OTRO`;
- según componentes: el potencial × el % acreditable de cada gasto.

Nunca se aplica sobre gastos sin comprobante. El IVA reconocido como crédito **sale** del costo (costo económico = bruto − crédito), así que no se cuenta dos veces.

### 3.5 Integración en el motor financiero
```
costoDirecto        = consolidado de la planilla (sin cambios)
gastosIndirectos    = Σ gastos estimados vigentes, en la moneda del análisis (TC de la planilla)
                      − los gastos de categorías cubiertas por administración %, que se excluyen con advertencia
costoEconomicoBase  = costoDirecto + gastosIndirectos
reserva             = metodología propia SOBRE EL COSTO DIRECTO (sin cambios: no duplica riesgos de indirectos)
costoAjustado       = costoEconomicoBase + reserva
créditoTotal        = créditoDirecto (criterio actual) + créditoIndirectos (§3.4)
costoEconomico      = costoAjustado − créditoTotal
RAI                 = PVN − costoEconomico − AI − AE − pólizas − otrosCostos − DNCP(gasto) − indirectosSobrePVN
```
Caso 8: 100.000.000 + 8.000.000 + 3.000.000 = **111.000.000**, antes de la formación del precio y del tratamiento tributario.

Indicadores informativos: indirectos / costo directo, indirectos / costo económico e indirectos / PVN.

### 3.6 Real contra estimado
```
desviación     = real − estimado
desviación %   = (real − estimado) / estimado × 100      → «no aplica» si estimado = 0 (gasto no previsto)
no ejecutado   = estimado > 0 y real = 0                  → −100 %
impacto en la utilidad atribuible = −Σ desviaciones (antes de impuestos; también se muestra después de la renta)
```
Caso 5: 5.200.000 − 4.700.000 = 500.000 → **10,64 %**. Caso 6: −100 %, no ejecutado.

## 4. Controles contra la duplicación (§9)

| Regla | Control |
|---|---|
| 9.1 Directo e indirecto a la vez | Un recurso interno puede vincularse a un componente de mano de obra. Si ese componente está en la planilla del proyecto, se advierte. |
| 9.2 Mismas horas dos veces | El mismo recurso con la misma actividad en dos gastos o categorías marca a ambos con **revisión pendiente** (caso 7). Un análisis no se puede aprobar ni un cierre confirmar con revisiones pendientes. |
| 9.3 Pool contra gasto específico | Si un concepto GENERAL distribuido coincide con un concepto ESPECÍFICO del mismo proyecto y la misma categoría, se advierte. |
| 9.4 Cubierto por administración % | Política por categoría: se excluye del total y se muestra tachado, con el motivo. |
| 9.6 Estimado mostrado como real | El estado y la etapa se muestran siempre; el real solo existe si se registró. |
| 9.7 / 9.8 Vínculo y no previstos | El gasto real conserva el estimado en la misma fila. Un gasto nuevo en la etapa real queda como `NO_PREVISTO`. |
| 9.9 Proyectos cerrados | El cierre congela los totales. Hay triggers que bloquean editar gastos de un proyecto con los indirectos cerrados. |
| 9.10 Políticas | Son versiones con vigencia; los gastos guardan el *snapshot* de la versión usada. |
| Conceptos manuales | Si el análisis tiene «otros costos definitivos» y el proyecto también tiene gastos indirectos, se advierte de una posible duplicación. |

## 5. Interfaz y permisos

**Interfaz.** Pestaña **Gastos indirectos** en el proyecto, con cuatro subsecciones: Configuración (del proyecto: política aplicable y TC), Estimación, Real y Comparación. El catálogo global (categorías, conceptos, departamentos, recursos y costos horarios, políticas) va en *Catálogo › Gastos indirectos*.

En el análisis, los gastos indirectos aparecen como una línea separada del costo directo, en el indicador «Costo total» y en la sección «Costos e imprevistos», que es desplegable. Hay además un reporte consolidado por período, departamento, categoría y tipo de venta.

**Permisos nuevos:**
- `indirectos.ver` (por proyecto);
- `indirectos.registrar.<area>` (por proyecto; un permiso por área);
- `indirectos.cerrar`;
- `indirectos.configurar`;
- `indirectos.politica.aprobar`;
- `indirectos.costo_laboral.ver`: los salarios son información sensible. Sin este permiso se ven las horas y los totales, pero no el costo laboral del recurso.

**Roles:**

| Rol | Permisos |
|---|---|
| Preventa | ver, registrar.preventa |
| Asesor | ver |
| Coordinador | ver, registrar.* y cerrar |
| Gerencia | ver, política.aprobar, costo_laboral.ver |
| Administrador | todo |
| **Administración** (nuevo) | ver, registrar.administracion, registrar.estructura |
| **Legal** (nuevo) | ver, registrar.legal |

## 6. Decisiones abiertas

1. **Desde qué estado se registra el real.** Propuesta: desde `EN_EJECUCION`, y también en `CERRADO` mientras los indirectos no estén cerrados.
2. **Roles nuevos Administración y Legal.** Propuesta: crearlos con los permisos de §5.
3. **Documentos de respaldo.** Propuesta: en la base (bytea), hasta 10 MB por archivo, solo PDF e imágenes, con su metadato. Así el respaldo `pg_dump` ya los incluye. La alternativa es un volumen de Docker.

## 7. Plan por etapas (orden §15), cada una validada antes de seguir

| # | Etapa |
|---|---|
| E1 | Migración y catálogo (categorías y conceptos sembrados, departamentos, recursos y costo horario con vigencia). |
| E2 | Motor de indirectos (directo, horas, distribución, tributario, desviación), con los casos 1–6 en vitest. |
| E3 | API: gastos estimados del proyecto, conversión con el TC de la planilla y controles de duplicación (caso 7). |
| E4 | Integración en el motor financiero y el análisis (caso 8), sin regresión en las pruebas existentes. |
| E5 | Etapa real y cierre, con triggers. |
| E6 | Comparación y reporte consolidado. |
| E7 | Interfaz. |
| E8 | Pruebas de integración y E2E, regresión completa y auditoría, documentación e informe. |
