# Gastos indirectos por proyecto: informe de implementación

Fecha: 2026-12-29 · Rama `gastos-indirectos`. Complementa el diagnóstico y diseño aprobados: [DIAGNOSTICO_Y_DISENO.md](DIAGNOSTICO_Y_DISENO.md).

## 1. Resumen

El módulo se agregó sobre el ERP existente, sin reconstruirlo, siguiendo el plan E1–E8. Cada etapa se validó antes de pasar a la siguiente. Todo cálculo se hace en el servidor (motor compartido `packages/shared/src/indirectos/motor.ts`); la interfaz solo muestra resultados.

Decisiones aprobadas y cómo quedaron:

| Decisión | Implementación |
|---|---|
| Etapa real | Se habilita con el proyecto **en ejecución** y, en **cerrado**, mientras los indirectos no estén cerrados. |
| Roles nuevos | **Administración** (registra gastos de administración y estructura) y **Legal** (registra gastos legales). Ambos con permisos de lectura. |
| Comprobantes | Guardados en la base (`bytea`): solo PDF, PNG, JPEG y WebP, hasta 10 MB. Se verifica el tipo declarado **y** la firma del archivo, y se guarda su SHA-256. |

## 2. Qué se puede hacer

**Catálogo › Gastos indirectos**
- Categorías y conceptos. Se sembraron 4 categorías y 37 conceptos: Administración (9), Legal (8), Preventa e ingeniería (12) y Estructura (8). Cada concepto tiene su método (directo, horas o distribución) y su condición tributaria predeterminada.
- **Cobertura por la administración**: una categoría puede marcarse como ya cubierta por el % de administración interna o externa. Sus gastos se registran, pero no se suman al análisis (no se duplica la administración).
- Recursos internos con **costo laboral por vigencia** (salario, cargas sociales y otros). Costo por hora = costo laboral mensual ÷ horas productivas. Un costo nunca se modifica: se registra una vigencia nueva y la anterior se cierra el día previo.
- **Políticas de distribución** versionadas por concepto, cada una con su base, porcentaje, vigencia, descripción y documento de sustento. Una política aprobada no se modifica: se crea una versión nueva y la anterior queda reemplazada.
- **Consolidado** de todos los proyectos visibles, en guaraníes: por categoría, período, departamento (costo de horas), tipo de proyecto y proyecto.

**Proyecto › Gastos indirectos** (cuatro subsecciones)
- **Configuración**: referencias del proyecto (planilla, TC, costo directo, precio neto) y recursos disponibles.
- **Estimación** (oferta): alta, edición y cancelación de gastos; confirmación de la estimación, que la congela.
- **Registro real** (cierre): importe real, horas reales, no ejecutado, gastos no previstos, comprobantes, cierre y reapertura con motivo.
- **Comparación**: estimado / real / variación por área y por gasto, e indicadores.
- Cada gasto tiene un detalle desplegable con desglose tributario, horas con su costo por hora (solo con permiso), distribución, revisión de duplicación, comprobantes y auditoría (quién creó, modificó, confirmó y registró el real).

**Análisis financiero**: los indirectos aparecen como un componente separado en *Costos e imprevistos* y en *Costo total del proyecto*, con sus indicadores.

## 3. Fórmulas

| Método | Fórmula |
|---|---|
| Directo | importe, o cantidad × precio unitario |
| Horas | Σ horas × costo por hora. Se guarda el costo por hora usado en la estimación y, aparte, el del real. |
| Distribución: gasto general del período | monto del período × % |
| Distribución: costo directo / costo de horas / precio neto | base × % |
| Distribución: volumen | monto del período × (costo directo ÷ volumen total) |
| Distribución: importe fijo o manual | importe (el manual exige justificación) |

**Tributario por gasto** (no se inventan tasas: la tasa la indica el usuario o el concepto):

| Condición | Base imponible | IVA |
|---|---|---|
| IVA incluido u otro | bruto ÷ (1 + tasa) | bruto − base |
| IVA discriminado | importe ingresado | base × tasa (se suma una sola vez al bruto) |
| Exento, no gravado, sin comprobante | bruto | 0 |

- El **crédito potencial** es el IVA del gasto. El **crédito reconocido** lo decide el criterio del análisis (automático, conservador, personalizado o según componentes), igual que para los costos directos. Las horas internas no llevan IVA.

**Integración con el análisis** (motor financiero):

