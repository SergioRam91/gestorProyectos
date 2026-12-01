-- Extensión para búsqueda por similitud (índices GIN trigram)
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- CreateEnum
CREATE TYPE "EstadoRegistro" AS ENUM ('ACTIVO', 'INACTIVO');

-- CreateEnum
CREATE TYPE "EstadoProyecto" AS ENUM ('IDENTIFICADO', 'PREVENTA', 'PROPUESTA_PRESENTADA', 'ADJUDICADO', 'EN_EJECUCION', 'CERRADO', 'PERDIDO', 'CANCELADO');

-- CreateEnum
CREATE TYPE "PrioridadProyecto" AS ENUM ('BAJA', 'MEDIA', 'ALTA', 'CRITICA');

-- CreateEnum
CREATE TYPE "EstadoVenta" AS ENUM ('EN_ANALISIS', 'PUBLICADA', 'EN_PREPARACION', 'PRESENTADA', 'ADJUDICADA', 'NO_ADJUDICADA', 'DESIERTA', 'CANCELADA');

-- CreateEnum
CREATE TYPE "EstadoUsuario" AS ENUM ('PENDIENTE_MFA', 'ACTIVO', 'BLOQUEADO', 'INACTIVO');

-- CreateEnum
CREATE TYPE "TipoIntentoAuth" AS ENUM ('PASSWORD', 'TOTP', 'CODIGO_RECUPERACION', 'REFRESH');

-- CreateEnum
CREATE TYPE "TipoComponente" AS ENUM ('BIEN', 'SERVICIO');

-- CreateEnum
CREATE TYPE "ModoCostoServicio" AS ENUM ('DIRECTO', 'POR_RECURSOS');

-- CreateEnum
CREATE TYPE "EstadoPlanilla" AS ENUM ('BORRADOR', 'EN_REVISION', 'APROBADA', 'REEMPLAZADA', 'ANULADA');

-- CreateEnum
CREATE TYPE "EstadoItem" AS ENUM ('ACTIVO', 'EXCLUIDO');

-- CreateEnum
CREATE TYPE "RegistroOportunidadItem" AS ENUM ('NINGUNO', 'PARCIAL', 'TOTAL');

-- CreateEnum
CREATE TYPE "CategoriaCostoAdmin" AS ENUM ('GESTION', 'ADMIN_EXTERNO', 'ADMIN_INTERNO');

-- CreateEnum
CREATE TYPE "TipoCalculoAdmin" AS ENUM ('IMPORTE_FIJO', 'PORCENTAJE', 'MANUAL');

-- CreateEnum
CREATE TYPE "EstrategiaBase" AS ENUM ('COSTO_COMPONENTES', 'COSTO_BIENES', 'COSTO_SERVICIOS', 'SUBTOTAL_CON_GESTIONES', 'SUBTOTAL_CON_EXTERNOS', 'MONTO_REFERENCIAL_VENTA', 'MONTO_MANUAL');

-- CreateTable
CREATE TABLE "empresa" (
    "id_empresa" SERIAL NOT NULL,
    "razon_social" VARCHAR(200) NOT NULL,
    "nombre_comercial" VARCHAR(200),
    "ruc" VARCHAR(20) NOT NULL,
    "direccion" VARCHAR(300),
    "telefono" VARCHAR(50),
    "correo" VARCHAR(150),
    "estado" "EstadoRegistro" NOT NULL DEFAULT 'ACTIVO',
    "fecha_creacion" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fecha_actualizacion" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "empresa_pkey" PRIMARY KEY ("id_empresa")
);

-- CreateTable
CREATE TABLE "tipo_venta" (
    "id_tipo_venta" SERIAL NOT NULL,
    "codigo" VARCHAR(30) NOT NULL,
    "nombre" VARCHAR(100) NOT NULL,

    CONSTRAINT "tipo_venta_pkey" PRIMARY KEY ("id_tipo_venta")
);

-- CreateTable
CREATE TABLE "entidad_licitante" (
    "id_entidad" SERIAL NOT NULL,
    "nombre" VARCHAR(150) NOT NULL,
    "estado" "EstadoRegistro" NOT NULL DEFAULT 'ACTIVO',

    CONSTRAINT "entidad_licitante_pkey" PRIMARY KEY ("id_entidad")
);

-- CreateTable
CREATE TABLE "venta" (
    "id_venta" SERIAL NOT NULL,
    "id_tipo_venta" INTEGER NOT NULL,
    "id_entidad" INTEGER,
    "numero_referencia" VARCHAR(80),
    "nombre_proceso" VARCHAR(300) NOT NULL,
    "fecha_publicacion" DATE,
    "fecha_cierre" TIMESTAMPTZ(3),
    "monto_referencial" DECIMAL(18,4),
    "moneda_monto" CHAR(3),
    "estado" "EstadoVenta" NOT NULL DEFAULT 'EN_ANALISIS',
    "observaciones" TEXT,
    "fecha_creacion" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fecha_actualizacion" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "venta_pkey" PRIMARY KEY ("id_venta")
);

