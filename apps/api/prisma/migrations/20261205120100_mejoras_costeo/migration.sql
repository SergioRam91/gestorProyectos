-- Mejoras del costeo, planillas y análisis financiero. Migración NO destructiva: agrega columnas (nulas o con
-- valores neutros), tablas y catálogos. No modifica registros existentes: las planillas y análisis aprobados
-- conservan sus importes; las columnas en guaraníes de versiones anteriores quedan nulas (el sistema
-- convierte el total como hasta ahora) y se completan al recalcular un borrador.

-- =====================================================================================================
-- 1. Conversión de moneda y consolidación en guaraníes (Parte 2)
-- =====================================================================================================
CREATE TYPE "VisualizacionMoneda" AS ENUM ('MONEDA_ADQUISICION', 'GUARANIES', 'AMBAS');

ALTER TABLE planilla_costo
  ADD COLUMN "moneda_consolidacion" CHAR(3) NOT NULL DEFAULT 'PYG',
  ADD COLUMN "fuente_tipo_cambio" VARCHAR(150),
  ADD COLUMN "visualizacion_moneda" "VisualizacionMoneda" NOT NULL DEFAULT 'AMBAS',
  ADD COLUMN "costo_ejecucion_local" DECIMAL(20,4),
  ADD COLUMN "costo_grupo_componentes_local" DECIMAL(20,4),
  ADD COLUMN "costo_grupo_servicios_local" DECIMAL(20,4),
  ADD COLUMN "costo_grupo_otros_local" DECIMAL(20,4),
  ADD COLUMN "base_imponible_local" DECIMAL(20,4),
  ADD COLUMN "iva_incluido_local" DECIMAL(20,4),
  ADD COLUMN "credito_fiscal_local" DECIMAL(20,4),
  ADD COLUMN "iva_no_recuperable_local" DECIMAL(20,4),
  ADD COLUMN "costo_economico_local" DECIMAL(20,4),
  ADD COLUMN "costo_confirmado_local" DECIMAL(20,4),
  ADD COLUMN "costo_estimado_local" DECIMAL(20,4);
ALTER TABLE planilla_costo
  ADD CONSTRAINT fk_planilla_moneda_consolidacion FOREIGN KEY ("moneda_consolidacion") REFERENCES moneda(codigo) ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT chk_planilla_totales_locales CHECK (
    (costo_ejecucion_local IS NULL OR costo_ejecucion_local >= 0)
    AND (iva_incluido_local IS NULL OR costo_ejecucion_local IS NOT NULL AND iva_incluido_local <= costo_ejecucion_local));

ALTER TABLE costo_item ADD COLUMN "costo_total_local" DECIMAL(20,4);
ALTER TABLE item_componente
  ADD COLUMN "costo_total_local" DECIMAL(20,4),
  ADD COLUMN "iva_incluido_local" DECIMAL(20,4);

-- Parámetros generales del sistema (clave/valor), p. ej. la visualización de moneda predeterminada
CREATE TABLE parametro_sistema (
  "clave" VARCHAR(80) PRIMARY KEY,
  "valor" VARCHAR(500) NOT NULL,
  "descripcion" VARCHAR(500),
  "actualizado_por" INTEGER REFERENCES usuario(id_usuario) ON DELETE SET NULL ON UPDATE CASCADE,
  "fecha_actualizacion" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO parametro_sistema (clave, valor, descripcion) VALUES
  ('planilla.visualizacion_moneda', 'AMBAS', 'Modalidad de visualización de moneda con la que se crean las planillas: MONEDA_ADQUISICION, GUARANIES o AMBAS');

-- La planilla aprobada no cambia sus importes en guaraníes ni los datos de su tipo de cambio.
-- (la modalidad de visualización es una preferencia de presentación: puede cambiar en cualquier estado)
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
      OR NEW.observaciones IS DISTINCT FROM OLD.observaciones
      -- Consolidación en guaraníes y datos del tipo de cambio (mejoras del costeo)
      OR NEW.moneda_consolidacion <> OLD.moneda_consolidacion OR NEW.fuente_tipo_cambio IS DISTINCT FROM OLD.fuente_tipo_cambio
      OR NEW.costo_ejecucion_local IS DISTINCT FROM OLD.costo_ejecucion_local
      OR NEW.costo_grupo_componentes_local IS DISTINCT FROM OLD.costo_grupo_componentes_local
      OR NEW.costo_grupo_servicios_local IS DISTINCT FROM OLD.costo_grupo_servicios_local
      OR NEW.costo_grupo_otros_local IS DISTINCT FROM OLD.costo_grupo_otros_local
      OR NEW.base_imponible_local IS DISTINCT FROM OLD.base_imponible_local
      OR NEW.iva_incluido_local IS DISTINCT FROM OLD.iva_incluido_local
      OR NEW.credito_fiscal_local IS DISTINCT FROM OLD.credito_fiscal_local
      OR NEW.iva_no_recuperable_local IS DISTINCT FROM OLD.iva_no_recuperable_local
      OR NEW.costo_economico_local IS DISTINCT FROM OLD.costo_economico_local
      OR NEW.costo_confirmado_local IS DISTINCT FROM OLD.costo_confirmado_local
      OR NEW.costo_estimado_local IS DISTINCT FROM OLD.costo_estimado_local) THEN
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

