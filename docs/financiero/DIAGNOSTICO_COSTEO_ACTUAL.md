# Diagnóstico del costeo actual

Fecha: 2026-12-02 · Base inspeccionada: rama `auditoria-funcional` (commit `159ae86`, idéntica a `main` en `apps/` y `packages/`) · Elaborado **antes** de modificar código.

## 1. Lógica actualmente implementada

### 1.1 Dónde vive
| Capa | Archivo | Rol |
|---|---|---|
| Motor | `packages/shared/src/costing/engine.ts` → `calcularPlanilla()` | Única fórmula de la planilla (decimal.js, moneda USD) |
| Backend | `apps/api/src/modules/costing/calculo.service.ts` | Carga la planilla, llama al motor, persiste totales en la transacción |
| Backend | `detalle.service.ts`, `planillas.service.ts`, `snapshot.service.ts`, `export.service.ts` | Ítems, componentes, costos administrativos, versionado, Excel/PDF |
| BD | `planilla_costo`, `costo_item`, `item_componente`, `item_componente_recurso`, `costo_administrativo`, `base_calculo` | Persistencia + triggers de inmutabilidad |
| Frontend | `apps/web/src/features/planilla/costos-admin.tsx`, `resumen.tsx` | Diálogo de costos administrativos (con una vista previa propia) y resumen |

### 1.2 Fórmula actual
```
costoComponentes = Σ líneas de ítems ACTIVOS (cantidad × unitario USD)
gestiones        = Σ costos categoría GESTION   (pólizas)       sobre una base elegida
adminExterno     = Σ costos categoría ADMIN_EXTERNO               sobre una base elegida
adminInterno     = Σ costos categoría ADMIN_INTERNO               sobre una base elegida
costoTotal       = costoComponentes + gestiones + adminExterno + adminInterno
```
Bases disponibles (`EstrategiaBase`): `COSTO_COMPONENTES`, `COSTO_BIENES`, `COSTO_SERVICIOS`, `SUBTOTAL_CON_GESTIONES`, `SUBTOTAL_CON_EXTERNOS`, `MONTO_REFERENCIAL_VENTA`, `MONTO_MANUAL`. Orden de evaluación: gestiones → externos → internos (en cascada).

## 2. Lógica incorrecta detectada

| # | Problema | Dónde | Regla que contradice |
|---|---|---|---|
| L1 | Pólizas (categoría GESTION) y administración interna/externa **se suman al costo total de ejecución** | `engine.ts` (`costoTotal = …`), `planilla_costo.costo_total` | §4: el costo del proyecto es solo ejecución; administración y pólizas son conceptos separados |
| L2 | Administración interna y externa se calculan sobre **costos** (componentes o subtotales en cascada), nunca sobre el precio de venta | `basesPermitidas()`, `ORDEN_CATEGORIA` | §2.3/2.4: interna = PV bruto × %; externa = PV neto × % |
| L3 | Las pólizas se calculan como `base × %` en una sola etapa; no distinguen **monto asegurado** de **costo** ni la tarifa de la aseguradora | `CostoAdministrativo` (un solo `porcentaje`) | §6: costo = PV × % base asegurada × tarifa; cotización directa independiente |
| L4 | No existe **precio de venta**: el sistema solo produce costo. No hay utilidad, margen, IVA débito, impuesto a la renta ni retenciones | — | §7–§13 |
| L5 | **IVA**: los costos se tratan como importes sin desglose; no hay tasa, base imponible, IVA incluido ni crédito fiscal por componente | `componente`, `item_componente` | §2.1 y §8.1 |
| L6 | La base `MONTO_REFERENCIAL_VENTA` acopla la planilla a la venta: cambiar la venta deja totales viejos y rompe el versionado (DEF-005, DEF-006, DEF-031) | `calculo.service.ts`, `planillas.service.ts#nuevaVersion` | §6.5 / §17.9 |
| L7 | La vista previa del frontend reimplementa la fórmula (DEF-010) | `costos-admin.tsx` | §17.14 (no duplicar fórmulas) |
| L8 | Todos los porcentajes son por planilla y no hay configuración por proyecto ni escenarios | — | §2.5 y §12 |
| L9 | No se distinguen grupos de costo de ejecución (componentes / servicios / otros) más allá de BIEN/SERVICIO | `TipoComponente` | §4 |

