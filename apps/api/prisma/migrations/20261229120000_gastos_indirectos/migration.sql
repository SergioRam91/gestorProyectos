-- Módulo de gastos indirectos por proyecto (no destructiva: solo agrega tablas, columnas con valor por defecto, reglas y datos de referencia).
-- Diseño: docs/indirectos/DIAGNOSTICO_Y_DISENO.md

-- CreateEnum
CREATE TYPE "AreaIndirecto" AS ENUM ('ADMINISTRACION', 'LEGAL', 'PREVENTA_INGENIERIA', 'ESTRUCTURA');

-- CreateEnum
CREATE TYPE "CoberturaAdministracion" AS ENUM ('NINGUNA', 'INTERNA', 'EXTERNA');

-- CreateEnum
CREATE TYPE "MetodoAsignacionIndirecto" AS ENUM ('DIRECTO', 'HORAS', 'DISTRIBUCION');

-- CreateEnum
CREATE TYPE "TipoGastoIndirecto" AS ENUM ('ESPECIFICO', 'GENERAL');

-- CreateEnum
CREATE TYPE "BaseDistribucionIndirecto" AS ENUM ('POOL_PERIODO', 'COSTO_DIRECTO', 'COSTO_HORAS', 'PRECIO_VENTA_NETO', 'VOLUMEN_PROYECTOS', 'IMPORTE_FIJO', 'MANUAL');

-- CreateEnum
CREATE TYPE "CondicionTributariaIndirecto" AS ENUM ('IVA_INCLUIDO', 'IVA_DISCRIMINADO', 'EXENTO', 'NO_GRAVADO', 'SIN_COMPROBANTE', 'OTRO');

-- CreateEnum
CREATE TYPE "OrigenGastoIndirecto" AS ENUM ('ESTIMADO', 'NO_PREVISTO');

-- CreateEnum
CREATE TYPE "EstadoGastoIndirecto" AS ENUM ('ESTIMADO', 'CONFIRMADO', 'EJECUTADO', 'NO_EJECUTADO', 'CANCELADO');

-- CreateEnum
CREATE TYPE "RevisionDuplicado" AS ENUM ('NINGUNA', 'PENDIENTE', 'REVISADA');

-- CreateEnum
CREATE TYPE "EstadoPoliticaDistribucion" AS ENUM ('BORRADOR', 'APROBADA', 'REEMPLAZADA');

-- CreateEnum
CREATE TYPE "EstadoCierreIndirectos" AS ENUM ('ABIERTO', 'CERRADO');

-- CreateEnum
CREATE TYPE "EtapaGastoIndirecto" AS ENUM ('ESTIMACION', 'REAL');

-- AlterTable
ALTER TABLE "resultado_financiero" ADD COLUMN     "credito_indirectos" DECIMAL(20,4) NOT NULL DEFAULT 0,
ADD COLUMN     "gastos_indirectos" DECIMAL(20,4) NOT NULL DEFAULT 0,
ADD COLUMN     "iva_indirectos" DECIMAL(20,4) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "indirecto_categoria" (
    "id_categoria" SERIAL NOT NULL,
    "codigo" VARCHAR(30) NOT NULL,
    "nombre" VARCHAR(150) NOT NULL,
    "area" "AreaIndirecto" NOT NULL,
    "cobertura" "CoberturaAdministracion" NOT NULL DEFAULT 'NINGUNA',
    "descripcion" VARCHAR(1000),
    "orden" INTEGER NOT NULL DEFAULT 1,
    "estado" "EstadoRegistro" NOT NULL DEFAULT 'ACTIVO',
    "fecha_creacion" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fecha_actualizacion" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "indirecto_categoria_pkey" PRIMARY KEY ("id_categoria")
);

-- CreateTable
CREATE TABLE "indirecto_concepto" (
    "id_concepto" SERIAL NOT NULL,
    "id_categoria" INTEGER NOT NULL,
    "codigo" VARCHAR(30) NOT NULL,
    "nombre" VARCHAR(200) NOT NULL,
    "metodo" "MetodoAsignacionIndirecto" NOT NULL,
    "tipo_gasto" "TipoGastoIndirecto" NOT NULL DEFAULT 'ESPECIFICO',
    "condicion_defecto" "CondicionTributariaIndirecto" NOT NULL DEFAULT 'IVA_INCLUIDO',
    "tasa_iva_defecto" DECIMAL(9,6),
    "descripcion" VARCHAR(1000),
    "orden" INTEGER NOT NULL DEFAULT 1,
    "estado" "EstadoRegistro" NOT NULL DEFAULT 'ACTIVO',
    "fecha_creacion" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fecha_actualizacion" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "indirecto_concepto_pkey" PRIMARY KEY ("id_concepto")
);

-- CreateTable
CREATE TABLE "departamento" (
    "id_departamento" SERIAL NOT NULL,
    "codigo" VARCHAR(30) NOT NULL,
    "nombre" VARCHAR(150) NOT NULL,
    "estado" "EstadoRegistro" NOT NULL DEFAULT 'ACTIVO',
    "fecha_creacion" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fecha_actualizacion" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "departamento_pkey" PRIMARY KEY ("id_departamento")
);

-- CreateTable
CREATE TABLE "recurso_interno" (
    "id_recurso" SERIAL NOT NULL,
    "nombre" VARCHAR(200) NOT NULL,
    "puesto" VARCHAR(150),
    "id_departamento" INTEGER,
    "id_categoria" INTEGER,
    "id_componente" INTEGER,
    "estado" "EstadoRegistro" NOT NULL DEFAULT 'ACTIVO',
    "observaciones" VARCHAR(1000),
    "creado_por" INTEGER NOT NULL,
    "fecha_creacion" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fecha_actualizacion" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "recurso_interno_pkey" PRIMARY KEY ("id_recurso")
);

