# Informe de auditoría funcional integral — ERP de preventa, proyectos y costeo

| | |
|---|---|
| Fecha de ejecución | 2026-12-02 (ejecución final completa sobre entorno limpio) |
| Versión auditada | rama `main` del repositorio `SergioRam91/gestorProyectos` (sin modificaciones de código) |
| Entorno | Base de datos aislada `erp_auditoria` (PostgreSQL 16) recreada desde las migraciones; API NestJS con `NODE_ENV=production`; web Next.js compilada (`next start`); Chromium/Playwright |
| Datos | Exclusivamente ficticios (dominio `auditoria.test`, RUC de prueba). Sin credenciales reales ni datos de producción |
| Roles del auditor | Analista funcional senior · QA Lead · Auditor de sistemas |

Entregables relacionados: `MATRIZ_CUMPLIMIENTO.xlsx`, `CASOS_DE_PRUEBA.xlsx`, `REGISTRO_DE_DEFECTOS.xlsx`, `INFORME_SEGURIDAD.md`, `INFORME_BASE_DE_DATOS.md`, `INFORME_CALCULOS_ECONOMICOS.md`, `INFORME_UX_UI.md`, `PLAN_DE_CORRECCIONES.md` y el segundo informe `INFORME_AUDITORIA_ADVERSARIAL.md`. Las evidencias crudas están en `auditoria/evidencias/` y los scripts que las producen en `auditoria/pruebas/`.

---

## 1. Resumen ejecutivo

Se ejecutaron **237 casos de prueba reales** (219 de la auditoría funcional/técnica y 18 de la auditoría adversarial). Ningún caso se aprobó por inspección de código: cada uno ejecuta operaciones contra la API o la interfaz y verifica el resultado con **consultas SQL independientes** (psql, sin pasar por el código de la aplicación).

| Resultado | Casos |
|---|---|
| APROBADO | **210** |
| RECHAZADO | **26** |
| BLOQUEADO | 0 |
| NO EJECUTADO | 1 (Docker en Windows 11: sin equipo disponible) |

Se registraron **32 defectos** (16 de la auditoría principal y 16 de la adversarial):

| Severidad | Cantidad | Defectos |
|---|---|---|
| **CRÍTICO** | 1 | DEF-001 escalada de privilegios dentro del proyecto |
| **ALTO** | 6 | DEF-002 fuga de datos entre proyectos · DEF-003 fechas un día antes (zona horaria) · DEF-004 selector de ventas limitado a las 200 más antiguas · DEF-005 totales desactualizados al cambiar la venta · DEF-006 error 500 al versionar tras cambiar la venta · DEF-007 evasión del límite de intentos y falsificación de IP en auditoría |
| **MEDIO** | 10 | ver §7 |
| **BAJO** | 15 | ver §7 |

**Lo que funciona bien y está comprobado:** el motor de cálculo es exacto (caso controlado ₲16.095.000 idéntico en frontend, backend, PostgreSQL y cálculo independiente, con TC 1 y con TC 7.350); la inmutabilidad de planillas aprobadas resiste incluso escrituras SQL directas; el versionado y la trazabilidad histórica preservan los costos de cada versión; las transacciones hacen rollback completo ante errores; la autenticación con MFA, la rotación de sesiones, CSRF, inyección SQL y XSS están bien resueltos; el rendimiento con 1.000 proyectos y 10.000 componentes es holgado.

**Lo que impide el pase a producción:** un coordinador de proyecto puede otorgarse a sí mismo un rol superior (DEF-001); usuarios con un rol en un solo proyecto pueden leer ventas, empresas, costos históricos y correos de otros proyectos (DEF-002); las fechas de cierre de licitación se muestran un día antes para usuarios en Paraguay (DEF-003); y el cambio del monto de una venta deja planillas con totales erróneos y bloquea su versionado (DEF-005/006).

### Dictamen

> ## **NO APTO PARA PRODUCCIÓN**
>
> Motivo: existe 1 defecto CRÍTICO de seguridad (escalada de privilegios) y 6 defectos ALTOS que afectan confidencialidad, exactitud de importes mostrados y fechas de vencimiento de licitaciones. Ninguno es estructural: todos tienen corrección acotada (ver `PLAN_DE_CORRECCIONES.md`). Tras corregir los defectos CRÍTICO y ALTO y repetir esta batería, el sistema estaría en condiciones de un dictamen **APTO CON OBSERVACIONES**.

---

## 2. Metodología y reglas aplicadas

