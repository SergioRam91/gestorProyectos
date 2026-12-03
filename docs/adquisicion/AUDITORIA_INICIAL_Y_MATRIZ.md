# Auditoría inicial: costo de adquisición y análisis financiero por proyecto

Fecha: 2026-12-03 · Base auditada: `main` en `68214f3` (reingeniería financiera ya fusionada)

## 1. Cómo funciona hoy

| Nivel | Implementación actual |
|---|---|
| **1. Adquisición** | `componente_distribuidor` guarda **un único importe final** (`costo_adquisicion`) por componente y distribuidor (`UNIQUE(id_componente, id_distribuidor)`). El tratamiento del IVA (condición, tasa, % acreditable) está en el **componente**, no en la compra. No hay modalidad, Incoterm, precio de origen, conceptos de importación ni estimación. |
| **2. Planilla** | `item_componente` copia el costo final del distribuidor elegido (snapshot) y desglosa el IVA **suponiendo que el costo ya lo incluye** con la tasa del componente (`desgloseIvaLinea`). Consolida bienes, servicios y otros costos directos; costo bruto, crédito y costo económico por planilla. |
| **3. Análisis** | `analisis_financiero` por **proyecto**, vinculado a una versión de planilla. Usa el costo de ejecución, el IVA incluido y el crédito de la planilla. Ya implementa: PVB = PVN × (1 + IVA), AI sobre PVB, AE sobre PVN, pólizas (6 modalidades), cálculo inverso, presupuesto del cliente, retenciones solo en flujo, escenarios y versionado inmutable. |

## 2. Matriz de problemas y modificaciones

| # | Requisito | Situación actual | Severidad | Modificación |
|---|---|---|---|---|
| A1 | Registrar precio bruto de origen | Solo un importe final, sin desglose | Alta | Nuevo `precio_bruto_origen`; `costo_adquisicion` pasa a ser el **costo total bruto calculado** |
| A2 | Modalidad (local, extranjero, importación directa, precio de lista) | No existe | Alta | Campo `modalidad_adquisicion` obligatorio en altas nuevas |
| A3 | Incoterm, lugar convenido, país de origen, fecha y vigencia | Solo vigencia | Alta | Catálogo `incoterm` configurable (EXW…DDP) + campos de la alternativa |
| A4 | Varias alternativas por componente, incluso con el mismo proveedor | `UNIQUE(componente, distribuidor)` lo impide | Alta | Se elimina la restricción única (no borra datos); cada fila es una **alternativa de adquisición** |
| A5 | Composición del costo (N conceptos: manual, % sobre base, fórmula, informativo) | No existe | Alta | Tabla `concepto_costo_adquisicion` + motor con fórmulas seguras |
| A6 | Tratamiento tributario por concepto (incluido / adicional / exento / no gravado; tasa; acreditabilidad total/parcial/nula) | Un solo tratamiento por componente, siempre "IVA incluido" | Alta | Campos por precio y por concepto; IVA de importación como concepto cuyo importe es IVA |
| A7 | Estimación del 35 % editable, configurable y que no se sume con el detalle | No existe | Alta | Método `ESTIMACION_PORCENTUAL` / `DETALLADO`, sugerencia desde `parametro_estimacion_importacion` (por modalidad, país, proveedor, rubro); con estimación activa los conceptos no se computan |
| A8 | Costo total bruto y costo económico de cada alternativa | No existe | Alta | Totales persistidos y calculados en el backend con el motor compartido |
| A9 | Tipos de cambio trazables por concepto | Solo TC de planilla | Media | Cada concepto en otra moneda guarda TC, fecha y fuente |
| B1 | La planilla usa el costo total de adquisición y su IVA real | Re-desglosa el IVA con la tasa del componente sobre el total (incorrecto para importaciones: el IVA de importación es una parte del costo, no el 10 % del total) | **Crítica** | La línea toma IVA y crédito **unitarios de la composición**; solo sin alternativa se desglosa con la tasa |
| B2 | Elegir la alternativa al incorporar el componente | Se elige distribuidor | Alta | `id_alternativa` en la línea; el distribuidor se deriva |
| B3 | Snapshot completo (modalidad, Incoterm, precio, adicionales, impuestos, TC, bruto, económico) | Solo costo final | Alta | Columnas + `composicion_snapshot` (JSON inmutable) |
| B4 | Costos estimados, confirmados y pendientes | No existe | Media | `estado_costo` por línea y totales por planilla |
| C1 | Análisis solo a nivel de proyecto | **Cumple**. No hay cálculos de rentabilidad por componente; la planilla legada `LEGACY_V1` solo se muestra como historial | — | Sin cambios |
| C2 | Base del análisis: costo bruto, crédito, económico, estimados/reales/pendientes | Muestra bruto, IVA y crédito | Media | Agregar estimados / confirmados / pendientes |
| C3 | Escenarios ligados a versión; marcar desactualizados; nueva proyección con la versión vigente | Ligados a versión; no se marcan; duplicar permite otra planilla | Media | Indicador `vinculoPlanilla` (vigente / desactualizado y motivo) y acción "proyectar con la versión vigente" |
| C4 | Escenario "utilidad objetivo" | Falta el tipo | Baja | Nuevo valor `UTILIDAD_OBJETIVO` |
| C5 | Fórmulas AI/AE, pólizas, cálculo inverso, presupuesto (con/sin IVA), retenciones, flujo | **Cumple** (41 pruebas matemáticas) | — | Sin cambios de fórmula |
| C6 | Porcentajes no universales | Valores predeterminados configurables por proyecto y escenario (IVA 10 %, renta 10 %, retención de IVA 30 %, DNCP 0,5 %); se pueden desactivar o cambiar | — | Se documenta en la interfaz y en la documentación que son referencias editables, no reglas |
| D1 | Datos existentes sin modalidad, Incoterm ni desglose | — | Alta | Migración: precio de origen = costo actual, sin adicionales, IVA "incluido" con la tasa del componente (regla vigente hasta hoy) y **`pendiente_revision = true`**; nada se inventa |
| D2 | Planillas aprobadas | — | Alta | No se modifican (las columnas nuevas quedan nulas: "sin desglose, anterior a la reingeniería") |