-- CreateTable
CREATE TABLE "recurso_costo" (
    "id_recurso_costo" SERIAL NOT NULL,
    "id_recurso" INTEGER NOT NULL,
    "vigente_desde" DATE NOT NULL,
    "vigente_hasta" DATE,
    "moneda" CHAR(3) NOT NULL DEFAULT 'PYG',
    "costo_laboral_mensual" DECIMAL(20,4) NOT NULL,
    "desglose" JSONB,
    "horas_productivas" DECIMAL(9,2) NOT NULL,
    "costo_hora" DECIMAL(20,6) NOT NULL,
    "observaciones" VARCHAR(1000),
    "registrado_por" INTEGER NOT NULL,
    "fecha_registro" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recurso_costo_pkey" PRIMARY KEY ("id_recurso_costo")
);

-- CreateTable
CREATE TABLE "politica_distribucion" (
    "id_politica" SERIAL NOT NULL,
    "id_concepto" INTEGER NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "base" "BaseDistribucionIndirecto" NOT NULL,
    "porcentaje" DECIMAL(9,6),
    "monto_pool" DECIMAL(20,4),
    "volumen_total" DECIMAL(20,4),
    "importe" DECIMAL(20,4),
    "moneda" CHAR(3) NOT NULL DEFAULT 'PYG',
    "vigente_desde" DATE NOT NULL,
    "vigente_hasta" DATE,
    "descripcion" VARCHAR(2000) NOT NULL,
    "documento_sustento" VARCHAR(500),
    "estado" "EstadoPoliticaDistribucion" NOT NULL DEFAULT 'BORRADOR',
    "id_version_anterior" INTEGER,
    "creado_por" INTEGER NOT NULL,
    "fecha_creacion" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "aprobado_por" INTEGER,
    "fecha_aprobacion" TIMESTAMPTZ(3),

    CONSTRAINT "politica_distribucion_pkey" PRIMARY KEY ("id_politica")
);

-- CreateTable
CREATE TABLE "gasto_indirecto" (
    "id_gasto" SERIAL NOT NULL,
    "id_proyecto" INTEGER NOT NULL,
    "id_categoria" INTEGER NOT NULL,
    "id_concepto" INTEGER NOT NULL,
    "metodo" "MetodoAsignacionIndirecto" NOT NULL,
    "descripcion" VARCHAR(500) NOT NULL,
    "proveedor" VARCHAR(200),
    "responsable" VARCHAR(200),
    "origen" "OrigenGastoIndirecto" NOT NULL DEFAULT 'ESTIMADO',
    "estado" "EstadoGastoIndirecto" NOT NULL DEFAULT 'ESTIMADO',
    "moneda" CHAR(3) NOT NULL DEFAULT 'PYG',
    "condicion_tributaria" "CondicionTributariaIndirecto" NOT NULL,
    "tasa_iva" DECIMAL(9,6),
    "porcentaje_acreditable" DECIMAL(9,6),
    "id_planilla_costo" INTEGER,
    "est_cantidad" DECIMAL(20,4),
    "est_precio_unitario" DECIMAL(20,4),
    "est_monto" DECIMAL(20,4),
    "est_importe" DECIMAL(20,4) NOT NULL DEFAULT 0,
    "est_base_imponible" DECIMAL(20,4) NOT NULL DEFAULT 0,
    "est_iva" DECIMAL(20,4) NOT NULL DEFAULT 0,
    "est_credito_potencial" DECIMAL(20,4) NOT NULL DEFAULT 0,
    "est_credito_gasto" DECIMAL(20,4) NOT NULL DEFAULT 0,
    "est_tipo_cambio" DECIMAL(14,4),
    "id_politica" INTEGER,
    "dist_base" "BaseDistribucionIndirecto",
    "dist_porcentaje" DECIMAL(9,6),
    "dist_monto_pool" DECIMAL(20,4),
    "dist_volumen_total" DECIMAL(20,4),
    "dist_monto_base" DECIMAL(20,4),
    "real_cantidad" DECIMAL(20,4),
    "real_precio_unitario" DECIMAL(20,4),
    "real_monto" DECIMAL(20,4),
    "real_importe" DECIMAL(20,4),
    "real_base_imponible" DECIMAL(20,4),
    "real_iva" DECIMAL(20,4),
    "real_credito_potencial" DECIMAL(20,4),
    "real_tipo_cambio" DECIMAL(14,4),
    "real_fecha" DATE,
    "real_registrado_por" INTEGER,
    "real_fecha_registro" TIMESTAMPTZ(3),
    "justificacion" VARCHAR(2000),
    "revision_duplicado" "RevisionDuplicado" NOT NULL DEFAULT 'NINGUNA',
    "motivo_duplicado" VARCHAR(1000),
    "revision_comentario" VARCHAR(2000),
    "revisado_por" INTEGER,
    "fecha_revision" TIMESTAMPTZ(3),
    "observaciones" VARCHAR(2000),
    "orden" INTEGER NOT NULL DEFAULT 1,
    "version" INTEGER NOT NULL DEFAULT 0,
    "creado_por" INTEGER NOT NULL,
    "fecha_creacion" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_por" INTEGER,
    "fecha_actualizacion" TIMESTAMPTZ(3) NOT NULL,
    "confirmado_por" INTEGER,
    "fecha_confirmacion" TIMESTAMPTZ(3),

    CONSTRAINT "gasto_indirecto_pkey" PRIMARY KEY ("id_gasto")
);

-- CreateTable
CREATE TABLE "gasto_indirecto_hora" (
    "id_gasto_hora" SERIAL NOT NULL,
    "id_gasto" INTEGER NOT NULL,
    "id_recurso" INTEGER NOT NULL,
    "actividad" VARCHAR(300) NOT NULL,
    "horas_estimadas" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "costo_hora_estimado" DECIMAL(20,6) NOT NULL,
    "id_costo_estimado" INTEGER NOT NULL,
    "horas_reales" DECIMAL(12,2),
    "costo_hora_real" DECIMAL(20,6),
    "id_costo_real" INTEGER,
    "orden" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "gasto_indirecto_hora_pkey" PRIMARY KEY ("id_gasto_hora")
);