-- CreateTable
CREATE TABLE "proyecto" (
    "id_proyecto" SERIAL NOT NULL,
    "id_empresa" INTEGER NOT NULL,
    "id_venta" INTEGER,
    "codigo_proyecto" VARCHAR(30) NOT NULL,
    "nombre" VARCHAR(250) NOT NULL,
    "descripcion" TEXT,
    "fecha_inicio" DATE,
    "fecha_cierre" DATE,
    "estado" "EstadoProyecto" NOT NULL DEFAULT 'IDENTIFICADO',
    "prioridad" "PrioridadProyecto" NOT NULL DEFAULT 'MEDIA',
    "observaciones" TEXT,
    "id_responsable" INTEGER,
    "creado_por" INTEGER NOT NULL,
    "fecha_creacion" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fecha_actualizacion" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "proyecto_pkey" PRIMARY KEY ("id_proyecto")
);

-- CreateTable
CREATE TABLE "usuario" (
    "id_usuario" SERIAL NOT NULL,
    "nombre" VARCHAR(100) NOT NULL,
    "apellido" VARCHAR(100) NOT NULL,
    "email" VARCHAR(150) NOT NULL,
    "password_hash" TEXT NOT NULL,
    "estado" "EstadoUsuario" NOT NULL DEFAULT 'PENDIENTE_MFA',
    "debe_cambiar_password" BOOLEAN NOT NULL DEFAULT true,
    "mfa_secret_cifrado" TEXT,
    "mfa_habilitado" BOOLEAN NOT NULL DEFAULT false,
    "mfa_confirmado_en" TIMESTAMPTZ(3),
    "mfa_ultimo_paso" BIGINT,
    "intentos_fallidos" INTEGER NOT NULL DEFAULT 0,
    "bloqueado_hasta" TIMESTAMPTZ(3),
    "ultimo_acceso" TIMESTAMPTZ(3),
    "fecha_creacion" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fecha_actualizacion" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "usuario_pkey" PRIMARY KEY ("id_usuario")
);

-- CreateTable
CREATE TABLE "rol" (
    "id_rol" SERIAL NOT NULL,
    "codigo" VARCHAR(40) NOT NULL,
    "nombre" VARCHAR(100) NOT NULL,
    "descripcion" TEXT,
    "es_sistema" BOOLEAN NOT NULL DEFAULT false,
    "asignable_global" BOOLEAN NOT NULL DEFAULT true,
    "asignable_proyecto" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "rol_pkey" PRIMARY KEY ("id_rol")
);

-- CreateTable
CREATE TABLE "permiso" (
    "id_permiso" SERIAL NOT NULL,
    "codigo" VARCHAR(80) NOT NULL,
    "descripcion" TEXT NOT NULL,
    "modulo" VARCHAR(40) NOT NULL,
    "solo_global" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "permiso_pkey" PRIMARY KEY ("id_permiso")
);

-- CreateTable
CREATE TABLE "rol_permiso" (
    "id_rol" INTEGER NOT NULL,
    "id_permiso" INTEGER NOT NULL,

    CONSTRAINT "rol_permiso_pkey" PRIMARY KEY ("id_rol","id_permiso")
);

-- CreateTable
CREATE TABLE "usuario_rol" (
    "id_usuario" INTEGER NOT NULL,
    "id_rol" INTEGER NOT NULL,
    "asignado_por" INTEGER,
    "fecha_creacion" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "usuario_rol_pkey" PRIMARY KEY ("id_usuario","id_rol")
);

-- CreateTable
CREATE TABLE "proyecto_usuario" (
    "id_proyecto" INTEGER NOT NULL,
    "id_usuario" INTEGER NOT NULL,
    "id_rol" INTEGER NOT NULL,
    "asignado_por" INTEGER,
    "fecha_creacion" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "proyecto_usuario_pkey" PRIMARY KEY ("id_proyecto","id_usuario","id_rol")
);

-- CreateTable
CREATE TABLE "codigo_recuperacion" (
    "id_codigo" SERIAL NOT NULL,
    "id_usuario" INTEGER NOT NULL,
    "codigo_hash" TEXT NOT NULL,
    "usado_en" TIMESTAMPTZ(3),
    "fecha_creacion" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "codigo_recuperacion_pkey" PRIMARY KEY ("id_codigo")
);

