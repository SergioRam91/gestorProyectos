# Auditoría y matriz de diferencias: análisis financiero proyectado

Fecha: 2026-12-03 · Rama `analisis-proyectado-simplificado` · Especificación: «Reingeniería del costo de adquisición y análisis financiero proyectado a nivel de proyecto».

## 1. Alcance de la auditoría

Se revisó la implementación vigente (después de los PR #2 y #3) en los puntos que pide la especificación (§23):

- dónde se solicita el crédito fiscal;
- cómo se calcula el IVA;
- el motor financiero;
- cálculos duplicados;
- la consolidación de la planilla;
- las retenciones;
- la presentación de la utilidad;
- los módulos y formularios a modificar.

## 2. Matriz de problemas y diferencias

| # | Punto auditado | Situación encontrada | Requisito | Severidad | Resolución |
|---|---|---|---|---|---|
| P1 | Formulario de alternativa de adquisición | Pedía la acreditabilidad del IVA (total/parcial/no acreditable/no definida) y el % acreditable. Esto ocurría en el precio (sección 7 «Tratamiento tributario») y en cada concepto adicional. | §4, §19: no solicitar el crédito fiscal en la adquisición | Alta | Campos eliminados de la interfaz. El formulario queda en 7 secciones. La API acepta la alta sin acreditabilidad (`NO_DEFINIDA` por defecto). |
| P2 | Formulario del componente | Campo «IVA acreditable (%)» | Igual que P1 | Media | Campo eliminado. Un valor cargado antes se conserva sin cambios. |
| P3 | Planilla: datos tributarios de la línea | El *popover* pedía «% del IVA acreditable» | §20: no volver a registrar impuestos | Media | Campo eliminado. El PATCH ya no envía el %, así que el valor anterior se conserva. |
| P4 | Motor de adquisición | Advertía «no se definió la acreditabilidad…» en cada alta | El crédito ya no pertenece a la adquisición | Baja | Advertencias eliminadas. El IVA contenido se conserva en el resultado. |
| P5 | Resultado de la adquisición | Mostraba crédito reconocido y costo económico; no mostraba la base imponible | §4: precio, base imponible, IVA contenido o adicional, costos de importación y costo total | Media | El resultado muestra precio bruto, base imponible, IVA contenido o adicional, grupos de costos y costo total de adquisición. |
| P6 | Estimación de importación | Había porcentaje y detalle; no había importe fijo | §3.3: «Ingresar un importe fijo» | Media | Nuevo método `ESTIMACION_IMPORTE_FIJO` con `importe_estimacion`. Nunca se suma con el detalle. Tiene restricción CHECK. |
| P7 | Planilla | Columnas y totales de crédito fiscal y costo económico | §20: mostrar el costo total de adquisición | Media | Se quitaron la columna «Subtotal económico» y el económico unitario. Los totales muestran el IVA contenido. Excel y PDF muestran «IVA contenido» en lugar de crédito y económico. |
| P8 | Crédito fiscal del análisis | El tratamiento predeterminado `SEGUN_COMPONENTES` dependía del % cargado en la adquisición | §11.2: el crédito se proyecta en el análisis a partir del IVA contenido, sin asumir que todo es acreditable | Alta | `PORCENTAJE_UNIFORME` pasa a ser «% proyectado del IVA contenido», configurable por escenario. `SEGUN_COMPONENTES` queda para datos anteriores. Sin % definido el crédito es 0 y se muestra una advertencia que indica dónde configurarlo. |
| P9 | Retención de renta | No existía | §12.1–12.5: retenciones imputables a obligaciones tributarias | Alta | Nueva retención de renta (aplica, %, base, monto manual). Se imputa al impuesto proyectado; el excedente queda como saldo a favor. No es gasto. |
| P10 | Deducciones de la renta | Solo había un «ajuste fiscal» | §12.2: ajustes y deducciones | Baja | Nuevo campo de deducciones, que restan de la base. |
| P11 | Otras retenciones | No existían | §12.4 | Media | Conceptos `RETENCION_RECUPERABLE` (afecta solo al efectivo) y `RETENCION_DEFINITIVA` (afecta a la utilidad). Hay pantalla para cargarlos, junto con otros gastos e impuestos. |
| P12 | Presentación de resultados | Resumen con KPI mezclados («Flujo de caja estimado» junto a la utilidad); sin secciones A–E; sin rótulo de proyección | §13–16, §18, §21 | Alta | Nuevo dashboard con dos indicadores principales separados (utilidad neta proyectada y efectivo disponible proyectado, en guaraníes) y secciones A–E. Todo se rotula como proyección. |
| P13 | Conciliación utilidad–efectivo | Existía (flujo + pendiente = utilidad) | §15: diferenciación obligatoria | — | Se conserva y amplía con renta y otras retenciones. Se muestra en la sección E. |
| P14 | Duplicaciones | No se encontraron duplicaciones de IVA (verificado en el PR #2) | §11.3 | — | Las pruebas nuevas verifican que la retención de IVA se imputa una sola vez y que las retenciones recuperables no reducen la utilidad. |
| P15 | Escenarios y trazabilidad | Ya existían: tipos (conservador, esperado, optimista, utilidad objetivo, presupuesto del cliente, precio mínimo), vínculo con la versión de planilla y resultados congelados al aprobar | §17–18 | — | Sin cambios; cubiertos por los casos 5 y 8 |

## 3. Lo que no cambia (funcionalidad que ya cumplía)

- Cálculo inverso del precio con los cuatro criterios de utilidad.
- AI = PVB × %, AE = PVN × %, PVB = PVN × (1 + tasa).
- Retención de IVA y DNCP configurables (aplicabilidad, %, base). La DNCP puede ser recuperable o gasto.
- IVA a pagar y saldo a favor separados. El saldo a favor no se trata como costo.
- Versionado de planillas y análisis, historial y aprobación.

## 4. Compatibilidad y datos históricos

- La migración `20261204120000_analisis_proyectado` solo agrega cosas:
  - valores de enumeración;
  - columnas con valores neutros (retención de renta desactivada, deducciones 0, importe de estimación nulo).
- Los análisis existentes calculan exactamente igual.
- No se modificó ningún registro. La acreditabilidad cargada antes se conserva en la base y en los snapshots, y los análisis con `SEGUN_COMPONENTES` la siguen usando.
- No se inventan datos tributarios. Las alternativas nuevas quedan con acreditabilidad `NO_DEFINIDA`; el crédito lo decide cada escenario.
- Los resultados aprobados no se recalculan. Los disparadores existentes siguen bloqueando la edición.
