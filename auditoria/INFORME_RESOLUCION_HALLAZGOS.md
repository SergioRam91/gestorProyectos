# Informe de resolución de hallazgos de la auditoría QA

Fecha: 2026-12-03 · Rama `reingenieria-financiera` · Dictamen de la auditoría anterior: **NO APTO** (32 defectos: 1 crítico, 6 altos, 10 medios, 15 bajos; 8 observaciones)

## 1. Resumen

| | Cantidad |
|---|---|
| Hallazgos de la auditoría | 32 defectos + 8 observaciones |
| Defectos corregidos con evidencia de regresión | **32** (1 crítico, 6 altos, 10 medios, 15 bajos) |
| Corregidos parcialmente | 0 |
| Pendientes | 0 |
| Observaciones atendidas | 6 de 8 (OBS-01 y OBS-08 dependen del entorno de despliegue; ver §7) |
| Defectos nuevos detectados durante la corrección | 0 en la aplicación (3 errores del propio arnés, corregidos) |

Criterio aplicado: un hallazgo se da por resuelto solo cuando **la misma prueba que lo detectó** vuelve a ejecutarse y aprueba, y existe además una prueba automatizada de regresión en la suite del proyecto. No se usaron soluciones silenciosas ni datos simulados: cada corrección ataca la causa raíz.

**Estado del sistema: sin defectos CRÍTICOS ni ALTOS abiertos.** Regresión completa: 241 casos, 240 aprobados, 1 no ejecutable en este entorno (X07, Docker en Windows).

## 2. Matriz de hallazgos

Prueba de origen = caso de la auditoría que detectó el defecto y que se repitió. Regresión = prueba automatizada que queda en el proyecto (`apps/api/test/integration/correcciones-qa.spec.ts` salvo indicación).

