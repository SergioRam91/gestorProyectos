# Informe de cálculos económicos

Fecha: 2026-12-02 · Casos: M01–M08, UI-CALC, UI-I17, BD13, G*, H*, I*, AD08b · Evidencia: `evidencias/resultados-tecnica.json`, `resultados-ui.json`, `resultados-funcional.json`, capturas `ui/UI-CALC-*.png`

## 1. Caso controlado (Etapa 4)

Datos cargados por API sobre un proyecto con venta de monto referencial ₲14.500.000:

| Concepto | Base | Valor |
|---|---|---|
| Ítem 1 | | ₲ 7.000.000 |
| Ítem 2 | | ₲ 6.000.000 |
| Ítem 3 | | ₲ 1.500.000 |
| **Total componentes** | | **₲ 14.500.000** |
| Póliza 1 % | componentes | ₲ 145.000 |
| Póliza 2 % | componentes | ₲ 290.000 |
| Costo externo 3 % | componentes | ₲ 435.000 |
| Costo interno 5 % | componentes | ₲ 725.000 |
| **Total** | | **₲ 16.095.000** |

### Comparación de las cuatro fuentes

| Escenario | Frontend (UI) | Backend (API) | PostgreSQL | Cálculo independiente (SQL propio) | Diferencia |
|---|---|---|---|---|---|
| TC = 1 (M01, UI-CALC) | 16.095.000 | 16.095.000 | 16.095.000,0000 | 16.095.000 | **0** |
| TC = 7.350 (M02, UI-CALC) | US$ 2.189,80 y ₲ 16.095.000 | USD 2.189,7959 | 2.189,7959 / ₲ 16.095.000 | ₲ 16.095.000 | **0 ₲** |

En PostgreSQL se verificó cada componente del total (14.500.000 | 435.000 pólizas | 435.000 externo | 725.000 interno | 16.095.000).

**Resultado: APROBADO.** Los cálculos son exactos en todas las capas.

## 2. Reglas verificadas (M08)

- Unitario PYG→USD: costo ÷ TC, redondeo half-up a 6 decimales.
- Línea: cantidad × unitario, 4 decimales. Ítem: suma de líneas. Componentes: suma de ítems ACTIVOS.
- Costos administrativos: base (4 dec.) × % ÷ 100, 4 decimales; orden de evaluación gestiones → externos → internos.
- Total local ₲: total USD × TC, 0 decimales.
- Se usa aritmética decimal exacta (decimal.js en el motor compartido; NUMERIC en PostgreSQL), nunca coma flotante.

## 3. Valores límite

| Caso | Entrada | Resultado |
|---|---|---|
| M03 decimales | cantidades y costos con decimales | 3.086,4197 exacto |
| M04 redondeo | 0,00005 → 0,0001; 0,1+0,2 → 0,3000; ₲1 con TC 7.350 → 0,000136 USD | correcto (half-up, sin error binario) |
| M05 cantidad 0, negativa, nula | edición y alta | 400 en los 8 intentos (rechazado) |
| M06 costo negativo, >6 decimales, % > 100 | | 400 en los 4 intentos |
| M07 valores extremos | cantidad 10¹², costo 10¹³, TC 10¹² | 422 sin datos parciales; **mensaje técnico "numeric field overflow" sin campo (DEF-021, BAJO)** |
| BD16 desbordamiento a mitad de operación | | rollback completo, planilla intacta |

## 4. Consistencia global

- **BD13**: las 15 planillas existentes al final de la ejecución se recalcularon con SQL independiente; **0 inconsistencias** entre totales almacenados y recalculados.
- **E2E-3**: costeo hecho completamente por la UI: UI 6.298,95 = API 6.298,9545 = BD 6.298,9545.
- **E2E-5 y G27**: la versión 1 aprobada conserva su total (6.298,9545) después de crear y modificar la versión 2 (9.196,8662).

## 5. Defectos relacionados con cálculos

| ID | Sev. | Descripción | Evidencia |
|---|---|---|---|
| DEF-005 | ALTO | Las planillas en borrador conservan importes calculados con el monto de venta anterior (gestiones 2.000 en vez de 4.000) hasta que alguien las edita. API, UI, dashboard y exportación muestran el dato viejo. | AD08b |
| DEF-006 | ALTO | "Nueva versión" de una aprobada lanza HTTP 500 si la base (monto de la venta) cambió; cada reintento falla igual. No deja datos parciales. | AD08b |
| DEF-008 | MEDIO | Servicios por recursos con recursos en ₲: el catálogo sigue mostrando el costo con el TC anterior (343,877552 USD) mientras el desglose usa el vigente (338,000000 USD). | H12 |
| DEF-010 | MEDIO | La vista previa del diálogo de costos administrativos no aplica la cascada: muestra 3.502,01 y el backend guarda 3.600,96. El total guardado es el correcto. | UI-I17 |
| DEF-020 | BAJO | Mismo servicio, distinto unitario: catálogo Σ y redondeo a 6 dec. (343,877552) vs planilla redondeo por recurso a 4 dec. (343,8776). | H10b |
| DEF-016 | MEDIO | "Restaurar costo" toma el distribuidor preferido en lugar del de la línea (400 en vez de 450). | AD15 |
| DEF-017 | MEDIO | Se aplica una cotización vencida (31/03/2025) sin aviso. | AD16 |
| DEF-021 | BAJO | Desbordamiento numérico con mensaje técnico. | M07 |

## 6. Conclusión

El **motor de cálculo es correcto y exacto**. Los defectos encontrados no están en las fórmulas, sino en **cuándo** se recalcula (DEF-005, DEF-008), en una **vista previa** del frontend que no usa el motor compartido (DEF-010) y en **qué datos de entrada** se toman (DEF-016, DEF-017). Todos tienen corrección acotada.
