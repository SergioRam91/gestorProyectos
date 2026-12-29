# Catálogo de recursos, servicios por recursos y escenarios de formación del precio: diagnóstico y diseño

Fecha: 2026-12-29 · Rama `recursos-escenarios-precio` (desde `main`, con el módulo de gastos indirectos ya fusionado).

Este documento responde a §16 de la especificación: diagnóstico, problemas, modelo de datos, fórmulas, plan de migración y plan de implementación. **No se modificó código todavía.** La sección 7 reúne las decisiones que necesitan aprobación.

---

## 1. Diagnóstico del comportamiento actual

### 1.1 Catálogo y servicios «Por recursos»

| Pieza | Comportamiento actual |
|---|---|
| `componente` | Bienes y servicios. Un servicio tiene `modo_costo`: `DIRECTO` (costo de referencia o alternativas de adquisición) o `POR_RECURSOS`. |
| `servicio_recurso` | Composición de un servicio por recursos. **`id_recurso` apunta a `componente`**: cualquier bien o servicio del catálogo maestro. Permite servicios anidados (un servicio dentro de otro), que se aplanan hasta 20 niveles. |
| Ficha del servicio › Recursos | «Agregar recurso» abre el **buscador de componentes** (`PUT /componentes/:id/recursos`). Es el comportamiento que §2 pide corregir. |
| Costo del servicio | `costoUnitarioReferencia` = Σ cantidad × costo de referencia de cada componente hoja, en USD con el TC de referencia. Se guarda en el componente y en el historial de precios (`RECALCULO_RECURSOS`). |
| Recursos internos (módulo de indirectos) | `recurso_interno` + `recurso_costo`: personas con costo laboral mensual, horas productivas y **costo por hora con vigencia e historial inmutable**. Solo se usan para las horas de los gastos indirectos. Ya pueden referenciar un componente (`id_componente`) para el control de duplicación 9.1. |

**Consecuencia:** hoy hay **dos catálogos de recursos que no se hablan**. Los servicios usan componentes (sin costo por hora, sin vigencia, sin cargas sociales) y los indirectos usan recursos internos. El costo de una hora de un técnico puede estar en ambos lados con valores distintos.

### 1.2 Planilla de costos

| Pieza | Comportamiento actual |
|---|---|
| `item_componente` | Cada línea de un ítem es **siempre un componente** (`id_componente` obligatorio), con un snapshot completo (descripción, unidad, costo, moneda, TC, IVA, composición de la alternativa). |
| `item_componente_recurso` | Al incorporar un servicio por recursos se **copia** su composición aplanada (cantidad por unidad de servicio, costo unitario y total en USD). Esto ya es una copia de trabajo. |
| Personalización | Solo se puede cambiar la **cantidad** de un recurso copiado. No se puede agregar ni quitar recursos. La composición del catálogo no se altera (correcto). |
| Recursos directos en la planilla | **No existe.** Para cargar 40 horas de un Project Manager hay que crear un componente «Hora de PM» en el catálogo maestro. |
| Snapshots | Correctos para componentes: un cambio posterior del catálogo no altera la planilla. Una planilla aprobada está protegida por disparadores. |

### 1.3 Análisis financiero

| Pieza | Comportamiento actual |
|---|---|
| Base del precio | Desde el PR #7: **costo ajustado = costo directo + gastos indirectos + reserva de imprevistos**. El precio en modo «utilidad deseada» se resuelve (solver) para que la utilidad neta, **después** de indirectos, alcance el objetivo. |
| Criterios de utilidad | % neto sobre precio neto, % neto sobre precio bruto, % sobre costo económico o importe absoluto. |
| Utilidad antes de impuestos | PVN − costo económico (directo + indirectos + reserva − crédito) − administración interna − administración externa − pólizas − otros costos definitivos − indirectos sobre el precio. |
| Indicadores | Precio bruto, costo total, utilidad neta, efectivo disponible; IVA, retenciones y renta en secciones desplegables. **No existe «margen de contribución»** ni «resultado después de indirectos». |
| Renta | Base = utilidad antes de impuestos: todo gasto se trata como deducible. No hay condición de deducibilidad por gasto. |

**Consecuencia:** el sistema forma hoy el precio en lo que la especificación llama **escenario integral**, y no tiene el escenario predeterminado (precio sobre costos directos).

### 1.4 Gastos indirectos

El módulo es independiente y cumple §8 (estimación, horas, distribución, real, desviaciones, no previstos, trazabilidad). Lo que cambia con esta especificación es **cómo entra en el precio**, no cómo se registra.

---

## 2. Problemas detectados