```
Costo económico base = costo directo + gastos indirectos
Costo ajustado       = costo económico base + reserva de imprevistos   (la reserva conserva su base: el costo directo)
Costo económico      = costo ajustado − crédito fiscal (directos + indirectos)
```

- Los indirectos entran **antes** de la utilidad. Una distribución con base en el precio neto se resuelve dentro del cálculo inverso del precio.
- Las fórmulas de administración interna (precio bruto × %) y externa (precio neto × %) no cambiaron.
- Indicadores: indirectos ÷ costo directo, ÷ costo económico y ÷ precio neto.

**Real contra estimado**:
- Desviación = real − estimado; % = desviación ÷ estimado × 100.
- Estimado 0 (gasto no previsto): la variación porcentual no aplica.
- Real 0 (no ejecutado): −100 %.
- La estimación confirmada **nunca se sobrescribe** (servicio y disparador en la base).

## 4. Controles de duplicación (§9)

| Regla | Control |
|---|---|
| 9.1 Recurso que también es costo directo | Si el recurso está vinculado a un componente de mano de obra usado en una planilla del proyecto, el gasto queda con **revisión pendiente**. |
| 9.2 Mismo recurso y actividad en dos categorías | Revisión pendiente en ambos gastos (caso 7). La actividad se compara sin mayúsculas, acentos ni espacios repetidos. |
| 9.3 Gasto general y específico en la misma categoría | Advertencia. |
| 9.4 Categoría cubierta por la administración | Advertencia; el gasto no se suma al análisis. |
| Administración interna activa (> 0 %) con gastos de administración o estructura | Advertencia en el análisis. |
| Gastos definitivos adicionales del análisis junto con indirectos | Advertencia en el análisis. |

Una revisión pendiente **bloquea** la confirmación de la estimación, el cierre y la aprobación del análisis, hasta que alguien con `indirectos.cerrar` la marca como revisada con un comentario.

## 5. Permisos

| Permiso | Alcance | Roles |
|---|---|---|
| `indirectos.ver` | proyecto | todos los roles con lectura |
| `indirectos.registrar.administracion` / `.estructura` | proyecto | Coordinador, Administración |
| `indirectos.registrar.legal` | proyecto | Coordinador, Legal |
| `indirectos.registrar.preventa` | proyecto | Coordinador, Ingeniero de preventa |
| `indirectos.cerrar` (confirmar, revisar duplicaciones, cerrar, reabrir) | proyecto | Gerencia, Coordinador |
| `indirectos.configurar` | global | Gerencia |
| `indirectos.politica.aprobar` | global | Gerencia |
| `indirectos.costo_laboral.ver` (dato sensible) | global | Gerencia |
| `indirectos.reporte.ver` (consolidado) | global | Gerencia |

El Administrador tiene todos. Sin `indirectos.costo_laboral.ver` no se devuelven salarios ni costos por hora, y la auditoría del costo laboral no guarda importes.

## 6. Modelo de datos y migración

Migración `20261229120000_gastos_indirectos`, **no destructiva** (solo agrega tablas, columnas con valor predeterminado y datos iniciales):

- Tablas nuevas: `indirecto_categoria`, `indirecto_concepto`, `departamento`, `recurso_interno`, `recurso_costo`, `politica_distribucion`, `gasto_indirecto`, `gasto_indirecto_hora`, `gasto_indirecto_documento`, `indirectos_cierre`.
- `resultado_financiero`: `gastos_indirectos`, `iva_indirectos` y `credito_indirectos` (predeterminado 0: los análisis existentes no cambian).
- Disparadores: sin borrado físico; costo laboral y política aprobada inmutables; estimación congelada al confirmar; nada cambia con los indirectos cerrados; comprobantes de solo inserción.
- Datos iniciales: categorías, conceptos, departamentos, permisos y los roles Administración y Legal.

## 7. Pruebas

| Suite | Resultado |
|---|---|
| Motor compartido (vitest) | 135/135 (27 nuevas: casos 1–8, tributario, crédito por criterio, bases de distribución, desviaciones, exclusión, conversión) |
| Integración API + PostgreSQL (jest) | 159/159 (22 nuevas en `test/integration/indirectos.spec.ts`) |
| E2E gastos indirectos (nuevo) | 8/8 pasos, 8 capturas en `e2e/capturas-indirectos/` |
| E2E aceptación / adquisición / mejoras | 23/23, 7/7 y 8/8 pasos |
| Auditoría de regresión | 240/241 aprobados, 0 defectos (X07, despliegue en Windows, no ejecutado) |

