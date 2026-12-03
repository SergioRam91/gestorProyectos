-- =============================================================================
-- Reingeniería del costeo y módulo de Análisis financiero (2026-12-02)
-- NO DESTRUCTIVA: solo CREATE / ADD COLUMN / INSERT / UPDATE de columnas nuevas y de
-- borradores, y reemplazo de funciones de trigger. No se elimina ningún dato.
-- Documentación: docs/financiero/INFORME_MIGRACION_BASE_DATOS.md
-- =============================================================================

-- 1. Estructura (generada con prisma migrate diff)
-- CreateEnum
CREATE TYPE "ModeloCalculoPlanilla" AS ENUM ('LEGACY_V1', 'EJECUCION_V2');

-- CreateEnum
CREATE TYPE "RubroCosto" AS ENUM ('BIEN', 'EQUIPO', 'HARDWARE', 'LICENCIA', 'SERVICIO', 'MANO_OBRA', 'INSTALACION', 'CONFIGURACION', 'TRANSPORTE', 'VIATICOS', 'CONSUMIBLES', 'OTRO');

-- CreateEnum
CREATE TYPE "CondicionIva" AS ENUM ('GRAVADO', 'EXENTO', 'NO_GRAVADO');

-- CreateEnum
CREATE TYPE "TratamientoCredito" AS ENUM ('SEGUN_COMPONENTES', 'PORCENTAJE_UNIFORME', 'SIN_CREDITO');

-- CreateEnum
CREATE TYPE "ModoAnalisis" AS ENUM ('UTILIDAD_DESEADA', 'PRESUPUESTO_CLIENTE');

-- CreateEnum
CREATE TYPE "CriterioUtilidad" AS ENUM ('NETO_SOBRE_PRECIO_NETO', 'NETO_SOBRE_PRECIO_BRUTO', 'SOBRE_COSTO_ECONOMICO', 'UTILIDAD_ABSOLUTA');

-- CreateEnum
CREATE TYPE "TipoEscenario" AS ENUM ('CONSERVADOR', 'ESPERADO', 'OPTIMISTA', 'PRESUPUESTO_CLIENTE', 'PRECIO_MINIMO', 'OTRO');

-- CreateEnum
CREATE TYPE "EstadoAnalisis" AS ENUM ('BORRADOR', 'APROBADO', 'REEMPLAZADO', 'ANULADO');

-- CreateEnum
CREATE TYPE "ModalidadPoliza" AS ENUM ('PCT_PRECIO_BRUTO', 'PCT_PRECIO_NETO', 'PCT_MONTO_ASEGURADO', 'IMPORTE_FIJO', 'COTIZACION', 'MANUAL');

-- CreateEnum
CREATE TYPE "BaseRetencionIva" AS ENUM ('IVA_DEBITO', 'PRECIO_VENTA_NETO', 'PRECIO_VENTA_BRUTO', 'MONTO_MANUAL');

-- CreateEnum
CREATE TYPE "BaseRetencionDncp" AS ENUM ('PRECIO_VENTA_NETO', 'PRECIO_VENTA_BRUTO', 'MONTO_MANUAL');

-- CreateEnum
CREATE TYPE "TratamientoDncp" AS ENUM ('RETENCION_RECUPERABLE', 'GASTO_DEFINITIVO');

-- CreateEnum
CREATE TYPE "BaseRenta" AS ENUM ('RESULTADO_ANTES_IMPUESTOS', 'PRECIO_VENTA_NETO', 'MONTO_MANUAL');

-- CreateEnum
CREATE TYPE "ModalidadConcepto" AS ENUM ('IMPORTE_FIJO', 'PCT_PRECIO_BRUTO', 'PCT_PRECIO_NETO');

-- CreateEnum
CREATE TYPE "ClasificacionConcepto" AS ENUM ('COSTO_DEFINITIVO', 'IMPUESTO_DEFINITIVO');

-- CreateEnum
CREATE TYPE "TipoAdministracion" AS ENUM ('INTERNA', 'EXTERNA');

-- AlterTable
ALTER TABLE "componente" ADD COLUMN     "condicion_iva" "CondicionIva" NOT NULL DEFAULT 'GRAVADO',
ADD COLUMN     "porcentaje_credito_fiscal" DECIMAL(9,6),
ADD COLUMN     "rubro_costo" "RubroCosto" NOT NULL DEFAULT 'BIEN',
ADD COLUMN     "tasa_iva" DECIMAL(5,2) NOT NULL DEFAULT 10;

-- AlterTable
ALTER TABLE "item_componente" ADD COLUMN     "base_imponible" DECIMAL(18,4),
ADD COLUMN     "condicion_iva" "CondicionIva",
ADD COLUMN     "costo_economico" DECIMAL(18,4),
ADD COLUMN     "credito_fiscal" DECIMAL(18,4),
ADD COLUMN     "iva_incluido" DECIMAL(18,4),
ADD COLUMN     "porcentaje_credito_fiscal" DECIMAL(9,6),
ADD COLUMN     "rubro_costo" "RubroCosto",
ADD COLUMN     "tasa_iva" DECIMAL(5,2);

-- AlterTable
ALTER TABLE "planilla_costo" ADD COLUMN     "base_imponible" DECIMAL(18,4) NOT NULL DEFAULT 0,
ADD COLUMN     "costo_economico" DECIMAL(18,4) NOT NULL DEFAULT 0,
ADD COLUMN     "costo_ejecucion" DECIMAL(18,4) NOT NULL DEFAULT 0,
ADD COLUMN     "costo_grupo_componentes" DECIMAL(18,4) NOT NULL DEFAULT 0,
ADD COLUMN     "costo_grupo_otros" DECIMAL(18,4) NOT NULL DEFAULT 0,
ADD COLUMN     "costo_grupo_servicios" DECIMAL(18,4) NOT NULL DEFAULT 0,
ADD COLUMN     "credito_fiscal" DECIMAL(18,4) NOT NULL DEFAULT 0,
ADD COLUMN     "iva_incluido" DECIMAL(18,4) NOT NULL DEFAULT 0,
ADD COLUMN     "iva_no_recuperable" DECIMAL(18,4) NOT NULL DEFAULT 0,
ADD COLUMN     "lineas_sin_credito" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "modelo_calculo" "ModeloCalculoPlanilla" NOT NULL DEFAULT 'LEGACY_V1';
-- Las filas existentes quedan LEGACY_V1; las nuevas nacen EJECUCION_V2
ALTER TABLE "planilla_costo" ALTER COLUMN "modelo_calculo" SET DEFAULT 'EJECUCION_V2';

