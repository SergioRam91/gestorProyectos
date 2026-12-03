# Módulo de pólizas

Las pólizas pertenecen a cada **escenario de análisis financiero** (no a la planilla de costos) y se cargan sin límite de cantidad. Su costo se calcula por separado y nunca forma parte del costo de ejecución.

## Conceptos
| Concepto | Significado |
|---|---|
| **Monto asegurado** | La cobertura exigida (p. ej. 30 % del contrato, USD 100.000). **No es un costo** y nunca se suma. |
| **Costo de la póliza** | Lo que se paga a la aseguradora. Es lo único que entra en el análisis. |
| **Base asegurada (%)** | Porcentaje del precio que debe cubrir la póliza. |
| **Tarifa (%)** | Tasa que cobra la aseguradora sobre el monto asegurado. |

## Modalidades de cálculo
| Modalidad | Datos | Costo | Se recalcula al cambiar el precio |
|---|---|---|---|
| % sobre precio bruto | base asegurada, tarifa | PV bruto × base × tarifa | Sí |
| % sobre precio neto | base asegurada, tarifa | PV neto × base × tarifa | Sí |
| % sobre monto asegurado | monto asegurado (moneda), tarifa | monto × tarifa | No |
| Importe fijo | importe (moneda) | importe | No |
| Cotización de aseguradora | costo cotizado (moneda), cobertura, TC, fecha, vigencia | costo cotizado convertido | No |
| Manual | importe, observación obligatoria | importe | No |

Conversión: un costo o una cobertura en otra moneda se convierten a la moneda del análisis con el tipo de cambio de la póliza (o, si no tiene, el del análisis).

## Ejemplos verificados por pruebas
| Caso | Cálculo | Resultado |
|---|---|---|
| Mantenimiento de oferta | 110.000.000 × 5 % × 0,7 % | ₲ 38.500 (asegurado ₲ 5.500.000) |
| Fiel cumplimiento | 110.000.000 × 30 % × 0,4 % | ₲ 132.000 (asegurado ₲ 33.000.000) |
| Accidentes personales | cobertura USD 100.000, cotización USD 450, TC 7.300 | costo ₲ 3.285.000 (asegurado ₲ 730.000.000, no se suma) |
| Cambio de precio a ₲132.000.000 | fiel cumplimiento 132.000.000 × 30 % × 0,4 % | ₲ 158.400; la cotización sigue en ₲ 3.285.000 |

## Catálogo de tipos (extensible)
Carga inicial: mantenimiento de oferta (sugerido 5 % / 0,7 %), fiel cumplimiento (30 % / 0,4 %), anticipo, calidad, mantenimiento del servicio, accidentes personales y responsabilidad civil (cotización), otras (manual). Desde **Análisis financiero → Configuración → Tipos de póliza** se agregan tipos y se activan o desactivan. La modalidad y los porcentajes del tipo son sugerencias: cada póliza los puede cambiar.

## Reglas
- Cotización vencida (vigencia anterior a hoy): se calcula igual y se **advierte** en el análisis.
- Un análisis aprobado conserva sus pólizas tal como estaban (trigger de inmutabilidad). Cambiar el precio en un borrador recalcula solo las modalidades sobre el precio.
- Nueva versión o "guardar escenario": las pólizas se copian con sus parámetros; el costo se recalcula con el precio del nuevo escenario.
- Restricciones en la base de datos: porcentajes entre 0 y 100, importes no negativos, tipo de cambio positivo y campos obligatorios según la modalidad (`ck_poliza_modalidad`).

## API
`POST /analisis/:id/polizas`, `PATCH /analisis-polizas/:id`, `DELETE /analisis-polizas/:id`; catálogo en `GET/POST/PATCH /finanzas/tipos-poliza`.
