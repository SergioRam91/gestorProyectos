# Plan de correcciones

Fecha: 2026-12-02 · Estado: **PROPUESTO — a la espera de autorización. No se ha modificado código.**

Criterio de orden: primero lo que bloquea el pase a producción (CRÍTICO/ALTO), agrupando correcciones que tocan el mismo código. Cada corrección se cierra **solo** cuando el caso de prueba que la detectó pasa en una nueva ejecución completa de `auditoria/pruebas/ejecutar-todo.sh` y no aparecen regresiones.

## Fase 1 — Bloqueantes de seguridad

| Orden | Defecto | Corrección propuesta | Área de código | Verificación |
|---|---|---|---|---|
| 1 | DEF-001 CRÍTICO | Al asignar miembros: impedir la auto-asignación y exigir que los permisos del rol otorgado sean un subconjunto de los permisos efectivos del actor en ese proyecto | API `core` (miembros de proyecto) + permisos | D11 rechaza (403) la auto-asignación; E2E-4 sigue aprobando |
| 2 | DEF-002 ALTO | Aplicar el filtro de visibilidad por proyecto en `/ventas`, `/empresas/:id` (lista de proyectos), `/componentes/:id/trazabilidad` y `/usuarios/opciones` (limitar a usuarios de los proyectos visibles) | API `core`, `catalog`, `security` | D13 sin fugas; AD09 sigue sin accesos |
| 3 | DEF-007 ALTO | Que Next sobrescriba `X-Forwarded-For` con la IP real de la conexión; la API confía solo en ese salto. Igual configuración para Docker | `apps/web` (reescrituras/proxy), `bootstrap.ts`, docker-compose | AD13: 429 también con cabecera falsa; IP real en auditoría |

## Fase 2 — Exactitud de datos y flujo principal

| Orden | Defecto | Corrección propuesta | Verificación |
|---|---|---|---|
| 4 | DEF-003 ALTO | Tratar las fechas sin hora como `AAAA-MM-DD` (sin convertir a la zona local) o formatearlas con `timeZone: 'UTC'` en un único helper usado por todas las pantallas | UI-TZ muestra 10 feb.; dashboard con días restantes correctos |
| 5 | DEF-005 ALTO | Al cambiar el monto o la moneda de una venta (o la venta de un proyecto), recalcular en la misma transacción las planillas BORRADOR/EN_REVISIÓN afectadas | AD08b: borrador con gestiones 4.000 |
| 6 | DEF-006 ALTO | En "nueva versión", recalcular con datos vigentes y registrar la diferencia en lugar de lanzar un error genérico; nunca 500 | AD08b: nueva versión 201 |
| 7 | DEF-004 ALTO + DEF-011 MEDIO | Reemplazar el selector de ventas por un combobox con búsqueda en servidor (ventas recientes primero) e insertar la venta creada con "+" en las opciones antes de seleccionarla | UI-VENTAS y E2E-1 aprueban; sonda muestra la venta seleccionada |

**Al terminar las fases 1 y 2, repetir la auditoría completa. Si todo pasa, el dictamen esperado es APTO CON OBSERVACIONES.**

## Fase 3 — Defectos medios

| Orden | Defecto | Corrección propuesta | Verificación |
|---|---|---|---|
| 8 | DEF-010 | Calcular la vista previa con `calcularPlanilla()` del paquete compartido sobre la planilla completa | UI-I17 |
| 9 | DEF-008 + DEF-020 | Una única función de costo de servicio por recursos en el motor compartido; recalcular servicios POR_RECURSOS al registrar un TC (con historial) | H10b, H12 |
| 10 | DEF-009 + DEF-029 | Neutralizar celdas que empiezan con `= + - @` (tabulación o retorno de carro) en exportación e importación | S10, AD10 |
| 11 | DEF-012 | Exigir la revisión de la planilla (If-Match) en todas las mutaciones del detalle y responder 409; aviso en la UI | AD01 |
| 12 | DEF-013 | Encabezado `Idempotency-Key` en altas; la UI recarga la planilla tras un error de red antes de reintentar | AD04, AD05 |
| 13 | DEF-014 + DEF-017 + DEF-016 | Al tomar el snapshot: validar distribuidor activo y vigencia de la cotización (avisar si está vencida); "restaurar costo" usa el distribuidor de la línea | AD06, AD15, AD16 |
| 14 | DEF-015 | Período de gracia de pocos segundos para el refresh token anterior o coordinación entre pestañas (BroadcastChannel) | AD12 |

## Fase 4 — Defectos bajos y observaciones

| Defecto | Corrección propuesta |
|---|---|
| DEF-018 | Confirmación indicando los proyectos activos afectados al desactivar una empresa |
| DEF-019 | Contador de código de ítem por planilla que no retrocede |
| DEF-021 | Máximos en los esquemas zod alineados con NUMERIC(p,s); traducir el error residual indicando el campo |
| DEF-022 | Swagger solo fuera de producción o tras autenticación |
| DEF-023 | Mensaje genérico idéntico para cuenta bloqueada e inexistente |
| DEF-024 | Componente de confirmación en todas las desactivaciones |
| DEF-025 | La prueba de integración usa la fecha de ejecución en lugar de 2026-12-01 |
| DEF-026 | "Actualizar costos" devuelve y muestra las líneas omitidas |
| DEF-027 | Capturar errores de lectura de archivos y responder 422 |
| DEF-028 | La importación reutiliza las reglas del alta individual |
| DEF-030 | Código de proyecto generado con secuencia de PostgreSQL |
| DEF-031 | Duplicar dejando esas líneas en monto manual e informar |
| DEF-032 | Edición parcial de la venta valida contra la moneda persistida |
| OBS-01/02 | HTTPS, `COOKIE_SECURE=true`, HSTS y CSP |
| OBS-03 | Índices para las claves foráneas listadas en `INFORME_BASE_DE_DATOS.md` (migración nueva, sin tocar las existentes) |
| OBS-05 | Incluido en la corrección de DEF-007 |
| OBS-07 | Documentar respuestas en Swagger |
| OBS-08 | Verificar Docker en el equipo Windows 11 del usuario |

## Reglas para la etapa de corrección

1. Cada corrección en un commit propio que cite el defecto (DEF-xxx).
2. Toda corrección de esquema mediante una **migración nueva**; no se editan migraciones aplicadas.
3. Se agregan pruebas automatizadas que reproducen el defecto antes de corregirlo.
4. Se vuelve a ejecutar la auditoría completa y se actualizan la matriz y el registro de defectos con el estado final (CORREGIDO / PENDIENTE).
5. Funcionalidades no implementadas (margen de propuesta, módulos satélite) quedan fuera de esta etapa salvo indicación expresa.
