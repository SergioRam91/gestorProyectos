# Nexo — ERP de proyectos, preventa y costeo

Plataforma interna para gestionar empresas, proyectos, ventas y licitaciones, el catálogo maestro de bienes y servicios, **planillas de costos de ejecución versionadas** (con desglose de IVA) y el **análisis financiero y de rentabilidad** (formación del precio, administración interna/externa, pólizas, IVA, retenciones, flujo de caja, cálculo inverso y presupuesto del cliente).

| | |
|---|---|
| **Frontend** | Next.js 15 · React 19 · TypeScript · Tailwind CSS 4 · componentes estilo shadcn/ui (Radix) · Lucide · TanStack Query/Table · React Hook Form + Zod |
| **Backend** | NestJS 11 (REST) · Prisma 6 · Zod · Swagger/OpenAPI en `/api/docs` (solo fuera de producción) |
| **Base de datos** | PostgreSQL 16 · Prisma Migrate · `NUMERIC` para importes · triggers de integridad |
| **Seguridad** | Argon2id · MFA TOTP obligatorio (AES-256-GCM) · sesiones revocables con refresh rotativo · anti fuerza bruta · permisos globales y por proyecto |

Documentación de diseño: [`docs/ARQUITECTURA.md`](docs/ARQUITECTURA.md) · Módulo financiero: [`docs/financiero/`](docs/financiero/) · Auditoría QA y su resolución: [`auditoria/`](auditoria/) · Capturas de la interfaz: [`e2e/capturas/`](e2e/capturas/)

---

## Estructura

```
apps/api        API NestJS (módulos: auth, security, audit, core, catalog, costing, finanzas, dashboard, satellites)
apps/api/prisma schema.prisma · migrations/ (5, todas no destructivas) · seed.ts
apps/web        Next.js (App Router): login MFA, dashboard, empresas, proyectos, ventas, catálogo,
                trazabilidad, editor de planillas, análisis financiero, administración
                servidor-seguro.mjs: punto de entrada público (fija la IP real del cliente)
packages/shared Contratos Zod, enums, matriz de permisos y MOTORES DE CÁLCULO (única implementación de las fórmulas):
                costing/engine.ts (planilla) · finanzas/motor.ts (análisis financiero y solver inverso)
e2e             Prueba de aceptación por la interfaz (Playwright) y capturas
docker          Dockerfiles de API y web · docker-compose.yml en la raíz
```

## Requisitos

- Node.js 22 y pnpm 10 (`corepack enable`)
- PostgreSQL 16 (local o vía Docker)

## Instalación rápida

```bash
node scripts/instalar.mjs
```

```bash
node scripts/iniciar.mjs
```

Guía paso a paso para usuarios no técnicos: [`INSTALAR.md`](INSTALAR.md).

## Puesta en marcha (desarrollo)

```bash
pnpm install
```

```bash
cp apps/api/.env.example apps/api/.env   # completar DATABASE_URL, JWT_SECRET, MFA_ENCRYPTION_KEY, SEED_ADMIN_PASSWORD
```

Generar los secretos:

```bash
openssl rand -base64 48   # JWT_SECRET
```

```bash
openssl rand -base64 32   # MFA_ENCRYPTION_KEY (32 bytes)
```

Base de datos, migraciones y datos iniciales:

```bash
pnpm build:shared && pnpm db:migrate && pnpm db:seed
```

Levantar API (puerto 4000) y web (puerto 3000) en dos terminales:

```bash
pnpm dev:api
```

```bash
pnpm dev:web
```

Abrir http://localhost:3000 e ingresar con `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`. En el primer ingreso se exige enrolar el doble factor (QR para Google o Microsoft Authenticator) y se entregan 10 códigos de recuperación.

> **Primeros pasos en la aplicación:** Catálogo › Maestros › *Tipos de cambio* (registrar el TC PYG/USD), luego marcas, distribuidores y componentes. Las planillas toman el TC vigente al crearse.

### Datos iniciales (seed)