-- CreateTable
CREATE TABLE "configuracion_financiera" (
    "id_configuracion" SERIAL NOT NULL,
    "id_proyecto" INTEGER,
    "id_analisis" INTEGER,
    "porcentaje_admin_interno" DECIMAL(9,6) NOT NULL,
    "admin_interno_activo" BOOLEAN NOT NULL DEFAULT true,
    "base_admin_interno" VARCHAR(30) NOT NULL DEFAULT 'PRECIO_VENTA_BRUTO',
    "porcentaje_admin_externo" DECIMAL(9,6) NOT NULL,
    "admin_externo_activo" BOOLEAN NOT NULL DEFAULT true,
    "base_admin_externo" VARCHAR(30) NOT NULL DEFAULT 'PRECIO_VENTA_NETO',
    "criterio_utilidad" "CriterioUtilidad" NOT NULL DEFAULT 'NETO_SOBRE_PRECIO_NETO',
    "porcentaje_utilidad_deseada" DECIMAL(9,6),
    "utilidad_absoluta_deseada" DECIMAL(20,4),
    "tasa_iva" DECIMAL(9,6) NOT NULL,
    "tratamiento_credito" "TratamientoCredito" NOT NULL DEFAULT 'SEGUN_COMPONENTES',
    "porcentaje_credito_uniforme" DECIMAL(9,6),
    "retencion_iva_aplica" BOOLEAN NOT NULL DEFAULT false,
    "porcentaje_retencion_iva" DECIMAL(9,6) NOT NULL DEFAULT 0,
    "base_retencion_iva" "BaseRetencionIva" NOT NULL DEFAULT 'IVA_DEBITO',
    "monto_base_retencion_iva" DECIMAL(20,4),
    "condicion_retencion_iva" VARCHAR(250),
    "renta_aplica" BOOLEAN NOT NULL DEFAULT true,
    "tasa_renta" DECIMAL(9,6) NOT NULL DEFAULT 0,
    "base_renta" "BaseRenta" NOT NULL DEFAULT 'RESULTADO_ANTES_IMPUESTOS',
    "monto_base_renta" DECIMAL(20,4),
    "ajuste_fiscal_renta" DECIMAL(20,4) NOT NULL DEFAULT 0,
    "retencion_dncp_aplica" BOOLEAN NOT NULL DEFAULT false,
    "porcentaje_retencion_dncp" DECIMAL(9,6) NOT NULL DEFAULT 0,
    "base_retencion_dncp" "BaseRetencionDncp" NOT NULL DEFAULT 'PRECIO_VENTA_NETO',
    "monto_base_retencion_dncp" DECIMAL(20,4),
    "tratamiento_dncp" "TratamientoDncp" NOT NULL DEFAULT 'RETENCION_RECUPERABLE',
    "fecha_vigencia" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "observaciones" TEXT,
    "creado_por" INTEGER,
    "fecha_creacion" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "configuracion_financiera_pkey" PRIMARY KEY ("id_configuracion")
);

-- CreateTable
CREATE TABLE "parametro_fiscal" (
    "id_parametro" SERIAL NOT NULL,
    "codigo" VARCHAR(40) NOT NULL,
    "nombre" VARCHAR(150) NOT NULL,
    "tasa" DECIMAL(9,6) NOT NULL,
    "base_calculo" VARCHAR(60) NOT NULL,
    "vigencia_desde" DATE NOT NULL,
    "vigencia_hasta" DATE,
    "estado" "EstadoRegistro" NOT NULL DEFAULT 'ACTIVO',
    "observaciones" TEXT,
    "fecha_creacion" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "parametro_fiscal_pkey" PRIMARY KEY ("id_parametro")
);

-- CreateTable
CREATE TABLE "tipo_poliza" (
    "id_tipo_poliza" SERIAL NOT NULL,
    "codigo" VARCHAR(40) NOT NULL,
    "nombre" VARCHAR(150) NOT NULL,
    "descripcion" TEXT,
    "modalidad_sugerida" "ModalidadPoliza" NOT NULL,
    "base_asegurada_sugerida" DECIMAL(9,6),
    "tarifa_sugerida" DECIMAL(9,6),
    "orden" INTEGER NOT NULL DEFAULT 100,
    "estado" "EstadoRegistro" NOT NULL DEFAULT 'ACTIVO',

    CONSTRAINT "tipo_poliza_pkey" PRIMARY KEY ("id_tipo_poliza")
);

-- CreateTable
CREATE TABLE "analisis_financiero" (
    "id_analisis" SERIAL NOT NULL,
    "id_proyecto" INTEGER NOT NULL,
    "id_planilla_costo" INTEGER NOT NULL,
    "codigo_analisis" VARCHAR(30) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "id_version_anterior" INTEGER,
    "nombre_escenario" VARCHAR(200) NOT NULL,
    "tipo_escenario" "TipoEscenario" NOT NULL DEFAULT 'ESPERADO',
    "modo_calculo" "ModoAnalisis" NOT NULL,
    "criterio_utilidad" "CriterioUtilidad" NOT NULL DEFAULT 'NETO_SOBRE_PRECIO_NETO',
    "porcentaje_utilidad_deseada" DECIMAL(9,6),
    "presupuesto_cliente" DECIMAL(20,4),
    "presupuesto_incluye_iva" BOOLEAN NOT NULL DEFAULT true,
    "moneda" CHAR(3) NOT NULL DEFAULT 'PYG',
    "tipo_cambio" DECIMAL(14,4) NOT NULL,
    "precio_venta_bruto" DECIMAL(20,4),
    "precio_venta_neto" DECIMAL(20,4),
    "costo_total_proyecto" DECIMAL(20,4),
    "utilidad_calculada" DECIMAL(20,4),
    "margen_neto" DECIMAL(12,4),
    "cumple_objetivo" BOOLEAN,
    "error_calculo" TEXT,
    "calculado_en" TIMESTAMPTZ(3),
    "estado" "EstadoAnalisis" NOT NULL DEFAULT 'BORRADOR',
    "revision" INTEGER NOT NULL DEFAULT 0,
    "observaciones" TEXT,
    "creado_por" INTEGER NOT NULL,
    "fecha_creacion" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fecha_actualizacion" TIMESTAMPTZ(3) NOT NULL,
    "aprobado_por" INTEGER,
    "fecha_aprobacion" TIMESTAMPTZ(3),
    "anulado_por" INTEGER,
    "fecha_anulacion" TIMESTAMPTZ(3),
    "motivo_anulacion" TEXT,

    CONSTRAINT "analisis_financiero_pkey" PRIMARY KEY ("id_analisis")
);

