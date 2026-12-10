# Auditoría inicial: mejoras del costeo, planillas y análisis financiero

Fecha: 2026-12-04 · Rama `mejoras-costeo-moneda-riesgos` · Especificación: «Mejoras y reingeniería del módulo de costeo, planillas y análisis financiero del ERP».

## 1. Arquitectura relevada

| Capa | Ubicación | Observación |
|---|---|---|
| Motor de planilla | `packages/shared/src/costing/engine.ts` | Moneda de cálculo USD. `costoTotalLocal` = redondeo(costo total USD × TC). |
| Motor de adquisición | `packages/shared/src/adquisicion/motor.ts` | Importes en la moneda de la alternativa (USD o PYG). |
| Motor financiero | `packages/shared/src/finanzas/motor.ts` | Cálculo inverso del precio, IVA, renta, retenciones, flujo. |
| Planilla (API) | `apps/api/src/modules/costing/*` | TC propio por versión (`tipo_cambio`, `fecha_tipo_cambio`). Al cambiarlo se reconvierten las líneas PYG. |
| Análisis (API) | `apps/api/src/modules/finanzas/analisis.service.ts` | Convierte los totales USD de la planilla con el TC **del análisis**. |
| Interfaz | `apps/web/src/features/planilla`, `apps/web/src/features/finanzas` | El dashboard convierte USD→PYG en el navegador con `Number × tc`. |

Monedas soportadas: USD y PYG (tabla `moneda`, función `convertirAUsd`).

## 2. Matriz de problemas

| # | Problema detectado | Módulo | Causa identificada | Impacto | Corrección |
|---|---|---|---|---|---|
| A1 | El costo del análisis puede diferir del de la planilla | Análisis financiero | El análisis guarda su propio `tipo_cambio` (se puede indicar al crearlo y editarlo). Si cambia el TC de la planilla, el análisis sigue usando el anterior. | Alto: el costo directo del análisis no coincide con la planilla seleccionada. | El TC se toma siempre de la versión de planilla. Al cambiar el TC de un borrador de planilla, los análisis en borrador vinculados se sincronizan y recalculan. El campo deja de ser editable en el análisis. |
| A2 | Deriva de redondeo en costos en guaraníes | Planilla | Las líneas en PYG se convierten a USD (6 decimales) y el total se vuelve a convertir a PYG. Ej.: 100 × ₲1.000.000 a TC 7.350 = ₲100.000.000,17 en lugar de ₲100.000.000. | Medio: diferencias de guaraníes entre líneas y total; crece con las cantidades. | Consolidación en guaraníes línea por línea: PYG = cantidad × costo original; USD = redondeo(subtotal USD × TC). El total en Gs es la suma exacta de las líneas. |
| A3 | Conversión de monedas en el navegador | Dashboard financiero | `Number(valor) × tc` en el frontend (punto flotante). | Medio: importes en Gs calculados fuera del backend, con posibles diferencias. | El backend entrega los importes consolidados en Gs y el frontend solo los muestra. |
| A4 | La planilla no muestra costos en Gs por línea | Planilla | Solo se muestran el costo unitario USD y el subtotal USD; el equivalente local aparece solo en el total. | Medio (usabilidad). | Modalidad de visualización por planilla (moneda de adquisición, guaraníes o ambas), con predeterminado configurable. |
| A5 | El TC de la planilla no identifica monedas ni fuente | Planilla | Solo se guardan el valor y la fecha. | Bajo. | Se agregan moneda origen, moneda de consolidación y fuente, conservadas en cada versión. |
| A6 | Sin crédito si el componente no tiene acreditabilidad | Análisis financiero | El tratamiento predeterminado `SEGUN_COMPONENTES` depende de la configuración individual; los componentes nuevos (`NO_DEFINIDA`) dan crédito 0. | Alto: el crédito proyectado se subestima. | Criterio de acreditabilidad del análisis: Automático (100 % del IVA contenido, predeterminado), Conservador (% general) y Personalizado (excepciones por rubro). No modifica el catálogo ni las adquisiciones. |
| A7 | Falta el IVA no acreditable estimado en el resumen | Análisis financiero | El motor lo calcula pero no se muestra. | Bajo. | Se muestra en la sección de IVA y crédito fiscal. |
| A8 | No existe reserva de imprevistos | Análisis financiero | No modelada. | Alto: el precio no contempla contingencias. | Porcentaje manual o matriz de riesgos (exposición = probabilidad × impacto), con base afectada y ajuste trazable. Costo ajustado = costo directo + reserva. |
| A9 | No hay unidad ni presentación contractual por ítem | Planilla | El ítem solo tiene descripción; la unidad existe solo en el componente. | Medio. | Catálogo de presentaciones, perfiles de entidad (DNCP, ITAIPU, PTI/FPTI, BID, PNUD, UNOPS) pendientes de validación, y unidad, presentación y cantidad contractual por ítem con edición manual auditada. |
| A10 | El reordenamiento solo usa subir y bajar | Planilla | Interfaz. El servicio `reordenar` ya persiste el orden completo en una transacción. | Bajo. | Arrastrar y soltar ítems completos usando el mismo servicio; los botones se conservan como alternativa accesible. |
| A11 | Resumen financiero con muchas tarjetas | Análisis financiero | Seis tarjetas KPI más cinco secciones con importes repetidos. | Medio (usabilidad). | Cuatro indicadores principales, una fila compacta complementaria y seis secciones desplegables con fórmulas. |

## 3. Puntos revisados sin problemas

| Punto | Resultado |
|---|---|
| Ítems excluidos | Se excluyen igual en la planilla y en el análisis (solo se suman los ítems `ACTIVO`). |
| Versiones de planilla | El análisis está ligado a `id_planilla` (una versión concreta) y advierte si hay una versión posterior. |
| Administración | Interna = PV bruto × %; externa = PV neto × %. Sin cambios. |
| Pólizas | Monto asegurado y prima diferenciados; cantidad ilimitada. Sin cambios. |
| IVA | Se desglosa una sola vez: IVA incluido = bruto − bruto / (1 + tasa). No se calcula el 10 % sobre el bruto. |
| Retenciones | Las recuperables afectan solo el efectivo; las definitivas, la utilidad. Conciliación: efectivo + pendiente = utilidad. |
| Resultados aprobados | Los disparadores de la base bloquean la modificación de planillas y análisis aprobados. |

## 4. Reglas de redondeo adoptadas

| Concepto | Regla |
|---|---|
| Unitarios USD | 6 decimales. |
| Subtotales USD | 4 decimales. |
| Subtotales en guaraníes | 0 decimales (unidad mínima de la moneda), por línea, con redondeo HALF_UP. |
| Totales en guaraníes | Suma de los subtotales de línea ya redondeados; no se reconvierte el total. |
| Motor financiero | Importes a 4 decimales; el precio se redondea hacia arriba a la unidad mínima de la moneda. |
