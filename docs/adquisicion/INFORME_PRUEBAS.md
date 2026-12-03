# Informe de pruebas: costo de adquisición y análisis por proyecto

Fecha: 2026-12-03 · Rama `adquisicion-y-analisis-proyecto` · Todas las pruebas se ejecutaron sobre bases **aisladas**: `erp_test` (integración), `erp_e2e` (interfaz), `erp_auditoria` (regresión) y `erp_mig` (migración). Ninguna toca datos de desarrollo ni de producción.

## 1. Resumen

| Suite | Casos | Aprobados | Rechazados | Comando |
|---|---|---|---|---|
| Unitarias de los motores (`@erp/shared`) | 66 (+24 del motor de adquisición, +1 de consolidación) | 66 | 0 | `pnpm --filter @erp/shared test` |
| Integración API + PostgreSQL (`@erp/api`) | 114 (+17 de adquisición, +7 de análisis por proyecto) | 114 | 0 | `pnpm --filter @erp/api test` |
| E2E de adquisición y análisis por proyecto (nueva) | 7 pasos | 7 | 0 | `E2E_SCRIPT=adquisicion ./e2e/ejecutar.sh` |
| Aceptación por la interfaz (existente) | 23 pasos | 23 | 0 | `./e2e/ejecutar.sh` |
| Regresión de la auditoría QA (funcional, técnica, rendimiento, adversarial, interfaz, adicionales) | 241 | 240 | 0 (1 no ejecutado: X07, Docker en Windows) | `auditoria/pruebas/ejecutar-todo.sh` |
| Migración sobre copia (`erp_mig`) | 5 comparaciones | 5 | 0 | ver `MODELO_DATOS_Y_MIGRACION.md` §2.1 |

Ninguna prueba se marcó como aprobada sin ejecutarse.

## 2. Casos obligatorios 1–10

Los valores esperados se calcularon a mano.

| Caso | Escenario | Esperado | Dónde se verifica | Resultado |
|---|---|---|---|---|
| 1 | Distribuidor local, USD 100 con IVA 10 % incluido, 100 % acreditable | Bruto 100; crédito 9,090909; económico 90,909091; sin importación | `motor.test.ts` (caso 1), `adquisicion.spec.ts` | ✓ |
| 2 | EXW Miami USD 90 con estimación del 35 % | Adicional 31,50; bruto 121,50; estado ESTIMADO; sin crédito | `motor.test.ts`, `adquisicion.spec.ts` | ✓ |
| 3 | EXW Miami con costos detallados (flete 8, seguro 2, despacho 5, aranceles 6, IVA de importación 10,50 acreditable) | Bruto 121,50; económico 111 | `motor.test.ts`, `adquisicion.spec.ts` | ✓ |
| 4 | Sustituir la estimación por costos reales | Con estimación, los conceptos no suman; con el método detallado, el detalle reemplaza a la estimación, que queda como referencia con su diferencia | `motor.test.ts`, `adquisicion.spec.ts`, E2E | ✓ |
| 5 | Misma cámara por dos alternativas en una planilla | Consolidado 343; IVA 30,0909; económico 312,9091; sin duplicar IVA | `adquisicion.spec.ts` | ✓ |
| 6 | Formación del precio por cálculo inverso (35 % sobre PVN, AI 1,5 % del PVB, AE 20 % del PVN, pólizas ₲500.000) | PVN = 60,5M ÷ 0,4335; invariantes PVB = PVN × 1,1, AI = PVB × 1,5 %, AE = PVN × 20 % | `analisis-proyecto.spec.ts` | ✓ |
| 7 | Presupuesto del cliente ₲110M | RAI 17,85M; renta 1,785M; utilidad neta 16,065M; IVA neto 4M | `analisis-proyecto.spec.ts` | ✓ |
| 8 | Crédito total, parcial y no acreditable | Bruto 143; crédito 11; económico 132 | `motor.test.ts`, `adquisicion.spec.ts` | ✓ |
| 9 | Cambio posterior del costo de adquisición | La planilla aprobada no cambia; la v2 se actualiza a 477; la BD rechaza alterar la calidad del costo de una aprobada | `adquisicion.spec.ts` | ✓ |
| 10 | Escenarios ligados a una versión de costos | Resultados históricos idénticos; marcados DESACTUALIZADO; nueva proyección con la v2 (económico 70M); sin rentabilidad por componente | `analisis-proyecto.spec.ts`, E2E | ✓ |

