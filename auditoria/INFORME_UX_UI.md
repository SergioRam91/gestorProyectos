# Informe de experiencia de usuario e interfaz

Fecha: 2026-12-02 · Herramienta: Chromium + Playwright sobre la web compilada (`next start`) · Casos: E2E-1..5, UI-* (18 casos), X01 · Capturas: `evidencias/ui/`

## 1. Resumen

| Resultado | Casos |
|---|---|
| Aprobados | 13 |
| Rechazados | 5 (DEF-003, DEF-004, DEF-010, DEF-011, DEF-024) |

Con 0 errores de JavaScript en el navegador durante toda la suite (UI-JS).

## 2. Defectos de interfaz

### DEF-003 — ALTO — Fechas un día antes en Paraguay (UI-TZ)
Con el navegador en `America/Asuncion`, una fecha de cierre cargada como **2027-02-10** se muestra **"09 feb. 2027"**. Las fechas sin hora se guardan como medianoche UTC y la UI las convierte a hora local (UTC−3). Afecta la ficha de la venta, "próximos cierres" y los días restantes del dashboard. Para un sistema que sigue licitaciones, un vencimiento mostrado un día antes induce decisiones equivocadas. Captura: `ui/UI-TZ-fecha-cierre.png`.

### DEF-004 — ALTO — El selector de ventas solo ofrece las 200 más antiguas (UI-VENTAS)
El formulario de proyecto carga `/ventas?pageSize=200` con el orden por defecto (fecha de creación ascendente) y sin búsqueda. Con 210 ventas, la más reciente no figura. Pasadas 200 ventas, no se puede asociar un proyecto a una venta nueva desde la UI.

### DEF-011 — MEDIO — La venta creada con "+" se guarda sin mostrarse (E2E-1)
Al crear una venta desde el botón "+" del formulario de proyecto, el selector sigue mostrando **"Sin venta asociada"** durante al menos 6 s (sonda: 4 lecturas a 0,3/1/3/6 s, valor vacío), pero el proyecto se guarda **asociado** a esa venta. Se reprodujo con 14 ventas (E2E-1) y con 211 (sonda). Lo que se ve no coincide con lo que se guarda. Captura: `ui/SONDA-venta-selector.png`.

### DEF-010 — MEDIO — Vista previa de costos administrativos incorrecta (UI-I17)
El diálogo muestra "Costo total resultante" **3.502,01**; al guardar, el backend calcula **3.600,96** (correcto). La vista previa no aplica el efecto en cascada sobre los costos cuya base son subtotales. Captura: `ui/UI-I17-vista-previa.png`.

### DEF-024 — BAJO — Desactivaciones sin confirmación (UI-CONFIRM)
"Desactivar empresa" (y las desactivaciones de componentes y usuarios) se ejecutan al primer clic. Eliminar un ítem o anular una planilla sí piden confirmación: el criterio es inconsistente.

## 3. Aspectos verificados como correctos

| Aspecto | Caso | Resultado |
|---|---|---|
| Cálculo mostrado = backend = BD | UI-CALC, E2E-3 | idéntico (₲16.095.000; 6.298,95) — capturas `UI-CALC-*.png` |
| Contenido malicioso | UI-XSS | escapado, 0 ejecuciones |
| Doble Enter rápido | UI-DOBLE | 1 solo ítem creado (botón deshabilitado durante el guardado) |
| Validación de formularios | UI-FORM | mensajes por campo ("Requerido", "RUC inválido"); el 409 de duplicado se muestra como notificación — `UI-FORM-errores.png` |
| Diseño responsive (iPhone 13) | UI-RESP | dashboard, proyectos, editor de planilla y catálogo sin desplazamiento horizontal de página — `UI-RESP-editor-movil.png` |
| Estados vacíos | UI-VACIO | un usuario sin proyectos ve mensajes claros, no errores — `UI-VACIO-sin-roles.png` |
| Paginación y filtros | UI-PAG | "1–25 de 1011" coincide con SQL (1.011) |
| Sesión revocada mientras navega | UI-SESION | redirige a `/login?volver=/proyectos` |
| Rutas protegidas | X01 | las 5 páginas satélite redirigen al login sin sesión |
| Permisos en la UI | E2E-4 | preventa no ve "Aprobar"; gerencia sí; administración accede a usuarios y auditoría |
| Flujos completos | E2E-2..5 | aprobados |

## 4. Observaciones de usabilidad (sin defecto)

- La protección de rutas de la web es **del lado del cliente**: la página se entrega y luego redirige. No expone datos (la API los protege), pero un middleware de Next evitaría el destello de la página.
- Los módulos satélite aparecen en la navegación con la insignia "Pronto". Es honesto, pero conviene ocultarlos en producción si no se van a implementar pronto.
- El mensaje de errores numéricos extremos es técnico (DEF-021).

## 5. Conclusión

La interfaz es estable, responsive, coherente con el backend en los cálculos y segura frente a XSS. Los dos defectos ALTOS (fechas y selector de ventas) afectan el uso diario y deben corregirse antes de producción; los MEDIOS son errores de presentación con la persistencia correcta.