| # | Problema | Sección |
|---|---|---|
| P1 | «Agregar recurso» del servicio consulta el catálogo de componentes. | §2, §4.2 |
| P2 | Dos catálogos de recursos (componentes usados como recursos y `recurso_interno`) con costos que pueden divergir. | §2.2, §11 |
| P3 | Los recursos no tienen tipo (humano, operativo, técnico, material), unidad ni costo unitario para los que no son personas. | §2.2 |
| P4 | La composición copiada en la planilla no permite agregar ni quitar recursos, ni conserva la cantidad original junto a la personalizada. | §4.3, §5.1 |
| P5 | No se pueden cargar recursos directamente en la planilla sin crearlos como componentes. | §5 |
| P6 | Los servicios anidados (servicio dentro de servicio) hacen de hecho un «servicio mixto» en el catálogo. | §4.3 |
| P7 | No hay control de que las mismas horas de un recurso figuren como costo directo (planilla) y como gasto indirecto. Solo existe el aviso 9.1, que depende de vincular a mano un componente. | §6, §11 |
| P8 | El precio se forma siempre con los indirectos (escenario integral); falta el escenario predeterminado sobre costos directos y su comparación. | §7 |
| P9 | Faltan los indicadores margen de contribución y resultado después de gastos indirectos. | §7.1, §10 |
| P10 | La deducibilidad para la renta no es una condición independiente. | §9 |

---

## 3. Modelo de datos propuesto (reutiliza lo existente)

No se crea un tercer catálogo: **`recurso_interno` pasa a ser el catálogo centralizado de recursos** (se conserva el nombre de la tabla para no romper el módulo de indirectos; en la interfaz se llamará «Recursos»).

### 3.1 Catálogo de recursos

| Tabla | Cambio |
|---|---|
| `recurso_interno` | + `tipo` (`HUMANO`, `OPERATIVO`, `TECNICO`, `MATERIAL`), + `codigo` único, + `id_unidad_medida` (hora para humanos), + `condicion_iva` y `tasa_iva` por defecto (humanos internos: no gravado), + `revision_pendiente` (para los migrados). `id_componente` se mantiene y pasa a significar «este recurso **es** el componente X del catálogo maestro» (material referenciado, §2.2-D). |
| `recurso_costo` | Se generaliza: para humanos sigue igual (costo laboral mensual, desglose, horas productivas, **costo por hora**). Para los demás: + `costo_unitario` por unidad. Vigencia e inmutabilidad iguales que hoy. Un recurso con `id_componente` **no** tiene costo propio: toma el costo de referencia del componente (sin duplicar el dato). |

### 3.2 Composición estándar del servicio

| Tabla | Cambio |
|---|---|
| `servicio_recurso` | + `id_recurso_interno` (nuevo destino) y `id_recurso` (componente) pasa a ser opcional, con CHECK «exactamente uno». + `unidad` y `orden`. Las filas existentes quedan intactas; la ficha nueva solo agrega recursos del catálogo de recursos. |

### 3.3 Planilla

| Tabla | Cambio |
|---|---|
| `item_componente` | + `tipo_linea` (`COMPONENTE` o `RECURSO`); `id_componente` opcional + `id_recurso_interno` opcional (CHECK: uno según el tipo). Las líneas de recurso usan el mismo snapshot (descripción, unidad, cantidad, costo, moneda, TC, IVA) más `costo_hora_snapshot`, `id_recurso_costo` (vigencia usada) y `fecha_referencia`. |
| `item_componente_recurso` | + `id_recurso_interno` opcional (hoy apunta a componente), + `cantidad_original` (la de la composición estándar), + `origen` (`ESTANDAR`, `AGREGADO`), + `eliminado` (baja lógica: se conserva qué se quitó). Se permite agregar y quitar recursos en borrador. |

Todas las líneas de la planilla son **costo directo** (§6.1). Lo indirecto se sigue registrando en el módulo de indirectos (§6.2). Un mismo recurso puede tener horas en ambos lados; el control de §11 detecta la superposición (ver §5).

### 3.4 Análisis financiero

| Tabla | Cambio |
|---|---|
| `configuracion_financiera` | + `escenario_precio` (`DIRECTO`, `INTEGRAL`). Predeterminado `DIRECTO` para análisis nuevos. |
| `resultado_financiero` | + `margen_contribucion`, `resultado_despues_indirectos`, `escenario_precio`, `precio_neto_escenario_alternativo` (para la comparación). |
| `gasto_indirecto`, `indirecto_concepto` | + `deducible_renta` (predeterminado sí; editable, sujeto a validación contable). |

---

## 4. Fórmulas financieras

