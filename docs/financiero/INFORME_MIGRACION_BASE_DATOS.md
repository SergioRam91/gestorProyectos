# Informe de migración de base de datos

Migraciones nuevas (ambas **no destructivas**: sin `DROP`, sin borrado de filas, sin cambios de tipo de columnas existentes):

| Migración | Propósito |
|---|---|
| `20261202120000_reingenieria_financiera` | Reingeniería del costeo y módulo de análisis financiero |
| `20261202130000_correcciones_auditoria_qa` | Soporte de correcciones de la auditoría QA (índices, contador, idempotencia, sesión) |

## 1. `20261202120000_reingenieria_financiera`

### Estructura
- **Enums nuevos** (16): `ModeloCalculoPlanilla`, `RubroCosto`, `CondicionIva`, `TratamientoCredito`, `ModoAnalisis`, `CriterioUtilidad`, `TipoEscenario`, `EstadoAnalisis`, `ModalidadPoliza`, `BaseRetencionIva`, `BaseRetencionDncp`, `TratamientoDncp`, `BaseRenta`, `ModalidadConcepto`, `ClasificacionConcepto`, `TipoAdministracion`.
- **Columnas nuevas**: `componente` (+4), `item_componente` (+8, nulas), `planilla_costo` (+11). `modelo_calculo` se crea con valor `LEGACY_V1` para las filas existentes y luego su valor por defecto pasa a `EJECUCION_V2`.
- **Tablas nuevas** (9): `configuracion_financiera`, `parametro_fiscal`, `tipo_poliza`, `analisis_financiero`, `analisis_poliza`, `analisis_concepto`, `administracion_financiera`, `resultado_financiero`, `resultado_fiscal`. Importes `DECIMAL(20,4)`, porcentajes `DECIMAL(9,6)`.

### Datos
| Paso | Alcance | Efecto |
|---|---|---|
| Rubro de servicios | `componente` tipo SERVICIO | `rubro_costo = 'SERVICIO'` |
| Desglose en cabecera | todas las planillas | `costo_ejecucion = Σ líneas activas` (= `costo_componentes`), base imponible e IVA incluido con la tasa del catálogo, **crédito 0** (no configurado), grupos de costo |
| Líneas de borradores | `item_componente` de planillas BORRADOR | snapshot tributario + desglose |
| Conversión de borradores | planillas BORRADOR | `modelo_calculo = EJECUCION_V2`, `costo_total = costo_ejecucion`; administración y gestiones en cabecera a 0. **Las filas de `costo_administrativo` se conservan.** Un registro `REINGENIERIA_COSTEO` por planilla en `auditoria` con los valores anteriores |
| Planillas no borrador | EN_REVISION, APROBADA, REEMPLAZADA, ANULADA | quedan `LEGACY_V1`; **sus totales no cambian** |

### Integridad
- `fn_planilla_validar` reemplazada: incluye las columnas nuevas en la inmutabilidad y solo permite pasar de `LEGACY_V1` a `EJECUCION_V2` en borrador.
- `trg_costo_admin_solo_legacy`: impide nuevos costos administrativos en planillas V2.
- CHECK: bases invariables de administración (`ck_conf_base_admin_interno`, `ck_conf_base_admin_externo`, `ck_admin_base_por_tipo`), rangos de porcentajes, utilidad según criterio, montos manuales, modalidad de póliza, presupuesto en modo presupuesto, motivo de anulación, aprobador.
- Triggers del análisis: transiciones de estado, una versión borrador y una aprobada por serie, versión consecutiva, inmutabilidad del análisis no borrador y de todo su detalle, sin borrado físico, configuración predeterminada/proyecto y parámetros fiscales de solo inserción.
- Catálogos iniciales: 8 tipos de póliza, 5 parámetros fiscales, configuración predeterminada.
- Permisos `finanzas.*` y su asignación a los roles de sistema existentes.

## 2. `20261202130000_correcciones_auditoria_qa`
| Cambio | Defecto |
|---|---|
| `planilla_costo.ultimo_codigo_item` (+ backfill con el mayor código existente) | DEF-019 |
| `sesion.refresh_anterior_hash`, `sesion.rotado_en` | DEF-015 |
| Tabla `solicitud_idempotente` | DEF-013 |
| 20 índices en claves foráneas sin índice | OBS-03 |

## 3. Verificación realizada
Ensayo sobre una **copia** de la base de auditoría (`erp_mig`, creada con `TEMPLATE erp_auditoria`, con 1.031 planillas reales de prueba):

| Control | Antes | Después |
|---|---|---|
| Planillas APROBADAS: suma de `costo_total` | 43.681,0287 | **43.681,0287** (sin cambios) |
| Planillas APROBADAS: administración + gestiones | 5.608,8011 | 5.608,8011 (histórico intacto) |
| BORRADORES: `costo_total` | 16.142.017,9453 | 14.540.477,9898 (= solo ejecución; diferencia = 1.601.539,9555 de administración/gestiones, que se conservan como histórico) |
| Filas de `costo_administrativo` | 27 | **27** |
| Registros `REINGENIERIA_COSTEO` en auditoría | — | 1.016 (uno por borrador convertido) |
| `costo_ejecucion = costo_componentes` | — | verdadero en todas |
| Deriva esquema ↔ migraciones (`prisma migrate diff`) | — | "No difference detected" |

Además, cada ejecución de las pruebas de integración aplica las migraciones sobre una base vacía (`erp_test`) y la prueba de aceptación sobre `erp_e2e`.

## 4. Aplicación
```bash
cd apps/api
npx prisma migrate deploy
```
En Windows con el instalador: `node scripts/iniciar.mjs` aplica las migraciones pendientes al iniciar (igual que antes). Con Docker: el servicio `migrar` las aplica antes de levantar la API.

## 5. Reversión
No se requieren operaciones destructivas para volver atrás: las columnas y tablas nuevas pueden ignorarse, y los totales históricos no se modificaron. Si se necesitara restaurar el modelo anterior de un borrador convertido, los valores originales están en `auditoria` (`accion = 'REINGENIERIA_COSTEO'`) y sus filas de `costo_administrativo` siguen presentes.
