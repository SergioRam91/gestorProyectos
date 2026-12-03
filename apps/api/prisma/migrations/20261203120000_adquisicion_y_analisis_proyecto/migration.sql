-- =============================================================================
-- Reingeniería del costo de adquisición y análisis financiero a nivel de proyecto
-- No elimina datos: la única restricción que se quita es UNIQUE(componente, distribuidor),
-- para permitir varias alternativas de adquisición por proveedor.
-- =============================================================================

-- CreateEnum
CREATE TYPE "ModalidadAdquisicion" AS ENUM ('DISTRIBUIDOR_LOCAL', 'DISTRIBUIDOR_EXTRANJERO', 'IMPORTACION_DIRECTA', 'PRECIO_LISTA');

-- CreateEnum
CREATE TYPE "ModoIva" AS ENUM ('INCLUIDO', 'ADICIONAL');

-- CreateEnum
CREATE TYPE "AcreditabilidadIva" AS ENUM ('TOTAL', 'PARCIAL', 'NO_ACREDITABLE', 'NO_DEFINIDA');

-- CreateEnum
CREATE TYPE "CategoriaConceptoAdquisicion" AS ENUM ('TRANSPORTE_INTERNACIONAL', 'SEGURO_INTERNACIONAL', 'TRANSPORTE_LOCAL', 'DESPACHO_ADUANERO', 'ARANCELES', 'IVA_IMPORTACION', 'TASAS_ADUANERAS', 'GASTOS_NACIONALIZACION', 'HONORARIOS', 'ALMACENAMIENTO', 'MANIPULACION', 'OTROS_IMPUESTOS', 'OTROS_GASTOS');

-- CreateEnum
CREATE TYPE "TipoCalculoConcepto" AS ENUM ('IMPORTE_MANUAL', 'PORCENTAJE_BASE', 'FORMULA', 'INFORMATIVO');

-- CreateEnum
CREATE TYPE "BaseConceptoAdquisicion" AS ENUM ('PRECIO_ORIGEN', 'VALOR_CIF', 'VALOR_ADUANA', 'SUBTOTAL_ACUMULADO');

-- CreateEnum
CREATE TYPE "EstadoConceptoAdquisicion" AS ENUM ('ESTIMADO', 'CONFIRMADO', 'DESCARTADO');

-- CreateEnum
CREATE TYPE "MetodoCostosAdicionales" AS ENUM ('DETALLADO', 'ESTIMACION_PORCENTUAL');

-- CreateEnum
CREATE TYPE "EstadoCosto" AS ENUM ('CONFIRMADO', 'ESTIMADO', 'PENDIENTE_REVISION');

-- AlterEnum
ALTER TYPE "TipoEscenario" ADD VALUE 'UTILIDAD_OBJETIVO';

-- DropIndex
DROP INDEX "componente_distribuidor_id_componente_id_distribuidor_key";