### 4.1 Recursos y servicios

```
Costo por hora (humano)   = costo laboral mensual total ÷ horas productivas mensuales      (vigencia a la fecha)
Costo unitario (otros)    = costo unitario vigente, o el costo de referencia del componente referenciado
Costo del servicio        = Σ (cantidad × costo unitario) de su composición
Línea de recurso directa  = cantidad × costo unitario (snapshot)
```

Caso A: 10.000.000 ÷ 160 = 62.500 por hora; 40 h × 62.500 = **2.500.000**.
Caso B: 5.000.000 + 1.500.000 + 2.000.000 + 500.000 + 800.000 = **9.800.000** de costo directo.

### 4.2 Cascada de resultado (ambos escenarios)

```
Precio de venta neto (PVN)
− Costos directos económicos          (costo directo − crédito fiscal proyectado de los directos)
= MARGEN DE CONTRIBUCIÓN
− Reserva de imprevistos
− Administración interna (PVB × %) y externa (PVN × %), pólizas y otros cargos definitivos
= Resultado antes de gastos indirectos
− Gastos indirectos económicos        (importe − su crédito fiscal proyectado; incluye los distribuidos sobre el PVN)
= RESULTADO DESPUÉS DE GASTOS INDIRECTOS   (= utilidad antes de impuestos)
− Impuesto a la renta (base: resultado + gastos no deducibles) y otros impuestos/retenciones definitivos
= UTILIDAD NETA PROYECTADA
```

El efectivo disponible sigue calculándose aparte (cobros − pagos − IVA a pagar − renta a pagar, con retenciones recuperables), y no se confunde con la utilidad.

Caso C (sin otros cargos): margen de contribución 150 M − 100 M = **50.000.000**; resultado después de indirectos 50 M − 12 M = **38.000.000**.

### 4.3 Formación del precio (modo «utilidad deseada»)

Los gastos indirectos **siempre** se descuentan en la cascada (§8: afectan la utilidad en ambos escenarios). Lo que cambia es **qué se le pide al solver**:

| Escenario | Condición que resuelve el solver |
|---|---|
| **DIRECTO** (predeterminado) | El precio se forma sin los indirectos: se busca el PVB tal que el resultado **calculado sin indirectos** alcance la utilidad (margen comercial) objetivo. Luego se descuentan los indirectos para obtener el resultado y la utilidad neta reales, que serán menores que el objetivo en el importe de los indirectos (neto de renta). |
| **INTEGRAL** | Se busca el PVB tal que la utilidad neta **después** de los indirectos alcance el objetivo (comportamiento actual). |

- Los porcentajes sobre el precio (administración, pólizas, indirectos distribuidos sobre el PVN, retenciones definitivas) se resuelven dentro del solver, como hoy: no se usa una suma simple ni una aproximación circular.
- **No hay duplicación** (caso E): en ambos escenarios los indirectos se restan **una sola vez** en la cascada. En el integral solo se agregan a la condición del solver, no como costo adicional.
- En modo «presupuesto del cliente» el precio es un dato: ambos escenarios dan el mismo resultado; la comparación muestra el **precio requerido** por cada uno.

Caso D (utilidad absoluta 30 M, sin otros cargos, renta no aplicada): integral → PVN = 100 + 12 + 30 = **142.000.000**; directo → PVN = 100 + 30 = 130.000.000, con resultado después de indirectos 18.000.000.

### 4.4 Comparación de escenarios (§7.3)

El servidor calcula ambos escenarios con la misma configuración y devuelve, para cada uno: costos directos, gastos indirectos (informativos en el directo, incorporados al objetivo en el integral), precio neto y bruto requeridos, margen de contribución, utilidad neta y efectivo disponible, más la **diferencia de precio** entre ambos.

### 4.5 Tributario

Se conserva la lógica existente: cada línea, recurso y gasto mantiene su condición tributaria (bruto, base imponible, IVA contenido, crédito potencial y proyectado según el criterio del análisis). Los recursos humanos internos son no gravados (no generan IVA). La **deducibilidad para la renta** es una condición independiente de la clasificación directo/indirecto: un gasto no deducible se resta de la utilidad pero se suma a la base imponible.

---

## 5. Controles contra la duplicación (§11)

