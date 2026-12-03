# Segundo informe — Auditoría adversarial

Fecha: 2026-12-02 · Script: `auditoria/pruebas/adversarial.mjs` · Evidencia: `evidencias/resultados-adversarial.json`, `salida-adversarial.txt` · Sin modificación de código

## 1. Enfoque

La primera auditoría verificó que el sistema hace lo que debe. Esta segunda auditoría intentó **romperlo** con lo que ocurre en el uso real y lo que haría un usuario malintencionado: concurrencia, cortes de red, dobles envíos, cambios de permisos con la sesión abierta, cambios de datos después de aprobar, archivos maliciosos, manipulación de identificadores y de cabeceras. Como en la primera auditoría, cada resultado se verificó con SQL independiente; una respuesta exitosa no se aceptó como prueba.

## 2. Resultado

| | |
|---|---|
| Escenarios ejecutados | 18 |
| Resistidos (APROBADO) | 6 |
| Con hallazgos (RECHAZADO) | 12 |
| Defectos nuevos | 16 (3 ALTOS, 6 MEDIOS, 7 BAJOS) |

## 3. Escenarios que el sistema resistió

| Caso | Ataque / situación | Evidencia |
|---|---|---|
| AD02 | 20 cambios de precio del catálogo en paralelo con 20 incorporaciones del componente a planillas | 40/40 correctas; cada snapshot tomó un precio válido; historial completo (21 filas) |
| AD03 | Revocar el rol, quitar un permiso al rol y desactivar al usuario **con la sesión abierta** | efecto inmediato: 200→403, 201→403, →401 |
| AD07 | 5 "nueva versión" simultáneas; aprobar v2 y anular v1 al mismo tiempo | 1 versión creada (201) y 4 rechazadas (422); estados coherentes (v1 ANULADA, v2 EN_REVISIÓN) |
| AD08 | Modificar una planilla APROBADA por la API **y por SQL directo** | API 409 ×4; triggers rechazan UPDATE y DELETE directos |
| AD09 | Barrido secuencial de IDs 1..60 de planillas, ítems y exportaciones con un usuario de un solo proyecto | 0 recursos ajenos accesibles (la fuga existe por listados: DEF-002) |
| AD11 | Reintentar altas inválidas, aprobaciones sin permiso e importaciones fallidas | 0 filas creadas; la planilla sigue EN_REVISIÓN; tras aprobar, el reintento → 422 |

## 4. Hallazgos

### ALTOS

**DEF-005 (D-AD08b1) — Totales desactualizados al cambiar la venta.** Planilla en borrador con un costo de gestiones del 2 % sobre el monto referencial de la venta (USD 100.000 → 2.000). Se cambia el monto a USD 200.000. El borrador sigue mostrando **2.000** (esperado 4.000) en la API, la UI, el dashboard y la exportación, hasta que alguien edita la planilla.

**DEF-006 (D-AD08b2) — Versionado imposible tras cambiar la venta.** Con la versión aprobada calculada sobre el monto anterior, "nueva versión" responde **HTTP 500 "Error interno del servidor"**; el reintento también da 500. No quedan datos parciales (2 planillas antes y después), pero la planilla no se puede versionar.

**DEF-007 (D-AD13) — Evasión del límite y falsificación de IP.** Desde una IP externa (192.0.2.2) a través del frontend: sin falsificar, el 11.º intento da **429**, pero la API ve a todos los clientes como **127.0.0.1**. Con `X-Forwarded-For` aleatorio: **14 intentos sin ningún 429**, y la auditoría registra la IP inventada **203.0.113.14**.

### MEDIOS

| ID | Caso | Hallazgo | Evidencia |
|---|---|---|---|
| DEF-012 | AD01 | Dos usuarios editan la cantidad de la misma línea a partir de la misma revisión: **200/200**, gana el último (5,0000) sin aviso. La cabecera sí detecta el conflicto (409); el detalle no. | respuestas y valor final en BD |
| DEF-013 | AD04, AD05 | Corte de conexión tras confirmar la transacción y reintento: **1 → 2 filas**. Doble envío simultáneo de ítem, componente y planilla: **2 de cada uno** (códigos únicos, sin corrupción). | conteos SQL |
| DEF-014 | AD06 | Precio de un distribuidor **INACTIVO** incorporado a una planilla nueva: **201**. El histórico se conserva intacto. | snapshot en BD |
| DEF-015 | AD12 | Dos pestañas renuevan la sesión a la vez: la sesión termina revocada (`REUTILIZACION_REFRESH`), `/me` → 401 en ambas. | estado de la sesión en BD |
| DEF-016 | AD15 | Línea con distribuidor no preferido (450) y costo modificado → "restaurar costo" la deja con el distribuidor **preferido** y **400**. | línea en BD |
| DEF-017 | AD16 | Cotización con validez hasta **2025-03-31** aplicada sin aviso: 201. | snapshot en BD |

### BAJOS

| ID | Caso | Hallazgo |
|---|---|---|
| DEF-026 | AD06 | "Actualizar costos desde el catálogo" con un componente inactivo: 201 y la línea queda con el costo anterior **sin informar** |
| DEF-027 | AD10 | XLSX corrupto → **500** (vacío, sin columnas, >5.000 filas, extensión inválida y cambio de tipo → 422 correctos) |
| DEF-028 | AD10 | La importación crea un servicio POR_RECURSOS con costo fijo 999 en PYG y sin recursos |
| DEF-029 | AD10 | La importación acepta `=cmd|' /C calc'!A0` |
| DEF-030 | AD14 | 15 altas simultáneas de proyectos: **9 fallan con 409** por colisión del código autogenerado (los 5 componentes con el mismo código: 1 creado y 4 rechazados, correcto) |
| DEF-031 | AD17 | Duplicar una planilla con base "monto de la venta" a un proyecto sin venta: 422 y no se duplica nada |
| DEF-032 | AD08b | Editar solo el monto de una venta exige reenviar la moneda (422) |

## 5. Lectura de conjunto

1. **La protección de la historia es robusta**: ni la API, ni la concurrencia, ni SQL directo lograron alterar una planilla aprobada (AD07, AD08).
2. **Las debilidades están en los cambios "laterales"**: modificar datos de los que depende una planilla (la venta, el TC, el estado del distribuidor, la vigencia de la cotización) no se propaga ni se valida (DEF-005, 006, 008, 014, 017).
3. **La concurrencia en el detalle no está controlada** (DEF-012, DEF-013, DEF-030): no hay corrupción, pero sí pérdida de cambios o duplicados.
4. **El límite por IP no es efectivo detrás del frontend** (DEF-007): este es el hallazgo adversarial de mayor riesgo y también afecta al despliegue en Docker.

## 6. Recomendación

Incorporar las correcciones de DEF-005, DEF-006 y DEF-007 a la Fase 1–2 del plan (ya incluidas en `PLAN_DE_CORRECCIONES.md`) y mantener `adversarial.mjs` como prueba de regresión: hoy reproduce los 16 hallazgos de forma determinista sobre un entorno limpio.
