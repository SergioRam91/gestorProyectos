# Informe de base de datos

Fecha: 2026-12-02 · Motor: PostgreSQL 16 · Base auditada: `erp_auditoria` (aislada, recreada con `prisma migrate deploy`) · Casos: BD01–BD17, X03, AD02, AD07, AD08, R07 · Evidencia: `evidencias/resultados-tecnica.json`

Todas las verificaciones se hicieron con **SQL independiente** ejecutado con `psql`, sin pasar por el código de la aplicación.

## 1. Estructura

| Elemento | Cantidad |
|---|---|
| Tablas (modelos) | 31 |
| Migraciones | 3, sin deriva entre la base, las migraciones y `schema.prisma` (X03: `prisma migrate diff` → "No difference detected") |
| Claves foráneas | 45 |
| Restricciones CHECK | 30 |
| Restricciones/índices únicos | 56 |
| Triggers | 17 (inmutabilidad, versionado, historial de precios, auditoría) |
| Índices | 86 |
| Vista | `v_historial_costo_componente` (trazabilidad) |

## 2. Integridad referencial y de datos (al final de la ejecución completa)

| Caso | Control | Registros anómalos |
|---|---|---|
| BD01 | Proyectos sin empresa | 0 |
| BD02 | Planillas sin proyecto | 0 |
| BD03 | Ítems sin planilla / líneas sin ítem / desglose sin línea | 0 |
| BD04 | Líneas con componentes inexistentes | 0 |
| BD05 | Códigos de componente duplicados (sin distinguir mayúsculas) | 0 |
| BD06 | Relaciones duplicadas usuario-rol-proyecto / servicio-recurso | 0 |
| BD07 | Versiones duplicadas o no consecutivas | 0 |
| BD08 | Más de una versión abierta o aprobada por serie | 0 |
| BD09 | Relaciones servicio-recurso inválidas (ciclos) | 0 |
| BD10 | Aprobadas sin aprobador / anuladas sin motivo | 0 |
| BD11 | Planillas sin registro de creación en auditoría | 0 |
| BD12 | Cambios de precio sin fila en `historial_precio` | 0 |
| BD13 | Totales inconsistentes (recálculo independiente de las 15 planillas) | 0 |

**Resultado: 13/13 controles sin hallazgos.** Estos controles se ejecutaron **después** de las pruebas adversariales y de carga (1.000 proyectos, 10.000 componentes, planilla de 1.000 líneas y escrituras concurrentes), lo que refuerza el resultado.

## 3. Transacciones y rollback

| Caso | Escenario | Resultado |
|---|---|---|
| BD15 | Error de regla después de insertar (base sin monto referencial) | HTTP 422; estado antes = después (`2|1234.5679|0`) |
| BD16 | Error de PostgreSQL a mitad de operación (desbordamiento numérico) | HTTP 422; planilla y línea sin cambios |
| BD17 | Importación con una fila que falla en la BD | HTTP 422; **0 filas importadas** (todo o nada) |
| AD06 / AD08b | Operaciones fallidas con 500 | sin datos parciales |

## 4. Inmutabilidad y versionado

- **AD08**: se intentó modificar una planilla APROBADA por API (4 intentos → 409) y **por SQL directo** (UPDATE del detalle, UPDATE de la cabecera, DELETE). Los triggers rechazaron todo: *"La planilla está en estado APROBADA y su detalle no puede modificarse"*.
- **AD07**: 5 solicitudes simultáneas de nueva versión → 1 creada, 4 rechazadas (422); no hay versiones duplicadas.
- **G27 / E2E-5**: la versión anterior conserva su contenido íntegro después de modificar la nueva.

## 5. Concurrencia y bloqueos

| Caso | Escenario | Resultado |
|---|---|---|
| R07 | 20 escrituras simultáneas sobre la misma planilla | 20/20 correctas; totales consistentes; máximo 566 ms; 0 bloqueos en espera al final |
| AD02 | 20 cambios de precio del catálogo mientras se incorpora el componente a planillas | 40/40 correctas; 20 snapshots válidos; 21 filas de historial |
| AD01 | Dos usuarios editan la misma línea | **Lost update (DEF-012)**: no hay corrupción, pero la segunda escritura pisa la primera sin aviso |
| AD14 | 15 altas simultáneas de proyectos | **9 fallan con 409 (DEF-030)**: el código se calcula leyendo el máximo; no hay duplicados, pero el usuario recibe error |

## 6. Observaciones

- **OBS-03 — 20 claves foráneas sin índice de soporte** (BD14), entre ellas: `planilla_costo.creado_por/aprobado_por/anulado_por`, `item_componente.id_distribuidor`, `item_componente_recurso.id_item_componente` y `id_recurso`, `componente_distribuidor.id_distribuidor`, `historial_precio.id_distribuidor/id_usuario/moneda`, `usuario_rol.id_rol`, `proyecto_usuario.id_rol`, `costo_administrativo.id_base_calculo`. Hoy no hay impacto medible (ver rendimiento), pero las eliminaciones o filtros por esas columnas harán recorridos completos al crecer el volumen. Prioridad: `item_componente_recurso.id_item_componente` e `item_componente.id_distribuidor`.
- **OBS-04 — el índice trigram de componentes no se usa** con 10.000 registros (R03: Seq Scan, 0,146 ms gracias a `LIMIT`). No es un problema hoy; con búsquedas sin coincidencias el recorrido es completo.
- **DEF-019 (BAJO)**: el código de ítem se reutiliza tras eliminar el último; en auditoría quedan dos ítems distintos con el mismo código.
- **DEF-021 (BAJO)**: los límites NUMERIC solo se validan en la base; el error llega como "numeric field overflow".

## 7. Conclusión

La base de datos es el punto más sólido del sistema: integridad referencial completa, triggers que protegen la historia incluso contra SQL directo, transacciones atómicas y totales reproducibles de forma independiente. Las mejoras pendientes son de rendimiento a futuro (índices) y de concurrencia optimista (DEF-012, DEF-030).