-- =====================================================================================================
-- 2. Criterio de acreditabilidad del IVA (Parte 3)
-- =====================================================================================================
ALTER TABLE configuracion_financiera ADD COLUMN "excepciones_credito" JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE configuracion_financiera ADD CONSTRAINT ck_conf_excepciones_credito CHECK (jsonb_typeof(excepciones_credito) = 'array');
ALTER TABLE configuracion_financiera ALTER COLUMN tratamiento_credito SET DEFAULT 'AUTOMATICO';

-- Nueva versión de la configuración PREDETERMINADA con el criterio automático (la configuración es de solo
-- inserción: la anterior queda en el historial; los análisis y proyectos existentes conservan la suya).
INSERT INTO configuracion_financiera (
  porcentaje_admin_interno, admin_interno_activo, base_admin_interno, porcentaje_admin_externo, admin_externo_activo,
  base_admin_externo, criterio_utilidad, porcentaje_utilidad_deseada, utilidad_absoluta_deseada, tasa_iva,
  tratamiento_credito, porcentaje_credito_uniforme, retencion_iva_aplica, porcentaje_retencion_iva, base_retencion_iva,
  monto_base_retencion_iva, condicion_retencion_iva, renta_aplica, tasa_renta, base_renta, monto_base_renta,
  ajuste_fiscal_renta, retencion_dncp_aplica, porcentaje_retencion_dncp, base_retencion_dncp, monto_base_retencion_dncp,
  tratamiento_dncp, retencion_renta_aplica, porcentaje_retencion_renta, base_retencion_renta, monto_base_retencion_renta,
  deducciones_renta, observaciones, creado_por)
SELECT
  porcentaje_admin_interno, admin_interno_activo, base_admin_interno, porcentaje_admin_externo, admin_externo_activo,
  base_admin_externo, criterio_utilidad, porcentaje_utilidad_deseada, utilidad_absoluta_deseada, tasa_iva,
  'AUTOMATICO', NULL, retencion_iva_aplica, porcentaje_retencion_iva, base_retencion_iva,
  monto_base_retencion_iva, condicion_retencion_iva, renta_aplica, tasa_renta, base_renta, monto_base_renta,
  ajuste_fiscal_renta, retencion_dncp_aplica, porcentaje_retencion_dncp, base_retencion_dncp, monto_base_retencion_dncp,
  tratamiento_dncp, retencion_renta_aplica, porcentaje_retencion_renta, base_retencion_renta, monto_base_retencion_renta,
  deducciones_renta, 'Migración: criterio de acreditabilidad automático (100 % del IVA contenido, proyección)', creado_por
FROM configuracion_financiera
WHERE id_configuracion = (
    SELECT id_configuracion FROM configuracion_financiera WHERE id_proyecto IS NULL AND id_analisis IS NULL
    ORDER BY fecha_vigencia DESC, id_configuracion DESC LIMIT 1)
  AND tratamiento_credito = 'SEGUN_COMPONENTES';

-- =====================================================================================================
-- 3. Gestión de riesgos e imprevistos (Partes 4 y 5)
-- =====================================================================================================
CREATE TYPE "MetodoImprevistos" AS ENUM ('NINGUNO', 'PORCENTAJE', 'MATRIZ_RIESGOS');
CREATE TYPE "CategoriaRiesgo" AS ENUM ('VARIACION_CAMBIARIA', 'LOGISTICA_TRANSPORTE', 'IMPORTACION_NACIONALIZACION', 'INGENIERIA',
  'INSTALACION', 'MANO_OBRA', 'PLAZOS_EJECUCION', 'CAMBIOS_ALCANCE', 'MATERIALES_ADICIONALES', 'CONDICIONES_SITIO', 'OTROS');
CREATE TYPE "TipoImpactoRiesgo" AS ENUM ('IMPORTE_FIJO', 'PORCENTAJE_BASE');
CREATE TYPE "BaseRiesgo" AS ENUM ('COSTO_DIRECTO', 'BIENES', 'SERVICIOS', 'OTROS_COSTOS', 'IMPORTADOS', 'ITEM');
CREATE TYPE "NivelRiesgo" AS ENUM ('BAJO', 'MEDIO', 'ALTO', 'CRITICO');
CREATE TYPE "EstadoRiesgo" AS ENUM ('ACTIVO', 'MITIGADO', 'CERRADO');