## 3. Decisiones de diseño

1. **No se duplica la entidad**: `componente_distribuidor` ya es la relación componente–proveedor–precio; se convierte en la *alternativa de adquisición* (modelo Prisma `AlternativaAdquisicion`, tabla conservada). Así se mantienen los históricos, la trazabilidad y las referencias existentes.
2. **Precio + conceptos, en la moneda de la alternativa.** Los conceptos en otra moneda se convierten con su TC registrado. La planilla convierte a USD con su propio TC (igual que antes).
3. **IVA sin duplicar**:
   - Importe con IVA **incluido**: se desglosa (IVA = importe − importe ÷ (1 + t)).
   - Importe con IVA **adicional**: se suma una sola vez (IVA = importe × t).
   - Concepto **IVA de importación**: el importe completo es IVA.
   - Exento o no gravado: IVA 0.
   - El crédito reconocido es IVA × % acreditable de **cada** concepto; "no definido" = 0 con advertencia.
4. **Bases de los porcentajes**: precio de origen, valor CIF (origen + transporte internacional + seguro), valor en aduana más aranceles y tasas, y subtotal acumulado. Cada concepto ve solo los conceptos anteriores en el orden, lo que impide la circularidad.
5. **Fórmulas**: expresiones aritméticas (+ − × ÷ y paréntesis) con variables nombradas (`ORIGEN`, `TRANSPORTE`, `SEGURO`, `CIF`, `ARANCELES`, `TASAS`, `ADUANA`, `ACUMULADO`). Se interpretan con un analizador propio, sin `eval`.
6. **Estimación**: si el método es `ESTIMACION_PORCENTUAL`, costo adicional = precio de origen × %. Los conceptos cargados se conservan, pero no se suman (se marcan "cubiertos por la estimación"). Al pasar a `DETALLADO`, la estimación queda como referencia histórica (porcentaje e importe) y deja de sumarse. La estimación no reconoce crédito fiscal (conservador, con advertencia).
7. **Estado del costo**:
   - `PENDIENTE_REVISION`: datos migrados sin revisar.
   - `ESTIMADO`: estimación activa o algún concepto computado en estado estimado.
   - `CONFIRMADO`: todos los conceptos confirmados.
   - Las líneas de planilla sin alternativa (costo de referencia, servicios por recursos) se informan como **pendientes de confirmación**.
8. **Compatibilidad**: `PUT /componentes/:id/precios` se mantiene como alta simple. Si el proveedor tiene una sola alternativa, actualiza su precio. Si tiene varias, responde 409 y pide usar `/alternativas`.

## 4. Secuencia resultante
ADQUISICIÓN (alternativa: precio + composición + impuestos) → COSTO TOTAL BRUTO y ECONÓMICO del bien o servicio → PLANILLA (snapshot de la alternativa elegida; cantidad × unitario) → COSTO CONSOLIDADO DEL PROYECTO (bruto, IVA, crédito, económico; estimado/confirmado/pendiente) → ANÁLISIS FINANCIERO del proyecto (sin cambios de fórmula) → PRECIO DE VENTA → IMPUESTOS Y RENTABILIDAD.