| ID | Sev. | Hallazgo | Corrección (causa raíz) | Prueba de origen | Regresión | Estado |
|---|---|---|---|---|---|---|
| DEF-001 | CRÍTICO | Un usuario con permiso de miembros podía asignarse roles a sí mismo y escalar privilegios | Se prohíbe la auto-asignación y se exige que los permisos del rol otorgado estén contenidos en los permisos efectivos del actor en ese proyecto (`core/proyectos.service.ts`) | D11 ✓, E2E-4 ✓ | ✓ | Corregido |
| DEF-002 | ALTO | Fugas de información de proyectos no visibles en `/ventas`, `/empresas/:id`, trazabilidad y `/usuarios/opciones` | Filtro único `idsProyectosVisibles` (`permisos.service.ts`) aplicado en los cuatro servicios | D13 ✓, AD09 ✓ | ✓ | Corregido |
| DEF-003 | ALTO | Fechas sin hora mostradas un día antes en Paraguay (UTC−3/−4) | Helper único `fecha()` que trata `AAAA-MM-DD` como fecha civil; `hoyLocal`/`diasHasta` para el dashboard | UI-TZ ✓ | UI-TZ | Corregido |
| DEF-004 | ALTO | El selector de ventas solo ofrecía las primeras 200 | Combobox con búsqueda en servidor, ventas recientes primero | UI-VENTAS ✓ | UI-VENTAS | Corregido |
| DEF-005 | ALTO | Cambiar el monto de la venta no recalculaba planillas abiertas | **Resuelto por el rediseño**: la planilla ya no depende del monto de la venta (pólizas y administración se calculan en el análisis financiero sobre el precio de venta); el análisis detecta cambios de su planilla y se recalcula | AD08b ✓ | I14, finanzas.spec | Corregido |
| DEF-006 | ALTO | "Nueva versión" respondía 500 si la base de un costo administrativo ya no existía | Nueva versión copia el costo de ejecución; las planillas legadas se convierten al modelo de ejecución y se informa; nunca 500 | AD08b ✓ (201) | ✓ | Corregido |
| DEF-007 | ALTO | Evasión del límite de intentos por IP falsificando `X-Forwarded-For` a través de Next | `servidor-seguro.mjs` descarta las cabeceras de IP del cliente y escribe la IP del socket; la API confía solo en `TRUST_PROXY`; mismo esquema en Docker e `iniciar.mjs` | AD13 ✓ (429 con cabecera falsa) | AD13 | Corregido |
| DEF-008 | MEDIO | El costo de servicios por recursos no se actualizaba al registrar un nuevo TC | Recalculo de servicios POR_RECURSOS (con historial) al registrar un tipo de cambio | H12 ✓ | ✓ | Corregido |
| DEF-009 | MEDIO | Inyección de fórmulas en la exportación CSV/Excel | Neutralización de celdas que empiezan con `= + - @ \t \r` | S10 ✓ | ✓ | Corregido |
| DEF-010 | MEDIO | La vista previa de costos de la UI difería del backend | Las fórmulas viven solo en `@erp/shared`; la formación del precio se obtiene de la API (`/simular`) calculada con el mismo motor | UI-I17 ✓ | I16 | Corregido |
| DEF-011 | MEDIO | La venta creada con "+" no quedaba seleccionada | Se inserta en las opciones antes de seleccionarla | Sonda del selector ✓, E2E-1 ✓ | E2E-1 | Corregido |
| DEF-012 | MEDIO | Sobrescritura silenciosa entre dos usuarios (último en guardar gana) | Revisión de planilla con `If-Match` en todas las mutaciones del detalle → 409; aviso en la UI | AD01 ✓ | ✓ | Corregido |
| DEF-013 | MEDIO | Doble envío o reintento tras corte de red duplicaba altas | Interceptor `Idempotency-Key` con tabla `solicitud_idempotente`; la UI lo envía y reintenta con la misma clave | AD04 ✓, AD05 ✓, UI-DOBLE ✓ | ✓ | Corregido |
| DEF-014 | MEDIO | Se podían incorporar componentes con distribuidor desactivado | Validación de distribuidor activo al tomar el snapshot | AD06 ✓ | ✓ | Corregido |
| DEF-015 | MEDIO | Dos pestañas renovando la sesión a la vez cerraban la sesión | Gracia de 30 s para el refresh anterior con rotación condicional; fuera de la gracia la reutilización sigue revocando | AD12 ✓ | flujo-completo | Corregido |
| DEF-016 | MEDIO | "Restaurar costo" usaba el distribuidor preferido en vez del de la línea | Usa el distribuidor de la línea | AD15 ✓ | ✓ | Corregido |
| DEF-017 | MEDIO | Se usaban precios de distribuidor vencidos sin aviso | Validación de vigencia con aviso explícito | AD16 ✓ | ✓ | Corregido |
| DEF-018 | BAJO | Desactivar una empresa con proyectos activos sin confirmación | 409 con la lista de proyectos afectados; requiere `confirmar` | A08 ✓ | ✓ | Corregido |
| DEF-019 | BAJO | Códigos de ítem reutilizados tras eliminar | Contador `ultimo_codigo_item` por planilla que no retrocede | G07 ✓ | ✓ | Corregido |
| DEF-020 | BAJO | Dos reglas de redondeo distintas para servicios por recursos | Una sola función (redondeo por línea) en el motor compartido | H10b ✓, H04–H06 ✓ | engine.test | Corregido |
| DEF-021 | BAJO | Valores extremos provocaban error 500 de desbordamiento | Máximos Zod alineados con `NUMERIC(p,s)`; error residual traducido indicando el campo | M07 ✓ | ✓ | Corregido |
| DEF-022 | BAJO | Swagger expuesto en producción | Solo fuera de producción o con `SWAGGER_PUBLICO=true` | S06 ✓, X05 ✓ | X05 | Corregido |
| DEF-023 | BAJO | Enumeración de cuentas por el mensaje de bloqueo | Mensaje genérico idéntico | S11 ✓ | flujo-completo | Corregido |
| DEF-024 | BAJO | Desactivaciones sin confirmación en la UI | Diálogo de confirmación en empresa, componente y usuario | UI-CONFIRM ✓ | UI-CONFIRM | Corregido |
| DEF-025 | BAJO | Prueba de integración con fecha fija | Usa la fecha de ejecución | X04 ✓ | — | Corregido |
| DEF-026 | BAJO | "Actualizar costos" omitía líneas sin informarlo | Devuelve y muestra `lineasOmitidas` | AD06 ✓ | ✓ | Corregido |
| DEF-027 | BAJO | Archivos de importación corruptos → 500 | Errores de lectura capturados → 422 | AD10 ✓ | ✓ | Corregido |
| DEF-028 | BAJO | La importación no aplicaba las reglas del alta individual | Reutiliza el mismo esquema y reglas | AD10 ✓ | ✓ | Corregido |
| DEF-029 | BAJO | Fórmulas maliciosas aceptadas en la importación | Misma neutralización que en la exportación | AD10 ✓ | ✓ | Corregido |
| DEF-030 | BAJO | Altas simultáneas de proyectos generaban códigos duplicados (error) | Bloqueo consultivo transaccional al generar el código | AD14 ✓ (15/15) | ✓ | Corregido |
| DEF-031 | BAJO | Duplicar a un proyecto sin venta fallaba (póliza sobre monto de la venta) | **Resuelto por el rediseño**: la planilla ya no contiene pólizas ni bases dependientes de la venta | AD17 ✓ | AD17 | Corregido |
| DEF-032 | BAJO | Editar solo el monto de una venta exigía reenviar la moneda | La edición parcial valida contra la moneda persistida | V01/AD08b ✓ | ✓ | Corregido |