-- CreateTable
CREATE TABLE "analisis_poliza" (
    "id_analisis_poliza" SERIAL NOT NULL,
    "id_analisis" INTEGER NOT NULL,
    "id_tipo_poliza" INTEGER NOT NULL,
    "nombre" VARCHAR(200) NOT NULL,
    "modalidad_calculo" "ModalidadPoliza" NOT NULL,
    "aseguradora" VARCHAR(200),
    "porcentaje_base_asegurada" DECIMAL(9,6),
    "tarifa_aseguradora" DECIMAL(9,6),
    "monto_asegurado" DECIMAL(20,4),
    "moneda_cobertura" CHAR(3),
    "costo_cotizado" DECIMAL(20,4),
    "moneda_cotizacion" CHAR(3),
    "tipo_cambio" DECIMAL(14,4),
    "fecha_cotizacion" DATE,
    "vigencia_desde" DATE,
    "vigencia_hasta" DATE,
    "activa" BOOLEAN NOT NULL DEFAULT true,
    "orden" INTEGER NOT NULL DEFAULT 1,
    "observaciones" TEXT,
    "precio_referencia" DECIMAL(20,4),
    "monto_asegurado_calculado" DECIMAL(20,4),
    "costo_calculado" DECIMAL(20,4) NOT NULL DEFAULT 0,

    CONSTRAINT "analisis_poliza_pkey" PRIMARY KEY ("id_analisis_poliza")
);

-- CreateTable
CREATE TABLE "analisis_concepto" (
    "id_analisis_concepto" SERIAL NOT NULL,
    "id_analisis" INTEGER NOT NULL,
    "nombre" VARCHAR(200) NOT NULL,
    "modalidad" "ModalidadConcepto" NOT NULL,
    "clasificacion" "ClasificacionConcepto" NOT NULL,
    "valor" DECIMAL(20,4) NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "orden" INTEGER NOT NULL DEFAULT 1,
    "importe_calculado" DECIMAL(20,4) NOT NULL DEFAULT 0,

    CONSTRAINT "analisis_concepto_pkey" PRIMARY KEY ("id_analisis_concepto")
);

-- CreateTable
CREATE TABLE "administracion_financiera" (
    "id_administracion" SERIAL NOT NULL,
    "id_analisis" INTEGER NOT NULL,
    "tipo_administracion" "TipoAdministracion" NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "porcentaje" DECIMAL(9,6) NOT NULL,
    "base_calculo" VARCHAR(30) NOT NULL,
    "base_utilizada" DECIMAL(20,4) NOT NULL,
    "importe_calculado" DECIMAL(20,4) NOT NULL,
    "fecha_aplicacion" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "observaciones" TEXT,

    CONSTRAINT "administracion_financiera_pkey" PRIMARY KEY ("id_administracion")
);

-- CreateTable
CREATE TABLE "resultado_financiero" (
    "id_resultado" SERIAL NOT NULL,
    "id_analisis" INTEGER NOT NULL,
    "precio_venta_bruto" DECIMAL(20,4) NOT NULL,
    "precio_venta_neto" DECIMAL(20,4) NOT NULL,
    "costo_proyecto" DECIMAL(20,4) NOT NULL,
    "iva_incluido_costos" DECIMAL(20,4) NOT NULL,
    "credito_fiscal" DECIMAL(20,4) NOT NULL,
    "costo_economico" DECIMAL(20,4) NOT NULL,
    "costo_administrativo_interno" DECIMAL(20,4) NOT NULL,
    "costo_administrativo_externo" DECIMAL(20,4) NOT NULL,
    "costo_polizas" DECIMAL(20,4) NOT NULL,
    "otros_costos_definitivos" DECIMAL(20,4) NOT NULL,
    "utilidad_antes_impuestos" DECIMAL(20,4) NOT NULL,
    "impuestos_definitivos" DECIMAL(20,4) NOT NULL,
    "utilidad_despues_impuestos" DECIMAL(20,4) NOT NULL,
    "utilidad_objetivo" DECIMAL(20,4) NOT NULL,
    "margen_neto" DECIMAL(12,4),
    "rentabilidad_sobre_costo" DECIMAL(12,4),
    "importe_cobrado" DECIMAL(20,4) NOT NULL,
    "flujo_caja" DECIMAL(20,4) NOT NULL,
    "pendiente_recuperar" DECIMAL(20,4) NOT NULL,
    "precio_minimo_aceptable" DECIMAL(20,4),
    "precio_objetivo" DECIMAL(20,4),
    "metodo_resolucion" VARCHAR(20),
    "iteraciones" INTEGER,
    "detalle" JSONB NOT NULL,
    "calculado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "resultado_financiero_pkey" PRIMARY KEY ("id_resultado")
);

-- CreateTable
CREATE TABLE "resultado_fiscal" (
    "id_resultado" SERIAL NOT NULL,
    "id_analisis" INTEGER NOT NULL,
    "iva_debito" DECIMAL(20,4) NOT NULL,
    "iva_credito" DECIMAL(20,4) NOT NULL,
    "iva_neto" DECIMAL(20,4) NOT NULL,
    "retencion_iva" DECIMAL(20,4) NOT NULL,
    "iva_a_pagar" DECIMAL(20,4) NOT NULL,
    "saldo_iva_a_favor" DECIMAL(20,4) NOT NULL,
    "base_imponible_renta" DECIMAL(20,4) NOT NULL,
    "impuesto_renta" DECIMAL(20,4) NOT NULL,
    "retencion_dncp" DECIMAL(20,4) NOT NULL,

    CONSTRAINT "resultado_fiscal_pkey" PRIMARY KEY ("id_resultado")
);

-- CreateIndex
CREATE UNIQUE INDEX "configuracion_financiera_id_analisis_key" ON "configuracion_financiera"("id_analisis");

-- CreateIndex
CREATE INDEX "configuracion_financiera_id_proyecto_fecha_vigencia_idx" ON "configuracion_financiera"("id_proyecto", "fecha_vigencia" DESC);

-- CreateIndex
CREATE INDEX "configuracion_financiera_creado_por_idx" ON "configuracion_financiera"("creado_por");

-- CreateIndex
CREATE UNIQUE INDEX "parametro_fiscal_codigo_vigencia_desde_key" ON "parametro_fiscal"("codigo", "vigencia_desde");

-- CreateIndex
CREATE UNIQUE INDEX "tipo_poliza_codigo_key" ON "tipo_poliza"("codigo");

-- CreateIndex
CREATE UNIQUE INDEX "analisis_financiero_id_version_anterior_key" ON "analisis_financiero"("id_version_anterior");

-- CreateIndex
CREATE INDEX "analisis_financiero_id_proyecto_estado_idx" ON "analisis_financiero"("id_proyecto", "estado");

-- CreateIndex
CREATE INDEX "analisis_financiero_id_planilla_costo_idx" ON "analisis_financiero"("id_planilla_costo");

-- CreateIndex
CREATE INDEX "analisis_financiero_creado_por_idx" ON "analisis_financiero"("creado_por");