| Riesgo | Control |
|---|---|
| Mismas horas como directo e indirecto | Al registrar horas de un recurso en la planilla (línea directa o composición de un servicio) y en los indirectos del mismo proyecto con la misma actividad normalizada, ambos quedan con **revisión pendiente** (extiende la regla 9.1/9.2 actual, que ya bloquea confirmar, cerrar y aprobar). Sin la misma actividad: advertencia. |
| Recurso referenciado y componente a la vez | Un recurso que referencia un componente no tiene costo propio; si en el mismo ítem están el componente y el recurso que lo referencia, se advierte. |
| Servicio sumado dos veces | Advertencia si un ítem tiene el mismo servicio dos veces o un servicio y, sueltos, todos sus recursos. |
| Gastos generales duplicados | Ya cubierto (reglas 9.3 y 9.4). |
| IVA incluido sumado de nuevo | Ya cubierto: el IVA se desglosa una vez por línea; las horas internas no tienen IVA. |
| Indirectos en precio y utilidad | Garantizado por la fórmula (§4.3) y por una prueba (caso E). |

---

## 6. Plan de migración (no destructiva)

1. **Recursos:** `recurso_interno` existentes → `tipo = HUMANO` (todos son personas con costo laboral). Se generan códigos `RH-001…`.
2. **Componentes usados como recursos** en `servicio_recurso`: por cada componente distinto se crea un recurso que lo **referencia** (`id_componente`), con `tipo` sugerido (bien → `MATERIAL`; servicio con unidad hora → `HUMANO`; otro servicio → `OPERATIVO`) y `revision_pendiente = true`. El componente no se toca.
3. **Composiciones existentes:** se conservan tal cual (siguen apuntando al componente) y siguen calculando igual. La ficha muestra un aviso «composición anterior» con un botón para convertirla a recursos del catálogo; la conversión es manual y auditada. Los servicios anidados existentes se conservan; no se permiten nuevos.
4. **Planillas:** todas las líneas existentes quedan como `tipo_linea = COMPONENTE`; los recursos copiados quedan con `origen = ESTANDAR` y `cantidad_original = cantidad`. Ningún importe cambia.
5. **Análisis:** los existentes quedan con `escenario_precio = INTEGRAL` (así **no cambia ningún resultado** ya calculado ni el de un borrador al recalcular); los nuevos nacen con `DIRECTO`. Los resultados aprobados son inmutables, como hoy.
6. Sin `DELETE` ni `UPDATE` de importes históricos. Pasos de PowerShell en el informe final.

---

## 7. Decisiones que necesitan aprobación

| # | Decisión | Propuesta |
|---|---|---|
| D1 | Catálogo de recursos | Reutilizar y ampliar `recurso_interno` (no crear otra tabla). |
| D2 | Componentes usados hoy como recursos | Crear recursos que los **referencian** (sin copiar costos), marcados para revisión; composiciones existentes intactas y convertibles a mano. |
| D3 | Reserva de imprevistos | Se mantiene en la base del precio en ambos escenarios (lógica actual) y se muestra antes del resultado. |
| D4 | Margen de contribución | PVN − costos directos económicos (netos de su crédito fiscal). Administración, pólizas y reserva van **después** del margen. |
| D5 | Escenario de los análisis existentes | `INTEGRAL` para los existentes (sin cambios de resultados); `DIRECTO` para los nuevos. |
| D6 | Deducibilidad para la renta | Campo nuevo por concepto y por gasto indirecto, predeterminado «deducible»; un gasto no deducible se suma a la base de la renta. |

---

## 8. Plan de implementación (orden §14, cada etapa validada antes de seguir)

| Etapa | Contenido | Validación |
|---|---|---|
| R1 | Migración: tipos y costos unitarios de recursos, referencias a componentes, `servicio_recurso` y `item_componente` ampliados, escenario y deducibilidad. | Drift vacío; seed; regresión de la API. |
| R2 | Catálogo centralizado de recursos (API + *Catálogo › Recursos*), costo por hora y costo unitario con vigencia. | Caso A. |
| R3 | Ficha del servicio: «Agregar recurso» consulta el catálogo de recursos; costo del servicio por recursos; conversión de composiciones anteriores. | Caso A por la interfaz. |
| R4 | Planilla: composición estándar copiada y editable (agregar, quitar, cantidad original vs. personalizada) y líneas de recurso directas. | Caso B; caso F (snapshot). |
| R5 | Clasificación directo/indirecto y controles de duplicación de §11. | Casos de duplicación. |
| R6 | Motor: cascada con margen de contribución, escenarios DIRECTO/INTEGRAL en el solver, deducibilidad. | Casos C, D, E y las 135 pruebas existentes. |
| R7 | Análisis: selector de escenario, indicadores comerciales/rentabilidad/financieros y comparación de escenarios. | E2E. |
| R8 | Regresión completa (vitest, jest, 4 E2E + uno nuevo, auditoría), documentación e informe con pasos de PowerShell. | — |
