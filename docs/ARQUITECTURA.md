# ERP de Proyectos, Preventa y Costeo — Fase 1: Arquitectura y modelo de datos

> **Estado:** implementado (fases 1 a 4 y núcleo de las fases 5 y 6). Ver README para instalación y pruebas.
> Esquema de base de datos completo y validado con Prisma: [`apps/api/prisma/schema.prisma`](../apps/api/prisma/schema.prisma).

---

## 0. Análisis del entorno

| Elemento | Encontrado | Consecuencia |
|---|---|---|
| Directorio de trabajo | Vacío, sin repositorio git | Proyecto nuevo, nada que preservar. Se crea `erp-costeo/` como monorepo. |
| Node.js / npm / pnpm | 22.23 / 10.9 / 10.28 | Node 22 LTS como runtime; **pnpm workspaces** para el monorepo. |
| PostgreSQL | 16.15 instalado (clúster detenido) | Se usa para desarrollo y pruebas de integración en este entorno. |
| Docker | CLI 29.9 instalado, **daemon no disponible** en este contenedor | Se entregan `Dockerfile`s y `docker-compose.yml` completos; aquí se verifican con Postgres local. El build de imágenes se valida donde haya daemon. |
| Recursos | 4 CPU, 15 GB RAM | Suficiente para build + pruebas E2E con Playwright (ya preinstalado). |

### Decisiones de negocio confirmadas

1. **Moneda:** los bienes se cotizan normalmente en USD y los servicios en PYG. Cada precio guarda su **moneda original**; la planilla se **calcula íntegramente en USD** usando un **tipo de cambio (PYG/USD) guardado en la propia planilla**. El total en guaraníes es informativo (verificación).
2. **Proyecto ↔ Venta:** una venta puede agrupar **N proyectos** (ej. lotes de una licitación). `proyecto.id_venta` es opcional: sin venta = en análisis/preventa.
3. **Bases de cálculo administrativas:** catálogo **configurable** (`base_calculo`) respaldado por estrategias predefinidas.
4. **Aprobación:** la controla **únicamente el permiso** `costeo.planilla.aprobar` (sin regla de segregación autor/aprobador).
5. **Trazabilidad histórica de costos** (pedido posterior): cada línea guarda costo aplicado, costo de catálogo y fecha; vista `v_historial_costo_componente`; historial de precios inmutable. El margen se incorporará con el módulo Propuesta comercial.

---

## 1. Arquitectura propuesta

```
┌──────────────────────────┐   HTTPS/JSON    ┌──────────────────────────────────┐   Prisma   ┌──────────────┐
│  apps/web  (Next.js 15)  │ ──────────────▶ │  apps/api  (NestJS 11, REST)     │ ─────────▶ │ PostgreSQL 16│
│  React, TS, Tailwind,    │  access JWT +   │  Módulos por dominio, Swagger,   │            │  DECIMAL,    │
│  shadcn/ui, TanStack     │  refresh cookie │  guards de permisos, auditoría,  │            │  FK, índices │
│  Query/Table, RHF + Zod  │ ◀────────────── │  transacciones económicas        │ ◀───────── │  triggers    │
└──────────────────────────┘                 └──────────────────────────────────┘            └──────────────┘
              ▲                                              ▲
              └──────────── packages/shared ─────────────────┘
                 Esquemas Zod (DTO), enums, códigos de permiso,
                 motor de cálculo puro (decimal.js)
```

**Principios**

