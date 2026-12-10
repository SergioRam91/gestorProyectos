# Informe final: mejoras y reingeniería del costeo, planillas y análisis financiero

Fecha: 2026-12-04 · Rama `mejoras-costeo-moneda-riesgos`. Complementa la auditoría inicial y la matriz de problemas: [AUDITORIA_MEJORAS_COSTEO.md](AUDITORIA_MEJORAS_COSTEO.md).

## 1. Resumen

Los cambios se hicieron por etapas sobre el ERP existente, sin reconstruirlo. Cada etapa se verificó antes de pasar a la siguiente.

- **Regla de consistencia.** Se cumple COSTO_DIRECTO_FINANCIERO = COSTO_CONSOLIDADO_PLANILLA:
  - el análisis toma el tipo de cambio (TC) y los totales en guaraníes de la versión de planilla que usa;
  - ya no se puede editar el TC en el análisis;
  - al cambiar el TC de un borrador de planilla, los análisis en borrador vinculados se sincronizan y se recalculan.
- **Consolidación en guaraníes línea por línea**, sin deriva de redondeo. Cada planilla tiene su modalidad de visualización (moneda de adquisición, guaraníes o ambas), con un valor predeterminado configurable.
- **Criterio de crédito fiscal del análisis:**
  - Automático: 100 % del IVA contenido. Es el predeterminado.
  - Conservador: un % general.
  - Personalizado: un % general con excepciones por rubro.
  - El resumen muestra el IVA no acreditable.
- **Imprevistos:** por % manual o por matriz de riesgos (exposición = probabilidad × impacto). Los dos métodos nunca se suman. El ajuste manual exige un motivo y queda auditado. Costo ajustado = costo directo + reserva, y es la base del precio.
- **Unidad, presentación y cantidad contractual por ítem**, con perfiles de entidad configurables:
  - los perfiles DNCP, ITAIPU, PTI/FPTI, BID, PNUD y UNOPS se crean sin reglas y pendientes de validación;
  - la edición manual queda auditada;
  - una combinación fuera del perfil genera una advertencia, no un bloqueo;
  - los datos se incluyen en las exportaciones a Excel y PDF.
- **Arrastrar y soltar ítems completos**, con el orden persistido. Está bloqueado cuando la planilla no es editable.
- **Resumen ejecutivo** con cuatro indicadores, una fila compacta y seis secciones desplegables con fórmulas. Todos los importes se calculan en el servidor.

## 2. Problemas detectados y correcciones