Solo catálogos de referencia, sin datos de ejemplo: monedas (USD, PYG), tipos de venta (licitación, venta privada), las 8 entidades licitantes (DNCP, ITAIPU, PTI, TESAI, BID, UPNP, UNOPS, CONATEL), 38 permisos, 5 roles con su matriz inicial, unidades de medida, países, bases de cálculo, la configuración financiera predeterminada (IVA 10 %, renta 10 %, adm. interna 1,5 %, adm. externa 20 %…), los parámetros fiscales y los 6 tipos de póliza, y el administrador inicial.

## Docker

```bash
cp .env.example .env   # completar todos los valores
```

```bash
docker compose up -d --build
```

**Actualizar una instalación existente.** El servicio `migrar` aplica las migraciones nuevas con `prisma migrate deploy` y luego ejecuta la semilla, que es idempotente. La migración del costo de adquisición:
- no borra datos;
- convierte cada precio existente en una alternativa **pendiente de revisión**;
- deja intactas las planillas aprobadas y los análisis.

```bash
git pull
```

```bash
docker compose up -d --build
```

```bash
docker compose logs migrar
```

Después, revise en *Catálogo › componente › Ficha y adquisición* las alternativas marcadas "Pendiente de revisión": elija la modalidad y cargue los costos adicionales.