-- AlterTable
ALTER TABLE "componente_distribuidor" ADD COLUMN     "codigo_incoterm" VARCHAR(10),
ADD COLUMN     "costo_economico" DECIMAL(18,6) NOT NULL DEFAULT 0,
ADD COLUMN     "credito_reconocido" DECIMAL(18,6) NOT NULL DEFAULT 0,
ADD COLUMN     "detalle_calculo" JSONB,
ADD COLUMN     "estado_costo" "EstadoCosto" NOT NULL DEFAULT 'CONFIRMADO',
ADD COLUMN     "id_pais_origen" INTEGER,
ADD COLUMN     "importe_estimado" DECIMAL(18,6) NOT NULL DEFAULT 0,
ADD COLUMN     "iva_acreditabilidad" "AcreditabilidadIva" NOT NULL DEFAULT 'NO_DEFINIDA',
ADD COLUMN     "iva_adicional" DECIMAL(18,6) NOT NULL DEFAULT 0,
ADD COLUMN     "iva_condicion" "CondicionIva" NOT NULL DEFAULT 'GRAVADO',
ADD COLUMN     "iva_contenido" DECIMAL(18,6) NOT NULL DEFAULT 0,
ADD COLUMN     "iva_modo" "ModoIva" NOT NULL DEFAULT 'INCLUIDO',
ADD COLUMN     "iva_porcentaje_acreditable" DECIMAL(9,6),
ADD COLUMN     "iva_tasa" DECIMAL(5,2) NOT NULL DEFAULT 10,
ADD COLUMN     "lugar_convenido" VARCHAR(150),
ADD COLUMN     "metodo_costos" "MetodoCostosAdicionales" NOT NULL DEFAULT 'DETALLADO',
ADD COLUMN     "modalidad_adquisicion" "ModalidadAdquisicion",
ADD COLUMN     "nombre" VARCHAR(150),
ADD COLUMN     "pendiente_revision" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "porcentaje_estimacion" DECIMAL(9,6),
ADD COLUMN     "precio_bruto_origen" DECIMAL(18,6) NOT NULL DEFAULT 0,
ADD COLUMN     "preferida" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "total_adicionales" DECIMAL(18,6) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "item_componente" ADD COLUMN     "composicion_snapshot" JSONB,
ADD COLUMN     "costo_economico_unitario_snapshot" DECIMAL(18,6),
ADD COLUMN     "costos_adicionales_snapshot" DECIMAL(18,6),
ADD COLUMN     "credito_unitario_snapshot" DECIMAL(18,6),
ADD COLUMN     "estado_costo" "EstadoCosto",
ADD COLUMN     "id_alternativa" INTEGER,
ADD COLUMN     "incoterm_snapshot" VARCHAR(10),
ADD COLUMN     "iva_unitario_snapshot" DECIMAL(18,6),
ADD COLUMN     "lugar_convenido_snapshot" VARCHAR(150),
ADD COLUMN     "modalidad_snapshot" "ModalidadAdquisicion",
ADD COLUMN     "precio_origen_snapshot" DECIMAL(18,6);

-- AlterTable
ALTER TABLE "planilla_costo" ADD COLUMN     "costo_confirmado" DECIMAL(18,4) NOT NULL DEFAULT 0,
ADD COLUMN     "costo_estimado" DECIMAL(18,4) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "incoterm" (
    "codigo" VARCHAR(10) NOT NULL,
    "nombre" VARCHAR(120) NOT NULL,
    "descripcion" TEXT,
    "orden" INTEGER NOT NULL DEFAULT 0,
    "estado" "EstadoRegistro" NOT NULL DEFAULT 'ACTIVO',

    CONSTRAINT "incoterm_pkey" PRIMARY KEY ("codigo")
);

-- CreateTable
CREATE TABLE "concepto_costo_adquisicion" (
    "id_concepto_adquisicion" SERIAL NOT NULL,
    "id_alternativa" INTEGER NOT NULL,
    "orden" INTEGER NOT NULL,
    "descripcion" VARCHAR(250) NOT NULL,
    "categoria" "CategoriaConceptoAdquisicion" NOT NULL,
    "tipo_calculo" "TipoCalculoConcepto" NOT NULL,
    "importe" DECIMAL(18,6),
    "moneda" CHAR(3) NOT NULL,
    "tipo_cambio" DECIMAL(14,4),
    "fecha_tipo_cambio" DATE,
    "fuente_tipo_cambio" VARCHAR(100),
    "base" "BaseConceptoAdquisicion",
    "porcentaje" DECIMAL(12,6),
    "formula" VARCHAR(500),
    "iva_condicion" "CondicionIva" NOT NULL,
    "iva_tasa" DECIMAL(5,2) NOT NULL,
    "iva_modo" "ModoIva" NOT NULL,
    "iva_acreditabilidad" "AcreditabilidadIva" NOT NULL,
    "iva_porcentaje_acreditable" DECIMAL(9,6),
    "proveedor_responsable" VARCHAR(200),
    "documento_respaldo" VARCHAR(200),
    "observaciones" TEXT,
    "estado" "EstadoConceptoAdquisicion" NOT NULL DEFAULT 'ESTIMADO',
    "importe_calculado" DECIMAL(18,6) NOT NULL DEFAULT 0,
    "iva_calculado" DECIMAL(18,6) NOT NULL DEFAULT 0,
    "credito_calculado" DECIMAL(18,6) NOT NULL DEFAULT 0,
    "total_calculado" DECIMAL(18,6) NOT NULL DEFAULT 0,
    "computado" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "concepto_costo_adquisicion_pkey" PRIMARY KEY ("id_concepto_adquisicion")
);