-- CreateIndex
CREATE INDEX "analisis_financiero_aprobado_por_idx" ON "analisis_financiero"("aprobado_por");

-- CreateIndex
CREATE INDEX "analisis_financiero_anulado_por_idx" ON "analisis_financiero"("anulado_por");

-- CreateIndex
CREATE UNIQUE INDEX "analisis_financiero_id_proyecto_codigo_analisis_version_key" ON "analisis_financiero"("id_proyecto", "codigo_analisis", "version");

-- CreateIndex
CREATE INDEX "analisis_poliza_id_analisis_idx" ON "analisis_poliza"("id_analisis");

-- CreateIndex
CREATE INDEX "analisis_poliza_id_tipo_poliza_idx" ON "analisis_poliza"("id_tipo_poliza");

-- CreateIndex
CREATE INDEX "analisis_concepto_id_analisis_idx" ON "analisis_concepto"("id_analisis");

-- CreateIndex
CREATE UNIQUE INDEX "administracion_financiera_id_analisis_tipo_administracion_key" ON "administracion_financiera"("id_analisis", "tipo_administracion");

-- CreateIndex
CREATE UNIQUE INDEX "resultado_financiero_id_analisis_key" ON "resultado_financiero"("id_analisis");

-- CreateIndex
CREATE UNIQUE INDEX "resultado_fiscal_id_analisis_key" ON "resultado_fiscal"("id_analisis");

-- AddForeignKey
ALTER TABLE "configuracion_financiera" ADD CONSTRAINT "configuracion_financiera_id_proyecto_fkey" FOREIGN KEY ("id_proyecto") REFERENCES "proyecto"("id_proyecto") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "configuracion_financiera" ADD CONSTRAINT "configuracion_financiera_id_analisis_fkey" FOREIGN KEY ("id_analisis") REFERENCES "analisis_financiero"("id_analisis") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "configuracion_financiera" ADD CONSTRAINT "configuracion_financiera_creado_por_fkey" FOREIGN KEY ("creado_por") REFERENCES "usuario"("id_usuario") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analisis_financiero" ADD CONSTRAINT "analisis_financiero_id_proyecto_fkey" FOREIGN KEY ("id_proyecto") REFERENCES "proyecto"("id_proyecto") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analisis_financiero" ADD CONSTRAINT "analisis_financiero_id_planilla_costo_fkey" FOREIGN KEY ("id_planilla_costo") REFERENCES "planilla_costo"("id_planilla") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analisis_financiero" ADD CONSTRAINT "analisis_financiero_id_version_anterior_fkey" FOREIGN KEY ("id_version_anterior") REFERENCES "analisis_financiero"("id_analisis") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analisis_financiero" ADD CONSTRAINT "analisis_financiero_creado_por_fkey" FOREIGN KEY ("creado_por") REFERENCES "usuario"("id_usuario") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analisis_financiero" ADD CONSTRAINT "analisis_financiero_aprobado_por_fkey" FOREIGN KEY ("aprobado_por") REFERENCES "usuario"("id_usuario") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analisis_financiero" ADD CONSTRAINT "analisis_financiero_anulado_por_fkey" FOREIGN KEY ("anulado_por") REFERENCES "usuario"("id_usuario") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analisis_poliza" ADD CONSTRAINT "analisis_poliza_id_analisis_fkey" FOREIGN KEY ("id_analisis") REFERENCES "analisis_financiero"("id_analisis") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analisis_poliza" ADD CONSTRAINT "analisis_poliza_id_tipo_poliza_fkey" FOREIGN KEY ("id_tipo_poliza") REFERENCES "tipo_poliza"("id_tipo_poliza") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analisis_concepto" ADD CONSTRAINT "analisis_concepto_id_analisis_fkey" FOREIGN KEY ("id_analisis") REFERENCES "analisis_financiero"("id_analisis") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "administracion_financiera" ADD CONSTRAINT "administracion_financiera_id_analisis_fkey" FOREIGN KEY ("id_analisis") REFERENCES "analisis_financiero"("id_analisis") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resultado_financiero" ADD CONSTRAINT "resultado_financiero_id_analisis_fkey" FOREIGN KEY ("id_analisis") REFERENCES "analisis_financiero"("id_analisis") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resultado_fiscal" ADD CONSTRAINT "resultado_fiscal_id_analisis_fkey" FOREIGN KEY ("id_analisis") REFERENCES "analisis_financiero"("id_analisis") ON DELETE CASCADE ON UPDATE CASCADE;


-- =============================================================================
-- 2. Backfill
-- =============================================================================
-- 2a. Rubro de los servicios del catálogo (los bienes ya quedan BIEN por defecto)
UPDATE componente SET rubro_costo = 'SERVICIO' WHERE tipo_componente = 'SERVICIO';

-- 2b. Cabecera de TODAS las planillas: costo de ejecución y desglose de IVA desde sus líneas activas.
--     Tasa del catálogo; acreditabilidad NO configurada ⇒ crédito 0 (no se asume).
--     Las columnas nuevas no forman parte (todavía) del control de inmutabilidad, así que las planillas
--     cerradas reciben la información sin alterar ninguno de sus totales originales.
WITH lineas AS (
  SELECT ci.id_planilla, ic.costo_total AS cb,
         CASE WHEN c.condicion_iva = 'GRAVADO' THEN round(ic.costo_total / (1 + c.tasa_iva / 100), 4) ELSE ic.costo_total END AS bi,
         CASE WHEN c.tipo_componente = 'SERVICIO' THEN 'SERVICIOS' ELSE 'COMPONENTES' END AS grupo
    FROM item_componente ic
    JOIN costo_item ci ON ci.id_item = ic.id_item AND ci.estado = 'ACTIVO'
    JOIN componente c ON c.id_componente = ic.id_componente
), tot AS (
  SELECT id_planilla, sum(cb) cb, sum(bi) bi,
         sum(cb) FILTER (WHERE grupo = 'COMPONENTES') comp, sum(cb) FILTER (WHERE grupo = 'SERVICIOS') serv,
         count(*) FILTER (WHERE cb - bi > 0) sin_credito
    FROM lineas GROUP BY id_planilla
)
UPDATE planilla_costo p
   SET costo_ejecucion = t.cb, base_imponible = t.bi, iva_incluido = t.cb - t.bi, credito_fiscal = 0,
       iva_no_recuperable = t.cb - t.bi, costo_economico = t.cb,
       costo_grupo_componentes = coalesce(t.comp, 0), costo_grupo_servicios = coalesce(t.serv, 0), costo_grupo_otros = 0,
       lineas_sin_credito = t.sin_credito
  FROM tot t WHERE t.id_planilla = p.id_planilla;