Servicios: `db` (PostgreSQL), `migrar` (migraciones + seed, se ejecuta una vez), `api`, `web` (http://localhost:3000). En producción, publicar la web detrás de HTTPS y dejar `COOKIE_SECURE=true`.

> Los Dockerfiles y el compose se validaron sintácticamente (`docker compose config`), pero el build de imágenes **no pudo ejecutarse** en el entorno donde se desarrolló (sin daemon de Docker). Probar `docker compose up --build` en una máquina con Docker antes del primer despliegue.

## Pruebas

| Suite | Comando | Qué verifica |
|---|---|---|
| Motores de cálculo (145) | `pnpm --filter @erp/shared test` | Pruebas matemáticas obligatorias 1–10 con valores calculados a mano, solver inverso, escenario imposible, IVA, retenciones, redondeo |
| Integración API + PostgreSQL (171) | `pnpm --filter @erp/api test` | Integridad de BD, flujo completo, análisis financiero (prueba 11 de versionado, persistencia de bases y resultados) y regresión de cada hallazgo de la auditoría QA |
| Aceptación por la interfaz (23 pasos) | `./e2e/ejecutar.sh` | Los criterios de aceptación en un navegador real, incluido el análisis financiero, con capturas |
| Adquisición y análisis por proyecto (E2E) | `E2E_SCRIPT=adquisicion ./e2e/ejecutar.sh` | Formulario de 8 secciones, elección de alternativa en la planilla, calidad del costo, escenario desactualizado y proyección con la versión vigente |
| Mejoras del costeo (E2E) | `E2E_SCRIPT=mejoras ./e2e/ejecutar.sh` | Visualización de moneda, consolidación en Gs, arrastrar y soltar, presentación contractual por perfil, crédito personalizado, matriz de riesgos y resumen ejecutivo |
| Gastos indirectos (E2E) | `E2E_SCRIPT=indirectos ./e2e/ejecutar.sh` | Catálogo, recursos y políticas, estimación por horas desde la interfaz, integración con el análisis (caso 8), etapa real, comparación de escenarios, comparación y consolidado |
| Recursos y planilla flexible (E2E) | `E2E_SCRIPT=recursos ./e2e/ejecutar.sh` | Catálogo de recursos y costos desde la interfaz, servicio por recursos, línea de recurso directo (caso A), composición editable en la planilla y avisos de duplicación |
| Regresión de la auditoría (237 casos) | `auditoria/pruebas/ejecutar-todo.sh` | Repite los escenarios que detectaron cada defecto (base aislada `erp_auditoria`) |

Las pruebas de integración usan la base `erp_test` (`apps/api/.env.test`); la prueba E2E recrea su propia base `erp_e2e`. Ninguna toca la base de desarrollo.

`./e2e/ejecutar.sh` requiere haber compilado (`pnpm build`), las variables `E2E_DATABASE_URL` (base terminada en `_e2e`) y `ADMIN_PASSWORD`, y usa el Chromium/Playwright disponible en el sistema. Para `pnpm test`, cree `apps/api/.env.test` a partir de `apps/api/.env.example` con `NODE_ENV=test` y una base `erp_test`.

## Conceptos clave

### Proyecto como núcleo
Una empresa tiene N proyectos. Un proyecto puede no tener venta (etapa de análisis/preventa) o estar asociado a una venta; una venta puede agrupar varios proyectos (lotes). Los módulos satélite (relevamiento, propuesta, precios referenciales, especificaciones, proceso licitatorio) aparecen en la navegación como **pendientes**: no tienen funciones simuladas.

### Permisos
- **Roles globales** (aplican a todo) y **roles por proyecto** (solo en ese proyecto). Un usuario puede ser preventa en un proyecto y coordinador en otro.
- Permisos `modulo.recurso.accion`. Los marcados *solo global* (crear empresas, administrar catálogo, usuarios…) no se otorgan mediante roles de proyecto.
- Quien tiene `core.proyecto.ver` como rol **global** ve todos los proyectos; los demás, solo aquellos de los que son miembros.
- El Administrador tiene siempre todos los permisos. La matriz se edita en *Administración › Roles y permisos*.

### Costo de adquisición (nivel 1: cada bien o servicio)
- Cada componente tiene **N alternativas de adquisición**, incluso con el mismo proveedor (*Catálogo › componente › Ficha y adquisición*). El formulario se organiza en 7 secciones: componente, proveedor, modalidad (distribuidor local, distribuidor extranjero, importación directa, precio de lista), condiciones comerciales e Incoterm, precio bruto con su IVA, costos de importación y nacionalización, y resultado. **No pide crédito fiscal**: se proyecta en el análisis del proyecto.
- **Precio bruto de origen** con su IVA: incluido (se desglosa en base imponible + IVA contenido), adicional (se suma una vez), exento o no gravado. El IVA contenido se conserva para el análisis tributario. La acreditabilidad registrada antes de esta versión se conserva sin cambios.
- **Conceptos adicionales sin límite**: importe manual (con TC, fecha y fuente si es otra moneda), % sobre una base (precio, CIF, valor en aduana, acumulado), fórmula segura (`CIF * 10 / 100`) o informativo. Cada concepto tiene estado estimado, confirmado o descartado, y su propio tratamiento de IVA (el *IVA de importación* es todo IVA).
- **Estimación de importación y nacionalización**: porcentual (sugerida 35 % desde parámetros por modalidad, país, proveedor y rubro, editable) o **importe fijo**. **Nunca** se suma junto con el detalle.
- Resultado calculado por el servidor: precio bruto, base imponible, IVA contenido o adicional, costos de importación y nacionalización y **costo total de adquisición**, con estado confirmado, estimado o pendiente de revisión.
- Los precios anteriores a esta versión se migraron como alternativas **pendientes de revisión**: no se inventan modalidad, Incoterm ni costos adicionales.
- Fórmulas: [`docs/adquisicion/FORMULAS_COSTO_ADQUISICION.md`](docs/adquisicion/FORMULAS_COSTO_ADQUISICION.md) y [`docs/adquisicion/INFORME_ANALISIS_PROYECTADO.md`](docs/adquisicion/INFORME_ANALISIS_PROYECTADO.md). Modelo y migración: [`docs/adquisicion/MODELO_DATOS_Y_MIGRACION.md`](docs/adquisicion/MODELO_DATOS_Y_MIGRACION.md).
- Mejoras del costeo (moneda, crédito, imprevistos, presentación contractual, resumen ejecutivo): [`docs/adquisicion/AUDITORIA_MEJORAS_COSTEO.md`](docs/adquisicion/AUDITORIA_MEJORAS_COSTEO.md) e [`docs/adquisicion/INFORME_MEJORAS_COSTEO.md`](docs/adquisicion/INFORME_MEJORAS_COSTEO.md).

### Planillas de costos (costo de ejecución)
- La planilla registra **solo el costo de ejecución**. La administración, las pólizas, los impuestos y la utilidad pertenecen al **análisis financiero**.
- Moneda de cálculo **USD** y **consolidación en guaraníes línea por línea**: cada costo conserva su moneda original. Las líneas en PYG mantienen su importe exacto; las líneas en USD se convierten con el **tipo de cambio de la versión de planilla** (con su fuente y fecha) y se redondean a 0 decimales. El total en Gs es la suma de las líneas y es el **costo directo que toma el análisis financiero**.
- Visualización por planilla: *moneda de adquisición*, *guaraníes* o *ambas*. El predeterminado se configura en *Maestros › Parámetros*.
- Cada ítem tiene **unidad, presentación y cantidad contractual**. Se propone la combinación predeterminada del **perfil de entidad** del proyecto (DNCP, ITAIPU, PTI/FPTI, BID, PNUD, UNOPS: configurables y pendientes de validación; no traen reglas oficiales). Los cambios manuales se auditan, y una combinación fuera del perfil muestra una advertencia.
- Los ítems se reordenan **arrastrando y soltando** (o con Subir/Bajar); el orden se persiste.
- Al agregar un componente se **elige la alternativa** de adquisición (por defecto, la preferida). La línea guarda una copia congelada de su composición. El IVA contenido de la línea sale de esa composición, no se vuelve a desglosar. Columnas: costo unitario total de adquisición y subtotal (sin crédito ni costo económico, que pertenecen al análisis).
- Las líneas sin alternativa (costo de referencia, servicios por recursos, costos modificados a mano) siguen la regla anterior: **costos con IVA incluido** a la tasa de la línea. Se informan como *pendientes de confirmación*.
- **Calidad del costo** de la planilla: confirmado, estimado y pendiente.
- Estados: Borrador → En revisión → Aprobada → Reemplazada; Anulada (con motivo). Solo el borrador es editable; una planilla aprobada no se modifica (triggers en la BD). Las ediciones exigen la revisión vigente (`If-Match`) para evitar sobrescrituras entre pestañas.
- Las planillas históricas con costos administrativos se conservan intactas (modelo `LEGACY_V1`, de solo lectura); sus nuevas versiones adoptan el modelo de ejecución.
- Snapshot del componente al incorporarlo; cambiar el catálogo no altera planillas existentes.

### Análisis financiero y rentabilidad
- Es **solo a nivel de proyecto** y todo resultado se presenta como **proyección**. No hay rentabilidad por componente.
- **Resumen ejecutivo**:
  - cuatro indicadores: precio de venta bruto, costo total (con desglose), utilidad neta proyectada y efectivo disponible proyectado;
  - una fila compacta: precio neto, IVA a pagar, renta, utilidad deseada y reserva;
  - seis secciones desplegables con fórmulas: costos e imprevistos, formación del precio, IVA y crédito, retenciones e impuestos, rentabilidad y disponibilidad.
- El TC y el costo directo vienen siempre de la versión de planilla. Al cambiar el TC de un borrador de planilla, los análisis en borrador se sincronizan.
- **Crédito fiscal proyectado** según el criterio del escenario:
  - *Automático*: 100 % del IVA contenido (predeterminado).
  - *Conservador*: % general.
  - *Personalizado*: % general con excepciones por rubro.
  - El IVA no acreditable se muestra aparte.
  - Los análisis anteriores conservan su criterio (incluido `SEGUN_COMPONENTES`).
- **Imprevistos**: % manual sobre el costo directo, o **matriz de riesgos** (exposición = probabilidad × impacto; solo suman los riesgos activos). Los métodos no se suman entre sí. El ajuste manual de la reserva exige un motivo. **Costo ajustado = costo directo + reserva**, y es la base del precio.
- Retenciones configurables: IVA (imputada al IVA a pagar), **renta** (imputada al impuesto proyectado), DNCP (recuperable o gasto) y **otras retenciones** (recuperables o definitivas). También otros gastos e impuestos definitivos y deducciones de la renta.
- Cada escenario queda **ligado a una versión de planilla**. Si la planilla se reemplaza o sus costos cambian, el escenario se marca *vinculado a una versión anterior*, conserva sus resultados y permite **proyectar un escenario nuevo** con la versión vigente. Tipos de escenario: base, optimista, pesimista, presupuesto del cliente y **utilidad objetivo**.
- Se crea sobre una planilla (preferentemente aprobada) y **copia** su costo: es inmutable una vez aprobado; los cambios generan una versión nueva (Borrador → Aprobado → Reemplazado, o Anulado).
- Reglas: **PVB = PVN × (1 + IVA)**; **administración interna = PVB × % interno**; **administración externa = PVN × % externo**; pólizas con 6 modalidades (el monto asegurado no es un costo); IVA débito − crédito; impuesto a la renta; las **retenciones recuperables afectan el efectivo disponible, no la utilidad**. Efectivo disponible + importes recuperables = utilidad neta (conciliación).
- Modos: *utilidad deseada* (cálculo inverso con solver numérico: tramo lineal directo y bisección de respaldo, tolerancia y límite de iteraciones; detecta escenarios imposibles) y *presupuesto del cliente* (utilidad resultante, precio mínimo, margen de negociación).
- Porcentajes configurables en tres niveles: predeterminado → proyecto → análisis (historial de cambios). Simulador y comparación de escenarios.
- Fórmulas únicas en `packages/shared/src/finanzas/motor.ts` (decimal.js); el backend persiste resultados, bases y fórmulas utilizadas. Detalle: [`docs/financiero/`](docs/financiero/).

### Gastos indirectos por proyecto
- Sección *Gastos indirectos* del proyecto con cuatro subsecciones: configuración, estimación (oferta), registro real (cierre) y comparación. Configuración general en *Catálogo › Gastos indirectos*.
- Cuatro áreas: administración, legal, preventa e ingeniería, y estructura. Tres métodos: **directo**, **horas** (horas × costo laboral mensual ÷ horas productivas, con snapshot del costo por hora) y **distribución** (cada concepto con su propia política versionada: nunca un único % para todo).
- Desglose tributario por gasto (IVA incluido, discriminado, exento, no gravado, sin comprobante); el crédito reconocido lo decide el criterio del análisis.
- En el análisis: **costo económico base = costo directo + indirectos**; costo ajustado = base + reserva (la reserva conserva su base). Las fórmulas de administración no cambian; una categoría cubierta por la administración se excluye.
- La estimación confirmada nunca se sobrescribe. Desviación = real − estimado. Las posibles duplicaciones exigen revisión antes de confirmar, cerrar o aprobar el análisis.
- El costo laboral es confidencial (`indirectos.costo_laboral.ver`). Roles nuevos: Administración y Legal.
- Detalle: [`docs/indirectos/DIAGNOSTICO_Y_DISENO.md`](docs/indirectos/DIAGNOSTICO_Y_DISENO.md) e [`docs/indirectos/INFORME_IMPLEMENTACION.md`](docs/indirectos/INFORME_IMPLEMENTACION.md).

### Catálogo de recursos, servicios y escenarios de precio
- *Catálogo › Recursos*: recursos humanos (costo laboral mensual ÷ horas productivas = costo por hora), operativos, técnicos/herramientas y materiales (costo unitario por su unidad, o referencia a un componente sin copiar su costo). Costos con vigencias inmutables.
- Los servicios por recursos se componen con recursos del catálogo: costo = Σ cantidad × costo unitario, recalculado ante un nuevo costo vigente. Las composiciones anteriores se conservan y se convierten a mano.
- La planilla admite **líneas de recurso directo** y personalizar la composición copiada de un servicio (cantidades, agregar, quitar y restaurar) sin tocar el catálogo. Avisos de posibles duplicaciones (recurso directo y dentro de un servicio, servicio repetido, mismas horas directas e indirectas).
- **Escenarios de precio**: *precio directo* (predeterminado de los análisis nuevos: el precio se forma sin los indirectos, que luego reducen el resultado) e *integral* (el precio también cubre los indirectos; los análisis existentes quedan así). Cascada: margen de contribución → resultado antes de indirectos → resultado después de indirectos → utilidad neta. Pestaña *Escenarios de precio* con la comparación.
- Deducibilidad para la renta por concepto y por gasto indirecto: un gasto no deducible se suma a la base imponible.
- Detalle: [`docs/recursos/DIAGNOSTICO_Y_DISENO.md`](docs/recursos/DIAGNOSTICO_Y_DISENO.md) e [`docs/recursos/INFORME_IMPLEMENTACION.md`](docs/recursos/INFORME_IMPLEMENTACION.md).

### Trazabilidad histórica de costos
Para cada componente (*Catálogo › componente › Costos históricos*, o *Trazabilidad de costos*):
cuánto costó en cada proyecto y planilla, qué distribuidor lo suministró, qué precio tenía en una fecha dada (historial de precios inmutable), con qué otros componentes se cotizó en el mismo ítem (p. ej. FortiCare), y qué costo quedó en la planilla aprobada. Se apoya en la vista SQL `v_historial_costo_componente`. **El margen de la propuesta comercial** se mostrará cuando exista ese módulo; hoy se indica como pendiente.

### Auditoría
Tabla `auditoria` append-only (trigger): usuario, entidad, acción, valor anterior y nuevo, fecha, IP y user-agent. Registra altas y cambios de proyectos y empresas, cambios de costos, porcentajes y tipo de cambio, aprobaciones, anulaciones, versiones, exportaciones, catálogo, usuarios, roles e ingresos.

## API

Swagger: http://localhost:4000/api/docs (deshabilitado con `NODE_ENV=production` salvo `SWAGGER_PUBLICO=true`). Autenticación por cookies httpOnly (navegador) o `Authorization: Bearer <token de acceso>`. Las solicitudes que modifican datos con cookie requieren la cabecera `X-Requested-With: erp-web` (anti-CSRF). Errores con formato uniforme `{ statusCode, codigo, message, detalles? }`. Opcionales y recomendadas para clientes propios: `If-Match: <revisión>` (control de concurrencia) e `Idempotency-Key` (evita duplicados al reintentar una creación).

## Seguridad: resumen

- Contraseñas con Argon2id; política de 12+ caracteres; contraseña temporal obligatoria de cambiar.
- TOTP obligatorio (ventana ±30 s, códigos de un solo uso), 10 códigos de recuperación con hash.
- Secretos MFA cifrados con AES-256-GCM (clave en variable de entorno); ningún endpoint devuelve hashes ni secretos.
- Sesiones en BD; access token de 15 min y refresh token rotativo de 8 h (cookie httpOnly, SameSite=Strict). Reutilizar un refresh ya rotado revoca la sesión (salvo una gracia de 30 s para pestañas concurrentes).
- Bloqueo progresivo tras 5 fallos (15 min, 30 min, …), límite de intentos por IP en endpoints de autenticación y registro de todos los intentos.
- El administrador puede restablecer MFA y contraseñas, desbloquear y revocar sesiones, sin ver credenciales.
- La web se publica a través de `servidor-seguro.mjs`, que descarta las cabeceras de IP enviadas por el cliente; la API solo confía en proxies listados en `TRUST_PROXY`. Cabeceras CSP y HSTS.
- Ningún usuario puede asignarse a sí mismo roles ni membresías; listados filtrados por visibilidad del proyecto.

## Pendiente / próximos pasos

- Módulos satélite (propuesta comercial, relevamiento, especificaciones, precios referenciales, proceso licitatorio).
- Validar con el área contable el tratamiento de la retención DNCP (configurable: retención o gasto definitivo).
- Probar los contenedores Docker en un host con daemon.
- Reordenamiento de ítems por arrastre (hoy: subir/bajar).