-- CreateTable
CREATE TABLE "sesion" (
    "id_sesion" UUID NOT NULL,
    "id_usuario" INTEGER NOT NULL,
    "refresh_token_hash" TEXT NOT NULL,
    "direccion_ip" VARCHAR(45),
    "user_agent" VARCHAR(300),
    "fecha_creacion" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expira_en" TIMESTAMPTZ(3) NOT NULL,
    "ultimo_uso" TIMESTAMPTZ(3),
    "revocada_en" TIMESTAMPTZ(3),
    "motivo_revocacion" VARCHAR(100),

    CONSTRAINT "sesion_pkey" PRIMARY KEY ("id_sesion")
);

-- CreateTable
CREATE TABLE "intento_autenticacion" (
    "id_intento" BIGSERIAL NOT NULL,
    "id_usuario" INTEGER,
    "email_intento" VARCHAR(150) NOT NULL,
    "tipo" "TipoIntentoAuth" NOT NULL,
    "exito" BOOLEAN NOT NULL,
    "motivo" VARCHAR(100),
    "direccion_ip" VARCHAR(45),
    "user_agent" VARCHAR(300),
    "fecha_hora" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "intento_autenticacion_pkey" PRIMARY KEY ("id_intento")
);

-- CreateTable
CREATE TABLE "moneda" (
    "codigo" CHAR(3) NOT NULL,
    "nombre" VARCHAR(50) NOT NULL,
    "simbolo" VARCHAR(5) NOT NULL,
    "decimales" INTEGER NOT NULL DEFAULT 2,

    CONSTRAINT "moneda_pkey" PRIMARY KEY ("codigo")
);

-- CreateTable
CREATE TABLE "tipo_cambio" (
    "id_tipo_cambio" SERIAL NOT NULL,
    "fecha" DATE NOT NULL,
    "moneda_origen" CHAR(3) NOT NULL,
    "moneda_destino" CHAR(3) NOT NULL,
    "valor" DECIMAL(14,4) NOT NULL,
    "fuente" VARCHAR(100),
    "registrado_por" INTEGER NOT NULL,
    "fecha_creacion" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tipo_cambio_pkey" PRIMARY KEY ("id_tipo_cambio")
);

-- CreateTable
CREATE TABLE "marca" (
    "id_marca" SERIAL NOT NULL,
    "nombre" VARCHAR(100) NOT NULL,
    "estado" "EstadoRegistro" NOT NULL DEFAULT 'ACTIVO',

    CONSTRAINT "marca_pkey" PRIMARY KEY ("id_marca")
);

-- CreateTable
CREATE TABLE "unidad_medida" (
    "id_unidad" SERIAL NOT NULL,
    "nombre" VARCHAR(60) NOT NULL,
    "abreviatura" VARCHAR(15) NOT NULL,

    CONSTRAINT "unidad_medida_pkey" PRIMARY KEY ("id_unidad")
);

-- CreateTable
CREATE TABLE "distribuidor" (
    "id_distribuidor" SERIAL NOT NULL,
    "razon_social" VARCHAR(200) NOT NULL,
    "ruc" VARCHAR(20),
    "contacto" VARCHAR(150),
    "telefono" VARCHAR(50),
    "correo" VARCHAR(150),
    "estado" "EstadoRegistro" NOT NULL DEFAULT 'ACTIVO',

    CONSTRAINT "distribuidor_pkey" PRIMARY KEY ("id_distribuidor")
);

-- CreateTable
CREATE TABLE "pais_procedencia" (
    "id_pais" SERIAL NOT NULL,
    "nombre" VARCHAR(100) NOT NULL,
    "codigo" CHAR(2) NOT NULL,

    CONSTRAINT "pais_procedencia_pkey" PRIMARY KEY ("id_pais")
);

-- CreateTable
CREATE TABLE "componente" (
    "id_componente" SERIAL NOT NULL,
    "codigo_componente" VARCHAR(40) NOT NULL,
    "descripcion" VARCHAR(500) NOT NULL,
    "tipo_componente" "TipoComponente" NOT NULL,
    "modo_costo" "ModoCostoServicio",
    "costo_unitario_referencia" DECIMAL(18,6) NOT NULL DEFAULT 0,
    "moneda_referencia" CHAR(3) NOT NULL DEFAULT 'USD',
    "id_unidad_medida" INTEGER NOT NULL,
    "id_marca" INTEGER,
    "modelo" VARCHAR(150),
    "id_pais_procedencia" INTEGER,
    "id_distribuidor" INTEGER,
    "estado" "EstadoRegistro" NOT NULL DEFAULT 'ACTIVO',
    "fecha_creacion" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fecha_actualizacion" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "componente_pkey" PRIMARY KEY ("id_componente")
);

