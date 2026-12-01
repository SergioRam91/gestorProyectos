# Nexo — ERP de proyectos, preventa y costeo

Plataforma interna para gestionar empresas, proyectos, ventas y licitaciones, el catálogo maestro de bienes y servicios, y **planillas de costos versionadas** con trazabilidad histórica de precios.

| | |
|---|---|
| **Frontend** | Next.js 15 · React 19 · TypeScript · Tailwind CSS 4 · componentes estilo shadcn/ui (Radix) · Lucide · TanStack Query/Table · React Hook Form + Zod |
| **Backend** | NestJS 11 (REST) · Prisma 6 · Zod · Swagger/OpenAPI en `/api/docs` |
| **Base de datos** | PostgreSQL 16 · Prisma Migrate · `NUMERIC` para importes · triggers de integridad |
| **Seguridad** | Argon2id · MFA TOTP obligatorio (AES-256-GCM) · sesiones revocables con refresh rotativo · anti fuerza bruta · permisos globales y por proyecto |

Documentación de diseño: [`docs/ARQUITECTURA.md`](docs/ARQUITECTURA.md) · Capturas de la interfaz: [`e2e/capturas/`](e2e/capturas/)

---

## Estructura

```
apps/api        API NestJS (módulos: auth, security, audit, core, catalog, costing, dashboard, satellites)
apps/api/prisma schema.prisma · migrations/ (3) · seed.ts
apps/web        Next.js (App Router): login MFA, dashboard, empresas, proyectos, ventas, catálogo,
                trazabilidad, editor de planillas, administración
packages/shared Contratos Zod, enums, matriz de permisos y MOTOR DE CÁLCULO (única implementación de las fórmulas)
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

Solo catálogos de referencia, sin datos de ejemplo: monedas (USD, PYG), tipos de venta (licitación, venta privada), las 8 entidades licitantes (DNCP, ITAIPU, PTI, TESAI, BID, UPNP, UNOPS, CONATEL), 34 permisos, 5 roles con su matriz inicial, unidades de medida, países, bases de cálculo y el administrador inicial.

## Docker

```bash
cp .env.example .env   # completar todos los valores
```

```bash
docker compose up -d --build
```

Servicios: `db` (PostgreSQL), `migrar` (migraciones + seed, se ejecuta una vez), `api`, `web` (http://localhost:3000). En producción, publicar la web detrás de HTTPS y dejar `COOKIE_SECURE=true`.

> Los Dockerfiles y el compose se validaron sintácticamente (`docker compose config`), pero el build de imágenes **no pudo ejecutarse** en el entorno donde se desarrolló (sin daemon de Docker). Probar `docker compose up --build` en una máquina con Docker antes del primer despliegue.

## Pruebas

| Suite | Comando | Qué verifica |
|---|---|---|
| Motor de cálculo (11) | `pnpm --filter @erp/shared test` | Fórmulas, redondeo half-up, conversión PYG→USD, bases sin circularidad |
| Integridad de BD (18) | `pnpm --filter @erp/api test` | FK, cardinalidades, CHECK, triggers de versionado, inmutabilidad, anti-ciclos, historial append-only |
| Flujo de API (37) | (incluida en la anterior) | MFA, anti-replay, recuperación, CSRF, refresh rotativo, bloqueo, CRUD, catálogo, costeo, versiones, exportación, permisos, trazabilidad, dashboard, auditoría |
| Aceptación por la interfaz (22 pasos) | `./e2e/ejecutar.sh` | Los 21 criterios de aceptación en un navegador real, con capturas |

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

### Planillas de costos
- Moneda de cálculo **USD**. Cada costo conserva su moneda original; los costos en PYG se convierten con el **tipo de cambio guardado en la planilla** (editable en borrador; al cambiarlo se reconvierten las líneas en PYG). El total en guaraníes es informativo.
- Estados: Borrador → En revisión → Aprobada → Reemplazada; Anulada (con motivo). Solo el borrador es editable; **una planilla aprobada no se modifica**: se genera una nueva versión (copia completa). Al aprobar la v(n), la aprobada anterior pasa a *Reemplazada*. La base de datos impone estas reglas con triggers, aunque se intente modificarla por fuera de la API.
- Al incorporar un componente se guarda un **snapshot** (código, descripción, marca, modelo, distribuidor, unidad, costo original, costo USD, costo de catálogo, fecha). Los servicios por recursos copian su desglose. Cambiar el catálogo no altera planillas existentes.
- Costos administrativos: gestiones (pólizas), administración externa e interna; importe fijo, porcentaje o manual (con justificación). Las bases son configurables y se evalúan en orden (gestiones → externos → internos) para impedir referencias circulares.
- Todos los importes los calcula el **backend** en una transacción con bloqueo de fila, usando `@erp/shared/costing/engine.ts`. El frontend usa la misma función solo para vistas previas.

### Trazabilidad histórica de costos
Para cada componente (*Catálogo › componente › Costos históricos*, o *Trazabilidad de costos*):
cuánto costó en cada proyecto y planilla, qué distribuidor lo suministró, qué precio tenía en una fecha dada (historial de precios inmutable), con qué otros componentes se cotizó en el mismo ítem (p. ej. FortiCare), y qué costo quedó en la planilla aprobada. Se apoya en la vista SQL `v_historial_costo_componente`. **El margen de la propuesta comercial** se mostrará cuando exista ese módulo; hoy se indica como pendiente.

### Auditoría
Tabla `auditoria` append-only (trigger): usuario, entidad, acción, valor anterior y nuevo, fecha, IP y user-agent. Registra altas y cambios de proyectos y empresas, cambios de costos, porcentajes y tipo de cambio, aprobaciones, anulaciones, versiones, exportaciones, catálogo, usuarios, roles e ingresos.

## API

Swagger: http://localhost:4000/api/docs. Autenticación por cookies httpOnly (navegador) o `Authorization: Bearer <token de acceso>`. Las solicitudes que modifican datos con cookie requieren la cabecera `X-Requested-With: erp-web` (anti-CSRF). Errores con formato uniforme `{ statusCode, codigo, message, detalles? }`.

## Seguridad: resumen

- Contraseñas con Argon2id; política de 12+ caracteres; contraseña temporal obligatoria de cambiar.
- TOTP obligatorio (ventana ±30 s, códigos de un solo uso), 10 códigos de recuperación con hash.
- Secretos MFA cifrados con AES-256-GCM (clave en variable de entorno); ningún endpoint devuelve hashes ni secretos.
- Sesiones en BD; access token de 15 min y refresh token rotativo de 8 h (cookie httpOnly, SameSite=Strict). Reutilizar un refresh ya rotado revoca la sesión.
- Bloqueo progresivo tras 5 fallos (15 min, 30 min, …), límite de intentos por IP en endpoints de autenticación y registro de todos los intentos.
- El administrador puede restablecer MFA y contraseñas, desbloquear y revocar sesiones, sin ver credenciales.

## Pendiente / próximos pasos

- Módulos satélite (propuesta comercial con márgenes, relevamiento, especificaciones, precios referenciales, proceso licitatorio).
- Probar los contenedores Docker en un host con daemon.
- Reordenamiento de ítems por arrastre (hoy: subir/bajar).
