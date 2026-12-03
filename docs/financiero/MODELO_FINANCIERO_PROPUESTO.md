# Modelo financiero propuesto

Complementa `FORMULAS_Y_BASES_DE_CALCULO.md` (fórmulas) y `DIAGRAMA_ER_FINANCIERO.md` (relaciones).

## 1. Principios
1. **Una sola fuente de verdad para las fórmulas**: `@erp/shared/finanzas` (motor puro). El backend la usa para todo cálculo definitivo; la UI muestra resultados de la API.
2. **Separación de conceptos**: costo de ejecución (planilla) ≠ administración ≠ pólizas ≠ impuestos ≠ retenciones ≠ utilidad ≠ flujo de caja.
3. **Parámetros guardados junto a los resultados**: cada análisis conserva su configuración, pólizas, conceptos y el detalle paso a paso del cálculo (JSON con fórmula, base y resultado de cada concepto).
4. **Inmutabilidad**: un análisis APROBADO y todo su detalle no se modifican (trigger). Para cambiar, se crea una nueva versión.
5. **Sin porcentajes rígidos**: todo porcentaje vive en `configuracion_financiera`; las dos bases de administración son las únicas reglas fijas (por requerimiento) y se blindan con `CHECK`.

## 2. Entidades (adaptación del esquema propuesto)

| Propuesta del requerimiento | Implementación | Comentario |
|---|---|---|
| ANALISIS_FINANCIERO | `analisis_financiero` | + `codigo_analisis` (serie AF-001) y `id_version_anterior`, `tipo_escenario`, `moneda`, `tipo_cambio`, `revision`, aprobación/anulación |
| CONFIGURACION_FINANCIERA | `configuracion_financiera` | 3 ámbitos: predeterminada (`id_proyecto` y `id_analisis` nulos), proyecto (`id_proyecto`), análisis (`id_analisis`, 1:1). Predeterminada y proyecto son **solo inserción** (historial por `fecha_vigencia`) |
| ADMINISTRACION_FINANCIERA | `administracion_financiera` | 2 filas por análisis (INTERNA, EXTERNA) con porcentaje, base, base utilizada e importe |
| POLIZA | `tipo_poliza` | Catálogo extensible (8 tipos iniciales) con modalidad y valores sugeridos |
| ANALISIS_POLIZA | `analisis_poliza` | Instancia por análisis, sin límite; guarda modalidad, parámetros, monto asegurado, costo, aseguradora, moneda, TC, fecha de cotización, vigencia |
| PARAMETRO_FISCAL | `parametro_fiscal` | Tasas oficiales de referencia con vigencia (solo inserción) |
| RESULTADO_FISCAL | `resultado_fiscal` | 1:1 por análisis |
| RESULTADO_FINANCIERO | `resultado_financiero` | 1:1 por análisis + `detalle` JSONB con la traza de fórmulas y el flujo de caja |
| — | `analisis_concepto` | Otros costos/impuestos definitivos configurables |
| `componente`, `item_componente`, `planilla_costo` | columnas nuevas | Desglose de IVA y rubro de costo (ver diagnóstico §4) |

Todos los importes: `DECIMAL(20,4)`; porcentajes: `DECIMAL(9,6)`; tipos de cambio: `DECIMAL(14,4)`.

## 3. Estados y versionado del análisis
```
BORRADOR ──aprobar──▶ APROBADO ──nueva versión──▶ REEMPLAZADO
    │                    │
    └──anular──▶ ANULADO ◀┘
```
- Una sola versión BORRADOR y una sola APROBADA por serie (trigger).
- Aprobar exige: resultado calculado sin errores, planilla de referencia APROBADA, y que los costos del análisis coincidan con los de esa planilla.
- Nueva versión: copia configuración, pólizas y conceptos; recalcula con los datos vigentes (si cambiaron, se informa la diferencia; nunca error 500).
- Duplicar como escenario: crea una serie nueva (p. ej. "Optimista" a partir de "Esperado").
- El simulador **no persiste**; "Guardar como escenario" crea un análisis nuevo.