-- 2c. Líneas de BORRADORES: snapshot tributario y desglose (el trigger de detalle lo permite en borrador)
UPDATE item_componente ic
   SET rubro_costo = c.rubro_costo, condicion_iva = c.condicion_iva, tasa_iva = c.tasa_iva, porcentaje_credito_fiscal = c.porcentaje_credito_fiscal,
       base_imponible = CASE WHEN c.condicion_iva = 'GRAVADO' THEN round(ic.costo_total / (1 + c.tasa_iva / 100), 4) ELSE ic.costo_total END,
       iva_incluido = ic.costo_total - CASE WHEN c.condicion_iva = 'GRAVADO' THEN round(ic.costo_total / (1 + c.tasa_iva / 100), 4) ELSE ic.costo_total END,
       credito_fiscal = 0, costo_economico = ic.costo_total
  FROM componente c, costo_item ci, planilla_costo p
 WHERE c.id_componente = ic.id_componente AND ci.id_item = ic.id_item AND p.id_planilla = ci.id_planilla AND p.estado = 'BORRADOR';

-- 2d. Los BORRADORES pasan al modelo EJECUCION_V2: el costo total deja de incluir administración y pólizas.
--     Sus filas de costo_administrativo NO se eliminan (quedan como histórico, ya no suman).
INSERT INTO auditoria (entidad, id_registro, id_proyecto, accion, valor_anterior, valor_nuevo)
SELECT 'PLANILLA_COSTO', p.id_planilla::text, p.id_proyecto, 'REINGENIERIA_COSTEO',
       jsonb_build_object('modelo', 'LEGACY_V1', 'costoTotal', p.costo_total, 'costoGestiones', p.costo_gestiones,
                          'costoAdministrativoExterno', p.costo_administrativo_externo, 'costoAdministrativoInterno', p.costo_administrativo_interno),
       jsonb_build_object('modelo', 'EJECUCION_V2', 'costoTotal', p.costo_ejecucion,
                          'nota', 'Administración y pólizas se calculan ahora en el Análisis financiero sobre el precio de venta; las filas de costo_administrativo se conservan como histórico')
  FROM planilla_costo p WHERE p.estado = 'BORRADOR';
UPDATE planilla_costo
   SET modelo_calculo = 'EJECUCION_V2', costo_total = costo_ejecucion, costo_total_local = round(costo_ejecucion * tipo_cambio, 0),
       costo_gestiones = 0, costo_administrativo_externo = 0, costo_administrativo_interno = 0
 WHERE estado = 'BORRADOR';

-- =============================================================================
-- 3. Inmutabilidad ampliada de la planilla (incluye el desglose nuevo)
-- =============================================================================
CREATE OR REPLACE FUNCTION fn_planilla_validar() RETURNS trigger AS $$
DECLARE
  n integer;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.id_proyecto <> OLD.id_proyecto OR NEW.codigo_planilla <> OLD.codigo_planilla OR NEW.version <> OLD.version
       OR NEW.id_version_anterior IS DISTINCT FROM OLD.id_version_anterior OR NEW.creado_por <> OLD.creado_por THEN
      RAISE EXCEPTION 'No se puede cambiar la identidad de una planilla (proyecto, código, versión, autor)'
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.estado <> OLD.estado AND NOT (
         (OLD.estado = 'BORRADOR'    AND NEW.estado IN ('EN_REVISION', 'ANULADA'))
      OR (OLD.estado = 'EN_REVISION' AND NEW.estado IN ('BORRADOR', 'APROBADA', 'ANULADA'))
      OR (OLD.estado = 'APROBADA'    AND NEW.estado IN ('REEMPLAZADA', 'ANULADA'))
    ) THEN
      RAISE EXCEPTION 'Transición de estado no permitida: % → %', OLD.estado, NEW.estado
        USING ERRCODE = 'check_violation';
    END IF;
    -- El modelo de cálculo solo puede pasar de LEGACY_V1 a EJECUCION_V2 y únicamente en borrador
    IF NEW.modelo_calculo <> OLD.modelo_calculo AND NOT (OLD.modelo_calculo = 'LEGACY_V1' AND NEW.modelo_calculo = 'EJECUCION_V2' AND OLD.estado = 'BORRADOR') THEN
      RAISE EXCEPTION 'El modelo de cálculo de la planilla no puede cambiar en estado %', OLD.estado USING ERRCODE = 'check_violation';
    END IF;
    IF OLD.estado <> 'BORRADOR' AND (
         NEW.nombre <> OLD.nombre OR NEW.tipo_cambio <> OLD.tipo_cambio OR NEW.fecha_tipo_cambio <> OLD.fecha_tipo_cambio
      OR NEW.costo_componentes <> OLD.costo_componentes OR NEW.costo_gestiones <> OLD.costo_gestiones
      OR NEW.costo_administrativo_externo <> OLD.costo_administrativo_externo
      OR NEW.costo_administrativo_interno <> OLD.costo_administrativo_interno
      OR NEW.costo_total <> OLD.costo_total OR NEW.costo_total_local <> OLD.costo_total_local
      OR NEW.costo_ejecucion <> OLD.costo_ejecucion OR NEW.costo_grupo_componentes <> OLD.costo_grupo_componentes
      OR NEW.costo_grupo_servicios <> OLD.costo_grupo_servicios OR NEW.costo_grupo_otros <> OLD.costo_grupo_otros
      OR NEW.base_imponible <> OLD.base_imponible OR NEW.iva_incluido <> OLD.iva_incluido
      OR NEW.credito_fiscal <> OLD.credito_fiscal OR NEW.iva_no_recuperable <> OLD.iva_no_recuperable
      OR NEW.costo_economico <> OLD.costo_economico
      OR NEW.observaciones IS DISTINCT FROM OLD.observaciones) THEN
      RAISE EXCEPTION 'La planilla % v% está en estado % y no puede modificarse; genere una nueva versión',
        OLD.codigo_planilla, OLD.version, OLD.estado USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('planilla:' || NEW.id_proyecto || ':' || NEW.codigo_planilla));

  IF NEW.estado IN ('BORRADOR', 'EN_REVISION') THEN
    SELECT count(*) INTO n FROM planilla_costo
     WHERE id_proyecto = NEW.id_proyecto AND codigo_planilla = NEW.codigo_planilla
       AND estado IN ('BORRADOR', 'EN_REVISION') AND id_planilla <> NEW.id_planilla;
    IF n > 0 THEN
      RAISE EXCEPTION 'Ya existe una versión abierta (borrador o en revisión) de la planilla %', NEW.codigo_planilla
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF NEW.estado = 'APROBADA' THEN
    SELECT count(*) INTO n FROM planilla_costo
     WHERE id_proyecto = NEW.id_proyecto AND codigo_planilla = NEW.codigo_planilla
       AND estado = 'APROBADA' AND id_planilla <> NEW.id_planilla;
    IF n > 0 THEN
      RAISE EXCEPTION 'Ya existe una versión aprobada de la planilla %; debe reemplazarse primero', NEW.codigo_planilla
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- Las planillas EJECUCION_V2 no admiten costos administrativos (se gestionan en el análisis financiero)
CREATE OR REPLACE FUNCTION fn_costo_admin_solo_legacy() RETURNS trigger AS $$
DECLARE v_modelo "ModeloCalculoPlanilla";
BEGIN
  SELECT modelo_calculo INTO v_modelo FROM planilla_costo WHERE id_planilla = NEW.id_planilla;
  IF v_modelo = 'EJECUCION_V2' THEN
    RAISE EXCEPTION 'Las planillas de costo de ejecución no admiten costos administrativos: utilice el Análisis financiero'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER trg_costo_admin_solo_legacy BEFORE INSERT ON costo_administrativo FOR EACH ROW EXECUTE FUNCTION fn_costo_admin_solo_legacy();