-- CreateTable
CREATE TABLE "parametro_estimacion_importacion" (
    "id_parametro_estimacion" SERIAL NOT NULL,
    "descripcion" VARCHAR(200) NOT NULL,
    "modalidad" "ModalidadAdquisicion",
    "id_pais_origen" INTEGER,
    "id_distribuidor" INTEGER,
    "rubro_costo" "RubroCosto",
    "porcentaje" DECIMAL(9,6) NOT NULL,
    "estado" "EstadoRegistro" NOT NULL DEFAULT 'ACTIVO',
    "fecha_creacion" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "parametro_estimacion_importacion_pkey" PRIMARY KEY ("id_parametro_estimacion")
);

-- CreateIndex
CREATE INDEX "concepto_costo_adquisicion_moneda_idx" ON "concepto_costo_adquisicion"("moneda");

-- CreateIndex
CREATE UNIQUE INDEX "concepto_costo_adquisicion_id_alternativa_orden_key" ON "concepto_costo_adquisicion"("id_alternativa", "orden");

-- CreateIndex
CREATE INDEX "parametro_estimacion_importacion_id_pais_origen_idx" ON "parametro_estimacion_importacion"("id_pais_origen");

-- CreateIndex
CREATE INDEX "parametro_estimacion_importacion_id_distribuidor_idx" ON "parametro_estimacion_importacion"("id_distribuidor");

-- CreateIndex
CREATE INDEX "componente_distribuidor_id_componente_idx" ON "componente_distribuidor"("id_componente");

-- CreateIndex
CREATE INDEX "componente_distribuidor_codigo_incoterm_idx" ON "componente_distribuidor"("codigo_incoterm");

-- CreateIndex
CREATE INDEX "componente_distribuidor_id_pais_origen_idx" ON "componente_distribuidor"("id_pais_origen");

-- CreateIndex
CREATE INDEX "item_componente_id_alternativa_idx" ON "item_componente"("id_alternativa");

-- AddForeignKey
ALTER TABLE "componente_distribuidor" ADD CONSTRAINT "componente_distribuidor_codigo_incoterm_fkey" FOREIGN KEY ("codigo_incoterm") REFERENCES "incoterm"("codigo") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "componente_distribuidor" ADD CONSTRAINT "componente_distribuidor_id_pais_origen_fkey" FOREIGN KEY ("id_pais_origen") REFERENCES "pais_procedencia"("id_pais") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "concepto_costo_adquisicion" ADD CONSTRAINT "concepto_costo_adquisicion_id_alternativa_fkey" FOREIGN KEY ("id_alternativa") REFERENCES "componente_distribuidor"("id_componente_distribuidor") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "concepto_costo_adquisicion" ADD CONSTRAINT "concepto_costo_adquisicion_moneda_fkey" FOREIGN KEY ("moneda") REFERENCES "moneda"("codigo") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parametro_estimacion_importacion" ADD CONSTRAINT "parametro_estimacion_importacion_id_pais_origen_fkey" FOREIGN KEY ("id_pais_origen") REFERENCES "pais_procedencia"("id_pais") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parametro_estimacion_importacion" ADD CONSTRAINT "parametro_estimacion_importacion_id_distribuidor_fkey" FOREIGN KEY ("id_distribuidor") REFERENCES "distribuidor"("id_distribuidor") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_componente" ADD CONSTRAINT "item_componente_id_alternativa_fkey" FOREIGN KEY ("id_alternativa") REFERENCES "componente_distribuidor"("id_componente_distribuidor") ON DELETE RESTRICT ON UPDATE CASCADE;