-- CreateTable
CREATE TABLE "gasto_indirecto_documento" (
    "id_documento" SERIAL NOT NULL,
    "id_gasto" INTEGER NOT NULL,
    "etapa" "EtapaGastoIndirecto" NOT NULL,
    "tipo" VARCHAR(60) NOT NULL,
    "numero" VARCHAR(60),
    "fecha" DATE,
    "nombre_archivo" VARCHAR(255) NOT NULL,
    "tipo_mime" VARCHAR(100) NOT NULL,
    "tamano" INTEGER NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "contenido" BYTEA NOT NULL,
    "subido_por" INTEGER NOT NULL,
    "fecha_subida" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gasto_indirecto_documento_pkey" PRIMARY KEY ("id_documento")
);

-- CreateTable
CREATE TABLE "indirectos_cierre" (
    "id_cierre" SERIAL NOT NULL,
    "id_proyecto" INTEGER NOT NULL,
    "estado" "EstadoCierreIndirectos" NOT NULL DEFAULT 'ABIERTO',
    "totales" JSONB,
    "cerrado_por" INTEGER,
    "fecha_cierre" TIMESTAMPTZ(3),
    "reabierto_por" INTEGER,
    "fecha_reapertura" TIMESTAMPTZ(3),
    "motivo_reapertura" VARCHAR(1000),

    CONSTRAINT "indirectos_cierre_pkey" PRIMARY KEY ("id_cierre")
);

-- CreateIndex
CREATE UNIQUE INDEX "indirecto_categoria_codigo_key" ON "indirecto_categoria"("codigo");

-- CreateIndex
CREATE UNIQUE INDEX "indirecto_concepto_codigo_key" ON "indirecto_concepto"("codigo");

-- CreateIndex
CREATE INDEX "indirecto_concepto_id_categoria_idx" ON "indirecto_concepto"("id_categoria");

-- CreateIndex
CREATE UNIQUE INDEX "departamento_codigo_key" ON "departamento"("codigo");

-- CreateIndex
CREATE INDEX "recurso_interno_id_departamento_idx" ON "recurso_interno"("id_departamento");

-- CreateIndex
CREATE INDEX "recurso_interno_id_componente_idx" ON "recurso_interno"("id_componente");

-- CreateIndex
CREATE INDEX "recurso_costo_id_recurso_vigente_desde_idx" ON "recurso_costo"("id_recurso", "vigente_desde");

-- CreateIndex
CREATE UNIQUE INDEX "politica_distribucion_id_version_anterior_key" ON "politica_distribucion"("id_version_anterior");

-- CreateIndex
CREATE UNIQUE INDEX "politica_distribucion_id_concepto_version_key" ON "politica_distribucion"("id_concepto", "version");

-- CreateIndex
CREATE INDEX "gasto_indirecto_id_proyecto_estado_idx" ON "gasto_indirecto"("id_proyecto", "estado");

-- CreateIndex
CREATE INDEX "gasto_indirecto_id_categoria_idx" ON "gasto_indirecto"("id_categoria");

-- CreateIndex
CREATE INDEX "gasto_indirecto_id_concepto_idx" ON "gasto_indirecto"("id_concepto");

-- CreateIndex
CREATE INDEX "gasto_indirecto_hora_id_gasto_idx" ON "gasto_indirecto_hora"("id_gasto");

-- CreateIndex
CREATE INDEX "gasto_indirecto_hora_id_recurso_idx" ON "gasto_indirecto_hora"("id_recurso");

-- CreateIndex
CREATE INDEX "gasto_indirecto_documento_id_gasto_idx" ON "gasto_indirecto_documento"("id_gasto");

-- CreateIndex
CREATE UNIQUE INDEX "indirectos_cierre_id_proyecto_key" ON "indirectos_cierre"("id_proyecto");