- **Proyecto como núcleo; módulos satélite independientes.** Cada módulo (costeo, y en el futuro relevamiento, propuesta, precios referenciales, especificaciones, licitación) es un módulo Nest propio con su carpeta, sus tablas con FK a `proyecto`, sus permisos (`<modulo>.*`) y su sección de UI. No se tocan entre sí salvo por servicios públicos explícitos.
- **El backend es la única fuente de verdad económica.** El motor de cálculo es una **función pura** en `packages/shared/costing` (decimal.js, sin floats). El backend la ejecuta dentro de la transacción y persiste el resultado; el frontend usa **la misma función** solo como vista previa instantánea. Así no se duplica la lógica (regla 11) y el importe persistido siempre lo decide el servidor.
- **Next.js como cliente puro** (App Router, sin lógica de negocio en route handlers). La API es independiente y consumible por otros clientes.
- **Validación en dos capas** con el mismo esquema Zod: formulario (UX) y API (`ZodValidationPipe`, autoritativa). Reglas que cruzan tablas, solo en servicios del backend.
- **Errores centralizados:** filtro global que traduce errores de dominio, Zod y Prisma (P2002 único, P2003 FK, P2025 no encontrado) a respuestas `{ statusCode, code, message, details }`.
- **Configuración por entorno:** `.env` (desarrollo), `.env.test`, variables inyectadas en producción; validadas con Zod al arrancar. Nada secreto en el repositorio (`.env.example` sin valores reales).

**Librerías clave:** NestJS 11, Prisma 6, `@nestjs/swagger`, `argon2`, `otplib` (TOTP), `qrcode`, `@nestjs/throttler`, `decimal.js`, `exceljs` (import/export Excel), `papaparse` (CSV), `pdfmake` (PDF server-side), Jest + Supertest; Next.js 15, React 19, Tailwind 4, shadcn/ui, Lucide, TanStack Query 5, **TanStack Table 8** (filtros, orden, paginación servidor, selección), React Hook Form, `next-themes`, `sonner` (toasts), Playwright (E2E).

---

## 2. Diagrama entidad-relación

```mermaid
erDiagram
    EMPRESA ||--o{ PROYECTO : "tiene"
    VENTA |o--o{ PROYECTO : "agrupa (opcional)"
    TIPO_VENTA ||--o{ VENTA : "clasifica"
    ENTIDAD_LICITANTE |o--o{ VENTA : "convoca (solo licitación)"
    USUARIO ||--o{ PROYECTO : "crea / es responsable"

    USUARIO ||--o{ USUARIO_ROL : "rol global"
    ROL ||--o{ USUARIO_ROL : ""
    ROL ||--o{ ROL_PERMISO : ""
    PERMISO ||--o{ ROL_PERMISO : ""
    PROYECTO ||--o{ PROYECTO_USUARIO : "miembros"
    USUARIO ||--o{ PROYECTO_USUARIO : "rol por proyecto"
    ROL ||--o{ PROYECTO_USUARIO : ""
    USUARIO ||--o{ SESION : ""
    USUARIO ||--o{ CODIGO_RECUPERACION : ""
    USUARIO |o--o{ INTENTO_AUTENTICACION : ""

    MARCA |o--o{ COMPONENTE : ""
    UNIDAD_MEDIDA ||--o{ COMPONENTE : ""
    PAIS_PROCEDENCIA |o--o{ COMPONENTE : ""
    DISTRIBUIDOR |o--o{ COMPONENTE : "preferido"
    MONEDA ||--o{ COMPONENTE : ""
    COMPONENTE ||--o{ COMPONENTE_DISTRIBUIDOR : "precio por distribuidor"
    DISTRIBUIDOR ||--o{ COMPONENTE_DISTRIBUIDOR : ""
    COMPONENTE ||--o{ HISTORIAL_PRECIO : ""
    COMPONENTE ||--o{ SERVICIO_RECURSO : "servicio"
    COMPONENTE ||--o{ SERVICIO_RECURSO : "recurso"

    PROYECTO ||--o{ PLANILLA_COSTO : "tiene"
    PLANILLA_COSTO |o--o| PLANILLA_COSTO : "versión anterior"
    PLANILLA_COSTO ||--o{ COSTO_ITEM : ""
    COSTO_ITEM ||--o{ ITEM_COMPONENTE : ""
    COMPONENTE ||--o{ ITEM_COMPONENTE : "origen (snapshot)"
    ITEM_COMPONENTE ||--o{ ITEM_COMPONENTE_RECURSO : "desglose servicio (snapshot)"
    PLANILLA_COSTO ||--o{ COSTO_ADMINISTRATIVO : ""
    BASE_CALCULO |o--o{ COSTO_ADMINISTRATIVO : ""

    USUARIO |o--o{ AUDITORIA : "ejecuta"
```

