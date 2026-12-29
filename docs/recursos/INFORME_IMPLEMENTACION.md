# Informe de implementación: catálogo de recursos, servicios y formación del precio de venta

Rama `recursos-escenarios-precio`. El diagnóstico, el modelo y las fórmulas están en [`DIAGNOSTICO_Y_DISENO.md`](DIAGNOSTICO_Y_DISENO.md). Este informe resume lo construido, las pruebas y los pasos para actualizar.

## 1. Resumen

- **Catálogo de recursos** (*Catálogo › Recursos*). Reutiliza `recurso_interno` (D1). Hay cuatro tipos: recurso humano, operativo, técnico/herramienta y material/consumible. Cada recurso tiene su costo con vigencias inmutables:
  - humanos: costo laboral mensual ÷ horas productivas = costo por hora;
  - otros: costo unitario por su unidad;
  - un material también puede **referenciar** un componente del catálogo maestro sin copiar su costo.
- **Servicios por recursos.** La composición estándar del servicio usa recursos del catálogo de recursos. El costo es Σ cantidad × costo unitario y se recalcula cuando cambia un costo vigente. Las composiciones anteriores, en las que un componente hacía de recurso, se conservan, calculan igual y se pueden convertir a mano (D2).
- **Planilla flexible.**
  - Un ítem puede combinar bienes, servicios tercerizados, servicios por recursos y **líneas de recurso directo**.
  - Al incorporar un servicio, su composición se copia. Esa copia se puede personalizar: cambiar cantidades, agregar recursos, quitarlos con baja lógica y restaurarlos. El catálogo no se toca y se muestra la cantidad estándar.
  - Los costos se congelan en el snapshot: un costo nuevo del recurso no altera una planilla aprobada (caso F).
- **Controles de duplicación.** La planilla muestra avisos cuando:
  - un recurso aparece como línea directa y además dentro de un servicio del mismo ítem;
  - un servicio está repetido en un ítem;
  - un recurso tiene horas directas en la planilla y horas indirectas en el mismo proyecto.

  En este último caso, el gasto indirecto queda con revisión pendiente. Eso bloquea confirmar, cerrar y aprobar, igual que la regla existente.
- **Escenarios de precio.** Son dos:
  - **Precio directo**, predeterminado de los análisis nuevos. El precio se forma sin los gastos indirectos, que luego reducen el resultado.
  - **Precio integral.** El precio cubre también los indirectos; es el comportamiento anterior.

  Los análisis existentes quedan como integral y ningún resultado cambia (D5). La pestaña *Escenarios de precio* compara ambos lados y muestra cuánto cambia el precio.
- **Cascada de resultado** (D3, D4): PVN − costos directos económicos = **margen de contribución**; − reserva, administración y pólizas = resultado antes de indirectos; − indirectos = **resultado después de gastos indirectos**; − renta = utilidad neta. Se persiste en el resultado del análisis y se ve en *Rentabilidad* y en el resumen.
- **Deducibilidad para la renta** (D6). Es un campo nuevo en el concepto y en el gasto indirecto, «deducible» por defecto. Un gasto no deducible reduce la utilidad, pero su importe se suma a la base de la renta. No se inventó ninguna tasa: se usa la que tiene configurada el análisis.

Todos los cálculos se hacen en el servidor, con el motor compartido (`packages/shared/src/finanzas/motor.ts`). La interfaz solo muestra los resultados.

## 2. Modelo de datos y migración

| Migración | Qué hace |
|---|---|
| `20261230120000_recursos_y_escenarios_precio` | Agrega a `recurso_interno`: tipo, código, unidad, IVA, revisión pendiente y referencia a componente. Agrega `costo_unitario` a `recurso_costo`. En `servicio_recurso`, el recurso del catálogo pasa a ser el destino; la fila tiene un CHECK de «exactamente uno». En `item_componente` agrega `tipo_linea`, el recurso y su snapshot. En `item_componente_recurso` agrega el recurso, `origen`, `cantidad_original` y `eliminado`. También agrega el escenario a la configuración y al resultado, `margen_contribucion`, `resultado_despues_indirectos` y `deducible_renta`. Los datos existentes se convierten así: los recursos existentes pasan a ser humanos con código `RH-nnn`; por cada componente que se usaba como recurso se crea un recurso que lo referencia, con revisión pendiente; las líneas existentes quedan como `COMPONENTE`; los recursos copiados quedan como `ESTANDAR`. |
| `20261230130000_escenario_directo_vigencias` | La configuración es de solo inserción (trigger de historial). Por eso, en lugar de modificar las filas existentes, agrega una vigencia nueva con `DIRECTO` para la configuración predeterminada y para la de cada proyecto. Las copias de los análisis existentes conservan `INTEGRAL`. |

Las migraciones no ejecutan ningún `DELETE` ni modifican importes históricos. Se probaron sobre una copia de la base (`erp_r1`): las filas anteriores quedaron intactas.

## 3. Casos de la especificación (§13)