-- AddForeignKey
ALTER TABLE "indirecto_concepto" ADD CONSTRAINT "indirecto_concepto_id_categoria_fkey" FOREIGN KEY ("id_categoria") REFERENCES "indirecto_categoria"("id_categoria") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurso_interno" ADD CONSTRAINT "recurso_interno_id_departamento_fkey" FOREIGN KEY ("id_departamento") REFERENCES "departamento"("id_departamento") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurso_interno" ADD CONSTRAINT "recurso_interno_id_categoria_fkey" FOREIGN KEY ("id_categoria") REFERENCES "indirecto_categoria"("id_categoria") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurso_interno" ADD CONSTRAINT "recurso_interno_id_componente_fkey" FOREIGN KEY ("id_componente") REFERENCES "componente"("id_componente") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurso_interno" ADD CONSTRAINT "recurso_interno_creado_por_fkey" FOREIGN KEY ("creado_por") REFERENCES "usuario"("id_usuario") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurso_costo" ADD CONSTRAINT "recurso_costo_id_recurso_fkey" FOREIGN KEY ("id_recurso") REFERENCES "recurso_interno"("id_recurso") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurso_costo" ADD CONSTRAINT "recurso_costo_moneda_fkey" FOREIGN KEY ("moneda") REFERENCES "moneda"("codigo") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurso_costo" ADD CONSTRAINT "recurso_costo_registrado_por_fkey" FOREIGN KEY ("registrado_por") REFERENCES "usuario"("id_usuario") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "politica_distribucion" ADD CONSTRAINT "politica_distribucion_id_concepto_fkey" FOREIGN KEY ("id_concepto") REFERENCES "indirecto_concepto"("id_concepto") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "politica_distribucion" ADD CONSTRAINT "politica_distribucion_moneda_fkey" FOREIGN KEY ("moneda") REFERENCES "moneda"("codigo") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "politica_distribucion" ADD CONSTRAINT "politica_distribucion_id_version_anterior_fkey" FOREIGN KEY ("id_version_anterior") REFERENCES "politica_distribucion"("id_politica") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "politica_distribucion" ADD CONSTRAINT "politica_distribucion_creado_por_fkey" FOREIGN KEY ("creado_por") REFERENCES "usuario"("id_usuario") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "politica_distribucion" ADD CONSTRAINT "politica_distribucion_aprobado_por_fkey" FOREIGN KEY ("aprobado_por") REFERENCES "usuario"("id_usuario") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gasto_indirecto" ADD CONSTRAINT "gasto_indirecto_id_proyecto_fkey" FOREIGN KEY ("id_proyecto") REFERENCES "proyecto"("id_proyecto") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gasto_indirecto" ADD CONSTRAINT "gasto_indirecto_id_categoria_fkey" FOREIGN KEY ("id_categoria") REFERENCES "indirecto_categoria"("id_categoria") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gasto_indirecto" ADD CONSTRAINT "gasto_indirecto_id_concepto_fkey" FOREIGN KEY ("id_concepto") REFERENCES "indirecto_concepto"("id_concepto") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gasto_indirecto" ADD CONSTRAINT "gasto_indirecto_moneda_fkey" FOREIGN KEY ("moneda") REFERENCES "moneda"("codigo") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gasto_indirecto" ADD CONSTRAINT "gasto_indirecto_id_planilla_costo_fkey" FOREIGN KEY ("id_planilla_costo") REFERENCES "planilla_costo"("id_planilla") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gasto_indirecto" ADD CONSTRAINT "gasto_indirecto_id_politica_fkey" FOREIGN KEY ("id_politica") REFERENCES "politica_distribucion"("id_politica") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gasto_indirecto" ADD CONSTRAINT "gasto_indirecto_creado_por_fkey" FOREIGN KEY ("creado_por") REFERENCES "usuario"("id_usuario") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gasto_indirecto" ADD CONSTRAINT "gasto_indirecto_actualizado_por_fkey" FOREIGN KEY ("actualizado_por") REFERENCES "usuario"("id_usuario") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gasto_indirecto" ADD CONSTRAINT "gasto_indirecto_confirmado_por_fkey" FOREIGN KEY ("confirmado_por") REFERENCES "usuario"("id_usuario") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gasto_indirecto" ADD CONSTRAINT "gasto_indirecto_real_registrado_por_fkey" FOREIGN KEY ("real_registrado_por") REFERENCES "usuario"("id_usuario") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gasto_indirecto" ADD CONSTRAINT "gasto_indirecto_revisado_por_fkey" FOREIGN KEY ("revisado_por") REFERENCES "usuario"("id_usuario") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gasto_indirecto_hora" ADD CONSTRAINT "gasto_indirecto_hora_id_gasto_fkey" FOREIGN KEY ("id_gasto") REFERENCES "gasto_indirecto"("id_gasto") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gasto_indirecto_hora" ADD CONSTRAINT "gasto_indirecto_hora_id_recurso_fkey" FOREIGN KEY ("id_recurso") REFERENCES "recurso_interno"("id_recurso") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gasto_indirecto_hora" ADD CONSTRAINT "gasto_indirecto_hora_id_costo_estimado_fkey" FOREIGN KEY ("id_costo_estimado") REFERENCES "recurso_costo"("id_recurso_costo") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gasto_indirecto_hora" ADD CONSTRAINT "gasto_indirecto_hora_id_costo_real_fkey" FOREIGN KEY ("id_costo_real") REFERENCES "recurso_costo"("id_recurso_costo") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gasto_indirecto_documento" ADD CONSTRAINT "gasto_indirecto_documento_id_gasto_fkey" FOREIGN KEY ("id_gasto") REFERENCES "gasto_indirecto"("id_gasto") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gasto_indirecto_documento" ADD CONSTRAINT "gasto_indirecto_documento_subido_por_fkey" FOREIGN KEY ("subido_por") REFERENCES "usuario"("id_usuario") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "indirectos_cierre" ADD CONSTRAINT "indirectos_cierre_id_proyecto_fkey" FOREIGN KEY ("id_proyecto") REFERENCES "proyecto"("id_proyecto") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "indirectos_cierre" ADD CONSTRAINT "indirectos_cierre_cerrado_por_fkey" FOREIGN KEY ("cerrado_por") REFERENCES "usuario"("id_usuario") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "indirectos_cierre" ADD CONSTRAINT "indirectos_cierre_reabierto_por_fkey" FOREIGN KEY ("reabierto_por") REFERENCES "usuario"("id_usuario") ON DELETE SET NULL ON UPDATE CASCADE;


-- =============================================================================
-- Reglas de integridad
-- =============================================================================
ALTER TABLE recurso_costo
  ADD CONSTRAINT ck_recurso_costo_valores CHECK (costo_laboral_mensual >= 0 AND horas_productivas > 0 AND horas_productivas <= 744 AND costo_hora >= 0),
  ADD CONSTRAINT ck_recurso_costo_vigencia CHECK (vigente_hasta IS NULL OR vigente_hasta >= vigente_desde);
ALTER TABLE politica_distribucion
  ADD CONSTRAINT ck_politica_valores CHECK (
    (porcentaje IS NULL OR (porcentaje >= 0 AND porcentaje <= 100)) AND (monto_pool IS NULL OR monto_pool >= 0)
    AND (volumen_total IS NULL OR volumen_total > 0) AND (importe IS NULL OR importe >= 0)),
  ADD CONSTRAINT ck_politica_vigencia CHECK (vigente_hasta IS NULL OR vigente_hasta >= vigente_desde),
  ADD CONSTRAINT ck_politica_base CHECK (
    CASE base
      WHEN 'POOL_PERIODO' THEN porcentaje IS NOT NULL AND monto_pool IS NOT NULL
      WHEN 'VOLUMEN_PROYECTOS' THEN monto_pool IS NOT NULL AND volumen_total IS NOT NULL
      WHEN 'IMPORTE_FIJO' THEN importe IS NOT NULL
      WHEN 'MANUAL' THEN true
      ELSE porcentaje IS NOT NULL
    END),
  ADD CONSTRAINT ck_politica_aprobada CHECK (estado = 'BORRADOR' OR (aprobado_por IS NOT NULL AND fecha_aprobacion IS NOT NULL));