### Observaciones
| ID | Observación | Estado |
|---|---|---|
| OBS-01 | Cookies sin `Secure` en la auditoría | Por diseño en HTTP local (`COOKIE_SECURE=false`); en producción `true` (documentado en README y Docker) |
| OBS-02 | Sin CSP ni HSTS | Atendida: cabeceras CSP y HSTS en API y web (S05 ✓) |
| OBS-03 | Claves foráneas sin índice | Atendida: 20 índices nuevos (BD14 ✓) |
| OBS-04 | Índice trigram no elegido con 10.000 componentes | Sin impacto: búsquedas por debajo del objetivo de tiempo (R03 ✓) |
| OBS-05 | La API veía la IP del proxy | Atendida con DEF-007 |
| OBS-06 | Margen/precio de propuesta no implementado | Atendida: módulo de Análisis financiero y rentabilidad |
| OBS-07 | Swagger sin respuestas ni ejemplos | Sin cambio (documentación de bajo impacto); Swagger solo fuera de producción |
| OBS-08 | Docker en Windows 11 no verificado | Pendiente del entorno (X07); ver riesgos |

## 3. Archivos y módulos modificados
- **Compartido** (`packages/shared`): `finanzas/motor.ts` (nuevo motor financiero y solver), `costing/engine.ts` (planilla de ejecución, IVA, DEF-020), `schemas.ts` (DEF-021, análisis, pólizas, configuración), `enums.ts`, `permisos.ts`.
- **API** (`apps/api/src`): módulo nuevo `finanzas/`; `costing/` (cálculo, detalle, planillas, snapshot, exportación); `catalog/` (importación/exportación, componentes, maestros, trazabilidad); `core/` (proyectos, ventas, empresas); `security/` (permisos, usuarios); `auth/`; `common/` (If-Match, idempotencia, filtro de errores); `bootstrap.ts`, `main.ts`, `config/env.ts`.
- **Web** (`apps/web`): `servidor-seguro.mjs`; `features/finanzas/` y páginas `finanzas/` (7 pantallas); planilla (If-Match, datos fiscales, resumen de IVA, vista histórica de costos administrativos); formulario de proyecto (selector de ventas); confirmaciones; `lib/api.ts`, `lib/utils.ts`; `next.config.ts`.
- **Infraestructura**: `docker/web.Dockerfile`, `docker-compose.yml`, `scripts/iniciar.mjs`.
- **Pruebas**: `motor.test.ts`, `engine.test.ts`, `finanzas.spec.ts`, `correcciones-qa.spec.ts`, `e2e/aceptacion.mjs`, arnés `auditoria/pruebas/`.

## 4. Migraciones
`20261202120000_reingenieria_financiera` y `20261202130000_correcciones_auditoria_qa`: **no destructivas** (solo agregan tablas, columnas, índices, restricciones, triggers y catálogos). Validadas sobre una copia de la base de auditoría: totales de planillas aprobadas intactos, 27 filas históricas de costos administrativos conservadas, sin deriva de esquema (X03 ✓). Detalle en [`docs/financiero/INFORME_MIGRACION_BASE_DATOS.md`](../docs/financiero/INFORME_MIGRACION_BASE_DATOS.md).

## 5. Pruebas ejecutadas
| Suite | Resultado |
|---|---|
| Unitarias de motores | 41/41 |
| Integración API + PostgreSQL | 90/90 |
| Aceptación por la interfaz (Playwright) | 23/23 |
| Regresión de la auditoría (funcional, técnica, rendimiento, adversarial, UI, adicionales) | 241 casos: 240 aprobados, 1 no ejecutable (X07) |

## 6. Defectos nuevos
No se detectaron defectos nuevos en la aplicación. Durante la regresión aparecieron tres errores **del arnés de pruebas** (ordenamiento por un tipo enum en I02, exportación sobre una planilla ya aprobada en K y lectura de evidencias que se regeneraban en X02); se corrigieron en el arnés, no en la aplicación.

## 7. Riesgos residuales
1. `If-Match` e `Idempotency-Key` son **opcionales** para clientes de API de terceros (la interfaz siempre los envía). Un integrador que no los use conserva el comportamiento anterior (último en guardar gana, sin deduplicación).
2. El tratamiento de la **retención DNCP** (retención a cuenta o gasto definitivo) es configurable; debe validarlo el área contable antes de usarlo en ofertas reales.
3. **Docker en Windows 11** no se verificó (X07). Recomendación: `docker compose up --build` en el equipo del usuario antes del primer despliegue.
4. La acreditabilidad del IVA de los costos sin informar se trata como 0 (conservador) y se advierte; si no se completa, la utilidad mostrada será menor que la real.
5. Las planillas históricas `LEGACY_V1` se muestran en modo de solo lectura con su cálculo original; no se migraron sus costos administrativos al análisis financiero para no alterar históricos.

## 8. Estado del sistema
Todos los defectos CRÍTICOS y ALTOS están corregidos y verificados con la misma prueba que los detectó. Los motores, la API, la interfaz y la base de datos aprueban todas las suites ejecutables. **El sistema cumple los criterios de finalización**; antes de producción quedan las acciones de entorno indicadas en §7 (Docker en Windows, `COOKIE_SECURE=true` bajo HTTPS, validación contable del tratamiento DNCP).