-- =============================================================================
-- Datos: catálogo de Incoterms (referencia; configurable)
-- =============================================================================
INSERT INTO incoterm (codigo, nombre, descripcion, orden) VALUES
  ('EXW', 'En fábrica', 'El comprador asume transporte, seguro y trámites desde las instalaciones del vendedor', 1),
  ('FCA', 'Franco transportista', 'El vendedor entrega la mercadería despachada para exportación al transportista designado', 2),
  ('FOB', 'Franco a bordo', 'El vendedor entrega a bordo del buque en el puerto de embarque convenido', 3),
  ('CPT', 'Transporte pagado hasta', 'El vendedor paga el transporte hasta el lugar de destino convenido', 4),
  ('CIP', 'Transporte y seguro pagados hasta', 'El vendedor paga transporte y seguro hasta el lugar de destino convenido', 5),
  ('CFR', 'Costo y flete', 'El vendedor paga costo y flete marítimo hasta el puerto de destino', 6),
  ('CIF', 'Costo, seguro y flete', 'El vendedor paga costo, seguro y flete marítimo hasta el puerto de destino', 7),
  ('DAP', 'Entregado en lugar', 'El vendedor entrega en el lugar de destino, sin descargar y sin despacho de importación', 8),
  ('DPU', 'Entregado en lugar descargado', 'El vendedor entrega descargado en el lugar de destino', 9),
  ('DDP', 'Entregado con derechos pagados', 'El vendedor entrega con la importación despachada y los tributos pagados', 10)
ON CONFLICT (codigo) DO NOTHING;

-- =============================================================================
-- Datos: los precios existentes pasan a ser alternativas PENDIENTES DE REVISIÓN.
-- Hasta hoy el costo se registraba como importe final con IVA incluido y el
-- tratamiento tributario estaba en el componente: se conserva esa regla, sin
-- inventar modalidad, Incoterm ni costos adicionales.
-- =============================================================================
UPDATE componente_distribuidor cd SET
  precio_bruto_origen = cd.costo_adquisicion,
  total_adicionales = 0,
  iva_condicion = c.condicion_iva,
  iva_tasa = c.tasa_iva,
  iva_modo = 'INCLUIDO',
  iva_acreditabilidad = CASE
    WHEN c.porcentaje_credito_fiscal IS NULL THEN 'NO_DEFINIDA'::"AcreditabilidadIva"
    WHEN c.porcentaje_credito_fiscal >= 100 THEN 'TOTAL'::"AcreditabilidadIva"
    WHEN c.porcentaje_credito_fiscal <= 0 THEN 'NO_ACREDITABLE'::"AcreditabilidadIva"
    ELSE 'PARCIAL'::"AcreditabilidadIva" END,
  iva_porcentaje_acreditable = CASE
    WHEN c.porcentaje_credito_fiscal > 0 AND c.porcentaje_credito_fiscal < 100 THEN c.porcentaje_credito_fiscal END,
  iva_contenido = CASE WHEN c.condicion_iva = 'GRAVADO' AND c.tasa_iva > 0
    THEN ROUND(cd.costo_adquisicion - cd.costo_adquisicion / (1 + c.tasa_iva / 100), 6) ELSE 0 END,
  iva_adicional = 0,
  metodo_costos = 'DETALLADO',
  estado_costo = 'PENDIENTE_REVISION',
  pendiente_revision = true,
  preferida = (c.id_distribuidor IS NOT NULL AND c.id_distribuidor = cd.id_distribuidor),
  detalle_calculo = jsonb_build_object('origen', 'MIGRACION', 'nota',
    'Precio anterior a la reingeniería: importe final con IVA incluido según el componente. Revise modalidad, Incoterm y costos adicionales.')
FROM componente c
WHERE c.id_componente = cd.id_componente;

UPDATE componente_distribuidor SET
  credito_reconocido = ROUND(iva_contenido * CASE iva_acreditabilidad
    WHEN 'TOTAL' THEN 1 WHEN 'PARCIAL' THEN iva_porcentaje_acreditable / 100 ELSE 0 END, 6)
WHERE pendiente_revision;
UPDATE componente_distribuidor SET costo_economico = costo_adquisicion - credito_reconocido WHERE pendiente_revision;

-- Si hubiera varias filas preferidas para un componente (no debería), queda solo la más reciente
UPDATE componente_distribuidor cd SET preferida = false
 WHERE preferida AND EXISTS (SELECT 1 FROM componente_distribuidor o
   WHERE o.id_componente = cd.id_componente AND o.preferida AND o.id_componente_distribuidor > cd.id_componente_distribuidor);

-- =============================================================================
-- Integridad
-- =============================================================================
CREATE UNIQUE INDEX componente_distribuidor_una_preferida ON componente_distribuidor (id_componente) WHERE preferida;

