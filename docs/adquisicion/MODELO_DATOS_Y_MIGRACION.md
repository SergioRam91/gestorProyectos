# Modelo de datos y migración: costo de adquisición y análisis por proyecto

Migración: `apps/api/prisma/migrations/20261203120000_adquisicion_y_analisis_proyecto/migration.sql`. Se aplica con `prisma migrate deploy` y es **no destructiva**:
- No borra tablas, columnas ni filas.
- La única restricción que se quita es `UNIQUE(id_componente, id_distribuidor)`, para permitir varias alternativas por proveedor.

## 1. Modelo

```
componente 1──N componente_distribuidor (modelo AlternativaAdquisicion)
                     │  1──N concepto_costo_adquisicion (orden, cálculo, IVA, estado, importes calculados)
                     │  N──1 incoterm (catálogo configurable, solo referencia)
                     │  N──1 pais_procedencia (origen)
                     └──1──N item_componente.id_alternativa (línea de planilla; snapshot congelado)
parametro_estimacion_importacion (modalidad / país / proveedor / rubro → % sugerido)
planilla_costo (+ costo_confirmado, costo_estimado)
analisis_financiero (tipo de escenario + UTILIDAD_OBJETIVO; vínculo con la versión de planilla)
```

### 1.1 `componente_distribuidor`, la alternativa de adquisición

Se reutiliza la tabla existente: conserva IDs, historial de precios y referencias.

| Columna nueva | Uso |
|---|---|
| `nombre`, `modalidad_adquisicion`, `codigo_incoterm`, `lugar_convenido`, `id_pais_origen` | Identificación y condiciones comerciales |
| `precio_bruto_origen`, `iva_condicion`, `iva_tasa`, `iva_modo`, `iva_acreditabilidad`, `iva_porcentaje_acreditable` | Precio y su tratamiento de IVA |
| `metodo_costos`, `porcentaje_estimacion` | Detallado o estimación porcentual |
| `total_adicionales`, `iva_contenido`, `iva_adicional`, `credito_reconocido`, `costo_economico`, `importe_estimado`, `estado_costo`, `detalle_calculo` (JSON) | Resultado persistido del motor |
| `preferida` | Una sola por componente (índice único parcial) |
| `pendiente_revision` | Dato migrado sin revisar |

`costo_adquisicion` (existente) pasa a ser el **costo total bruto calculado**.

### 1.2 `concepto_costo_adquisicion`
- Contenido: `orden`, `descripcion`, `categoria`, `tipo_calculo`, `importe`, `moneda`, `tipo_cambio`, `fecha_tipo_cambio`, `fuente_tipo_cambio`, `base`, `porcentaje`, `formula`.
- Tratamiento de IVA: `iva_*`.
- Trazabilidad: `proveedor_responsable`, `documento_respaldo`, `observaciones`.
- Estado: `estado` (ESTIMADO / CONFIRMADO / DESCARTADO).
- Valores calculados: `importe_calculado`, `iva_calculado`, `credito_calculado`, `total_calculado`, `computado`.
- Restricción única `(id_alternativa, orden)`.

### 1.3 Snapshot en `item_componente`
- Columnas:
  - `id_alternativa`
  - `modalidad_snapshot`, `incoterm_snapshot`, `lugar_convenido_snapshot`
  - `precio_origen_snapshot`, `costos_adicionales_snapshot`
  - `iva_unitario_snapshot`, `credito_unitario_snapshot`, `costo_economico_unitario_snapshot`
  - `estado_costo`
  - `composicion_snapshot` (JSON: conceptos, método, estimación, TC de la planilla, fecha)
- Los valores están en la moneda original de la línea.
- Los cambios posteriores de la alternativa **no** alteran la línea. Solo cambia con "actualizar costos" en un borrador, o al cambiar la alternativa en un borrador.

### 1.4 Integridad en la base