-- =============================================================================
-- 4. Restricciones del modelo financiero
-- =============================================================================
ALTER TABLE componente ADD CONSTRAINT ck_componente_iva CHECK (tasa_iva BETWEEN 0 AND 100 AND (porcentaje_credito_fiscal IS NULL OR porcentaje_credito_fiscal BETWEEN 0 AND 100));
ALTER TABLE item_componente ADD CONSTRAINT ck_item_componente_iva CHECK ((tasa_iva IS NULL OR tasa_iva BETWEEN 0 AND 100) AND (porcentaje_credito_fiscal IS NULL OR porcentaje_credito_fiscal BETWEEN 0 AND 100));

ALTER TABLE configuracion_financiera
  ADD CONSTRAINT ck_conf_base_admin_interno CHECK (base_admin_interno = 'PRECIO_VENTA_BRUTO'),
  ADD CONSTRAINT ck_conf_base_admin_externo CHECK (base_admin_externo = 'PRECIO_VENTA_NETO'),
  ADD CONSTRAINT ck_conf_porcentajes CHECK (
        porcentaje_admin_interno BETWEEN 0 AND 100 AND porcentaje_admin_externo BETWEEN 0 AND 100
    AND tasa_iva BETWEEN 0 AND 100 AND porcentaje_retencion_iva BETWEEN 0 AND 100 AND tasa_renta BETWEEN 0 AND 100
    AND porcentaje_retencion_dncp BETWEEN 0 AND 100
    AND (porcentaje_credito_uniforme IS NULL OR porcentaje_credito_uniforme BETWEEN 0 AND 100)
    AND (porcentaje_utilidad_deseada IS NULL OR porcentaje_utilidad_deseada >= 0)
    AND (utilidad_absoluta_deseada IS NULL OR utilidad_absoluta_deseada >= 0)),
  ADD CONSTRAINT ck_conf_utilidad CHECK (
    (criterio_utilidad = 'UTILIDAD_ABSOLUTA' AND utilidad_absoluta_deseada IS NOT NULL)
    OR (criterio_utilidad <> 'UTILIDAD_ABSOLUTA' AND porcentaje_utilidad_deseada IS NOT NULL)),
  ADD CONSTRAINT ck_conf_credito_uniforme CHECK (tratamiento_credito <> 'PORCENTAJE_UNIFORME' OR porcentaje_credito_uniforme IS NOT NULL),
  ADD CONSTRAINT ck_conf_montos_manuales CHECK (
    (base_retencion_iva <> 'MONTO_MANUAL' OR monto_base_retencion_iva IS NOT NULL)
    AND (base_renta <> 'MONTO_MANUAL' OR monto_base_renta IS NOT NULL)
    AND (base_retencion_dncp <> 'MONTO_MANUAL' OR monto_base_retencion_dncp IS NOT NULL));

ALTER TABLE administracion_financiera
  ADD CONSTRAINT ck_admin_base_por_tipo CHECK (
    (tipo_administracion = 'INTERNA' AND base_calculo = 'PRECIO_VENTA_BRUTO')
    OR (tipo_administracion = 'EXTERNA' AND base_calculo = 'PRECIO_VENTA_NETO')),
  ADD CONSTRAINT ck_admin_valores CHECK (porcentaje BETWEEN 0 AND 100 AND base_utilizada >= 0 AND importe_calculado >= 0);

ALTER TABLE analisis_poliza
  ADD CONSTRAINT ck_poliza_valores CHECK (
        (porcentaje_base_asegurada IS NULL OR porcentaje_base_asegurada BETWEEN 0 AND 100)
    AND (tarifa_aseguradora IS NULL OR tarifa_aseguradora BETWEEN 0 AND 100)
    AND (monto_asegurado IS NULL OR monto_asegurado >= 0) AND (costo_cotizado IS NULL OR costo_cotizado >= 0)
    AND (tipo_cambio IS NULL OR tipo_cambio > 0) AND costo_calculado >= 0),
  ADD CONSTRAINT ck_poliza_modalidad CHECK (
    CASE modalidad_calculo
      WHEN 'PCT_PRECIO_BRUTO' THEN porcentaje_base_asegurada IS NOT NULL AND tarifa_aseguradora IS NOT NULL
      WHEN 'PCT_PRECIO_NETO' THEN porcentaje_base_asegurada IS NOT NULL AND tarifa_aseguradora IS NOT NULL
      WHEN 'PCT_MONTO_ASEGURADO' THEN monto_asegurado IS NOT NULL AND tarifa_aseguradora IS NOT NULL
      WHEN 'MANUAL' THEN costo_cotizado IS NOT NULL AND coalesce(trim(observaciones), '') <> ''
      ELSE costo_cotizado IS NOT NULL
    END);

ALTER TABLE analisis_concepto ADD CONSTRAINT ck_concepto_valor CHECK (valor >= 0 AND (modalidad = 'IMPORTE_FIJO' OR valor <= 100));
ALTER TABLE analisis_financiero
  ADD CONSTRAINT ck_analisis_valores CHECK (tipo_cambio > 0 AND (presupuesto_cliente IS NULL OR presupuesto_cliente > 0)),
  ADD CONSTRAINT ck_analisis_presupuesto CHECK (modo_calculo <> 'PRESUPUESTO_CLIENTE' OR presupuesto_cliente IS NOT NULL),
  ADD CONSTRAINT ck_analisis_moneda CHECK (moneda IN ('PYG', 'USD')),
  ADD CONSTRAINT ck_analisis_anulacion CHECK (estado <> 'ANULADO' OR coalesce(trim(motivo_anulacion), '') <> ''),
  ADD CONSTRAINT ck_analisis_aprobacion CHECK (estado NOT IN ('APROBADO', 'REEMPLAZADO') OR aprobado_por IS NOT NULL);