Tablas de soporte no dibujadas: `moneda` (USD, PYG), `tipo_cambio` (referencia diaria PYG/USD).

### Entidades agregadas a la especificación (y por qué)

| Entidad / campo | Motivo |
|---|---|
| `moneda`, `tipo_cambio`, `planilla.tipo_cambio`, `*.moneda_original` | Decisión 1 (USD + TC por planilla). |
| `componente_distribuidor` | "Un componente puede tener distintos distribuidores y costos": precio vigente por distribuidor; `componente.costo_unitario_referencia` queda como costo general. |
| `historial_precio` | Historial de precios inmutable (Fase 3). |
| `componente.modo_costo` (DIRECTO / POR_RECURSOS) | Servicios con costo directo o calculado por recursos. |
| `item_componente_recurso` | Congela el desglose de un servicio en la planilla, para que cambios futuros en recursos no alteren planillas históricas. |
| `item_componente.codigo_snapshot`, `tipo_snapshot`, `id_distribuidor`, `costo_modificado`, `numero_registro` | Trazabilidad completa y número de deal registration. |
| `base_calculo` | Decisión 3. |
| `codigo_recuperacion`, `sesion`, `intento_autenticacion`, campos MFA y de bloqueo en `usuario` | Requisitos de MFA, revocación de sesiones y anti fuerza bruta. |
| `proyecto.id_responsable` | Filtro "usuario responsable" del dashboard. |
| `planilla.revision` | Bloqueo optimista: evita que dos usuarios se pisen editando el mismo borrador. |

---

## 3. Estructura de carpetas

```
erp-costeo/
├── apps/
│   ├── api/                              # NestJS
│   │   ├── prisma/
│   │   │   ├── schema.prisma
│   │   │   ├── migrations/               # Prisma Migrate (+ SQL manual de CHECK/índices/triggers)
│   │   │   └── seed.ts                   # roles, permisos, tipos de venta, entidades, monedas, unidades, bases, admin
│   │   ├── src/
│   │   │   ├── main.ts / app.module.ts
│   │   │   ├── config/                   # validación de env con Zod
│   │   │   ├── common/                   # filtro de errores, ZodValidationPipe, paginación, decimal, request-context (IP)
│   │   │   ├── prisma/                   # PrismaService + helper de transacciones
│   │   │   ├── modules/
│   │   │   │   ├── auth/                 # login, MFA TOTP, recuperación, sesiones, throttling
│   │   │   │   ├── security/             # usuarios, roles, permisos, PermissionsGuard, resolver de permisos
│   │   │   │   ├── audit/                # AuditService + consulta de historial
│   │   │   │   ├── core/
│   │   │   │   │   ├── empresas/  proyectos/  ventas/  catalogos-venta/
│   │   │   │   ├── catalog/
│   │   │   │   │   ├── componentes/  servicios-recursos/  precios/  marcas/  unidades/
│   │   │   │   │   ├── distribuidores/  paises/  monedas-tc/  import-export/
│   │   │   │   ├── costing/
│   │   │   │   │   ├── planillas/        # ciclo de vida, versionado, duplicado
│   │   │   │   │   ├── items/            # ítems y componentes por ítem, reordenamiento
│   │   │   │   │   ├── admin-costs/      # costos administrativos y bases de cálculo
│   │   │   │   │   ├── calculation/      # orquesta recálculo transaccional (usa motor de shared)
│   │   │   │   │   └── export/           # Excel y PDF
│   │   │   │   ├── dashboard/
│   │   │   │   └── satellites/           # relevamiento/, propuesta/, precios-referenciales/,
│   │   │   │                             # especificaciones/, licitacion/  → solo README + módulo vacío
│   │   └── test/
│   │       ├── unit/                     # cálculo, detección de ciclos, resolución de permisos, MFA
│   │       └── integration/              # contra PostgreSQL real (BD de pruebas aislada)
│   └── web/                              # Next.js (App Router)
│       └── src/
│           ├── app/
│           │   ├── (auth)/login, mfa/setup, mfa/verify
│           │   └── (app)/ dashboard, empresas, proyectos/[id]/{resumen,equipo,costeo/...},
│           │       ventas, catalogo/{componentes,marcas,...}, admin/{usuarios,roles,auditoria},
│           │       modulos-pendientes
│           ├── components/ui (shadcn) · components/layout (sidebar, topbar) · components/data-table
│           ├── features/<dominio>/       # hooks TanStack Query, formularios, columnas de tabla
│           └── lib/                      # cliente API, auth, permisos en UI (solo para ocultar acciones)
├── packages/
│   └── shared/                           # Zod schemas, enums, códigos de permiso, motor de cálculo
├── e2e/                                  # Playwright: flujo completo de criterios de aceptación
├── docker/  docker-compose.yml  docker-compose.test.yml
├── .env.example  README.md  docs/
```