| Restricción | Garantiza |
|---|---|
| `chk_alternativa_modalidad` | Modalidad obligatoria salvo datos migrados pendientes |
| `chk_alternativa_importes` | Importes ≥ 0; crédito ≤ IVA; `costo_economico = costo_adquisicion − credito_reconocido` |
| `chk_alternativa_acreditable`, `chk_concepto_acreditable` | % acreditable solo con PARCIAL, entre 0 y 100 exclusivos |
| `chk_alternativa_estimacion` | La estimación exige el % (0–500) |
| `chk_concepto_tipo` | Cada tipo de cálculo tiene sus datos (importe / base + % / fórmula) |
| `chk_concepto_calculado`, `chk_concepto_tc`, `chk_concepto_tasa` | Coherencia de los valores calculados, el TC y la tasa |
| `chk_item_snapshot_adquisicion` | Crédito unitario ≤ IVA unitario |
| `chk_planilla_calidad_costo` | Confirmado y estimado ≥ 0 |
| `componente_distribuidor_una_preferida` | Una alternativa preferida por componente |
| `fn_planilla_validar` (reemplazada) | Bloquea también `costo_confirmado` y `costo_estimado` en planillas no borrador |

## 2. Migración de datos existentes

| Dato | Regla | Justificación |
|---|---|---|
| Precio de cada proveedor | `precio_bruto_origen = costo_adquisicion`, sin conceptos adicionales | No se inventan fletes ni impuestos |
| IVA | Condición y tasa del componente, modo **INCLUIDO** | Era la regla vigente: importe final con IVA incluido |
| Acreditabilidad | % del componente: NULL → NO_DEFINIDA; ≥ 100 → TOTAL; ≤ 0 → NO_ACREDITABLE; si no, PARCIAL | Se respeta lo cargado; "no definida" no reconoce crédito |
| IVA contenido, crédito, económico | `ROUND(costo − costo ÷ (1 + t), 6)`; crédito = IVA × %; económico = costo − crédito | Mismos importes que calculaba la planilla |
| Modalidad / Incoterm | NULL | Desconocidos: no se suponen |
| Estado | `PENDIENTE_REVISION`, `pendiente_revision = true`, `detalle_calculo.origen = 'MIGRACION'` | Se muestra "Pendiente de revisión" hasta que alguien la complete |
| Preferida | La del distribuidor preferido del componente | Conserva la elección previa |
| Líneas de planillas existentes | Sin cambios: columnas nuevas en NULL | Las planillas aprobadas no se modifican |
| Análisis financieros | Sin cambios | Los resultados históricos se conservan |

Parámetro inicial: "Estimación general de costos de importación directa", 35 %. Es una **referencia editable**, no una tasa legal.

### 2.1 Verificación de la migración

Sobre una copia aislada (`erp_mig`):
1. Se cargaron datos con el esquema anterior: planillas aprobadas, precios y análisis.
2. Se aplicó la migración.
3. Se compararon tablas completas antes y después.

Resultados:
- `planilla_costo`, `item_componente` (columnas previas), `componente_distribuidor` (columnas previas) y `analisis_financiero`: **idénticas**.
- Un `UPDATE` sobre una planilla aprobada es rechazado por el disparador.

Se repite en cada corrida de las pruebas de integración (`prepararBd` aplica todas las migraciones desde cero).

### 2.2 Reversión
- No hay reversión destructiva.
- Para volver al comportamiento anterior basta con desplegar la versión previa del código. Las columnas nuevas quedan sin uso y `costo_adquisicion` sigue conteniendo el costo final.
- Las alternativas nuevas con varias filas por proveedor no serían visibles para el código anterior. No se pierden.

## 3. Compatibilidad de la API
- `PUT /componentes/:id/precios` sigue funcionando como alta simple:
  - Si el proveedor tiene una alternativa, la actualiza.
  - Si tiene varias, responde **409 VARIAS_ALTERNATIVAS**.
  - Sin `modalidad`, la alternativa queda pendiente de revisión.
- Al agregar un componente a una planilla, si no se indica `idAlternativa`, el orden de selección es:
  1. la única o la preferida del proveedor indicado (422 si hay varias y ninguna preferida);
  2. la preferida del componente;
  3. el costo de referencia, que queda pendiente.