1. **Entorno aislado**: el script `reiniciar-entorno.sh` se niega a operar sobre cualquier base que no sea `erp_auditoria`; la borra, aplica las migraciones versionadas y la siembra. La base de desarrollo no se tocó.
2. **Sin modificación del código fuente**: solo se agregaron archivos bajo `auditoria/` (scripts de prueba y evidencias) y una línea en `.gitignore`. Todo quedó en la rama `auditoria-funcional`, separada de `main`.
3. **Verificación independiente**: después de cada operación se consulta PostgreSQL con SQL propio. Un HTTP 200 nunca se consideró suficiente (p. ej. AD06b responde 201 pero omite líneas en silencio; AD08b1 responde 200 con totales viejos).
4. **Cálculo independiente**: los totales se recalculan con una implementación separada en SQL (función `recalculoIndependiente`) y se comparan contra lo persistido y lo que muestra la UI.
5. **Ejecución completa final**: `ejecutar-todo.sh` corre todas las suites en orden sobre un entorno recién creado. Los resultados de este informe provienen de esa ejecución (archivos `evidencias/resultados-*.json`).
6. **Errores del arnés**: un error del propio script se marca `ERROR_ARNES` y **no** cuenta como resultado. En la ejecución final hubo 0. Durante la auditoría se corrigieron errores del arnés (detallados en §10) y nunca se reclasificó un rechazo sin evidencia.
7. **Clasificación**: CRÍTICO = compromete seguridad o integridad sin condición especial; ALTO = afecta datos o decisiones del negocio en uso normal; MEDIO = afecta en escenarios frecuentes con mitigación posible; BAJO = cosmético, de robustez o de borde.

---

## 3. Inventario funcional (relevamiento)

| Área | Implementado | Evidencia |
|---|---|---|
| Empresas | ABM, búsqueda, activación/desactivación, ficha con proyectos | A01–A10 |
| Proyectos | ABM, código autogenerado, estados, prioridad, responsable, equipo con roles por proyecto | B01–B12 |
| Ventas y licitaciones | Tipos (privada, DNCP, etc.), datos del proceso, monto referencial y moneda | C01–C15 |
| Usuarios, roles y permisos | Roles globales y por proyecto, permisos granulares, matriz editable | D01–D13 |
| Autenticación | Argon2id, MFA TOTP obligatorio, códigos de recuperación, bloqueo por intentos, sesiones con refresh rotativo | E01–E14 |
| Catálogo maestro | Componentes (bienes/servicios), distribuidores con precios, historial de precios, monedas, TC, marcas, unidades, países, importación/exportación | F01–F20 |
| Planillas de costos | Ítems, componentes, snapshots de costo, estados (borrador → revisión → aprobada → reemplazada/anulada), versionado, duplicado | G01–G27 |
| Servicios por recursos | Costeo por desglose de recursos con conversión de moneda | H01–H12 |
| Costos administrativos | Pólizas, gestiones, costos externos e internos con bases encadenadas | I01–I14 |
| Dashboard | Indicadores, próximos cierres, actividad | J01–J08 |
| Exportaciones | Excel y PDF de planillas, CSV/XLSX del catálogo | K01–K06 |
| Auditoría y trazabilidad | Registro de cambios, trazabilidad de costos por componente | BD11, BD12, G27 |
| **Módulos satélite** | **No implementados** (relevamiento, propuesta, precios referenciales, especificaciones, proceso licitatorio): solo navegación con insignia "Pronto", sin tablas ni funciones | X01 |
| **Margen / precio de propuesta** | **No implementado**: el sistema calcula costo, no precio de venta | OBS-06 |

Inventario técnico: 31 modelos de datos, 3 migraciones, 17 triggers, 94 operaciones HTTP documentadas en Swagger (76 rutas), 16 pantallas.

---

## 4. Resultados por módulo