-- CreateTable
CREATE TABLE "componente_distribuidor" (
    "id_componente_distribuidor" SERIAL NOT NULL,
    "id_componente" INTEGER NOT NULL,
    "id_distribuidor" INTEGER NOT NULL,
    "codigo_proveedor" VARCHAR(60),
    "costo_adquisicion" DECIMAL(18,6) NOT NULL,
    "moneda" CHAR(3) NOT NULL,
    "vigente_desde" DATE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "vigente_hasta" DATE,
    "observaciones" TEXT,
    "estado" "EstadoRegistro" NOT NULL DEFAULT 'ACTIVO',
    "fecha_actualizacion" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "componente_distribuidor_pkey" PRIMARY KEY ("id_componente_distribuidor")
);

-- CreateTable
CREATE TABLE "historial_precio" (
    "id_historial_precio" BIGSERIAL NOT NULL,
    "id_componente" INTEGER NOT NULL,
    "id_distribuidor" INTEGER,
    "costo_anterior" DECIMAL(18,6),
    "costo_nuevo" DECIMAL(18,6) NOT NULL,
    "moneda" CHAR(3) NOT NULL,
    "origen" VARCHAR(30) NOT NULL,
    "id_usuario" INTEGER NOT NULL,
    "fecha_hora" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "historial_precio_pkey" PRIMARY KEY ("id_historial_precio")
);

-- CreateTable
CREATE TABLE "servicio_recurso" (
    "id_servicio_recurso" SERIAL NOT NULL,
    "id_servicio" INTEGER NOT NULL,
    "id_recurso" INTEGER NOT NULL,
    "cantidad" DECIMAL(14,4) NOT NULL,

    CONSTRAINT "servicio_recurso_pkey" PRIMARY KEY ("id_servicio_recurso")
);

-- CreateTable
CREATE TABLE "base_calculo" (
    "id_base_calculo" SERIAL NOT NULL,
    "codigo" VARCHAR(40) NOT NULL,
    "nombre" VARCHAR(120) NOT NULL,
    "descripcion" TEXT,
    "estrategia" "EstrategiaBase" NOT NULL,
    "estado" "EstadoRegistro" NOT NULL DEFAULT 'ACTIVO',

    CONSTRAINT "base_calculo_pkey" PRIMARY KEY ("id_base_calculo")
);

-- CreateTable
CREATE TABLE "planilla_costo" (
    "id_planilla" SERIAL NOT NULL,
    "id_proyecto" INTEGER NOT NULL,
    "codigo_planilla" VARCHAR(30) NOT NULL,
    "nombre" VARCHAR(250) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "id_version_anterior" INTEGER,
    "estado" "EstadoPlanilla" NOT NULL DEFAULT 'BORRADOR',
    "moneda_calculo" CHAR(3) NOT NULL DEFAULT 'USD',
    "tipo_cambio" DECIMAL(14,4) NOT NULL,
    "fecha_tipo_cambio" DATE NOT NULL,
    "costo_componentes" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "costo_gestiones" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "costo_administrativo_externo" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "costo_administrativo_interno" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "costo_total" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "costo_total_local" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "observaciones" TEXT,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "creado_por" INTEGER NOT NULL,
    "fecha_creacion" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fecha_actualizacion" TIMESTAMPTZ(3) NOT NULL,
    "enviado_revision_en" TIMESTAMPTZ(3),
    "aprobado_por" INTEGER,
    "fecha_aprobacion" TIMESTAMPTZ(3),
    "anulado_por" INTEGER,
    "fecha_anulacion" TIMESTAMPTZ(3),
    "motivo_anulacion" TEXT,

    CONSTRAINT "planilla_costo_pkey" PRIMARY KEY ("id_planilla")
);

-- CreateTable
CREATE TABLE "costo_item" (
    "id_item" SERIAL NOT NULL,
    "id_planilla" INTEGER NOT NULL,
    "numero_item" INTEGER NOT NULL,
    "codigo_item" VARCHAR(20) NOT NULL,
    "descripcion" VARCHAR(500) NOT NULL,
    "observaciones" TEXT,
    "registro_oportunidad" "RegistroOportunidadItem" NOT NULL DEFAULT 'NINGUNO',
    "estado" "EstadoItem" NOT NULL DEFAULT 'ACTIVO',
    "costo_total" DECIMAL(18,4) NOT NULL DEFAULT 0,

    CONSTRAINT "costo_item_pkey" PRIMARY KEY ("id_item")
);

