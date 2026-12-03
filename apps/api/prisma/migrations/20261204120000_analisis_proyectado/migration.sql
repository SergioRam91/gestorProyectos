-- Análisis financiero proyectado a nivel de proyecto (especificación "Reingeniería del costo de adquisición y
-- análisis financiero proyectado"). Migración NO destructiva: solo agrega valores de enumeración y columnas con
-- valores por defecto neutros. No se modifica ningún registro existente ni se inventan datos tributarios.

-- 1. Estimación de importación y nacionalización por importe fijo (además del porcentaje y del detalle)
ALTER TYPE "MetodoCostosAdicionales" ADD VALUE IF NOT EXISTS 'ESTIMACION_IMPORTE_FIJO';
ALTER TABLE componente_distribuidor ADD COLUMN "importe_estimacion" DECIMAL(18,6);

ALTER TABLE componente_distribuidor DROP CONSTRAINT chk_alternativa_estimacion;
-- Se compara como texto: el valor nuevo del enum no puede usarse como literal en la misma transacción.
ALTER TABLE componente_distribuidor ADD CONSTRAINT chk_alternativa_estimacion CHECK (
  (porcentaje_estimacion IS NULL OR (porcentaje_estimacion >= 0 AND porcentaje_estimacion <= 500))
  AND (importe_estimacion IS NULL OR importe_estimacion >= 0)
  AND (metodo_costos::text <> 'ESTIMACION_PORCENTUAL' OR porcentaje_estimacion IS NOT NULL)
  AND (metodo_costos::text <> 'ESTIMACION_IMPORTE_FIJO' OR importe_estimacion IS NOT NULL));

-- 2. Otras retenciones configurables del análisis (recuperables o definitivas)
ALTER TYPE "ClasificacionConcepto" ADD VALUE IF NOT EXISTS 'RETENCION_RECUPERABLE';
ALTER TYPE "ClasificacionConcepto" ADD VALUE IF NOT EXISTS 'RETENCION_DEFINITIVA';

-- 3. Retención de renta (imputable al impuesto a la renta) y deducciones de la base imponible.
--    Por defecto no aplica y las deducciones son 0: los análisis existentes calculan exactamente igual.
ALTER TABLE configuracion_financiera
  ADD COLUMN "retencion_renta_aplica" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "porcentaje_retencion_renta" DECIMAL(9,6) NOT NULL DEFAULT 0,
  ADD COLUMN "base_retencion_renta" "BaseRetencionDncp" NOT NULL DEFAULT 'PRECIO_VENTA_NETO',
  ADD COLUMN "monto_base_retencion_renta" DECIMAL(20,4),
  ADD COLUMN "deducciones_renta" DECIMAL(20,4) NOT NULL DEFAULT 0;

ALTER TABLE configuracion_financiera
  ADD CONSTRAINT ck_conf_retencion_renta CHECK (
    porcentaje_retencion_renta >= 0 AND porcentaje_retencion_renta <= 100
    AND deducciones_renta >= 0
    AND (base_retencion_renta <> 'MONTO_MANUAL' OR monto_base_retencion_renta IS NOT NULL));