| Suite / módulo | Casos | Aprob. | Rech. | No ejec. | Defectos |
|---|---|---|---|---|---|
| A. Empresas | 10 | 10 | 0 | 0 | DEF-018 (bajo, sin rechazo del caso) |
| B. Proyectos | 12 | 12 | 0 | 0 | — |
| C. Ventas y licitaciones | 15 | 15 | 0 | 0 | — |
| D. Usuarios y roles | 13 | 11 | **2** | 0 | DEF-001, DEF-002 |
| E. Autenticación y MFA | 14 | 14 | 0 | 0 | — |
| F. Catálogo maestro | 20 | 20 | 0 | 0 | — |
| G. Planillas de costos | 24 | 23 | **1** | 0 | DEF-019 |
| H. Servicios y recursos | 11 | 9 | **2** | 0 | DEF-008, DEF-020 |
| I. Costos administrativos | 14 | 14 | 0 | 0 | — |
| J. Dashboard | 8 | 8 | 0 | 0 | — |
| K. Exportaciones | 6 | 6 | 0 | 0 | — |
| Cálculos económicos | 8 | 8 | 0 | 0 | DEF-021 (bajo, mensaje) |
| Integridad de base de datos | 17 | 17 | 0 | 0 | — (OBS-03) |
| Seguridad | 14 | 11 | **3** | 0 | DEF-009, DEF-022, DEF-023 |
| Rendimiento | 8 | 8 | 0 | 0 | — (OBS-04, OBS-05) |
| Interfaz y E2E | 18 | 13 | **5** | 0 | DEF-003, DEF-004, DEF-010, DEF-011, DEF-024 |
| Requisitos transversales | 7 | 5 | **1** | **1** | DEF-025 |
| **Subtotal auditoría principal** | **219** | **204** | **14** | **1** | 16 defectos |
| Adversarial (2.ª auditoría) | 18 | 6 | **12** | 0 | 16 defectos |
| **Total** | **237** | **210** | **26** | **1** | **32 defectos** |

Nota sobre DEF-018 y DEF-021: el comportamiento observado es el definido (la operación se rechaza o se permite de forma coherente), por eso el caso se aprueba; el defecto registra una carencia de usabilidad o de regla de negocio.

---

## 5. Matriz de trazabilidad (resumen)

La matriz completa (`MATRIZ_CUMPLIMIENTO.xlsx`) relaciona **169 requisitos** con sus casos:

| Estado del requisito | Cantidad |
|---|---|
| APROBADO | 141 |
| PENDIENTE DE CORRECCIÓN (rechazado con defecto registrado) | 26 |
| RECHAZADO sin defecto | 0 |
| BLOQUEADO | 0 |
| NO EJECUTADO | 2 (Docker en Windows 11; margen de propuesta no implementado) |

---

## 6. Flujos de punta a punta (Etapa 10)

| Flujo | Resultado | Evidencia |
|---|---|---|
| 1. Empresa → proyecto → venta privada → equipo → cerrar sesión → reingresar | **RECHAZADO**: todo persiste en PostgreSQL, pero la venta creada con "+" no se muestra seleccionada en el formulario (DEF-011) | `ui/E2E-1-equipo.png`, `salida-sonda-venta.txt` |
| 2. Proyecto de licitación DNCP con datos del proceso | APROBADO (ID 777777, ₲ 900.000.000, cierre 2027-02-10 en BD) | `ui/E2E-2-ficha-licitacion.png` |
| 3. Costeo completo por la UI con bienes, servicio por recursos, RO, administrativos, Excel y PDF | APROBADO (UI 6.298,95 = API 6.298,9545 = BD) | `ui/E2E-3-*` |
| 4. Preventa edita y no aprueba; gerente aprueba; administrador ve todo | APROBADO | `ui/E2E-4-preventa.png` |
| 5. Aprobada → nueva versión → cambio de componente → v1 intacta | APROBADO (v1 6.298,9545 intacta; v2 9.196,8662) | `ui/E2E-5-version-1.png` |

---

## 7. Defectos

Detalle completo (pasos, esperado, obtenido, evidencia, impacto, recomendación) en `REGISTRO_DE_DEFECTOS.xlsx`.

