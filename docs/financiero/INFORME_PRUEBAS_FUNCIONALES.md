# Informe de pruebas funcionales

Fecha: 2026-12-03 · Rama `reingenieria-financiera` · Base aislada `erp_auditoria` (API en modo producción, web publicada a través de `servidor-seguro.mjs`)

Este informe cubre las pruebas funcionales del costeo reestructurado y del nuevo módulo de Análisis financiero, y la **regresión completa** de la auditoría QA anterior. Las pruebas matemáticas están en [`INFORME_PRUEBAS_MATEMATICAS.md`](INFORME_PRUEBAS_MATEMATICAS.md).

## 1. Resumen

| Suite | Casos | Aprobados | Rechazados | No ejecutados | Comando |
|---|---|---|---|---|---|
| Unitarias de los motores (`@erp/shared`) | 41 | 41 | 0 | 0 | `pnpm --filter @erp/shared test` |
| Integración API + PostgreSQL (`@erp/api`) | 90 | 90 | 0 | 0 | `pnpm --filter @erp/api test` |
| Aceptación por la interfaz (Playwright) | 23 pasos | 23 | 0 | 0 | `./e2e/ejecutar.sh` |
| Regresión de la auditoría: funcional A–K | 151 | 151 | 0 | 0 | `auditoria/pruebas/ejecutar-todo.sh` |
| Regresión: técnica (cálculos, BD, seguridad) | 39 | 39 | 0 | 0 | ídem |
| Regresión: rendimiento | 8 | 8 | 0 | 0 | ídem |
| Regresión: adversarial | 18 | 18 | 0 | 0 | ídem |
| Regresión: interfaz y E2E | 18 | 18 | 0 | 0 | ídem |
| Regresión: verificaciones adicionales | 7 | 6 | 0 | 1 (X07) | ídem |

X07 (despliegue Docker en el equipo Windows 11 del usuario) no puede ejecutarse en este entorno; queda como riesgo residual. Ninguna prueba fue omitida ni marcada como aprobada sin ejecutarse.

Los resultados por caso, con el valor obtenido, están en `auditoria/evidencias/salida-*.txt` y `consolidado.json`; las capturas de la interfaz, en `auditoria/evidencias/ui/` y `e2e/capturas/`.

## 2. Módulo de Análisis financiero (casos I01–I18 de la regresión)

Todos los valores esperados se calcularon a mano; las verificaciones leen PostgreSQL directamente.

| Caso | Escenario | Resultado |
|---|---|---|
| I01 | La planilla es costo de ejecución con IVA incluido; la API ya no acepta costos administrativos (422) | ✓ |
| I02 | Presupuesto USD 5.500 con IVA: AI 1,5 % × **5.500 (bruto)** = 82,50; AE 20 % × **5.000 (neto)** = 1.000; base y base utilizada guardadas | ✓ |
| I03 | Fiel cumplimiento 30 % × 0,4 % = 6,60 y mantenimiento de oferta 5 % × 0,7 % = 1,925; los montos asegurados (1.650 y 275) no se suman | ✓ |
| I04 | Póliza por cotización: cobertura USD 100.000, costo USD 450; total de pólizas 458,525 | ✓ |
| I05 | Póliza manual sin observación → 400; modalidad porcentual sin tarifa → 400 | ✓ |
| I06 | Estado de resultados recalculado de forma independiente desde las tablas | ✓ |
| I07 | Presupuesto 6.600: AI 99, AE 1.200, pólizas 7,92 y 2,31 recalculadas; la cotización (450) se conserva | ✓ |
| I08 | Porcentajes variables (AE 15 %, AI 2 %, IVA 5 %): cada importe con su base | ✓ |
| I09 | Cálculo inverso, utilidad 35 % del PV neto: utilidad ≥ objetivo y exceso < US$ 0,01 | ✓ |
| I10 | Retención de IVA 30 % y DNCP 0,5 %: utilidad idéntica, flujo menor, flujo + pendiente = utilidad | ✓ |
| I11 | Acreditabilidad del IVA de costos: sin configurar = 0 (con advertencia); 100 % separa el crédito | ✓ |
| I12 | AE 60 % + utilidad 45 %: escenario imposible con mensaje explicativo, sin resultado falso | ✓ |
| I13 | Porcentajes inválidos (−1; 100,01; texto; 7 decimales; vacío) rechazados | ✓ |
| I14 | Cambio de cantidad en la planilla: el análisis en borrador lo detecta y se recalcula | ✓ |
| I15 | Recalcular 5 veces no duplica filas ni cambia importes | ✓ |
| I16 | El motor compartido (el que usa la interfaz) da el mismo resultado que el persistido por la API | ✓ |
| I17 | Simular no guarda nada | ✓ |
| I18 | Análisis aprobado inmutable por API y por SQL (trigger); la nueva versión deja intacta la anterior | ✓ |

### Caso controlado en guaraníes (M01/M02 y UI-CALC)
Planilla de ejecución de ₲ 14.500.000 (TC 1) y la misma planilla en USD con TC 7.350; análisis con presupuesto del cliente de ₲ 110.000.000: PVN 100.000.000, IVA débito 10.000.000, AI 1.650.000, AE 20.000.000, **utilidad neta 57.311.550**. Coinciden la interfaz, la API, PostgreSQL y el recálculo independiente.

### Interfaz (7 pantallas)
UI-CALC lee los indicadores del análisis en pantalla; UI-I17 compara la vista previa de *Formación del precio* con el resultado guardado; E2E-3 crea por la interfaz la planilla, el análisis y una póliza. Los pasos 15–16 de `e2e/aceptacion.mjs` recorren configuración, pólizas, rentabilidad, simulador y comparación de escenarios.

## 3. Costeo reestructurado (módulos F, G, H, K)
- La planilla registra solo costo de ejecución con desglose de IVA por línea (G15–G17, G28, BD13 recalculan todos los totales de forma independiente).
- Las planillas históricas con costos administrativos (`LEGACY_V1`) se conservan con sus totales; sus nuevas versiones usan el modelo de ejecución (AD08b, G21–G22).
- Servicios por recursos: una única regla de redondeo por línea en el motor compartido (H04–H06, H10b) y recálculo al registrar un tipo de cambio (H12).
- Exportaciones Excel/PDF iguales a la base (K01–K05), sin fórmulas inyectables (S10).

## 4. Regresión de la auditoría QA
Se repitieron **todos** los escenarios que detectaron los 32 defectos (ver la matriz en [`auditoria/INFORME_RESOLUCION_HALLAZGOS.md`](../../auditoria/INFORME_RESOLUCION_HALLAZGOS.md)). Todos aprueban.

Adaptaciones del arnés, por el cambio de modelo (no para ocultar fallas):
- Los casos del antiguo módulo I (costos administrativos en la planilla) se reemplazaron por I01–I18 del análisis financiero; las mismas reglas de negocio (bases, porcentajes, recálculo, validaciones, inmutabilidad) se prueban ahora donde viven.
- G23 espera 422 al intentar cargar costos administrativos en una planilla, porque ese concepto ya no pertenece a la planilla.
- H04–H06 usan la regla de redondeo por línea, que es la corrección de DEF-020.
- AD01, AD04 y AD05 envían `If-Match` e `Idempotency-Key`, como hace la interfaz.
- X05 verifica que Swagger no se publique en producción (DEF-022) y cuenta las operaciones documentadas en una instancia temporal de desarrollo.
- Errores propios del arnés corregidos durante la regresión: ordenamiento por un enum (I02), exportación sobre una planilla ya aprobada (K), archivos de evidencia que se regeneraban durante el barrido de secretos (X02).