ALTER TABLE componente_distribuidor
  ADD CONSTRAINT chk_alternativa_modalidad CHECK (modalidad_adquisicion IS NOT NULL OR pendiente_revision),
  ADD CONSTRAINT chk_alternativa_importes CHECK (precio_bruto_origen >= 0 AND costo_adquisicion >= 0 AND total_adicionales >= 0
    AND iva_contenido >= 0 AND iva_adicional >= 0 AND credito_reconocido >= 0 AND importe_estimado >= 0
    AND credito_reconocido <= iva_contenido + iva_adicional AND costo_economico = costo_adquisicion - credito_reconocido),
  ADD CONSTRAINT chk_alternativa_tasa CHECK (iva_tasa >= 0 AND iva_tasa <= 100),
  ADD CONSTRAINT chk_alternativa_acreditable CHECK (
    (iva_acreditabilidad = 'PARCIAL' AND iva_porcentaje_acreditable > 0 AND iva_porcentaje_acreditable < 100)
    OR (iva_acreditabilidad <> 'PARCIAL' AND iva_porcentaje_acreditable IS NULL)),
  ADD CONSTRAINT chk_alternativa_estimacion CHECK (
    (metodo_costos = 'ESTIMACION_PORCENTUAL' AND porcentaje_estimacion IS NOT NULL AND porcentaje_estimacion >= 0 AND porcentaje_estimacion <= 500)
    OR (metodo_costos = 'DETALLADO' AND (porcentaje_estimacion IS NULL OR (porcentaje_estimacion >= 0 AND porcentaje_estimacion <= 500))));

ALTER TABLE concepto_costo_adquisicion
  ADD CONSTRAINT chk_concepto_tipo CHECK (
       (tipo_calculo IN ('IMPORTE_MANUAL', 'INFORMATIVO') AND importe IS NOT NULL AND importe >= 0)
    OR (tipo_calculo = 'PORCENTAJE_BASE' AND base IS NOT NULL AND porcentaje IS NOT NULL AND porcentaje >= 0 AND porcentaje <= 1000)
    OR (tipo_calculo = 'FORMULA' AND formula IS NOT NULL AND length(trim(formula)) > 0)),
  ADD CONSTRAINT chk_concepto_tc CHECK (tipo_cambio IS NULL OR tipo_cambio > 0),
  ADD CONSTRAINT chk_concepto_tasa CHECK (iva_tasa >= 0 AND iva_tasa <= 100),
  ADD CONSTRAINT chk_concepto_acreditable CHECK (
    (iva_acreditabilidad = 'PARCIAL' AND iva_porcentaje_acreditable > 0 AND iva_porcentaje_acreditable < 100)
    OR (iva_acreditabilidad <> 'PARCIAL' AND iva_porcentaje_acreditable IS NULL)),
  ADD CONSTRAINT chk_concepto_calculado CHECK (importe_calculado >= 0 AND iva_calculado >= 0 AND credito_calculado >= 0
    AND credito_calculado <= iva_calculado AND total_calculado >= 0);

ALTER TABLE parametro_estimacion_importacion
  ADD CONSTRAINT chk_parametro_estimacion_pct CHECK (porcentaje >= 0 AND porcentaje <= 500);

ALTER TABLE item_componente
  ADD CONSTRAINT chk_item_snapshot_adquisicion CHECK (
    (iva_unitario_snapshot IS NULL OR iva_unitario_snapshot >= 0)
    AND (credito_unitario_snapshot IS NULL OR (credito_unitario_snapshot >= 0 AND credito_unitario_snapshot <= iva_unitario_snapshot)));

ALTER TABLE planilla_costo
  ADD CONSTRAINT chk_planilla_calidad_costo CHECK (costo_confirmado >= 0 AND costo_estimado >= 0);

-- Parámetro general de estimación (referencia editable, NO es una tasa legal)
INSERT INTO parametro_estimacion_importacion (descripcion, modalidad, porcentaje)
VALUES ('Estimación general de costos de importación directa (referencia editable, no es una tasa legal)', 'IMPORTACION_DIRECTA', 35);

-- =============================================================================
-- Planillas no borrador: la calidad del costo también queda congelada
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
      OR NEW.costo_confirmado <> OLD.costo_confirmado OR NEW.costo_estimado <> OLD.costo_estimado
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