-- =============================================================================
-- 5. Triggers del análisis financiero: serie, versión, inmutabilidad, sin borrado físico
-- =============================================================================
CREATE OR REPLACE FUNCTION fn_analisis_validar() RETURNS trigger AS $$
DECLARE
  n integer;
  prev analisis_financiero%ROWTYPE;
BEGIN
  IF TG_OP = 'INSERT' AND NEW.id_version_anterior IS NOT NULL THEN
    SELECT * INTO prev FROM analisis_financiero WHERE id_analisis = NEW.id_version_anterior;
    IF prev.id_proyecto <> NEW.id_proyecto OR prev.codigo_analisis <> NEW.codigo_analisis OR prev.version + 1 <> NEW.version THEN
      RAISE EXCEPTION 'La versión anterior del análisis no corresponde a la misma serie o no es consecutiva' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.id_proyecto <> OLD.id_proyecto OR NEW.codigo_analisis <> OLD.codigo_analisis OR NEW.version <> OLD.version
       OR NEW.id_version_anterior IS DISTINCT FROM OLD.id_version_anterior OR NEW.creado_por <> OLD.creado_por THEN
      RAISE EXCEPTION 'No se puede cambiar la identidad de un análisis financiero' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.estado <> OLD.estado AND NOT (
         (OLD.estado = 'BORRADOR' AND NEW.estado IN ('APROBADO', 'ANULADO'))
      OR (OLD.estado = 'APROBADO' AND NEW.estado IN ('REEMPLAZADO', 'ANULADO'))
    ) THEN
      RAISE EXCEPTION 'Transición de estado del análisis no permitida: % → %', OLD.estado, NEW.estado USING ERRCODE = 'check_violation';
    END IF;
    IF OLD.estado <> 'BORRADOR' AND (
         NEW.id_planilla_costo <> OLD.id_planilla_costo OR NEW.nombre_escenario <> OLD.nombre_escenario
      OR NEW.tipo_escenario <> OLD.tipo_escenario OR NEW.modo_calculo <> OLD.modo_calculo
      OR NEW.criterio_utilidad <> OLD.criterio_utilidad
      OR NEW.porcentaje_utilidad_deseada IS DISTINCT FROM OLD.porcentaje_utilidad_deseada
      OR NEW.presupuesto_cliente IS DISTINCT FROM OLD.presupuesto_cliente OR NEW.presupuesto_incluye_iva <> OLD.presupuesto_incluye_iva
      OR NEW.moneda <> OLD.moneda OR NEW.tipo_cambio <> OLD.tipo_cambio
      OR NEW.precio_venta_bruto IS DISTINCT FROM OLD.precio_venta_bruto OR NEW.precio_venta_neto IS DISTINCT FROM OLD.precio_venta_neto
      OR NEW.costo_total_proyecto IS DISTINCT FROM OLD.costo_total_proyecto OR NEW.utilidad_calculada IS DISTINCT FROM OLD.utilidad_calculada
      OR NEW.margen_neto IS DISTINCT FROM OLD.margen_neto OR NEW.calculado_en IS DISTINCT FROM OLD.calculado_en
      OR NEW.observaciones IS DISTINCT FROM OLD.observaciones) THEN
      RAISE EXCEPTION 'El análisis % v% está en estado % y no puede modificarse; genere una nueva versión',
        OLD.codigo_analisis, OLD.version, OLD.estado USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('analisis:' || NEW.id_proyecto || ':' || NEW.codigo_analisis));
  IF NEW.estado = 'BORRADOR' THEN
    SELECT count(*) INTO n FROM analisis_financiero
     WHERE id_proyecto = NEW.id_proyecto AND codigo_analisis = NEW.codigo_analisis AND estado = 'BORRADOR' AND id_analisis <> NEW.id_analisis;
    IF n > 0 THEN
      RAISE EXCEPTION 'Ya existe una versión en borrador del análisis %', NEW.codigo_analisis USING ERRCODE = 'check_violation';
    END IF;
  ELSIF NEW.estado = 'APROBADO' THEN
    SELECT count(*) INTO n FROM analisis_financiero
     WHERE id_proyecto = NEW.id_proyecto AND codigo_analisis = NEW.codigo_analisis AND estado = 'APROBADO' AND id_analisis <> NEW.id_analisis;
    IF n > 0 THEN
      RAISE EXCEPTION 'Ya existe una versión aprobada del análisis %; debe reemplazarse primero', NEW.codigo_analisis USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER trg_analisis_validar BEFORE INSERT OR UPDATE ON analisis_financiero FOR EACH ROW EXECUTE FUNCTION fn_analisis_validar();
CREATE TRIGGER trg_analisis_sin_borrado BEFORE DELETE ON analisis_financiero FOR EACH ROW EXECUTE FUNCTION fn_sin_borrado_fisico();

-- Detalle del análisis editable solo en BORRADOR
CREATE OR REPLACE FUNCTION fn_detalle_analisis_editable() RETURNS trigger AS $$
DECLARE
  r record;
  v_estado "EstadoAnalisis";
BEGIN
  r := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  IF r.id_analisis IS NULL THEN
    RETURN r; -- configuración predeterminada o de proyecto
  END IF;
  SELECT estado INTO v_estado FROM analisis_financiero WHERE id_analisis = r.id_analisis;
  IF v_estado IS NOT NULL AND v_estado <> 'BORRADOR' THEN
    RAISE EXCEPTION 'El análisis financiero está en estado % y su detalle no puede modificarse', v_estado USING ERRCODE = 'check_violation';
  END IF;
  RETURN r;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER trg_conf_fin_editable BEFORE INSERT OR UPDATE OR DELETE ON configuracion_financiera FOR EACH ROW EXECUTE FUNCTION fn_detalle_analisis_editable();
CREATE TRIGGER trg_poliza_editable BEFORE INSERT OR UPDATE OR DELETE ON analisis_poliza FOR EACH ROW EXECUTE FUNCTION fn_detalle_analisis_editable();
CREATE TRIGGER trg_concepto_editable BEFORE INSERT OR UPDATE OR DELETE ON analisis_concepto FOR EACH ROW EXECUTE FUNCTION fn_detalle_analisis_editable();
CREATE TRIGGER trg_admin_fin_editable BEFORE INSERT OR UPDATE OR DELETE ON administracion_financiera FOR EACH ROW EXECUTE FUNCTION fn_detalle_analisis_editable();
CREATE TRIGGER trg_resultado_fin_editable BEFORE INSERT OR UPDATE OR DELETE ON resultado_financiero FOR EACH ROW EXECUTE FUNCTION fn_detalle_analisis_editable();
CREATE TRIGGER trg_resultado_fiscal_editable BEFORE INSERT OR UPDATE OR DELETE ON resultado_fiscal FOR EACH ROW EXECUTE FUNCTION fn_detalle_analisis_editable();