Casos de la especificación (§13), verificados por el motor, la API y la interfaz:

| Caso | Esperado | Resultado |
|---|---|---|
| 1 | 8.000.000 / 160 × 30 = 1.500.000 | 1.500.000 |
| 2 | 1.200.000 | 1.200.000 |
| 3 | 20.000.000 × 10 % = 2.000.000 | 2.000.000 |
| 4 | 4.700.000 | 4.700.000 |
| 5 | +500.000, 10,64 % | +500.000, 10,64 % |
| 6 | no ejecutado, −100 % | no ejecutado, −100 % |
| 7 | advertencia + revisión obligatoria | revisión pendiente; bloquea confirmación, cierre y aprobación |
| 8 | 100.000.000 + 8.000.000 + 3.000.000 = 111.000.000 | 111.000.000 (precio bruto 152.625.000 con 20 % neto) |

### 7.1 Regresión

Sin indirectos cargados, el análisis da los mismos importes que antes: las suites existentes pasaron sin cambiar valores esperados.

| Suite | Resultado |
|---|---|
| Motor compartido | 135/135 (las 108 anteriores sin cambios) |
| Integración API | 159/159. Solo se actualizó la prueba de roles sembrados (ahora 7, con Administración y Legal). En una de cuatro corridas completas fallaron 2 pruebas que no se reprodujeron en las otras tres; no se identificó la causa. |
| E2E aceptación | 23/23 |
| E2E adquisición | 7/7 |
| E2E mejoras | 8/8 |
| Auditoría | funcional 151/151, técnica 39/39, rendimiento 8/8, adversarial 18/18, UI 18/18, extra 6/7 (X07 no ejecutado: no hay un equipo Windows en el entorno) |

### 7.2 Problemas encontrados durante la implementación

| # | Problema | Corrección |
|---|---|---|
| C1 | El IVA de los indirectos se sumaba al IVA contenido persistido y el análisis marcaba la planilla como modificada. | La comparación con la planilla resta el IVA de los indirectos. |
| C2 | La advertencia de administración interna aparecía con 0 %. | Solo se muestra con un porcentaje mayor que 0. |
| C3 | El análisis de referencia (aprobado primero) se elegía por el orden del enum, que es el inverso. | Se busca explícitamente el aprobado y, si no hay, el último borrador. |
| C4 | La interfaz usaba un estado de revisión inexistente y habría mostrado un aviso vacío en cada gasto. | Se usa el estado real (`NINGUNA`). |

## 8. Limitaciones

- Monedas: PYG y USD. Los totales y el consolidado se expresan en guaraníes con el TC de la planilla (o el del gasto real, si se informa).
- La utilidad neta final de la comparación es una aproximación: aplica la tasa de renta del análisis a la desviación.
- Un análisis **aprobado** conserva el snapshot de los indirectos que usó. Un borrador se marca como desactualizado cuando la estimación cambia.
- No hay importación masiva de horas ni integración con un sistema de nómina: el costo laboral se carga a mano.

## 9. Instrucciones (Windows 11 + Docker, PowerShell)

Respaldo previo (recomendado), con los contenedores en marcha:

```powershell
docker compose exec db pg_dump -U erp -d erp -Fc -f /tmp/respaldo.dump
```

```powershell
docker compose cp db:/tmp/respaldo.dump .\respaldo-antes-indirectos.dump
```

Actualizar el código y reconstruir. El servicio `migrar` aplica solo la migración nueva y la semilla idempotente:

```powershell
git fetch origin
```

```powershell
git checkout gastos-indirectos
```

```powershell
git pull
```

```powershell
docker compose up -d --build
```

Verificar que se aplicó `20261229120000_gastos_indirectos`:

```powershell
docker compose logs migrar
```

Después de migrar:

1. *Administración › Usuarios*: asignar los roles **Administración** o **Legal** a quien corresponda (globales o por proyecto).
2. *Catálogo › Gastos indirectos › Categorías*: revisar si alguna categoría ya está cubierta por el % de administración interna o externa y marcarla.
3. *Recursos internos*: cargar los recursos y su costo laboral vigente (requiere `indirectos.costo_laboral.ver`). Vincular el componente de mano de obra cuando el recurso también se cotiza como costo directo.
4. *Políticas de distribución*: crear y aprobar una política por cada concepto de estructura que se vaya a distribuir.