| ID | Sev. | Módulo | Título | Casos |
|---|---|---|---|---|
| DEF-001 | CRÍTICO | Usuarios y roles | Un coordinador puede asignarse a sí mismo roles más poderosos en su proyecto (p. ej. GERENCIA) y luego anular planillas | D11 |
| DEF-002 | ALTO | Usuarios y roles | Fuga entre proyectos: `/ventas`, `/empresas/:id`, trazabilidad de componentes y `/usuarios/opciones` muestran datos de proyectos no autorizados | D13 |
| DEF-003 | ALTO | UI | Fechas sin hora se muestran un día antes en America/Asuncion (2027-02-10 → "09 feb. 2027") | UI-TZ |
| DEF-004 | ALTO | UI | Con más de 200 ventas, el selector del proyecto ofrece solo las 200 más antiguas | UI-VENTAS |
| DEF-005 | ALTO | Costeo (adv.) | Al cambiar el monto referencial de la venta, las planillas en borrador conservan importes calculados con el monto anterior | AD08b |
| DEF-006 | ALTO | Costeo (adv.) | Tras cambiar el monto de la venta, "nueva versión" de una planilla aprobada falla con HTTP 500 en cada intento | AD08b |
| DEF-007 | ALTO | Seguridad (adv.) | X-Forwarded-For falso a través del frontend evade el límite de intentos y falsea la IP registrada en auditoría | AD13 |
| DEF-008 | MEDIO | Servicios | El costo de catálogo de servicios por recursos no se actualiza al registrar un nuevo TC | H12 |
| DEF-009 | MEDIO | Seguridad | Inyección de fórmulas en la exportación CSV del catálogo | S10 |
| DEF-010 | MEDIO | UI | La vista previa del diálogo de costos administrativos ignora el efecto en cascada (3.502,01 vs 3.600,96 guardado) | UI-I17 |
| DEF-011 | MEDIO | UI | La venta creada con "+" se asocia al guardar pero el selector muestra "Sin venta asociada" | E2E-1 |
| DEF-012 | MEDIO | Concurrencia (adv.) | Ediciones simultáneas del detalle: la última escritura gana sin aviso | AD01 |
| DEF-013 | MEDIO | Robustez (adv.) | Sin idempotencia: corte de conexión + reintento duplica registros | AD04, AD05 |
| DEF-014 | MEDIO | Catálogo (adv.) | Precios de distribuidores inactivos se pueden usar en planillas nuevas | AD06 |
| DEF-015 | MEDIO | Sesión (adv.) | Dos pestañas que renuevan la sesión a la vez provocan su revocación | AD12 |
| DEF-016 | MEDIO | Costeo (adv.) | "Restaurar costo" cambia en silencio el distribuidor elegido por el preferido | AD15 |
| DEF-017 | MEDIO | Costeo (adv.) | Se aplican cotizaciones vencidas sin advertencia | AD16 |
| DEF-018 | BAJO | Empresas | Desactivar empresa con proyectos activos no advierte | A08 |
| DEF-019 | BAJO | Planillas | Se reutiliza el código del último ítem eliminado | G07 |
| DEF-020 | BAJO | Servicios | Redondeo distinto del servicio en catálogo (343,877552) y planilla (343,8776) | H10b |
| DEF-021 | BAJO | Cálculos | Valores fuera de rango → "numeric field overflow" sin campo | M07, S09, BD17 |
| DEF-022 | BAJO | Seguridad | Swagger público en modo producción | S06 |
| DEF-023 | BAJO | Seguridad | El mensaje de cuenta bloqueada permite enumerar correos | S11 |
| DEF-024 | BAJO | UI | Desactivaciones sin confirmación | UI-CONFIRM |
| DEF-025 | BAJO | Pruebas | Prueba de integración del proyecto dependiente de la fecha (falla desde 2026-12-02) | X04 |
| DEF-026 | BAJO | Costeo (adv.) | "Actualizar costos" omite en silencio componentes inactivos | AD06 |
| DEF-027 | BAJO | Importación (adv.) | XLSX corrupto → HTTP 500 | AD10 |
| DEF-028 | BAJO | Importación (adv.) | La importación crea servicios por recursos con costo fijo | AD10 |
| DEF-029 | BAJO | Importación (adv.) | La importación acepta fórmulas | AD10 |
| DEF-030 | BAJO | Concurrencia (adv.) | Altas simultáneas de proyectos: 9 de 15 fallan por colisión de código | AD14 |
| DEF-031 | BAJO | Costeo (adv.) | Duplicar a proyecto sin venta falla si la planilla usa base "monto de la venta" | AD17 |
| DEF-032 | BAJO | Ventas (adv.) | Editar el monto de una venta exige reenviar la moneda | AD08b |

Observaciones sin categoría de defecto (OBS-01 a OBS-08): cookies sin `Secure` en el entorno HTTP de prueba, ausencia de CSP/HSTS, 20 claves foráneas sin índice, índice trigram no usado, IP compartida detrás del proxy/Docker, margen y satélites no implementados, Swagger sin respuestas documentadas y Docker en Windows no verificado.

---

## 8. Resultados técnicos destacados

- **Cálculos** (detalle en `INFORME_CALCULOS_ECONOMICOS.md`): caso controlado ₲16.095.000 exacto en las cuatro fuentes; USD 2.189,7959 con TC 7.350 → ₲16.095.000 (diferencia 0). Redondeo half-up verificado; 15 planillas recalculadas independientemente sin inconsistencias (BD13).
- **Base de datos** (`INFORME_BASE_DE_DATOS.md`): 17 controles de integridad sin hallazgos; rollback completo verificado en 3 escenarios; inmutabilidad de aprobadas resistente a SQL directo (AD08).
- **Seguridad** (`INFORME_SEGURIDAD.md`): 1 crítico y 2 altos (DEF-001, DEF-002, DEF-007); controles sólidos en autenticación, CSRF, SQLi, XSS, IDOR por ID directo y mass assignment.
- **Rendimiento** (todas las mediciones son reales, ninguna estimada):