ALTER TABLE gasto_indirecto
  ADD CONSTRAINT ck_gasto_ind_importes CHECK (est_importe >= 0 AND est_iva >= 0 AND est_iva <= est_importe AND est_credito_potencial <= est_iva
    AND est_credito_gasto <= est_credito_potencial AND (real_importe IS NULL OR real_importe >= 0)
    AND (real_iva IS NULL OR (real_iva >= 0 AND real_iva <= real_importe))),
  ADD CONSTRAINT ck_gasto_ind_tasas CHECK ((tasa_iva IS NULL OR (tasa_iva >= 0 AND tasa_iva <= 100))
    AND (porcentaje_acreditable IS NULL OR (porcentaje_acreditable >= 0 AND porcentaje_acreditable <= 100))
    AND (dist_porcentaje IS NULL OR (dist_porcentaje >= 0 AND dist_porcentaje <= 100))),
  ADD CONSTRAINT ck_gasto_ind_tc CHECK ((est_tipo_cambio IS NULL OR est_tipo_cambio > 0) AND (real_tipo_cambio IS NULL OR real_tipo_cambio > 0)),
  -- Regla 8: lo no previsto queda identificado (sin estimación) y exige justificación
  ADD CONSTRAINT ck_gasto_ind_no_previsto CHECK (origen = 'ESTIMADO' OR (est_importe = 0 AND justificacion IS NOT NULL)),
  -- Regla 6: un gasto ejecutado tiene importe real
  ADD CONSTRAINT ck_gasto_ind_ejecutado CHECK (estado <> 'EJECUTADO' OR real_importe IS NOT NULL),
  ADD CONSTRAINT ck_gasto_ind_revision CHECK (revision_duplicado <> 'REVISADA' OR (revisado_por IS NOT NULL AND revision_comentario IS NOT NULL));
ALTER TABLE gasto_indirecto_hora
  ADD CONSTRAINT ck_gasto_hora_valores CHECK (horas_estimadas >= 0 AND costo_hora_estimado >= 0 AND (horas_reales IS NULL OR horas_reales >= 0)
    AND (costo_hora_real IS NULL OR costo_hora_real >= 0));
ALTER TABLE gasto_indirecto_documento
  ADD CONSTRAINT ck_documento_ind_archivo CHECK (tamano > 0 AND tamano <= 10485760 AND octet_length(contenido) = tamano
    AND tipo_mime IN ('application/pdf', 'image/png', 'image/jpeg', 'image/webp'));
ALTER TABLE indirectos_cierre
  ADD CONSTRAINT ck_cierre_ind CHECK (estado = 'ABIERTO' OR (cerrado_por IS NOT NULL AND fecha_cierre IS NOT NULL AND totales IS NOT NULL));

-- Una sola vigencia abierta por recurso
CREATE UNIQUE INDEX ux_recurso_costo_vigente ON recurso_costo (id_recurso) WHERE vigente_hasta IS NULL;

-- =============================================================================
-- Historial: sin borrado físico (se usa desactivación, cancelación o una nueva versión)
-- =============================================================================
CREATE TRIGGER trg_gasto_ind_sin_borrado BEFORE DELETE ON gasto_indirecto FOR EACH ROW EXECUTE FUNCTION fn_sin_borrado_fisico();
CREATE TRIGGER trg_recurso_costo_sin_borrado BEFORE DELETE ON recurso_costo FOR EACH ROW EXECUTE FUNCTION fn_sin_borrado_fisico();
CREATE TRIGGER trg_politica_sin_borrado BEFORE DELETE ON politica_distribucion FOR EACH ROW EXECUTE FUNCTION fn_sin_borrado_fisico();
CREATE TRIGGER trg_documento_ind_sin_borrado BEFORE DELETE ON gasto_indirecto_documento FOR EACH ROW EXECUTE FUNCTION fn_sin_borrado_fisico();
CREATE TRIGGER trg_cierre_ind_sin_borrado BEFORE DELETE ON indirectos_cierre FOR EACH ROW EXECUTE FUNCTION fn_sin_borrado_fisico();
CREATE TRIGGER trg_recurso_interno_sin_borrado BEFORE DELETE ON recurso_interno FOR EACH ROW EXECUTE FUNCTION fn_sin_borrado_fisico();

-- Costo laboral: solo inserción; lo único que puede cambiar es el cierre de la vigencia (una vez)
CREATE OR REPLACE FUNCTION fn_recurso_costo_inmutable() RETURNS trigger AS $$
BEGIN
  IF OLD.vigente_hasta IS NULL AND NEW.vigente_hasta IS NOT NULL
     AND (to_jsonb(NEW) - 'vigente_hasta') = (to_jsonb(OLD) - 'vigente_hasta') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'El costo laboral registrado no se modifica: registre un nuevo costo con su vigencia'
    USING ERRCODE = 'insufficient_privilege';
END $$ LANGUAGE plpgsql;
CREATE TRIGGER trg_recurso_costo_inmutable BEFORE UPDATE ON recurso_costo FOR EACH ROW EXECUTE FUNCTION fn_recurso_costo_inmutable();

