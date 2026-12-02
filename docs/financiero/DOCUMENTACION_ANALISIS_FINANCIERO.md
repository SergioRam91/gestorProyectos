# Módulo de Análisis financiero y rentabilidad

Menú lateral → **Finanzas → Análisis financiero** (`/finanzas`). También desde la ficha del proyecto (botón *Análisis financiero*) y desde el panel de la planilla.

## Qué responde
Cuánto cuesta ejecutar el proyecto, cuánto debe venderse, cuánto se destina a administración, cuánto cuestan las pólizas, qué impuestos y retenciones corresponden, cuánta utilidad queda y cuánto dinero entra realmente.

## Conceptos y separación
| Concepto | Dónde vive | Afecta |
|---|---|---|
| Costo de ejecución (con IVA incluido) | Planilla de costos | Costo económico (neto de crédito fiscal) |
| Administración interna | Análisis | Utilidad — **PV bruto × %** |
| Administración externa | Análisis | Utilidad — **PV neto × %** |
| Pólizas | Análisis (módulo propio) | Utilidad |
| IVA débito / crédito | Análisis | Flujo fiscal (no es ingreso ni gasto) |
| Impuesto a la renta y otros definitivos | Análisis | Utilidad |
| Retenciones de IVA y DNCP | Análisis | Flujo de caja (salvo DNCP configurada como gasto) |

Fórmulas: `FORMULAS_Y_BASES_DE_CALCULO.md`.

## Escenarios y versiones
- Cada proyecto tiene múltiples análisis (escenarios): conservador, esperado, optimista, presupuesto del cliente, precio mínimo aceptable u otro. Cada uno con código `AF-NNN` y sus propios parámetros, pólizas y resultados.
- Estados: **Borrador → Aprobado → Reemplazado**, o **Anulado**. Un aprobado y todo su detalle son inmutables (también por SQL directo).
- **Nueva versión**: copia parámetros, pólizas y conceptos; la versión anterior queda intacta.
- **Duplicar como escenario** y **Guardar escenario** (desde el simulador) crean una serie nueva.
- Para aprobar: la planilla de referencia debe estar aprobada; se recalcula con los costos vigentes antes de congelar.

## Configuración (tres niveles)
1. **Predeterminada** (Finanzas → Configuración): valores de referencia; cada cambio es una nueva vigencia con historial.
2. **Del proyecto**: se registra desde un análisis con *Usar esta configuración en el proyecto*, o por API (`POST /proyectos/:id/configuracion-financiera`); también con historial.
3. **Del análisis**: copia propia al crearlo. Cambiar la predeterminada o la del proyecto **no altera** análisis existentes.

Valores iniciales (referencia, no obligatorios): administración interna 1,5 % (s/ PV bruto), externa 20 % (s/ PV neto), utilidad 35 % neta s/ PV neto, IVA 10 %, renta 10 % s/ resultado, retención de IVA 30 % s/ IVA débito, DNCP 0,5 % s/ PV neto (desactivada por defecto). Ningún porcentaje está fijado en el código.

## Pantallas
| # | Pestaña | Contenido |
|---|---|---|
| 1 | Resumen | Costo total, costo económico, PV bruto y neto, IVA débito, administración interna y externa, pólizas, impuesto a la renta, utilidad neta, margen, flujo de caja; si se alcanza la utilidad deseada; advertencias |
| 2 | Configuración | Todos los parámetros con la base de cálculo visible junto a cada porcentaje; activar/desactivar conceptos |
| 3 | Pólizas | Alta/edición/baja; tipo, modalidad, aseguradora, base, tarifa, monto asegurado, costo, vigencia |
| 4 | Formación del precio | Modo *calcular precio por utilidad deseada* o *analizar presupuesto del cliente* (con o sin IVA); vista previa calculada en el servidor; negociación: precio mínimo, precio objetivo, reducción máxima, margen de negociación |
| 5 | Rentabilidad | Estado de resultados económico y flujo financiero/fiscal por separado, con la fórmula de cada concepto y colores por tipo (ejecución, administración, pólizas, IVA, impuestos, retenciones, utilidad); posición de IVA; conciliación flujo + pendiente = utilidad |
| 6 | Simulador | Deslizadores para administración, utilidad, IVA, retenciones, renta y DNCP, modo y presupuesto; compara guardado vs simulado; **no guarda**; *Guardar escenario* crea uno nuevo |
| 7 | Comparación | Escenarios del proyecto lado a lado: precio bruto/neto, costos, pólizas, renta, utilidad, margen, rentabilidad, flujo, precio mínimo |

## Cálculo
Todo cálculo se hace en el backend con el motor único `@erp/shared/finanzas` y se persiste en `resultado_financiero` (con el detalle paso a paso en JSON), `resultado_fiscal`, `administracion_financiera` y en las pólizas. El frontend no tiene fórmulas propias: la vista previa y el simulador llaman a `POST /analisis/:id/simular`.

Cálculo inverso: resolución directa en el tramo lineal; respaldo por bisección (máx. 200 iteraciones, tolerancia de una unidad de moneda); detección de escenarios imposibles con explicación; el precio bruto se redondea hacia arriba a la unidad de la moneda.

## Permisos
`finanzas.analisis.ver` (todos los roles), `finanzas.analisis.editar` (gerencia, coordinador, preventa, asesor), `finanzas.analisis.aprobar` (gerencia, coordinador), `finanzas.configuracion.administrar` (gerencia, administrador). Los permisos de análisis aplican por proyecto.

## Auditoría
Cada creación, edición, cambio de configuración, póliza, recálculo, aprobación, anulación y versión queda en `auditoria` con valores anteriores y nuevos (incluido el precio y la utilidad antes y después).