-- Configuración predeterminada y de proyecto: solo inserción (historial)
CREATE OR REPLACE FUNCTION fn_conf_historial() RETURNS trigger AS $$
BEGIN
  IF OLD.id_analisis IS NULL THEN
    RAISE EXCEPTION 'La configuración financiera predeterminada o de proyecto no se modifica: registre una nueva vigencia'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER trg_conf_historial BEFORE UPDATE OR DELETE ON configuracion_financiera FOR EACH ROW EXECUTE FUNCTION fn_conf_historial();
-- Parámetros fiscales: solo se permite cerrar la vigencia abierta (vigencia_hasta); nunca borrar
CREATE OR REPLACE FUNCTION fn_parametro_fiscal_historial() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.vigencia_hasta IS NOT NULL OR NEW.codigo <> OLD.codigo OR NEW.tasa <> OLD.tasa
     OR NEW.vigencia_desde <> OLD.vigencia_desde OR NEW.base_calculo <> OLD.base_calculo THEN
    RAISE EXCEPTION 'Los parámetros fiscales son históricos: registre una nueva vigencia' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER trg_parametro_fiscal_historial BEFORE UPDATE OR DELETE ON parametro_fiscal FOR EACH ROW EXECUTE FUNCTION fn_parametro_fiscal_historial();

-- =============================================================================
-- 6. Catálogos iniciales (valores de referencia, todos editables)
-- =============================================================================
INSERT INTO tipo_poliza (codigo, nombre, descripcion, modalidad_sugerida, base_asegurada_sugerida, tarifa_sugerida, orden) VALUES
  ('MANTENIMIENTO_OFERTA', 'Garantía de mantenimiento de oferta', 'Garantiza la oferta durante el proceso', 'PCT_PRECIO_BRUTO', 5, 0.7, 10),
  ('FIEL_CUMPLIMIENTO', 'Garantía de fiel cumplimiento', 'Garantiza la ejecución del contrato', 'PCT_PRECIO_BRUTO', 30, 0.4, 20),
  ('ANTICIPO', 'Garantía de anticipo', 'Garantiza el anticipo recibido', 'PCT_PRECIO_BRUTO', NULL, NULL, 30),
  ('CALIDAD', 'Garantía de calidad', 'Garantiza la calidad de bienes y servicios', 'PCT_PRECIO_BRUTO', NULL, NULL, 40),
  ('MANTENIMIENTO_SERVICIO', 'Garantía de mantenimiento del servicio', 'Garantiza el servicio post-entrega', 'PCT_PRECIO_BRUTO', NULL, NULL, 50),
  ('ACCIDENTES_PERSONALES', 'Accidentes personales', 'Cobertura exigida por el cliente; costo por cotización', 'COTIZACION', NULL, NULL, 60),
  ('RESPONSABILIDAD_CIVIL', 'Responsabilidad civil', 'Cobertura de responsabilidad civil', 'COTIZACION', NULL, NULL, 70),
  ('OTRA', 'Otras', 'Otras pólizas', 'MANUAL', NULL, NULL, 999);

INSERT INTO parametro_fiscal (codigo, nombre, tasa, base_calculo, vigencia_desde, observaciones) VALUES
  ('IVA_GENERAL', 'IVA tasa general', 10, 'Precio de venta neto', '2020-01-01', 'Valor de referencia'),
  ('IVA_REDUCIDO', 'IVA tasa reducida', 5, 'Precio de venta neto', '2020-01-01', 'Valor de referencia'),
  ('IMPUESTO_RENTA', 'Impuesto a la renta empresarial', 10, 'Resultado antes de impuestos', '2020-01-01', 'Valor de referencia'),
  ('RETENCION_IVA', 'Retención de IVA', 30, 'IVA débito', '2020-01-01', 'Valor de referencia'),
  ('RETENCION_DNCP', 'Retención DNCP', 0.5, 'Precio de venta neto', '2020-01-01', 'Valor de referencia');

INSERT INTO configuracion_financiera (porcentaje_admin_interno, porcentaje_admin_externo, criterio_utilidad, porcentaje_utilidad_deseada,
  tasa_iva, tratamiento_credito, retencion_iva_aplica, porcentaje_retencion_iva, base_retencion_iva, renta_aplica, tasa_renta,
  base_renta, retencion_dncp_aplica, porcentaje_retencion_dncp, base_retencion_dncp, tratamiento_dncp, observaciones)
VALUES (1.5, 20, 'NETO_SOBRE_PRECIO_NETO', 35, 10, 'SEGUN_COMPONENTES', true, 30, 'IVA_DEBITO', true, 10,
  'RESULTADO_ANTES_IMPUESTOS', false, 0.5, 'PRECIO_VENTA_NETO', 'RETENCION_RECUPERABLE',
  'Configuración predeterminada inicial: valores de referencia, no obligatorios');

-- =============================================================================
-- 7. Permisos (y asignación a los roles de sistema que ya existan)
-- =============================================================================
INSERT INTO permiso (codigo, descripcion, modulo, solo_global) VALUES
  ('finanzas.analisis.ver', 'Consultar análisis financieros', 'finanzas', false),
  ('finanzas.analisis.editar', 'Crear y editar análisis financieros, pólizas y escenarios', 'finanzas', false),
  ('finanzas.analisis.aprobar', 'Aprobar y anular análisis financieros', 'finanzas', false),
  ('finanzas.configuracion.administrar', 'Administrar la configuración financiera predeterminada, parámetros fiscales y tipos de póliza', 'finanzas', true)
ON CONFLICT (codigo) DO NOTHING;

INSERT INTO rol_permiso (id_rol, id_permiso)
SELECT r.id_rol, p.id_permiso
  FROM rol r JOIN permiso p ON
       (r.codigo = 'ADMINISTRADOR' AND p.modulo = 'finanzas')
    OR (r.codigo = 'GERENCIA' AND p.codigo IN ('finanzas.analisis.ver', 'finanzas.analisis.editar', 'finanzas.analisis.aprobar', 'finanzas.configuracion.administrar'))
    OR (r.codigo = 'COORDINADOR_PROYECTO' AND p.codigo IN ('finanzas.analisis.ver', 'finanzas.analisis.editar', 'finanzas.analisis.aprobar'))
    OR (r.codigo IN ('INGENIERO_PREVENTA', 'ASESOR_COMERCIAL') AND p.codigo IN ('finanzas.analisis.ver', 'finanzas.analisis.editar'))
ON CONFLICT DO NOTHING;