-- CreateTable
CREATE TABLE "item_componente" (
    "id_item_componente" SERIAL NOT NULL,
    "id_item" INTEGER NOT NULL,
    "id_componente" INTEGER NOT NULL,
    "orden" INTEGER NOT NULL DEFAULT 1,
    "cantidad" DECIMAL(14,4) NOT NULL,
    "codigo_snapshot" VARCHAR(40) NOT NULL,
    "tipo_snapshot" "TipoComponente" NOT NULL,
    "descripcion_snapshot" VARCHAR(500) NOT NULL,
    "marca_snapshot" VARCHAR(100),
    "modelo_snapshot" VARCHAR(150),
    "id_distribuidor" INTEGER,
    "distribuidor_snapshot" VARCHAR(200),
    "unidad_medida_snapshot" VARCHAR(15) NOT NULL,
    "moneda_original" CHAR(3) NOT NULL,
    "costo_unitario_original" DECIMAL(18,6) NOT NULL,
    "costo_unitario_snapshot" DECIMAL(18,6) NOT NULL,
    "costo_modificado" BOOLEAN NOT NULL DEFAULT false,
    "moneda_catalogo" CHAR(3) NOT NULL,
    "costo_unitario_catalogo" DECIMAL(18,6) NOT NULL,
    "fecha_costo" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "registro_oportunidad" BOOLEAN NOT NULL DEFAULT false,
    "numero_registro" VARCHAR(80),
    "costo_total" DECIMAL(18,4) NOT NULL DEFAULT 0,

    CONSTRAINT "item_componente_pkey" PRIMARY KEY ("id_item_componente")
);

-- CreateTable
CREATE TABLE "item_componente_recurso" (
    "id_item_componente_recurso" SERIAL NOT NULL,
    "id_item_componente" INTEGER NOT NULL,
    "id_recurso" INTEGER NOT NULL,
    "codigo_snapshot" VARCHAR(40) NOT NULL,
    "descripcion_snapshot" VARCHAR(500) NOT NULL,
    "unidad_medida_snapshot" VARCHAR(15) NOT NULL,
    "cantidad" DECIMAL(14,4) NOT NULL,
    "moneda_original" CHAR(3) NOT NULL,
    "costo_unitario_original" DECIMAL(18,6) NOT NULL,
    "costo_unitario_usd" DECIMAL(18,6) NOT NULL,
    "costo_total_usd" DECIMAL(18,4) NOT NULL,

    CONSTRAINT "item_componente_recurso_pkey" PRIMARY KEY ("id_item_componente_recurso")
);

-- CreateTable
CREATE TABLE "costo_administrativo" (
    "id_costo_admin" SERIAL NOT NULL,
    "id_planilla" INTEGER NOT NULL,
    "categoria" "CategoriaCostoAdmin" NOT NULL,
    "orden" INTEGER NOT NULL DEFAULT 1,
    "descripcion" VARCHAR(250) NOT NULL,
    "tipo_calculo" "TipoCalculoAdmin" NOT NULL,
    "porcentaje" DECIMAL(9,6),
    "id_base_calculo" INTEGER,
    "monto_base" DECIMAL(18,4),
    "importe" DECIMAL(18,4) NOT NULL,
    "observaciones" TEXT,

    CONSTRAINT "costo_administrativo_pkey" PRIMARY KEY ("id_costo_admin")
);

-- CreateTable
CREATE TABLE "auditoria" (
    "id_auditoria" BIGSERIAL NOT NULL,
    "id_usuario" INTEGER,
    "entidad" VARCHAR(60) NOT NULL,
    "id_registro" VARCHAR(60) NOT NULL,
    "id_proyecto" INTEGER,
    "accion" VARCHAR(40) NOT NULL,
    "valor_anterior" JSONB,
    "valor_nuevo" JSONB,
    "fecha_hora" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "direccion_ip" VARCHAR(45),
    "user_agent" VARCHAR(300),

    CONSTRAINT "auditoria_pkey" PRIMARY KEY ("id_auditoria")
);

-- CreateIndex
CREATE UNIQUE INDEX "empresa_ruc_key" ON "empresa"("ruc");

-- CreateIndex
CREATE INDEX "empresa_razon_social_idx" ON "empresa"("razon_social");

-- CreateIndex
CREATE UNIQUE INDEX "tipo_venta_codigo_key" ON "tipo_venta"("codigo");

-- CreateIndex
CREATE UNIQUE INDEX "entidad_licitante_nombre_key" ON "entidad_licitante"("nombre");

-- CreateIndex
CREATE INDEX "venta_id_tipo_venta_estado_idx" ON "venta"("id_tipo_venta", "estado");

-- CreateIndex
CREATE UNIQUE INDEX "venta_id_entidad_numero_referencia_key" ON "venta"("id_entidad", "numero_referencia");

-- CreateIndex
CREATE UNIQUE INDEX "proyecto_codigo_proyecto_key" ON "proyecto"("codigo_proyecto");

-- CreateIndex
CREATE INDEX "proyecto_id_empresa_idx" ON "proyecto"("id_empresa");

-- CreateIndex
CREATE INDEX "proyecto_id_venta_idx" ON "proyecto"("id_venta");