-- Regla 10: una política aprobada no se modifica; solo pasa a REEMPLAZADA (cerrando su vigencia)
CREATE OR REPLACE FUNCTION fn_politica_inmutable() RETURNS trigger AS $$
BEGIN
  IF OLD.estado = 'BORRADOR' THEN RETURN NEW; END IF;
  IF OLD.estado = 'APROBADA' AND NEW.estado = 'REEMPLAZADA'
     AND (to_jsonb(NEW) - 'estado' - 'vigente_hasta') = (to_jsonb(OLD) - 'estado' - 'vigente_hasta') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'La política de distribución % no se modifica: cree una nueva versión', OLD.estado
    USING ERRCODE = 'insufficient_privilege';
END $$ LANGUAGE plpgsql;
CREATE TRIGGER trg_politica_inmutable BEFORE UPDATE ON politica_distribucion FOR EACH ROW EXECUTE FUNCTION fn_politica_inmutable();

-- Regla 9: con los indirectos del proyecto cerrados no se modifica nada (se reabre con permiso y queda auditado)
CREATE OR REPLACE FUNCTION fn_indirectos_proyecto_abierto(p_proyecto integer) RETURNS void AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM indirectos_cierre WHERE id_proyecto = p_proyecto AND estado = 'CERRADO') THEN
    RAISE EXCEPTION 'Los gastos indirectos del proyecto están cerrados; reábralos para modificarlos'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
END $$ LANGUAGE plpgsql;

-- La estimación original no se sobrescribe una vez confirmada (o iniciada la etapa real)
CREATE OR REPLACE FUNCTION fn_gasto_indirecto_control() RETURNS trigger AS $$
DECLARE
  campos_estimacion text[] := ARRAY['id_proyecto','id_categoria','id_concepto','metodo','origen','moneda','condicion_tributaria','tasa_iva',
    'porcentaje_acreditable','id_planilla_costo','est_cantidad','est_precio_unitario','est_monto','est_importe','est_base_imponible','est_iva',
    'est_credito_potencial','est_credito_gasto','est_tipo_cambio','id_politica','dist_base','dist_porcentaje','dist_monto_pool',
    'dist_volumen_total','dist_monto_base','creado_por','fecha_creacion'];
  c text;
BEGIN
  PERFORM fn_indirectos_proyecto_abierto(NEW.id_proyecto);
  IF TG_OP = 'UPDATE' THEN
    IF OLD.estado <> 'ESTIMADO' THEN
      FOREACH c IN ARRAY campos_estimacion LOOP
        IF (to_jsonb(NEW) -> c) IS DISTINCT FROM (to_jsonb(OLD) -> c) THEN
          RAISE EXCEPTION 'La estimación original del gasto indirecto no se sobrescribe (campo %)', c USING ERRCODE = 'insufficient_privilege';
        END IF;
      END LOOP;
      IF NEW.estado = 'ESTIMADO' THEN
        RAISE EXCEPTION 'Un gasto confirmado no vuelve al estado estimado' USING ERRCODE = 'insufficient_privilege';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER trg_gasto_indirecto_control BEFORE INSERT OR UPDATE ON gasto_indirecto FOR EACH ROW EXECUTE FUNCTION fn_gasto_indirecto_control();

CREATE OR REPLACE FUNCTION fn_gasto_hora_control() RETURNS trigger AS $$
DECLARE
  g record;
BEGIN
  SELECT id_proyecto, estado INTO g FROM gasto_indirecto WHERE id_gasto = COALESCE(NEW.id_gasto, OLD.id_gasto);
  IF g IS NULL THEN RETURN COALESCE(NEW, OLD); END IF; -- borrado en cascada del propio gasto (solo TRUNCATE en pruebas)
  PERFORM fn_indirectos_proyecto_abierto(g.id_proyecto);
  IF g.estado <> 'ESTIMADO' THEN
    IF TG_OP = 'DELETE' THEN
      RAISE EXCEPTION 'Las horas estimadas de un gasto confirmado no se eliminan' USING ERRCODE = 'insufficient_privilege';
    ELSIF TG_OP = 'INSERT' AND NEW.horas_estimadas <> 0 THEN
      RAISE EXCEPTION 'En la etapa real solo se agregan horas reales (sin horas estimadas)' USING ERRCODE = 'insufficient_privilege';
    ELSIF TG_OP = 'UPDATE' AND (NEW.id_gasto, NEW.id_recurso, NEW.actividad, NEW.horas_estimadas, NEW.costo_hora_estimado, NEW.id_costo_estimado)
        IS DISTINCT FROM (OLD.id_gasto, OLD.id_recurso, OLD.actividad, OLD.horas_estimadas, OLD.costo_hora_estimado, OLD.id_costo_estimado) THEN
      RAISE EXCEPTION 'Las horas estimadas y su costo por hora no se sobrescriben' USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$ LANGUAGE plpgsql;
CREATE TRIGGER trg_gasto_hora_control BEFORE INSERT OR UPDATE OR DELETE ON gasto_indirecto_hora FOR EACH ROW EXECUTE FUNCTION fn_gasto_hora_control();

CREATE OR REPLACE FUNCTION fn_documento_ind_control() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Los comprobantes no se modifican; adjunte uno nuevo' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM fn_indirectos_proyecto_abierto((SELECT id_proyecto FROM gasto_indirecto WHERE id_gasto = NEW.id_gasto));
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER trg_documento_ind_control BEFORE INSERT OR UPDATE ON gasto_indirecto_documento FOR EACH ROW EXECUTE FUNCTION fn_documento_ind_control();

-- =============================================================================
-- Datos de referencia (editables desde Catálogo › Gastos indirectos)
-- =============================================================================
INSERT INTO indirecto_categoria (codigo, nombre, area, orden, descripcion, fecha_actualizacion) VALUES
  ('ADM', 'Administración del proyecto', 'ADMINISTRACION', 1, 'Gestión administrativa, documental y de compras del proyecto.', now()),
  ('LEG', 'Gastos legales', 'LEGAL', 2, 'Revisión contractual, asesoramiento y gastos legales del proyecto.', now()),
  ('PRE', 'Preventa e ingeniería', 'PREVENTA_INGENIERIA', 3, 'Relevamiento, diseño de la solución y preparación de la oferta.', now()),
  ('EST', 'Estructura y soporte corporativo', 'ESTRUCTURA', 4, 'Gastos generales de la empresa asignados al proyecto mediante una política de distribución.', now())