---

## 4. Esquema de base de datos

El esquema completo (31 modelos) está en `apps/api/prisma/schema.prisma`. Puntos clave:

### 4.1 Tipos y precisión
- Importes `NUMERIC(18,4)`, costos unitarios `NUMERIC(18,6)`, cantidades `NUMERIC(14,4)`, porcentajes `NUMERIC(9,6)`, tipo de cambio `NUMERIC(14,4)`, total en PYG `NUMERIC(18,0)`.
- En la aplicación, todo pasa por `decimal.js`; en JSON los importes viajan como **string** (nunca `number`).
- Redondeo: subtotales por línea a 4 decimales (half-up); presentación a 2 en USD y 0 en PYG.

### 4.2 Conversión de moneda en la planilla
- `costo_unitario_snapshot (USD) = costo_unitario_original` si la moneda es USD, o `costo_unitario_original / tipo_cambio` si es PYG.
- Cambiar el TC de un **borrador** reconvierte todas las líneas cuya moneda original es PYG (incluidas las modificadas a mano, cuyo override se guarda en su moneda original) y el desglose de servicios, y recalcula totales en la misma transacción.
- `costo_total_local = costo_total × tipo_cambio` (informativo).

### 4.3 Restricciones que se agregan como SQL en la migración inicial
| Regla | Implementación |
|---|---|
| Servicio requiere `modo_costo`; bien no lo tiene | `CHECK ((tipo_componente='SERVICIO') = (modo_costo IS NOT NULL))` |
| Cantidades > 0, costos ≥ 0, porcentaje 0–100, TC > 0 | `CHECK` en cada tabla |
| `PORCENTAJE` exige porcentaje y base; `MANUAL` exige observaciones | `CHECK` en `costo_administrativo` |
| Un servicio no puede ser su propio recurso | `CHECK (id_servicio <> id_recurso)` |
| Sin ciclos servicio→recurso | Validación DFS en servicio + **trigger** con CTE recursiva como red de seguridad |
| Solo una versión abierta (BORRADOR/EN_REVISION) por serie de planilla | Trigger con bloqueo consultivo por serie (los índices parciales no son representables en Prisma y una migración futura los eliminaría) |
| Solo una versión APROBADA por serie | Mismo trigger |
| Transiciones de estado válidas y versión consecutiva de la misma serie | Trigger |
| Planilla no editable fuera de BORRADOR | Servicio + **trigger** que rechaza UPDATE/DELETE de ítems/componentes/costos admin si la planilla no está en BORRADOR |
| Reordenar ítems sin violar unicidad | Numeración temporal desplazada dentro de la misma transacción |
| Total de línea = cantidad × unitario; totales de planilla cuadran | `CHECK` |
| Búsqueda por código/descripción | `pg_trgm` + índice GIN |
| Auditoría inmutable | Trigger que impide UPDATE/DELETE en `auditoria` e `historial_precio` |