## 4. Configuración: resolución y historial
Al crear un análisis se copia la configuración vigente del **proyecto**; si no existe, la **predeterminada**. Desde ese momento el análisis tiene su propia copia (cambiar la predeterminada o la del proyecto no altera análisis existentes). Cada cambio de la predeterminada o del proyecto inserta una fila nueva; la vigente es la de mayor `fecha_vigencia`/id.

## 5. Planilla de costos (reingeniería)
- `modelo_calculo = EJECUCION_V2`: `costo_total` = costo de ejecución (CB). Sin administración ni pólizas.
- Desglose de IVA persistido por línea y en la cabecera.
- Los endpoints de costos administrativos responden 422 en planillas V2; la UI de costos administrativos se reemplaza por el análisis financiero.
- `LEGACY_V1` (planillas cerradas antes de la reingeniería): solo lectura, totales originales intactos.

## 6. API (nuevas rutas)
| Método | Ruta | Permiso |
|---|---|---|
| GET/POST | `/finanzas/configuracion` (predeterminada) | ver / `finanzas.configuracion.administrar` |
| GET/POST | `/proyectos/:id/configuracion-financiera` | ver / `finanzas.analisis.editar` |
| GET | `/finanzas/parametros-fiscales`, POST para nueva vigencia | ver / `finanzas.configuracion.administrar` |
| GET/POST/PATCH | `/finanzas/tipos-poliza` | ver / `finanzas.configuracion.administrar` |
| GET | `/proyectos/:id/analisis`, `/analisis` (todos los visibles) | `finanzas.analisis.ver` |
| POST | `/proyectos/:id/analisis` | `finanzas.analisis.editar` |
| GET/PATCH | `/analisis/:id`, `/analisis/:id/configuracion` | ver / editar |
| POST/PATCH/DELETE | `/analisis/:id/polizas`, `/analisis-polizas/:id` | editar |
| POST/PATCH/DELETE | `/analisis/:id/conceptos`, `/analisis-conceptos/:id` | editar |
| POST | `/analisis/:id/recalcular`, `/analisis/:id/simular` | editar / ver |
| POST | `/analisis/:id/aprobar`, `/anular`, `/nueva-version`, `/duplicar` | aprobar / aprobar / editar / editar |
| GET | `/proyectos/:id/analisis/comparar?ids=` | ver |

## 7. Permisos nuevos
| Código | Alcance | Roles iniciales |
|---|---|---|
| `finanzas.analisis.ver` | proyecto | todos los roles de sistema |
| `finanzas.analisis.editar` | proyecto | Gerencia, Coordinador, Ingeniero de preventa, Asesor comercial |
| `finanzas.analisis.aprobar` | proyecto | Gerencia, Coordinador |
| `finanzas.configuracion.administrar` | global | Gerencia (y Administrador) |

## 8. Estrategia de migración
Migración `20261202120000_reingenieria_financiera` (no destructiva):
1. `CREATE TYPE` de los nuevos enums; `ALTER TYPE` no se usa sobre enums existentes.
2. `ADD COLUMN` en `componente` (valores por defecto: rubro según tipo, IVA 10 %, gravado, acreditabilidad **nula**), `item_componente` (nulos), `planilla_costo` (modelo `LEGACY_V1` por defecto para filas existentes; nuevas filas `EJECUCION_V2`).
3. Backfill de cabeceras (todas): `costo_ejecucion = costo_componentes`, desglose de IVA calculado desde las líneas con la tasa del catálogo y crédito 0 (no configurado).
4. Borradores: pasan a `EJECUCION_V2`, `costo_total = costo_ejecucion`; se completan sus líneas; se registra en `auditoria`.
5. Reemplazo de `fn_planilla_validar` para incluir las columnas nuevas en la inmutabilidad.
6. `CREATE TABLE` de las entidades financieras con FK, CHECK, índices y triggers de inmutabilidad.
7. Inserción de catálogos iniciales (tipos de póliza, parámetros fiscales, configuración predeterminada) y de permisos, con asignación a roles de sistema existentes.