ON CONFLICT (codigo) DO NOTHING;

-- Método por defecto: actividades del personal → horas (no gravadas); gastos con comprobante → directo (IVA incluido 10 %, editable);
-- estructura → distribución (gasto general asignado, sin IVA propio del proyecto).
INSERT INTO indirecto_concepto (id_categoria, codigo, nombre, metodo, tipo_gasto, condicion_defecto, tasa_iva_defecto, orden, fecha_actualizacion)
SELECT c.id_categoria, v.codigo, v.nombre, v.metodo::"MetodoAsignacionIndirecto", v.tipo::"TipoGastoIndirecto",
       v.condicion::"CondicionTributariaIndirecto", v.tasa, v.orden, now()
  FROM (VALUES
    ('ADM', 'ADM-01', 'Gestión administrativa', 'HORAS', 'ESPECIFICO', 'NO_GRAVADO', NULL::numeric, 1),
    ('ADM', 'ADM-02', 'Gestión documental', 'HORAS', 'ESPECIFICO', 'NO_GRAVADO', NULL, 2),
    ('ADM', 'ADM-03', 'Coordinación interna', 'HORAS', 'ESPECIFICO', 'NO_GRAVADO', NULL, 3),
    ('ADM', 'ADM-04', 'Gestión de compras y proveedores', 'HORAS', 'ESPECIFICO', 'NO_GRAVADO', NULL, 4),
    ('ADM', 'ADM-05', 'Seguimiento administrativo', 'HORAS', 'ESPECIFICO', 'NO_GRAVADO', NULL, 5),
    ('ADM', 'ADM-06', 'Preparación de documentación', 'HORAS', 'ESPECIFICO', 'NO_GRAVADO', NULL, 6),
    ('ADM', 'ADM-07', 'Gestión de garantías', 'HORAS', 'ESPECIFICO', 'NO_GRAVADO', NULL, 7),
    ('ADM', 'ADM-08', 'Gestión de órdenes de compra', 'HORAS', 'ESPECIFICO', 'NO_GRAVADO', NULL, 8),
    ('ADM', 'ADM-09', 'Otros gastos administrativos', 'DIRECTO', 'ESPECIFICO', 'IVA_INCLUIDO', 10, 9),
    ('LEG', 'LEG-01', 'Revisión de contratos', 'HORAS', 'ESPECIFICO', 'NO_GRAVADO', NULL, 1),
    ('LEG', 'LEG-02', 'Asesoramiento jurídico', 'HORAS', 'ESPECIFICO', 'NO_GRAVADO', NULL, 2),
    ('LEG', 'LEG-03', 'Elaboración de documentos legales', 'HORAS', 'ESPECIFICO', 'NO_GRAVADO', NULL, 3),
    ('LEG', 'LEG-04', 'Revisión de condiciones contractuales', 'HORAS', 'ESPECIFICO', 'NO_GRAVADO', NULL, 4),
    ('LEG', 'LEG-05', 'Gastos notariales', 'DIRECTO', 'ESPECIFICO', 'IVA_INCLUIDO', 10, 5),
    ('LEG', 'LEG-06', 'Certificaciones', 'DIRECTO', 'ESPECIFICO', 'IVA_INCLUIDO', 10, 6),
    ('LEG', 'LEG-07', 'Consultoría legal externa', 'DIRECTO', 'ESPECIFICO', 'IVA_INCLUIDO', 10, 7),
    ('LEG', 'LEG-08', 'Otros gastos legales', 'DIRECTO', 'ESPECIFICO', 'IVA_INCLUIDO', 10, 8),
    ('PRE', 'PRE-01', 'Relevamiento técnico', 'HORAS', 'ESPECIFICO', 'NO_GRAVADO', NULL, 1),
    ('PRE', 'PRE-02', 'Análisis de requerimientos', 'HORAS', 'ESPECIFICO', 'NO_GRAVADO', NULL, 2),
    ('PRE', 'PRE-03', 'Diseño de solución', 'HORAS', 'ESPECIFICO', 'NO_GRAVADO', NULL, 3),
    ('PRE', 'PRE-04', 'Dimensionamiento de infraestructura', 'HORAS', 'ESPECIFICO', 'NO_GRAVADO', NULL, 4),
    ('PRE', 'PRE-05', 'Elaboración de propuesta técnica', 'HORAS', 'ESPECIFICO', 'NO_GRAVADO', NULL, 5),
    ('PRE', 'PRE-06', 'Cómputo y presupuesto', 'HORAS', 'ESPECIFICO', 'NO_GRAVADO', NULL, 6),
    ('PRE', 'PRE-07', 'Elaboración de especificaciones técnicas', 'HORAS', 'ESPECIFICO', 'NO_GRAVADO', NULL, 7),
    ('PRE', 'PRE-08', 'Evaluación de alternativas tecnológicas', 'HORAS', 'ESPECIFICO', 'NO_GRAVADO', NULL, 8),
    ('PRE', 'PRE-09', 'Preparación de oferta', 'HORAS', 'ESPECIFICO', 'NO_GRAVADO', NULL, 9),
    ('PRE', 'PRE-10', 'Revisión técnica', 'HORAS', 'ESPECIFICO', 'NO_GRAVADO', NULL, 10),
    ('PRE', 'PRE-11', 'Coordinación de preventa', 'HORAS', 'ESPECIFICO', 'NO_GRAVADO', NULL, 11),
    ('PRE', 'PRE-12', 'Otros trabajos de ingeniería', 'DIRECTO', 'ESPECIFICO', 'IVA_INCLUIDO', 10, 12),
    ('EST', 'EST-01', 'Administración general', 'DISTRIBUCION', 'GENERAL', 'NO_GRAVADO', NULL, 1),
    ('EST', 'EST-02', 'Contabilidad', 'DISTRIBUCION', 'GENERAL', 'NO_GRAVADO', NULL, 2),
    ('EST', 'EST-03', 'Recursos humanos', 'DISTRIBUCION', 'GENERAL', 'NO_GRAVADO', NULL, 3),
    ('EST', 'EST-04', 'Gerencia', 'DISTRIBUCION', 'GENERAL', 'NO_GRAVADO', NULL, 4),
    ('EST', 'EST-05', 'Sistemas y herramientas', 'DISTRIBUCION', 'GENERAL', 'NO_GRAVADO', NULL, 5),
    ('EST', 'EST-06', 'Infraestructura administrativa', 'DISTRIBUCION', 'GENERAL', 'NO_GRAVADO', NULL, 6),
    ('EST', 'EST-07', 'Servicios generales', 'DISTRIBUCION', 'GENERAL', 'NO_GRAVADO', NULL, 7),
    ('EST', 'EST-08', 'Otros gastos de estructura', 'DISTRIBUCION', 'GENERAL', 'NO_GRAVADO', NULL, 8)
  ) AS v(categoria, codigo, nombre, metodo, tipo, condicion, tasa, orden)
  JOIN indirecto_categoria c ON c.codigo = v.categoria