## 3. Lógica nueva requerida (resumen; detalle en `FORMULAS_Y_BASES_DE_CALCULO.md`)
1. **Planilla = costo de ejecución** con IVA incluido y su desglose (base imponible, IVA incluido, crédito recuperable y no recuperable, costo económico). Sin administración ni pólizas.
2. **Análisis financiero** por proyecto, con escenarios versionados que toman una planilla como referencia y calculan PV bruto/neto, IVA débito, administración interna (PV bruto) y externa (PV neto), pólizas, impuesto a la renta, utilidad, margen, retenciones y flujo de caja.
3. **Pólizas** propias del análisis, en cantidad libre, con 6 modalidades y monto asegurado separado del costo.
4. **Motor de formación de precio** (utilidad deseada → precio) con resolución directa y respaldo numérico, y **modo presupuesto** (precio → utilidad).
5. **Configuración financiera** en tres niveles (predeterminada → proyecto → análisis) con historial.

## 4. Entidades que deben modificarse
| Entidad | Cambio | Tipo |
|---|---|---|
| `componente` | + `rubro_costo`, `tasa_iva`, `condicion_iva`, `porcentaje_credito_fiscal` (nulo = no configurado) | columnas nuevas con valores por defecto |
| `item_componente` | + snapshot de `rubro_costo`, `tasa_iva`, `condicion_iva`, `porcentaje_credito_fiscal` y desglose calculado (`base_imponible`, `iva_incluido`, `credito_fiscal`, `costo_economico`) | columnas nuevas (nulas en líneas históricas) |
| `planilla_costo` | + `modelo_calculo` (`LEGACY_V1` / `EJECUCION_V2`), totales por grupo, `costo_ejecucion`, `base_imponible`, `iva_incluido`, `credito_fiscal`, `iva_no_recuperable`, `costo_economico` | columnas nuevas; trigger de inmutabilidad ampliado |
| `costo_administrativo` | Sin cambios de estructura. Pasa a **solo lectura** (histórico de planillas `LEGACY_V1`) | se conserva |
| Permisos | + `finanzas.*` | inserción |

## 5. Nuevas entidades
`configuracion_financiera`, `parametro_fiscal`, `tipo_poliza`, `analisis_financiero`, `analisis_poliza`, `analisis_concepto`, `administracion_financiera`, `resultado_financiero`, `resultado_fiscal`. Ver `MODELO_FINANCIERO_PROPUESTO.md` y `DIAGRAMA_ER_FINANCIERO.md`.

## 6. Riesgos de migración
| Riesgo | Mitigación |
|---|---|
| Alterar totales de planillas aprobadas (incumple inmutabilidad) | Las aprobadas/reemplazadas/anuladas quedan como `LEGACY_V1` con sus totales intactos; solo se agregan columnas informativas calculadas desde sus líneas |
| Triggers que bloquean el backfill del detalle de planillas cerradas | El desglose por línea queda nulo en planillas cerradas (no se toca el detalle); los agregados se escriben en la cabecera antes de ampliar el trigger |
| Borradores con costos administrativos | Se convierten a `EJECUCION_V2`: sus filas de `costo_administrativo` **se conservan** (no se borran) pero dejan de sumar; queda registro en auditoría |
| Planillas EN_REVISION | Quedan `LEGACY_V1` hasta volver a borrador; al primer recálculo en borrador pasan a V2 con registro en auditoría |
| Acreditabilidad desconocida del IVA de los costos | No se asume: `porcentaje_credito_fiscal` nulo ⇒ crédito 0 y advertencia visible |
| Roles existentes sin los permisos nuevos | La migración inserta los permisos `finanzas.*` y los asigna a los roles de sistema existentes |

## 7. Estrategia de conservación de datos históricos
- **Ninguna migración destructiva**: no se eliminan tablas, columnas ni filas; solo `ADD COLUMN`, `CREATE TABLE`, `INSERT` y reemplazo de funciones de trigger.
- Planillas cerradas: totales originales intactos; la UI las rotula "modelo anterior (incluía costos administrativos sobre costo)".
- `costo_administrativo`: se conserva íntegro como evidencia histórica; las planillas V2 rechazan altas en esa tabla (422 con mensaje que remite al análisis financiero).
- Nueva versión de una planilla `LEGACY_V1` aprobada ⇒ nace `EJECUCION_V2` sin costos administrativos (se informan en la respuesta para que el usuario los recree como análisis financiero).
- Análisis financieros: versionados, inmutables al aprobarse (trigger), con los parámetros usados guardados junto a cada resultado.