-- CreateIndex
CREATE INDEX "proyecto_estado_idx" ON "proyecto"("estado");

-- CreateIndex
CREATE INDEX "proyecto_id_responsable_idx" ON "proyecto"("id_responsable");

-- CreateIndex
CREATE UNIQUE INDEX "usuario_email_key" ON "usuario"("email");

-- CreateIndex
CREATE UNIQUE INDEX "rol_codigo_key" ON "rol"("codigo");

-- CreateIndex
CREATE UNIQUE INDEX "permiso_codigo_key" ON "permiso"("codigo");

-- CreateIndex
CREATE INDEX "permiso_modulo_idx" ON "permiso"("modulo");

-- CreateIndex
CREATE INDEX "proyecto_usuario_id_usuario_idx" ON "proyecto_usuario"("id_usuario");

-- CreateIndex
CREATE INDEX "codigo_recuperacion_id_usuario_idx" ON "codigo_recuperacion"("id_usuario");

-- CreateIndex
CREATE UNIQUE INDEX "sesion_refresh_token_hash_key" ON "sesion"("refresh_token_hash");

-- CreateIndex
CREATE INDEX "sesion_id_usuario_revocada_en_idx" ON "sesion"("id_usuario", "revocada_en");

-- CreateIndex
CREATE INDEX "intento_autenticacion_id_usuario_fecha_hora_idx" ON "intento_autenticacion"("id_usuario", "fecha_hora");

-- CreateIndex
CREATE INDEX "intento_autenticacion_direccion_ip_fecha_hora_idx" ON "intento_autenticacion"("direccion_ip", "fecha_hora");

-- CreateIndex
CREATE UNIQUE INDEX "tipo_cambio_fecha_moneda_origen_moneda_destino_key" ON "tipo_cambio"("fecha", "moneda_origen", "moneda_destino");

-- CreateIndex
CREATE UNIQUE INDEX "marca_nombre_key" ON "marca"("nombre");

-- CreateIndex
CREATE UNIQUE INDEX "unidad_medida_nombre_key" ON "unidad_medida"("nombre");

-- CreateIndex
CREATE UNIQUE INDEX "unidad_medida_abreviatura_key" ON "unidad_medida"("abreviatura");

-- CreateIndex
CREATE UNIQUE INDEX "distribuidor_ruc_key" ON "distribuidor"("ruc");

-- CreateIndex
CREATE UNIQUE INDEX "pais_procedencia_nombre_key" ON "pais_procedencia"("nombre");

-- CreateIndex
CREATE UNIQUE INDEX "pais_procedencia_codigo_key" ON "pais_procedencia"("codigo");

-- CreateIndex
CREATE UNIQUE INDEX "componente_codigo_componente_key" ON "componente"("codigo_componente");

-- CreateIndex
CREATE INDEX "componente_tipo_componente_estado_idx" ON "componente"("tipo_componente", "estado");

-- CreateIndex
CREATE INDEX "componente_id_marca_idx" ON "componente"("id_marca");

-- CreateIndex
CREATE INDEX "componente_id_distribuidor_idx" ON "componente"("id_distribuidor");

-- CreateIndex
CREATE INDEX "componente_modelo_idx" ON "componente"("modelo");