| Caso | Esperado | Dónde se verifica | Resultado |
|---|---|---|---|
| A | 10.000.000 ÷ 160 = 62.500; 40 × 62.500 = 2.500.000 | API (`recursos.spec`) y E2E de recursos (línea directa desde la interfaz) | 2.500.000 |
| B | 5,0 + 1,5 + 2,0 + 0,5 + 0,8 M = 9.800.000 | API | 9.800.000 |
| C | margen 50.000.000; resultado 38.000.000 | motor (`escenarios.test.ts`) | 50 M / 38 M en ambos escenarios |
| D | integral PVN 142.000.000 | motor; API (caso 8 de indirectos: 152.625.000 integral frente a 141.625.000 directo) | 142 M (directo 130 M, resultado 18 M) |
| E | los indirectos no se cuentan dos veces | motor (utilidad neta = objetivo exacto; con porcentajes sobre el precio, resolución matemática) | sin duplicación |
| F | una planilla aprobada conserva su costo | API y auditoría (H11) | sin cambios |

## 4. Pruebas

| Suite | Resultado |
|---|---|
| Motor compartido (vitest) | 145/145: 10 nuevas en `escenarios.test.ts`; las anteriores, sin cambios |
| Integración API + PostgreSQL (jest) | 171/171: 11 nuevas en `recursos.spec.ts` y 1 nueva de escenarios en `indirectos.spec.ts` |
| E2E recursos (nuevo) | 7/7 pasos, 4 capturas en `e2e/capturas-recursos/` |
| E2E indirectos | 9/9 pasos (se agregó la comparación de escenarios) |
| E2E aceptación / adquisición / mejoras | 23/23, 7/7 y 8/8 pasos |
| Auditoría de regresión | 240/241 aprobados, 0 defectos: funcional 151/151, técnica 39/39, rendimiento 8/8, adversarial 18/18, UI 18/18, extra 6/7 (X07, despliegue en Windows, no ejecutado: no hay un equipo Windows en el entorno) |
| Esquema frente a migraciones (`prisma migrate diff`) | sin diferencias |

### 4.1 Regresión y ajustes de pruebas existentes

Ningún valor esperado de cálculo cambió. Solo se ajustó cómo se arman los datos cuando la semántica cambió a propósito:

- **Caso 8 de indirectos** (API y E2E). Ahora fija `escenarioPrecio: 'INTEGRAL'`, porque el análisis nuevo nace en directo (D5). Con integral, el precio sigue siendo 152.625.000.
- **E2E de aceptación y auditoría H01–H11.** Los servicios por recursos se arman con recursos del catálogo de recursos, con el mismo costo: 28.800.000 / 160 = 180.000 por hora. Ya no se arman con componentes. El costo esperado no cambia (US$ 284,90 / 284,8980).
- **Auditoría H08–H09 (anti-ciclos).** Un servicio ya no puede componerse de otro servicio ni de un componente del catálogo maestro (`RECURSO_NO_CATALOGO`), así que los ciclos dejaron de ser posibles. Se sigue verificando el rechazo y que la estructura queda intacta.
- **Auditoría BD06 (relaciones duplicadas).** La consulta agrupaba por el componente usado como recurso. En las filas nuevas ese campo es nulo, porque el destino es el recurso del catálogo, así que dos recursos distintos de un mismo servicio contaban como duplicado. Ahora agrupa por ambos destinos. La base ya garantiza la unicidad con un índice único para cada destino.

## 5. Permisos

- El costo laboral y el costo por hora de un recurso humano solo los ve quien tiene `indirectos.costo_laboral.ver`. La auditoría no guarda importes.
- Permiso nuevo `catalogo.recurso.administrar`: crear y editar recursos y registrar costos no laborales. La migración lo otorga a los roles que ya podían editar componentes (`catalogo.componente.editar`) o configurar indirectos (`indirectos.configurar`). Consultar el catálogo requiere `catalogo.componente.ver`.
- Las líneas de recurso de la planilla siguen los permisos de edición de la planilla.

## 6. Limitaciones

- La conversión de composiciones anteriores es manual (botón *Convertir* en la ficha del servicio), como se aprobó en D2. Los recursos creados por la migración quedan con *revisión pendiente* hasta que alguien los revise.
- La detección de «las mismas horas» compara recurso y proyecto. Cuando no se puede saber si son las mismas horas, avisa y pide revisión; no corrige nada por su cuenta.
- La deducibilidad es un dato que decide el usuario. El sistema no clasifica gastos según normas tributarias.

## 7. Instrucciones (Windows 11 + Docker, PowerShell)

Antes de actualizar, conviene hacer un respaldo con los contenedores en marcha:

```powershell
docker compose exec db pg_dump -U erp -d erp -Fc -f /tmp/respaldo.dump
```

```powershell
docker compose cp db:/tmp/respaldo.dump .\respaldo-antes-recursos.dump
```

Actualizar el código y reconstruir. El servicio `migrar` aplica las dos migraciones nuevas:

```powershell
git fetch origin
```

```powershell
git checkout recursos-escenarios-precio
```

```powershell
git pull
```

```powershell
docker compose up -d --build
```

Para comprobar que se aplicaron `20261230120000_recursos_y_escenarios_precio` y `20261230130000_escenario_directo_vigencias`:

```powershell
docker compose logs migrar
```

Para ver los recursos que la migración creó a partir de componentes y que esperan revisión:

```powershell
docker compose exec db psql -U erp -d erp -c "SELECT codigo, nombre, tipo FROM recurso_interno WHERE revision_pendiente"
```

Después de migrar:

1. En *Catálogo › Recursos*, revisar los recursos marcados *Revisión pendiente*: tipo, unidad y costo.
2. En la ficha de cada servicio por recursos con *composición anterior*, usar *Convertir* cuando corresponda.
3. Los análisis nuevos usan **precio directo**. Para mantener el criterio anterior en un proyecto, elegir *Precio integral* en *Configuración › Formación del precio*.