Ver la matriz A1–A11 en [AUDITORIA_MEJORAS_COSTEO.md](AUDITORIA_MEJORAS_COSTEO.md#2-matriz-de-problemas). Todas las filas quedaron corregidas.

Durante la implementación aparecieron estos problemas adicionales:

| # | Problema | Corrección |
|---|---|---|
| B1 | La planilla mostraba «N línea(s) sin acreditabilidad de IVA configurada: no se asume crédito fiscal». Esto contradice el nuevo criterio automático (100 %). | Se reemplazó por una nota: la planilla no descuenta crédito; lo proyecta el análisis según su criterio. |
| B2 | El diálogo «Nuevo análisis» seguía ofreciendo un TC editable, que el servidor ignora (§26). | El campo pasa a ser de solo lectura y muestra el TC de la versión de planilla elegida. |
| B3 | Los campos «Probabilidad» y «Variación» del editor de riesgos no tenían etiqueta accesible (lo detectó el E2E). | Se asociaron con `htmlFor`/`id`. |
| B4 | Una primera versión de la migración sembraba unidades con abreviaturas en mayúsculas («UN»), que chocaban con el seed («u»). | La migración y el seed solo agregan las unidades que faltan (Lote, m², m³, Jornada), en minúsculas y con `ON CONFLICT DO NOTHING`. |

## 3. Cambios en el modelo de datos

| Tabla | Cambio |
|---|---|
| `planilla_costo` | Moneda de origen y de consolidación, fuente del TC y modalidad de visualización. Totales consolidados en guaraníes: costo de ejecución, grupos, base imponible, IVA contenido, confirmado y estimado. |
| `costo_item`, `item_componente` | Costo unitario y total en guaraníes por línea; total en guaraníes por ítem. |
| `costo_item` | Unidad contractual, presentación, cantidad contractual, sus *snapshots* de nombre y `unidad_editada_manual`. |
| `parametro_sistema` (nueva) | Parámetros clave/valor. Por ahora solo `planilla.visualizacion_moneda`. |
| `configuracion_financiera` | `excepciones_credito` (JSONB, con CHECK de tipo array); el predeterminado de `tratamiento_credito` pasa a `AUTOMATICO`. Agrega `metodo_imprevistos`, `porcentaje_imprevistos`, `reserva_ajustada` y `motivo_ajuste_reserva`, con un CHECK que exige el motivo cuando hay ajuste. |
| `analisis_riesgo` (nueva) | Riesgos del escenario: categoría, probabilidad, tipo de impacto, base afectada, ítem, nivel y estado. Guarda la base, el impacto y la exposición calculados. Se copia al duplicar el escenario o al crear una nueva versión. |
| `resultado_financiero` | `reserva_imprevistos` y `costo_ajustado`. |
| `presentacion`, `perfil_entidad`, `perfil_entidad_combinacion` (nuevas) | Catálogo de presentaciones, perfiles de entidad (estado de validación, fuente documental, vigencia) y combinaciones unidad + presentación, con un índice único para la predeterminada. |
| `entidad_licitante`, `proyecto` | `id_perfil` e `id_perfil_entidad`. |

Los disparadores de bloqueo se extendieron a las nuevas columnas. Una planilla aprobada no cambia sus importes en guaraníes ni su TC. La modalidad de visualización sí puede cambiar en cualquier estado, porque es solo una preferencia de presentación.

## 4. Migraciones (no destructivas)

| Migración | Contenido |
|---|---|
| `20261205120000_mejoras_costeo_valores` | Solo valores de enumeración nuevos (`AUTOMATICO`, `PERSONALIZADO`). Va en una migración aparte porque PostgreSQL no permite usar un valor de enum en la misma transacción que lo crea. |
| `20261205120100_mejoras_costeo` | Columnas nuevas (nulas o con valores neutros), tablas y catálogos. Agrega una nueva versión de la configuración predeterminada con el criterio automático; la anterior se conserva en el historial, y los análisis y proyectos existentes conservan la suya. |

Las planillas y análisis existentes no se modifican. Las columnas en guaraníes de las versiones anteriores quedan nulas: el sistema convierte el total como antes (`consolidacionLocal = CONVERSION_DEL_TOTAL`) y las completa cuando se recalcula un borrador.

## 5. Funcionalidades implementadas

| Parte | Funcionalidad | Dónde |
|---|---|---|
| 2 | Selector de moneda en la planilla y columnas «Costo unitario Gs» / «Subtotal Gs». El total en Gs es la suma de las líneas. Se guarda la fuente del TC. | Planilla › Ítems y componentes; popover del TC |
| 2 | Visualización predeterminada | Catálogo › Maestros › Parámetros |
| 3 | Criterio de crédito y excepciones por rubro | Análisis › Configuración |
| 4–5 | Método de imprevistos, %, reserva ajustada y motivo | Análisis › Configuración |
| 4–5 | Matriz de riesgos, con su exposición y la reserva aplicada | Análisis › Imprevistos |
| 6 | Presentaciones y perfiles de entidad | Catálogo › Maestros |
| 6 | Perfil del proyecto; se propone el de la entidad de la venta | Proyecto › Editar |
| 6 | Unidad, presentación, cantidad y motivo por ítem; advertencia fuera del perfil | Planilla › botón de presentación del ítem |
| 6 | Columnas en Excel y texto contractual en PDF | Exportar |
| 7 | Arrastrar y soltar por el asa del ítem. Subir y Bajar se conservan como alternativa por teclado. | Planilla |
| 8 | Resumen ejecutivo | Análisis › Resumen |
| 10 | Auditoría: `CAMBIO_TIPO_CAMBIO`, `SINCRONIZADO_CON_PLANILLA`, `VISUALIZACION_MONEDA`, `RIESGO_*`, `ITEM_UNIDAD_CONTRACTUAL`, `PERFIL_ENTIDAD`, `PARAMETRO_SISTEMA` | Administración › Auditoría |

### Resumen ejecutivo (Parte 8)

**Indicadores principales**

1. Precio de venta bruto.
2. Costo total del proyecto = costo ajustado (directo + reserva) + administración + pólizas + otros costos definitivos. Muestra su desglose.
3. Utilidad neta proyectada: % sobre el precio neto, y si alcanza o no la utilidad deseada.
4. Efectivo disponible proyectado.

**Fila compacta:** precio neto, IVA a pagar (o saldo a favor), impuesto a la renta, utilidad deseada y reserva de imprevistos.

**Secciones desplegables, con su fórmula:** Costos e imprevistos · Formación del precio · IVA y crédito fiscal · Retenciones e impuestos · Rentabilidad · Disponibilidad.

`costoTotal` y `egresosOperativos` los calcula el motor compartido (`resultado.resumen`). La interfaz no convierte ni recalcula importes.

## 6. Validaciones matemáticas (valores calculados a mano)

Planilla de prueba con TC 7.350:

| Línea | Datos | Total |
|---|---|---|
| Bien A | ₲1.100.000 con IVA 10 % × 100 | ₲110.000.000 |
| Servicio | ₲550.000 con IVA 10 % × 10 | ₲5.500.000 |
| Bien B | USD 100 no gravado × 3 | ₲2.205.000 |

| Caso | Esperado | Obtenido |
|---|---|---|
| §22 Consolidación por línea | ₲117.705.000. Unitarios ₲1.100.000 / ₲735.000 / ₲550.000. Suma de líneas = total. | ✔ |
| §22 Cambio de TC a 7.000 | Solo cambia la línea en USD (₲2.100.000). Total ₲117.600.000. Análisis sincronizado y auditado. | ✔ |
| §26 TC informado al crear el análisis (9.999) | Se ignora; se usa 7.350. Costo directo del análisis = ₲117.705.000. | ✔ |
| §23 Crédito automático / conservador 60 % / personalizado (Bien 50 %) | ₲10.500.000 / ₲6.300.000 / ₲5.500.000 | ✔ |
| §23 Excepción duplicada por rubro | 400 | ✔ |
| §24 Imprevistos 5 % | 5 % × 117.600.000 = ₲5.880.000 | ✔ |
| §24 Matriz (5 riesgos, uno cerrado) | Exposiciones 3.000.000 + 550.000 + 700.000 + 105.000. El cerrado (45.000.000) se informa pero no se suma. Reserva ₲4.355.000. | ✔ |
| §24 Ajuste manual a ₲5.000.000 | Sin motivo se rechaza. Con motivo: reserva 5.000.000, calculada 4.355.000, ajuste 645.000. | ✔ |
| §25 Precio con utilidad deseada del 20 % sobre el precio neto | Precio neto ₲140.125.000 · utilidad neta ₲28.025.000 | ✔ |
| §8 Motor: costo total y egresos operativos | ₲105.000.000 / ₲105.000.000 | ✔ |
| E2E: matriz cargada por la interfaz | 20 % × ₲15.000.000 = reserva ₲3.000.000. Costo ajustado = directo + reserva. | ✔ |
| E2E: crédito personalizado (Servicio 0 %) | Crédito ₲10.000.000; IVA no acreditable ₲500.000 | ✔ |
| E2E: costo total del resumen | ajustado + administración + pólizas + otros | ✔ |

Conciliación que se mantiene: efectivo disponible + recuperables = utilidad neta.

El IVA se desglosa una sola vez. La reserva entra una sola vez al costo ajustado, y los métodos de imprevistos nunca se suman.

## 7. Resultados de las pruebas

| Suite | Resultado |
|---|---|
| Motores compartidos (vitest) | 108/108 |
| Integración API contra PostgreSQL (jest) | 137/137 (8 suites; 16 casos nuevos en `mejoras-costeo.spec.ts`) |
| E2E aceptación | 23/23 pasos, 40 capturas |
| E2E adquisición | 7/7 pasos, 12 capturas |
| E2E mejoras (nuevo, `e2e/mejoras.mjs`) | 8/8 pasos, 11 capturas, en `e2e/capturas-mejoras/` |
| Suite de auditoría | 240/241 aprobados, 1 no ejecutado (X07, Windows) |
| Typecheck API y web | sin errores |

### 7.1 Suite de auditoría

| Bloque | Resultado |
|---|---|
| Funcional | 151/151 |
| Técnica | 39/39 |
| Rendimiento | 8/8 |
| Adversarial | 18/18 |
| UI | 18/18 |
| Extra | 6/7 (X07 no ejecutado: requiere Windows) |

La primera corrida dio 2 rechazos. No eran defectos: eran verificaciones escritas para reglas que esta especificación cambió a propósito.

- **I11** esperaba crédito 0 cuando la acreditabilidad no está configurada. El nuevo predeterminado es el criterio automático (100 %). El caso ahora verifica las dos cosas: el automático da 227,2727, y el criterio heredado «según componentes» da 0 → 227,2727.
- **BD13** recalculaba el total en Gs como total USD × TC, lo que da 14.499.999. Lo correcto ahora es la suma de las líneas en Gs: 14.500.000, que corrige la deriva A2. El verificador independiente pasó a sumar las líneas y además comprueba que cada línea en Gs equivalga a su subtotal USD × TC, con ±1 Gs de tolerancia.

### 7.2 Capturas (`e2e/capturas-mejoras/`)

| Captura | Contenido |
|---|---|
| 01–03 | Planilla en las modalidades «Ambas», «Guaraníes» y «Moneda de adquisición» |
| 04 | Orden de los ítems después de arrastrar y soltar |
| 05 | Presentación contractual, con la advertencia de perfil |
| 06 | Matriz de riesgos y reserva |
| 07–08 | Resumen ejecutivo, plegado y desplegado |
| 09 | Configuración de crédito e imprevistos |
| 10–11 | Perfiles de entidad y parámetros |

## 8. Limitaciones

- Monedas soportadas: USD y PYG, que son las del catálogo actual. La consolidación es siempre en PYG.
- Los perfiles de entidad se entregan **sin combinaciones** y como **pendientes de validación**. No se cargaron reglas oficiales. Para marcar un perfil como «Validado» hay que indicar la fuente documental.
- Las planillas y análisis aprobados antes de esta versión conservan sus importes. Su total en Gs se obtiene convirtiendo el total, no línea por línea.
- Arrastrar y soltar usa el mouse (HTML5 nativo). Con teclado se usan «Subir» y «Bajar» del menú del ítem.
- El efectivo disponible es una estimación consolidada, sin cronograma de cobros y pagos.
- La prueba X07 (Windows) de la suite de auditoría no se ejecutó, porque no hay un equipo Windows en este entorno.

## 9. Instrucciones (Windows 11 + Docker, PowerShell)

Respaldo previo (recomendado), con los contenedores en marcha:

```powershell
docker compose exec db pg_dump -U erp -d erp -Fc -f /tmp/respaldo.dump
```

```powershell
docker compose cp db:/tmp/respaldo.dump .\respaldo-antes-mejoras.dump
```

Actualizar el código y reconstruir las imágenes. El servicio `migrar` ejecuta `prisma migrate deploy`, que aplica solo las dos migraciones nuevas (no destructivas), y luego la semilla, que es idempotente:

```powershell
git fetch origin
```

```powershell
git checkout mejoras-costeo-moneda-riesgos
```

```powershell
git pull
```

```powershell
docker compose up -d --build
```

Verificar que se aplicaron `20261205120000_mejoras_costeo_valores` y `20261205120100_mejoras_costeo`:

```powershell
docker compose logs migrar
```

Después de migrar:

1. Catálogo › Maestros › **Parámetros**: elegir la visualización de moneda predeterminada.
2. Catálogo › Maestros › **Perfiles de entidad**: cargar las combinaciones de cada entidad según su pliego. Marcar el perfil como validado solo después de indicar la fuente.
3. En cada proyecto, elegir el perfil de entidad. Si la entidad de la venta tiene perfil, se propone automáticamente.
4. Los análisis nuevos usan el criterio de crédito **Automático**. Los existentes conservan su configuración.