ALTER TABLE configuracion_financiera
  ADD COLUMN "metodo_imprevistos" "MetodoImprevistos" NOT NULL DEFAULT 'NINGUNO',
  ADD COLUMN "porcentaje_imprevistos" DECIMAL(9,6) NOT NULL DEFAULT 0,
  ADD COLUMN "reserva_ajustada" DECIMAL(20,4),
  ADD COLUMN "motivo_ajuste_reserva" VARCHAR(500);
ALTER TABLE configuracion_financiera ADD CONSTRAINT ck_conf_imprevistos CHECK (
  porcentaje_imprevistos >= 0 AND porcentaje_imprevistos <= 100
  AND (reserva_ajustada IS NULL OR reserva_ajustada >= 0)
  AND (reserva_ajustada IS NULL OR (motivo_ajuste_reserva IS NOT NULL AND length(trim(motivo_ajuste_reserva)) > 0)));

CREATE TABLE analisis_riesgo (
  "id_analisis_riesgo" SERIAL PRIMARY KEY,
  "id_analisis" INTEGER NOT NULL REFERENCES analisis_financiero(id_analisis) ON DELETE CASCADE ON UPDATE CASCADE,
  "nombre" VARCHAR(200) NOT NULL,
  "categoria" "CategoriaRiesgo" NOT NULL,
  "descripcion" VARCHAR(2000),
  "probabilidad" DECIMAL(9,6) NOT NULL,
  "tipo_impacto" "TipoImpactoRiesgo" NOT NULL,
  "importe_impacto" DECIMAL(20,4),
  "moneda_impacto" CHAR(3) REFERENCES moneda(codigo) ON DELETE SET NULL ON UPDATE CASCADE,
  "porcentaje_impacto" DECIMAL(9,6),
  "base_afectada" "BaseRiesgo" NOT NULL DEFAULT 'COSTO_DIRECTO',
  "codigo_item" VARCHAR(20),
  "nivel" "NivelRiesgo" NOT NULL DEFAULT 'MEDIO',
  "observaciones" VARCHAR(2000),
  "estado" "EstadoRiesgo" NOT NULL DEFAULT 'ACTIVO',
  "orden" INTEGER NOT NULL DEFAULT 1,
  -- Resultado del último cálculo (moneda del análisis)
  "base_calculada" DECIMAL(20,4),
  "impacto_calculado" DECIMAL(20,4),
  "exposicion" DECIMAL(20,4) NOT NULL DEFAULT 0,
  CONSTRAINT ck_riesgo_valores CHECK (
    probabilidad >= 0 AND probabilidad <= 100
    AND (tipo_impacto <> 'IMPORTE_FIJO' OR (importe_impacto IS NOT NULL AND importe_impacto >= 0 AND moneda_impacto IS NOT NULL))
    AND (tipo_impacto <> 'PORCENTAJE_BASE' OR (porcentaje_impacto IS NOT NULL AND porcentaje_impacto >= 0 AND porcentaje_impacto <= 100))
    AND (base_afectada <> 'ITEM' OR codigo_item IS NOT NULL))
);
CREATE INDEX idx_analisis_riesgo_analisis ON analisis_riesgo(id_analisis);
CREATE TRIGGER trg_riesgo_editable BEFORE INSERT OR UPDATE OR DELETE ON analisis_riesgo FOR EACH ROW EXECUTE FUNCTION fn_detalle_analisis_editable();

ALTER TABLE resultado_financiero
  ADD COLUMN "reserva_imprevistos" DECIMAL(20,4) NOT NULL DEFAULT 0,
  ADD COLUMN "costo_ajustado" DECIMAL(20,4);

-- =====================================================================================================
-- 4. Unidades de medida y presentación por entidad convocante (Parte 6)
-- =====================================================================================================
CREATE TYPE "EstadoValidacionPerfil" AS ENUM ('PENDIENTE_VALIDACION', 'VALIDADO');

CREATE TABLE presentacion (
  "id_presentacion" SERIAL PRIMARY KEY,
  "nombre" VARCHAR(60) NOT NULL UNIQUE,
  "abreviatura" VARCHAR(15) NOT NULL UNIQUE,
  "estado" "EstadoRegistro" NOT NULL DEFAULT 'ACTIVO'
);

CREATE TABLE perfil_entidad (
  "id_perfil" SERIAL PRIMARY KEY,
  "codigo" VARCHAR(20) NOT NULL UNIQUE,
  "nombre" VARCHAR(150) NOT NULL,
  "descripcion" VARCHAR(1000),
  "fuente_documental" VARCHAR(500),
  "vigencia_desde" DATE,
  "vigencia_hasta" DATE,
  "estado_validacion" "EstadoValidacionPerfil" NOT NULL DEFAULT 'PENDIENTE_VALIDACION',
  "reglas_validacion" VARCHAR(2000),
  "estado" "EstadoRegistro" NOT NULL DEFAULT 'ACTIVO',
  "fecha_actualizacion" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT ck_perfil_vigencia CHECK (vigencia_hasta IS NULL OR vigencia_desde IS NULL OR vigencia_hasta >= vigencia_desde)
);