| Escenario | Resultado |
|---|---|
| Dashboard con 1.001 proyectos | p50 44 ms / p95 56 ms |
| Búsqueda de componentes (10.000) | p50 22 ms / p95 27 ms |
| Planilla de 100 ítems × 10 componentes (1.000 líneas) | alta de línea p50 28 → 94 ms a medida que crece |
| Apertura de planilla de 1.000 líneas | 43 ms (583 KB) |
| Exportar Excel / PDF de esa planilla | 159 ms / 463 ms |
| Nueva versión de esa planilla | 1.238 ms |
| 200 lecturas concurrentes | p50 584 ms, p95 1.003 ms, 0 errores |
| 20 escrituras concurrentes sobre la misma planilla | 20/20 correctas, totales consistentes |
| Memoria del proceso API | 160 MB → 383 MB al final de la carga |

---

## 9. Pruebas no ejecutadas y limitaciones

| Prueba | Motivo |
|---|---|
| X07 Despliegue Docker en Windows 11 | No hay un equipo Windows 11 en el entorno de auditoría. Docker se probó previamente en Linux. |
| Cookies `Secure` y HSTS reales | El entorno de auditoría es HTTP local; se registró como OBS-01/02 y no como defecto. |
| Rate limiting detrás de Docker | No se repitió en Docker; el efecto equivalente se demostró detrás de Next (AD13, OBS-05). |
| Módulos satélite y margen de propuesta | No implementados: no hay funcionalidad que probar (se declara, no se oculta). |
| Carga sostenida (horas) y >200 usuarios simultáneos | Fuera del alcance de este entorno; las mediciones de concurrencia llegan a 200 solicitudes simultáneas. |

---

## 10. Errores del arnés corregidos durante la auditoría (transparencia)

Estos errores eran de los scripts de prueba, no del sistema. Se corrigieron y se repitió la ejecución completa:

| Caso | Error del arnés | Corrección |
|---|---|---|
| E10 | Suponía que los intentos fallidos se acumulan tras un ingreso exitoso | Genera sus propios 5 intentos |
| G21, G27 | Comparaba importes como texto ("2460" vs "2460.0000") y la foto incluía la columna de estado | Comparación numérica; foto sin estado |
| H04–H06 | Usaba la regla de redondeo de la planilla para el catálogo | Se separó en H10b (que sí es defecto: DEF-020) |
| R04, R07 | El limitador de 600/min medía al arnés | IP simulada rotativa (y se documentó OBS-05) |
| AD08b, AD12, AD13 | Faltaba `monedaMonto`, verificación incompleta, atacante desde loopback | Corregidos; AD13 usa una IP externa real |
| Suites consecutivas | Reutilizaban el mismo código TOTP (el anti-replay del sistema lo rechazaba correctamente) | Pausa de 65 s entre suites |
| X01 | Leía la URL antes de la redirección del lado del cliente | Espera la redirección (las páginas sí redirigen al login) |
| UI-FORM | `isVisible` no espera; la captura salía con la solicitud en curso | Espera explícita de la notificación (el 409 sí se muestra) |
| UI-VENTAS | Las ventas masivas tenían la misma fecha de creación y el caso aprobaba por empate | Fechas crecientes: el caso ahora detecta DEF-004 |
| E2E-1 | Se atribuyó primero al límite de 200 ventas | Una sonda específica (`sonda-venta.mjs`) demostró que es independiente: DEF-011 |

---

## 11. Recomendaciones

1. Corregir en primer lugar DEF-001 y DEF-002 (control de acceso) y DEF-007 (IP real detrás del proxy).
2. Corregir DEF-003 (fechas) antes de usar el sistema para seguir licitaciones: un vencimiento mostrado un día antes induce a error.
3. Corregir DEF-005/006: recalcular planillas afectadas al cambiar la venta y permitir versionar con datos vigentes.
4. Reemplazar el selector de ventas por un combobox con búsqueda en servidor (DEF-004 y DEF-011).
5. Incorporar estas suites (`auditoria/pruebas`) a la integración continua para evitar regresiones, y corregir la prueba dependiente de la fecha (DEF-025).
6. Antes de producción: HTTPS con `COOKIE_SECURE=true`, cabeceras CSP/HSTS, Swagger deshabilitado, y verificación de Docker en el equipo Windows del usuario.

El orden, el esfuerzo y la verificación de cada corrección están en `PLAN_DE_CORRECCIONES.md`. **Conforme a lo solicitado, no se realizó ninguna corrección: se espera su autorización.**