ON CONFLICT (codigo) DO NOTHING;

INSERT INTO departamento (codigo, nombre, fecha_actualizacion) VALUES
  ('ADM', 'Administración', now()), ('LEG', 'Legal', now()), ('ING', 'Ingeniería y preventa', now()), ('GER', 'Gerencia', now())
ON CONFLICT (codigo) DO NOTHING;

-- =============================================================================
-- Permisos y roles (Administración y Legal son roles nuevos; la matriz de los roles existentes se amplía)
-- =============================================================================
INSERT INTO permiso (codigo, descripcion, modulo, solo_global) VALUES
  ('indirectos.ver', 'Consultar los gastos indirectos del proyecto (estimados, reales y comparación)', 'indirectos', false),
  ('indirectos.registrar.administracion', 'Registrar gastos indirectos de administración del proyecto', 'indirectos', false),
  ('indirectos.registrar.legal', 'Registrar gastos indirectos legales', 'indirectos', false),
  ('indirectos.registrar.preventa', 'Registrar gastos indirectos de preventa e ingeniería', 'indirectos', false),
  ('indirectos.registrar.estructura', 'Registrar gastos indirectos de estructura y soporte corporativo', 'indirectos', false),
  ('indirectos.cerrar', 'Revisar duplicaciones, cerrar y reabrir los gastos indirectos de un proyecto', 'indirectos', false),
  ('indirectos.configurar', 'Administrar categorías, conceptos, departamentos y recursos internos', 'indirectos', true),
  ('indirectos.politica.aprobar', 'Crear y aprobar políticas de distribución de gastos generales', 'indirectos', true),
  ('indirectos.costo_laboral.ver', 'Ver y registrar el costo laboral de los recursos internos (dato sensible)', 'indirectos', true),
  ('indirectos.reporte.ver', 'Consultar el consolidado de gastos indirectos de todos los proyectos', 'indirectos', true)
ON CONFLICT (codigo) DO NOTHING;

INSERT INTO rol (codigo, nombre, descripcion, es_sistema, asignable_proyecto) VALUES
  ('ADMINISTRACION', 'Administración', 'Registra los gastos indirectos de administración y de estructura de los proyectos.', true, true),
  ('LEGAL', 'Legal', 'Registra los gastos indirectos legales de los proyectos.', true, true)
ON CONFLICT (codigo) DO NOTHING;

INSERT INTO rol_permiso (id_rol, id_permiso)
SELECT r.id_rol, p.id_permiso
  FROM rol r JOIN permiso p ON
       (r.codigo = 'ADMINISTRADOR' AND p.modulo = 'indirectos')
    OR (r.codigo = 'GERENCIA' AND p.codigo IN ('indirectos.ver', 'indirectos.cerrar', 'indirectos.configurar', 'indirectos.politica.aprobar',
                                               'indirectos.costo_laboral.ver', 'indirectos.reporte.ver'))
    OR (r.codigo = 'COORDINADOR_PROYECTO' AND p.codigo IN ('indirectos.ver', 'indirectos.registrar.administracion', 'indirectos.registrar.legal',
                                               'indirectos.registrar.preventa', 'indirectos.registrar.estructura', 'indirectos.cerrar'))
    OR (r.codigo = 'INGENIERO_PREVENTA' AND p.codigo IN ('indirectos.ver', 'indirectos.registrar.preventa'))
    OR (r.codigo = 'ASESOR_COMERCIAL' AND p.codigo = 'indirectos.ver')
    OR (r.codigo = 'ADMINISTRACION' AND (p.codigo IN ('indirectos.ver', 'indirectos.registrar.administracion', 'indirectos.registrar.estructura')
          OR p.codigo IN ('core.empresa.ver', 'core.proyecto.ver', 'core.venta.ver', 'catalogo.componente.ver', 'catalogo.componente.exportar',
                          'catalogo.historial.ver', 'costeo.planilla.ver', 'costeo.planilla.exportar', 'finanzas.analisis.ver', 'dashboard.ver')))
    OR (r.codigo = 'LEGAL' AND (p.codigo IN ('indirectos.ver', 'indirectos.registrar.legal')
          OR p.codigo IN ('core.empresa.ver', 'core.proyecto.ver', 'core.venta.ver', 'catalogo.componente.ver', 'catalogo.componente.exportar',
                          'catalogo.historial.ver', 'costeo.planilla.ver', 'costeo.planilla.exportar', 'finanzas.analisis.ver', 'dashboard.ver')))
ON CONFLICT DO NOTHING;