-- CreateIndex
CREATE INDEX "idx_componente_descripcion_trgm" ON "componente" USING GIN ("descripcion" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "idx_componente_codigo_trgm" ON "componente" USING GIN ("codigo_componente" gin_trgm_ops);

-- CreateIndex
CREATE UNIQUE INDEX "componente_distribuidor_id_componente_id_distribuidor_key" ON "componente_distribuidor"("id_componente", "id_distribuidor");

-- CreateIndex
CREATE INDEX "historial_precio_id_componente_fecha_hora_idx" ON "historial_precio"("id_componente", "fecha_hora");

-- CreateIndex
CREATE INDEX "servicio_recurso_id_recurso_idx" ON "servicio_recurso"("id_recurso");

-- CreateIndex
CREATE UNIQUE INDEX "servicio_recurso_id_servicio_id_recurso_key" ON "servicio_recurso"("id_servicio", "id_recurso");

-- CreateIndex
CREATE UNIQUE INDEX "base_calculo_codigo_key" ON "base_calculo"("codigo");

-- CreateIndex
CREATE UNIQUE INDEX "planilla_costo_id_version_anterior_key" ON "planilla_costo"("id_version_anterior");

-- CreateIndex
CREATE INDEX "planilla_costo_id_proyecto_estado_idx" ON "planilla_costo"("id_proyecto", "estado");

-- CreateIndex
CREATE INDEX "planilla_costo_estado_idx" ON "planilla_costo"("estado");

-- CreateIndex
CREATE UNIQUE INDEX "planilla_costo_id_proyecto_codigo_planilla_version_key" ON "planilla_costo"("id_proyecto", "codigo_planilla", "version");

-- CreateIndex
CREATE UNIQUE INDEX "costo_item_id_planilla_codigo_item_key" ON "costo_item"("id_planilla", "codigo_item");

-- CreateIndex
CREATE UNIQUE INDEX "costo_item_id_planilla_numero_item_key" ON "costo_item"("id_planilla", "numero_item");

-- CreateIndex
CREATE INDEX "item_componente_id_item_idx" ON "item_componente"("id_item");

-- CreateIndex
CREATE INDEX "item_componente_id_componente_idx" ON "item_componente"("id_componente");

-- CreateIndex
CREATE INDEX "costo_administrativo_id_planilla_categoria_idx" ON "costo_administrativo"("id_planilla", "categoria");

-- CreateIndex
CREATE INDEX "auditoria_entidad_id_registro_idx" ON "auditoria"("entidad", "id_registro");

-- CreateIndex
CREATE INDEX "auditoria_id_proyecto_fecha_hora_idx" ON "auditoria"("id_proyecto", "fecha_hora");

-- CreateIndex
CREATE INDEX "auditoria_id_usuario_fecha_hora_idx" ON "auditoria"("id_usuario", "fecha_hora");

-- AddForeignKey
ALTER TABLE "venta" ADD CONSTRAINT "venta_id_tipo_venta_fkey" FOREIGN KEY ("id_tipo_venta") REFERENCES "tipo_venta"("id_tipo_venta") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "venta" ADD CONSTRAINT "venta_id_entidad_fkey" FOREIGN KEY ("id_entidad") REFERENCES "entidad_licitante"("id_entidad") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "venta" ADD CONSTRAINT "venta_moneda_monto_fkey" FOREIGN KEY ("moneda_monto") REFERENCES "moneda"("codigo") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "proyecto" ADD CONSTRAINT "proyecto_id_empresa_fkey" FOREIGN KEY ("id_empresa") REFERENCES "empresa"("id_empresa") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "proyecto" ADD CONSTRAINT "proyecto_id_venta_fkey" FOREIGN KEY ("id_venta") REFERENCES "venta"("id_venta") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "proyecto" ADD CONSTRAINT "proyecto_id_responsable_fkey" FOREIGN KEY ("id_responsable") REFERENCES "usuario"("id_usuario") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "proyecto" ADD CONSTRAINT "proyecto_creado_por_fkey" FOREIGN KEY ("creado_por") REFERENCES "usuario"("id_usuario") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rol_permiso" ADD CONSTRAINT "rol_permiso_id_rol_fkey" FOREIGN KEY ("id_rol") REFERENCES "rol"("id_rol") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rol_permiso" ADD CONSTRAINT "rol_permiso_id_permiso_fkey" FOREIGN KEY ("id_permiso") REFERENCES "permiso"("id_permiso") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usuario_rol" ADD CONSTRAINT "usuario_rol_id_usuario_fkey" FOREIGN KEY ("id_usuario") REFERENCES "usuario"("id_usuario") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usuario_rol" ADD CONSTRAINT "usuario_rol_id_rol_fkey" FOREIGN KEY ("id_rol") REFERENCES "rol"("id_rol") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "proyecto_usuario" ADD CONSTRAINT "proyecto_usuario_id_proyecto_fkey" FOREIGN KEY ("id_proyecto") REFERENCES "proyecto"("id_proyecto") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "proyecto_usuario" ADD CONSTRAINT "proyecto_usuario_id_usuario_fkey" FOREIGN KEY ("id_usuario") REFERENCES "usuario"("id_usuario") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "proyecto_usuario" ADD CONSTRAINT "proyecto_usuario_id_rol_fkey" FOREIGN KEY ("id_rol") REFERENCES "rol"("id_rol") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "codigo_recuperacion" ADD CONSTRAINT "codigo_recuperacion_id_usuario_fkey" FOREIGN KEY ("id_usuario") REFERENCES "usuario"("id_usuario") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sesion" ADD CONSTRAINT "sesion_id_usuario_fkey" FOREIGN KEY ("id_usuario") REFERENCES "usuario"("id_usuario") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "intento_autenticacion" ADD CONSTRAINT "intento_autenticacion_id_usuario_fkey" FOREIGN KEY ("id_usuario") REFERENCES "usuario"("id_usuario") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "componente" ADD CONSTRAINT "componente_moneda_referencia_fkey" FOREIGN KEY ("moneda_referencia") REFERENCES "moneda"("codigo") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "componente" ADD CONSTRAINT "componente_id_unidad_medida_fkey" FOREIGN KEY ("id_unidad_medida") REFERENCES "unidad_medida"("id_unidad") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "componente" ADD CONSTRAINT "componente_id_marca_fkey" FOREIGN KEY ("id_marca") REFERENCES "marca"("id_marca") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "componente" ADD CONSTRAINT "componente_id_pais_procedencia_fkey" FOREIGN KEY ("id_pais_procedencia") REFERENCES "pais_procedencia"("id_pais") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "componente" ADD CONSTRAINT "componente_id_distribuidor_fkey" FOREIGN KEY ("id_distribuidor") REFERENCES "distribuidor"("id_distribuidor") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "componente_distribuidor" ADD CONSTRAINT "componente_distribuidor_id_componente_fkey" FOREIGN KEY ("id_componente") REFERENCES "componente"("id_componente") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "componente_distribuidor" ADD CONSTRAINT "componente_distribuidor_id_distribuidor_fkey" FOREIGN KEY ("id_distribuidor") REFERENCES "distribuidor"("id_distribuidor") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "componente_distribuidor" ADD CONSTRAINT "componente_distribuidor_moneda_fkey" FOREIGN KEY ("moneda") REFERENCES "moneda"("codigo") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "historial_precio" ADD CONSTRAINT "historial_precio_id_componente_fkey" FOREIGN KEY ("id_componente") REFERENCES "componente"("id_componente") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "historial_precio" ADD CONSTRAINT "historial_precio_id_distribuidor_fkey" FOREIGN KEY ("id_distribuidor") REFERENCES "distribuidor"("id_distribuidor") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "historial_precio" ADD CONSTRAINT "historial_precio_moneda_fkey" FOREIGN KEY ("moneda") REFERENCES "moneda"("codigo") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "historial_precio" ADD CONSTRAINT "historial_precio_id_usuario_fkey" FOREIGN KEY ("id_usuario") REFERENCES "usuario"("id_usuario") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "servicio_recurso" ADD CONSTRAINT "servicio_recurso_id_servicio_fkey" FOREIGN KEY ("id_servicio") REFERENCES "componente"("id_componente") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "servicio_recurso" ADD CONSTRAINT "servicio_recurso_id_recurso_fkey" FOREIGN KEY ("id_recurso") REFERENCES "componente"("id_componente") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "planilla_costo" ADD CONSTRAINT "planilla_costo_id_proyecto_fkey" FOREIGN KEY ("id_proyecto") REFERENCES "proyecto"("id_proyecto") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "planilla_costo" ADD CONSTRAINT "planilla_costo_id_version_anterior_fkey" FOREIGN KEY ("id_version_anterior") REFERENCES "planilla_costo"("id_planilla") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "planilla_costo" ADD CONSTRAINT "planilla_costo_creado_por_fkey" FOREIGN KEY ("creado_por") REFERENCES "usuario"("id_usuario") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "planilla_costo" ADD CONSTRAINT "planilla_costo_aprobado_por_fkey" FOREIGN KEY ("aprobado_por") REFERENCES "usuario"("id_usuario") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "planilla_costo" ADD CONSTRAINT "planilla_costo_anulado_por_fkey" FOREIGN KEY ("anulado_por") REFERENCES "usuario"("id_usuario") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "costo_item" ADD CONSTRAINT "costo_item_id_planilla_fkey" FOREIGN KEY ("id_planilla") REFERENCES "planilla_costo"("id_planilla") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_componente" ADD CONSTRAINT "item_componente_id_item_fkey" FOREIGN KEY ("id_item") REFERENCES "costo_item"("id_item") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_componente" ADD CONSTRAINT "item_componente_id_componente_fkey" FOREIGN KEY ("id_componente") REFERENCES "componente"("id_componente") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_componente" ADD CONSTRAINT "item_componente_id_distribuidor_fkey" FOREIGN KEY ("id_distribuidor") REFERENCES "distribuidor"("id_distribuidor") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_componente_recurso" ADD CONSTRAINT "item_componente_recurso_id_item_componente_fkey" FOREIGN KEY ("id_item_componente") REFERENCES "item_componente"("id_item_componente") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_componente_recurso" ADD CONSTRAINT "item_componente_recurso_id_recurso_fkey" FOREIGN KEY ("id_recurso") REFERENCES "componente"("id_componente") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "costo_administrativo" ADD CONSTRAINT "costo_administrativo_id_planilla_fkey" FOREIGN KEY ("id_planilla") REFERENCES "planilla_costo"("id_planilla") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "costo_administrativo" ADD CONSTRAINT "costo_administrativo_id_base_calculo_fkey" FOREIGN KEY ("id_base_calculo") REFERENCES "base_calculo"("id_base_calculo") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auditoria" ADD CONSTRAINT "auditoria_id_usuario_fkey" FOREIGN KEY ("id_usuario") REFERENCES "usuario"("id_usuario") ON DELETE SET NULL ON UPDATE CASCADE;