Las FK se crean con `ON DELETE RESTRICT` por defecto (no se borra nada referenciado); solo hay `CASCADE` en hijos de un borrador (componentes de un ítem, desglose de servicio) y en `rol_permiso`.

### 4.4 Borrado
- Catálogos, empresas, proyectos, usuarios, componentes: **solo desactivación** (`estado`).
- Planillas: nunca se borran; se **anulan**.
- Ítems/componentes/costos admin: se pueden eliminar físicamente **solo mientras la planilla es BORRADOR** (aún no es información histórica) y la eliminación queda en auditoría con el valor anterior.

---

## 5. Flujos funcionales

### 5.1 Autenticación con MFA obligatorio
```
Login (email+password, Argon2id)
  ├─ fallo → contador++ ; a los 5 fallos bloqueo progresivo (15 min, 1 h…) ; throttling por IP ; registro en intento_autenticacion
  └─ ok → ¿MFA enrolado?
        ├─ NO  → token de enrolamiento (5 min, solo sirve para /mfa/setup)
        │        → secreto TOTP (cifrado AES-256-GCM) + QR otpauth:// (Google/Microsoft Authenticator)
        │        → verificar primer código → 10 códigos de recuperación (se muestran una vez, se guardan hasheados)
        │        → [si debe_cambiar_password: cambio obligatorio] → sesión
        └─ SÍ  → token de desafío MFA (5 min) → código TOTP (ventana ±1, anti-replay) o código de recuperación
                 → sesión: access JWT 15 min (memoria) + refresh token rotativo 8 h (cookie httpOnly, SameSite=Strict, hash en BD)
```
- **Revocación:** el usuario ve y cierra sus sesiones; el admin revoca todas las de un usuario. Reutilizar un refresh token ya rotado revoca toda la familia (detección de robo).
- **Admin:** crea usuarios con contraseña temporal, **resetea MFA** (borra secreto y códigos → el usuario re-enrola en su próximo login), desbloquea y revoca sesiones. Nunca ve contraseñas ni secretos; la API no expone esos campos en ninguna respuesta.

### 5.2 Resolución de permisos
```
permisos(usuario, proyecto?) =
   si usuario tiene rol ADMINISTRADOR → TODOS
   permisos de sus roles globales
 ∪ permisos de sus roles en ese proyecto (proyecto_usuario)
```
- Endpoints declaran `@RequierePermiso('costeo.planilla.editar')`; el guard obtiene el `id_proyecto` de la ruta (o del recurso: planilla → proyecto) y resuelve con caché por request.
- Visibilidad: con `proyecto.ver_todos` (global) se listan todos los proyectos; sin él, solo aquellos donde el usuario es miembro.
- Códigos `modulo.recurso.accion`; acciones `ver | crear | editar | eliminar | aprobar | administrar`. Ejemplos: `core.empresa.crear`, `core.proyecto.asignar_miembros`, `catalogo.componente.importar`, `costeo.planilla.editar`, `costeo.planilla.modificar_costo`, `costeo.planilla.aprobar`, `costeo.planilla.anular`, `costeo.planilla.exportar`, `seguridad.usuario.administrar`, `auditoria.ver`.

**Matriz inicial propuesta (editable luego desde la UI de roles):**