-- Combinaciones válidas (unidad de medida + presentación) de cada perfil; una puede ser la predeterminada.
CREATE TABLE perfil_entidad_combinacion (
  "id_combinacion" SERIAL PRIMARY KEY,
  "id_perfil" INTEGER NOT NULL REFERENCES perfil_entidad(id_perfil) ON DELETE CASCADE ON UPDATE CASCADE,
  "id_unidad" INTEGER NOT NULL REFERENCES unidad_medida(id_unidad) ON DELETE RESTRICT ON UPDATE CASCADE,
  "id_presentacion" INTEGER NOT NULL REFERENCES presentacion(id_presentacion) ON DELETE RESTRICT ON UPDATE CASCADE,
  "predeterminada" BOOLEAN NOT NULL DEFAULT false,
  CONSTRAINT uq_perfil_combinacion UNIQUE (id_perfil, id_unidad, id_presentacion)
);
CREATE UNIQUE INDEX uq_perfil_combinacion_predeterminada ON perfil_entidad_combinacion(id_perfil) WHERE predeterminada;

ALTER TABLE entidad_licitante ADD COLUMN "id_perfil" INTEGER REFERENCES perfil_entidad(id_perfil) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE proyecto ADD COLUMN "id_perfil_entidad" INTEGER REFERENCES perfil_entidad(id_perfil) ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX idx_proyecto_perfil ON proyecto(id_perfil_entidad);

-- Ítem contractual: unidad de medida, presentación y cantidad contractual (independientes de los componentes)
ALTER TABLE costo_item
  ADD COLUMN "id_unidad_contractual" INTEGER REFERENCES unidad_medida(id_unidad) ON DELETE SET NULL ON UPDATE CASCADE,
  ADD COLUMN "id_presentacion" INTEGER REFERENCES presentacion(id_presentacion) ON DELETE SET NULL ON UPDATE CASCADE,
  ADD COLUMN "unidad_contractual_snapshot" VARCHAR(60),
  ADD COLUMN "presentacion_snapshot" VARCHAR(60),
  ADD COLUMN "cantidad_contractual" DECIMAL(14,4) NOT NULL DEFAULT 1,
  ADD COLUMN "unidad_editada_manual" BOOLEAN NOT NULL DEFAULT false,
  ADD CONSTRAINT ck_item_cantidad_contractual CHECK (cantidad_contractual > 0);

-- Catálogos ilustrativos (administrables). No son reglas oficiales de ningún organismo.
-- Unidades contractuales que faltaban en el catálogo base (las demás ya existen: Unidad, Global, Servicio, Hora, Mes, Metro…).
INSERT INTO unidad_medida (nombre, abreviatura) VALUES
  ('Lote', 'lote'), ('Metro cuadrado', 'm2'), ('Metro cúbico', 'm3'), ('Jornada', 'jor')
ON CONFLICT DO NOTHING;
INSERT INTO presentacion (nombre, abreviatura) VALUES
  ('Unidad', 'UN'), ('Global', 'GL'), ('Servicio', 'SERV'), ('Lote', 'LOTE'), ('Caja', 'CJ'), ('Paquete', 'PAQ'), ('Juego', 'JGO')
ON CONFLICT DO NOTHING;

-- Perfiles de entidades: se crean SIN reglas y pendientes de validación (no se inventan reglas oficiales).
INSERT INTO perfil_entidad (codigo, nombre, descripcion) VALUES
  ('DNCP', 'Dirección Nacional de Contrataciones Públicas', 'Perfil configurable. Cargar las combinaciones según el catálogo oficial y el pliego vigente.'),
  ('ITAIPU', 'ITAIPU Binacional', 'Perfil configurable. Cargar las combinaciones según el pliego de la convocatoria.'),
  ('PTI_FPTI', 'Parque Tecnológico Itaipu (PTI/FPTI)', 'Perfil configurable. Cargar las combinaciones según el pliego de la convocatoria.'),
  ('BID', 'Banco Interamericano de Desarrollo', 'Perfil configurable. Cargar las combinaciones según las políticas de adquisiciones aplicables.'),
  ('PNUD', 'Programa de las Naciones Unidas para el Desarrollo', 'Perfil configurable. Cargar las combinaciones según la solicitud de cotización.'),
  ('UNOPS', 'Oficina de las Naciones Unidas de Servicios para Proyectos', 'Perfil configurable. Cargar las combinaciones según la solicitud de cotización.')
ON CONFLICT DO NOTHING;