## 3. Otras verificaciones automatizadas
- **Validaciones** (todas rechazadas con 422 y mensaje claro):
  - acreditabilidad parcial sin %;
  - fórmula con código (`process.exit()`);
  - Incoterm inexistente;
  - modalidad faltante en altas nuevas;
  - importes negativos;
  - estimación sin %.
- **Compatibilidad**:
  - `PUT /componentes/:id/precios` sin modalidad crea una alternativa pendiente de revisión;
  - con varias alternativas del mismo proveedor responde 409 `VARIAS_ALTERNATIVAS`.
- **Planilla**:
  - una línea sin alternativa queda pendiente de confirmación;
  - el IVA de una línea con composición no se edita (`TRIBUTO_DE_COMPOSICION`);
  - cambiar la alternativa rehace el snapshot;
  - una alternativa usada no se puede borrar.
- **Integridad en la BD**:
  - restricciones CHECK de alternativas, conceptos y snapshots;
  - una sola alternativa preferida;
  - el disparador bloquea `costo_confirmado` y `costo_estimado` en planillas aprobadas.

## 4. Prueba E2E por la interfaz (`e2e/adquisicion.mjs`)

Navegador real, con la API y la web compiladas para producción. Capturas en `e2e/capturas-adquisicion/`.

| Paso | Qué se hace y qué se comprueba |
|---|---|
| 1 | Ingreso con enrolamiento TOTP |
| 2 | Datos de contexto (proveedores, componente) |
| 3 | **Formulario de 8 secciones**: se encuentran los 8 títulos; importación directa EXW Miami con precio 1.000 no gravado y tres conceptos: flete 120 manual confirmado, seguro 1,5 % del precio estimado, e IVA de importación por fórmula `CIF * 10 / 100` acreditable. Resultado **en vivo** del servidor: bruto 1.248,50, económico 1.135,00. "Sugerir porcentaje" aplica el 35 % como **referencia que no se suma**. Al guardar, la API persiste los importes, los 3 conceptos y la alternativa preferida. |
| 4 | Segunda alternativa (distribuidor local) y listado comparativo; al reabrir, se conserva la fórmula |
| 5 | **Planilla**: al agregar, se muestran las alternativas utilizables y el costo de referencia, con la preferida elegida por defecto. Con 2 unidades: bruto 2.497,00, económico 2.270,00, estimado 30, confirmado 2.467. El *popover* muestra la composición congelada. Al cambiar a la alternativa local: 2.800,00 / 2.545,45, todo confirmado. |
| 6 | **Análisis**: tarjeta "Costos del proyecto" (bienes, servicios, otros, bruto, crédito, económico, confirmado, estimado, pendiente) con la leyenda de que no hay rentabilidad por componente |
| 7 | Se aprueba la v1, se crea y aprueba la v2. El escenario muestra el aviso de **versión anterior** con sus motivos. "Proyectar un escenario nuevo con PC-001 v2" crea otro escenario sobre la v2 (económico 2.270); el original conserva sus resultados. El listado muestra "costos de una versión anterior". |

Verificación manual de los números del análisis (captura 08). PVN 5.264,65 y PVB 5.791,11 (= PVN × 1,1):
- AI = 5.791,11 × 1,5 % = 86,87 ✓
- AE = 5.264,65 × 20 % = 1.052,93 ✓
- Utilidad = 5.264,65 − 2.545,45 − 86,87 − 1.052,93 = 1.579,40 = 30 % del PVN ✓

## 5. Regresión
- La suite de aceptación existente (23 pasos) se ajustó en tres textos que cambiaron por diseño:
  - "Menor costo" pasa a ser la tabla de alternativas;
  - "Origen del costo" pasa a ser "Alternativa de adquisición";
  - los importes que ahora aparecen también en la columna "Subtotal económico" se buscan con `.first()`.
- No se cambió ningún valor esperado.
- Regresión de la auditoría QA: 151 + 39 + 8 + 18 + 18 + 6 aprobados, 0 rechazados. X07 no se ejecutó (requiere el equipo Windows del usuario).