| Permiso | Ing. preventa | Asesor comercial | Coord. proyecto | Gerencia | Admin |
|---|:-:|:-:|:-:|:-:|:-:|
| Empresas / ventas: ver | ✔ | ✔ | ✔ | ✔ | ✔ |
| Empresas / ventas: crear-editar | | ✔ | ✔ | ✔ | ✔ |
| Proyectos: crear-editar | | ✔ | ✔ | ✔ | ✔ |
| Proyectos: asignar miembros | | | ✔ | ✔ | ✔ |
| Catálogo: ver | ✔ | ✔ | ✔ | ✔ | ✔ |
| Catálogo: crear-editar-importar | ✔ | | ✔ | | ✔ |
| Planillas: ver | ✔ | ✔ | ✔ | ✔ | ✔ |
| Planillas: crear-editar-enviar a revisión | ✔ | | ✔ | | ✔ |
| Planillas: modificar costo unitario manual | ✔ | | ✔ | | ✔ |
| Planillas: aprobar | | | ✔ | ✔ | ✔ |
| Planillas: anular | | | | ✔ | ✔ |
| Planillas: exportar | ✔ | ✔ | ✔ | ✔ | ✔ |
| Dashboard | ✔ | ✔ | ✔ | ✔ | ✔ |
| Auditoría | | | | ✔ | ✔ |
| Usuarios, roles, permisos | | | | | ✔ |

### 5.3 Ciclo de vida de la planilla y versionado
```
            enviar                aprobar
 BORRADOR ─────────▶ EN_REVISION ─────────▶ APROBADA ──(se aprueba una versión posterior)──▶ REEMPLAZADA
    ▲                     │                    │
    └──── devolver ───────┘                    └── nueva versión ──▶ BORRADOR v+1 (copia profunda)
 (cualquiera excepto REEMPLAZADA) ── anular (motivo obligatorio) ──▶ ANULADA
```
- Solo `BORRADOR` es editable. Una planilla aprobada no se modifica: **"Nueva versión"** copia ítems, componentes (con sus snapshots), desglose de servicios y costos admin a `version+1`, enlazada con `id_version_anterior`.
- Al aprobar la v(n), la versión aprobada anterior de la misma serie pasa a `REEMPLAZADA` (misma transacción).
- **Duplicar** crea una serie nueva (`PC-002`, v1) en el mismo u otro proyecto.
- **Planilla activa del proyecto** = última APROBADA; si no hay, la última versión no anulada.

### 5.4 Cálculo (en una transacción, con `SELECT … FOR UPDATE` sobre la planilla)
```
componente.costo_total   = cantidad × costo_unitario_snapshot(USD)
   (servicio POR_RECURSOS: costo_unitario_snapshot = Σ recurso.cantidad × recurso.costo_unitario_usd)
item.costo_total         = Σ componentes            (ítems EXCLUIDOS no suman)
item.registro_oportunidad= NINGUNO | PARCIAL | TOTAL según sus componentes marcados
COSTO_COMPONENTES        = Σ ítems activos
COSTO_GESTIONES          = Σ costos admin GESTION         ┐ se evalúan en este orden;
COSTO_ADMIN_EXTERNO      = Σ costos admin ADMIN_EXTERNO   │ una línea solo puede usar bases
COSTO_ADMIN_INTERNO      = Σ costos admin ADMIN_INTERNO   ┘ que ya estén resueltas (sin circularidad)
COSTO_TOTAL              = suma de los cuatro
COSTO_TOTAL_LOCAL (PYG)  = COSTO_TOTAL × tipo_cambio
```
Línea admin: `PORCENTAJE → monto_base(base) × porcentaje / 100`; `IMPORTE_FIJO` y `MANUAL → importe ingresado`.
Bases semilla: costo de componentes, solo bienes, solo servicios, subtotal con gestiones, subtotal con externos, monto referencial de la venta (convertido a USD) y monto manual. Ej.: una póliza de fiel cumplimiento puede calcularse sobre un "monto manual" igual al monto estimado de la oferta.

Cada mutación recalcula y persiste totales, incrementa `revision` y registra auditoría con valores anterior/nuevo.

### 5.5 Agregar componente a un ítem
Buscador (código, descripción, marca, modelo, distribuidor, tipo) → seleccionar componente → elegir distribuidor (precios de `componente_distribuidor` o costo de referencia) → el backend arma el snapshot (código, descripción, marca, modelo, distribuidor, unidad, moneda/costo original, conversión a USD; si es servicio por recursos, aplana su árbol en `item_componente_recurso`) → recálculo.

### 5.6 Importación de catálogo (Excel/CSV)
Subir archivo → **vista previa con validación por fila** (código duplicado, marca/unidad/distribuidor inexistente, montos inválidos) → opción "crear marcas faltantes" → confirmar → inserción/actualización en **una transacción** (todo o nada) → cada cambio de precio genera `historial_precio`. Plantilla descargable.

---

## 6. Plan de implementación

| Fase | Entregable | Verificación |
|---|---|---|
| **1** (esta) | Arquitectura, ER, esquema, flujos, plan | Validación del usuario |
| **2 · Core + seguridad** | Monorepo, config, Prisma + migración inicial con SQL extra, seed; empresas, proyectos, ventas, tipos de venta, entidades licitantes (8 cargadas), miembros de proyecto; usuarios, roles, permisos, login + MFA TOTP + recuperación + sesiones + bloqueo; layout web (sidebar, topbar, tema claro/oscuro), pantallas CRUD; Swagger | Unit (Argon2, cifrado MFA, TOTP anti-replay, resolver de permisos); integración (CRUD, FK, 401/403, bloqueo por fuerza bruta) |
| **3 · Catálogo** | Componentes (bien/servicio), marcas, unidades, distribuidores, países, precios por distribuidor, historial de precios, recursos de servicio con anti-ciclos, monedas y TC, import/export Excel-CSV | Unit (detección de ciclos, costo por recursos anidado); integración (búsqueda/filtros/paginación, importación con errores, trigger anti-ciclo) |
| **4 · Costeo** | Planillas, versionado, duplicado, ítems, componentes por ítem con snapshot, desglose de servicios, registro de oportunidad, costos admin y bases, recálculo transaccional, flujo de aprobación/anulación, editor tipo hoja de cálculo, exportación Excel y PDF | Unit (motor de cálculo con casos borde, redondeo, conversión PYG→USD); integración (inmutabilidad de aprobadas, nueva versión preserva la anterior, snapshot no cambia al editar catálogo, concurrencia) |
| **5 · Dashboard y auditoría** | KPIs con consultas reales y filtros (empresa, estado, responsable, tipo de venta, entidad, fechas); visor de auditoría por entidad/proyecto/usuario | Integración de cada indicador contra datos sembrados |
| **6 · Pruebas y despliegue** | E2E Playwright de los 21 criterios de aceptación; pruebas de seguridad (permisos por endpoint, cabeceras, rate limit); Dockerfiles multi-stage, `docker-compose` dev/test/prod; README completo | Suite completa en verde; informe de resultados |

Al cerrar cada fase se informa: funcionalidades, archivos, resultado de pruebas, errores encontrados y corregidos, README actualizado.

---

## 7. Supuestos a confirmar (no bloqueantes, fáciles de cambiar)

1. **Estados de proyecto** (`IDENTIFICADO, PREVENTA, PROPUESTA_PRESENTADA, ADJUDICADO, EN_EJECUCION, CERRADO, PERDIDO, CANCELADO`). "En preventa" en el dashboard = `IDENTIFICADO` o `PREVENTA`; "activos" = todos menos `CERRADO, PERDIDO, CANCELADO`.
2. **Estados de venta** (`EN_ANALISIS … CANCELADA`, ver esquema).
3. **Códigos automáticos:** proyecto `PRY-2026-0001`; planilla `PC-001` por proyecto; ítem `001`. ¿Usan ya alguna nomenclatura interna?
4. **Registro de oportunidad** = deal registration ante el fabricante; se guarda un indicador y un número de registro opcional por componente.
5. **Override de costo unitario** en la planilla requiere el permiso `costeo.planilla.modificar_costo` y queda auditado con valor original y nuevo.
6. **Idioma de la interfaz:** español; formato numérico es-PY (separador de miles `.`, decimal `,`).
