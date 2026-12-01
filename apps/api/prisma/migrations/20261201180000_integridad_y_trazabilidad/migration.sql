-- =============================================================================
-- Reglas de integridad que Prisma no expresa en el esquema:
--   1. Restricciones CHECK de dominio.
--   2. Triggers de negocio (venta/licitación, máquina de estados y versionado de
--      planillas, inmutabilidad de planillas no-borrador, anti-ciclos servicio↔recurso).
--   3. Tablas de historial append-only y prohibición de borrado físico.
--   4. Vista del motor de trazabilidad histórica de costos.
-- Los servicios del backend validan lo mismo con mensajes amigables; esto es la
-- red de seguridad a nivel de base de datos.
-- =============================================================================

-- ---------------------------------------------------------------- 1. CHECK ----
ALTER TABLE "usuario" ADD CONSTRAINT ck_usuario_email_minusculas CHECK (email = lower(email));
ALTER TABLE "usuario" ADD CONSTRAINT ck_usuario_mfa_secreto CHECK (NOT mfa_habilitado OR mfa_secret_cifrado IS NOT NULL);

ALTER TABLE "venta" ADD CONSTRAINT ck_venta_monto CHECK (monto_referencial IS NULL OR monto_referencial >= 0);
ALTER TABLE "venta" ADD CONSTRAINT ck_venta_moneda_monto CHECK (monto_referencial IS NULL OR moneda_monto IS NOT NULL);
ALTER TABLE "proyecto" ADD CONSTRAINT ck_proyecto_fechas CHECK (fecha_cierre IS NULL OR fecha_inicio IS NULL OR fecha_cierre >= fecha_inicio);

ALTER TABLE "tipo_cambio" ADD CONSTRAINT ck_tipo_cambio_valor CHECK (valor > 0 AND moneda_origen <> moneda_destino);
ALTER TABLE "componente" ADD CONSTRAINT ck_componente_modo_costo CHECK ((tipo_componente = 'SERVICIO') = (modo_costo IS NOT NULL));
ALTER TABLE "componente" ADD CONSTRAINT ck_componente_costo CHECK (costo_unitario_referencia >= 0);
ALTER TABLE "componente" ADD CONSTRAINT ck_componente_codigo CHECK (codigo_componente = upper(btrim(codigo_componente)) AND codigo_componente <> '');
ALTER TABLE "componente_distribuidor" ADD CONSTRAINT ck_precio_costo CHECK (costo_adquisicion >= 0);
ALTER TABLE "componente_distribuidor" ADD CONSTRAINT ck_precio_vigencia CHECK (vigente_hasta IS NULL OR vigente_hasta >= vigente_desde);
ALTER TABLE "historial_precio" ADD CONSTRAINT ck_historial_costo CHECK (costo_nuevo >= 0);
ALTER TABLE "servicio_recurso" ADD CONSTRAINT ck_servicio_recurso_distinto CHECK (id_servicio <> id_recurso);
ALTER TABLE "servicio_recurso" ADD CONSTRAINT ck_servicio_recurso_cantidad CHECK (cantidad > 0);

ALTER TABLE "planilla_costo" ADD CONSTRAINT ck_planilla_tc CHECK (tipo_cambio > 0);
ALTER TABLE "planilla_costo" ADD CONSTRAINT ck_planilla_version CHECK (version >= 1);
ALTER TABLE "planilla_costo" ADD CONSTRAINT ck_planilla_moneda CHECK (moneda_calculo = 'USD');
ALTER TABLE "planilla_costo" ADD CONSTRAINT ck_planilla_totales CHECK (
  costo_total = costo_componentes + costo_gestiones + costo_administrativo_externo + costo_administrativo_interno
  AND costo_componentes >= 0 AND costo_gestiones >= 0 AND costo_administrativo_externo >= 0 AND costo_administrativo_interno >= 0);
ALTER TABLE "planilla_costo" ADD CONSTRAINT ck_planilla_anulacion CHECK (
  estado <> 'ANULADA' OR (motivo_anulacion IS NOT NULL AND btrim(motivo_anulacion) <> '' AND fecha_anulacion IS NOT NULL AND anulado_por IS NOT NULL));
ALTER TABLE "planilla_costo" ADD CONSTRAINT ck_planilla_aprobacion CHECK (
  estado NOT IN ('APROBADA', 'REEMPLAZADA') OR (fecha_aprobacion IS NOT NULL AND aprobado_por IS NOT NULL));
ALTER TABLE "planilla_costo" ADD CONSTRAINT ck_planilla_version_anterior CHECK ((version = 1) = (id_version_anterior IS NULL));

ALTER TABLE "costo_item" ADD CONSTRAINT ck_item_numero CHECK (numero_item >= 1);
ALTER TABLE "costo_item" ADD CONSTRAINT ck_item_costo CHECK (costo_total >= 0);
ALTER TABLE "item_componente" ADD CONSTRAINT ck_ic_cantidad CHECK (cantidad > 0);
ALTER TABLE "item_componente" ADD CONSTRAINT ck_ic_costos CHECK (
  costo_unitario_original >= 0 AND costo_unitario_snapshot >= 0 AND costo_unitario_catalogo >= 0);
-- El total de la línea debe ser exactamente cantidad × unitario (redondeo half-up a 4 decimales)
ALTER TABLE "item_componente" ADD CONSTRAINT ck_ic_total CHECK (costo_total = round(cantidad * costo_unitario_snapshot, 4));
ALTER TABLE "item_componente_recurso" ADD CONSTRAINT ck_icr_valores CHECK (
  cantidad > 0 AND costo_unitario_original >= 0 AND costo_unitario_usd >= 0 AND costo_total_usd >= 0);

ALTER TABLE "costo_administrativo" ADD CONSTRAINT ck_ca_porcentaje CHECK (
  tipo_calculo <> 'PORCENTAJE' OR (porcentaje IS NOT NULL AND id_base_calculo IS NOT NULL AND porcentaje BETWEEN 0 AND 100));
ALTER TABLE "costo_administrativo" ADD CONSTRAINT ck_ca_manual CHECK (tipo_calculo <> 'MANUAL' OR coalesce(btrim(observaciones), '') <> '');
ALTER TABLE "costo_administrativo" ADD CONSTRAINT ck_ca_importe CHECK (importe >= 0 AND (monto_base IS NULL OR monto_base >= 0));

-- ------------------------------------------------- 2a. Venta: licitación ----
CREATE OR REPLACE FUNCTION fn_venta_validar() RETURNS trigger AS $$
DECLARE v_codigo text;
BEGIN
  SELECT codigo INTO v_codigo FROM tipo_venta WHERE id_tipo_venta = NEW.id_tipo_venta;
  IF v_codigo = 'LICITACION' AND NEW.id_entidad IS NULL THEN
    RAISE EXCEPTION 'Una licitación requiere una entidad licitante' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER trg_venta_validar BEFORE INSERT OR UPDATE ON venta FOR EACH ROW EXECUTE FUNCTION fn_venta_validar();

-- ------------------------------------- 2b. Planilla: estados y versionado ----
CREATE OR REPLACE FUNCTION fn_planilla_validar() RETURNS trigger AS $$
DECLARE
  n integer;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    -- Identidad de la serie inmutable
    IF NEW.id_proyecto <> OLD.id_proyecto OR NEW.codigo_planilla <> OLD.codigo_planilla OR NEW.version <> OLD.version
       OR NEW.id_version_anterior IS DISTINCT FROM OLD.id_version_anterior OR NEW.creado_por <> OLD.creado_por THEN
      RAISE EXCEPTION 'No se puede cambiar la identidad de una planilla (proyecto, código, versión, autor)'
        USING ERRCODE = 'check_violation';
    END IF;
    -- Transiciones de estado permitidas
    IF NEW.estado <> OLD.estado AND NOT (
         (OLD.estado = 'BORRADOR'    AND NEW.estado IN ('EN_REVISION', 'ANULADA'))
      OR (OLD.estado = 'EN_REVISION' AND NEW.estado IN ('BORRADOR', 'APROBADA', 'ANULADA'))
      OR (OLD.estado = 'APROBADA'    AND NEW.estado IN ('REEMPLAZADA', 'ANULADA'))
    ) THEN
      RAISE EXCEPTION 'Transición de estado no permitida: % → %', OLD.estado, NEW.estado
        USING ERRCODE = 'check_violation';
    END IF;
    -- Fuera de BORRADOR los datos económicos son inmutables
    IF OLD.estado <> 'BORRADOR' AND (
         NEW.nombre <> OLD.nombre OR NEW.tipo_cambio <> OLD.tipo_cambio OR NEW.fecha_tipo_cambio <> OLD.fecha_tipo_cambio
      OR NEW.costo_componentes <> OLD.costo_componentes OR NEW.costo_gestiones <> OLD.costo_gestiones
      OR NEW.costo_administrativo_externo <> OLD.costo_administrativo_externo
      OR NEW.costo_administrativo_interno <> OLD.costo_administrativo_interno
      OR NEW.costo_total <> OLD.costo_total OR NEW.costo_total_local <> OLD.costo_total_local
      OR NEW.observaciones IS DISTINCT FROM OLD.observaciones) THEN
      RAISE EXCEPTION 'La planilla % v% está en estado % y no puede modificarse; genere una nueva versión',
        OLD.codigo_planilla, OLD.version, OLD.estado USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  -- Serializa las operaciones sobre la misma serie (proyecto + código)
  PERFORM pg_advisory_xact_lock(hashtext('planilla:' || NEW.id_proyecto || ':' || NEW.codigo_planilla));

  IF NEW.estado IN ('BORRADOR', 'EN_REVISION') THEN
    SELECT count(*) INTO n FROM planilla_costo
     WHERE id_proyecto = NEW.id_proyecto AND codigo_planilla = NEW.codigo_planilla
       AND estado IN ('BORRADOR', 'EN_REVISION') AND id_planilla <> NEW.id_planilla;
    IF n > 0 THEN
      RAISE EXCEPTION 'Ya existe una versión abierta (borrador o en revisión) de la planilla %', NEW.codigo_planilla
        USING ERRCODE = 'unique_violation';
    END IF;
  ELSIF NEW.estado = 'APROBADA' THEN
    SELECT count(*) INTO n FROM planilla_costo
     WHERE id_proyecto = NEW.id_proyecto AND codigo_planilla = NEW.codigo_planilla
       AND estado = 'APROBADA' AND id_planilla <> NEW.id_planilla;
    IF n > 0 THEN
      RAISE EXCEPTION 'Ya existe una versión aprobada de la planilla %; debe reemplazarse primero', NEW.codigo_planilla
        USING ERRCODE = 'unique_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER trg_planilla_validar BEFORE INSERT OR UPDATE ON planilla_costo FOR EACH ROW EXECUTE FUNCTION fn_planilla_validar();

-- La nueva versión debe pertenecer a la misma serie que la anterior y ser consecutiva
CREATE OR REPLACE FUNCTION fn_planilla_version_consecutiva() RETURNS trigger AS $$
DECLARE prev planilla_costo%ROWTYPE;
BEGIN
  IF NEW.id_version_anterior IS NOT NULL THEN
    SELECT * INTO prev FROM planilla_costo WHERE id_planilla = NEW.id_version_anterior;
    IF prev.id_proyecto <> NEW.id_proyecto OR prev.codigo_planilla <> NEW.codigo_planilla OR prev.version + 1 <> NEW.version THEN
      RAISE EXCEPTION 'La versión anterior no corresponde a la misma serie o no es consecutiva' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER trg_planilla_version BEFORE INSERT ON planilla_costo FOR EACH ROW EXECUTE FUNCTION fn_planilla_version_consecutiva();

-- ------------------------- 2c. Detalle de planilla editable solo en BORRADOR ----
CREATE OR REPLACE FUNCTION fn_planilla_editable(p_id_planilla integer) RETURNS void AS $$
DECLARE v_estado "EstadoPlanilla";
BEGIN
  SELECT estado INTO v_estado FROM planilla_costo WHERE id_planilla = p_id_planilla;
  IF v_estado IS DISTINCT FROM 'BORRADOR' THEN
    RAISE EXCEPTION 'La planilla está en estado % y su detalle no puede modificarse', v_estado
      USING ERRCODE = 'check_violation';
  END IF;
END $$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION fn_detalle_planilla_editable() RETURNS trigger AS $$
DECLARE
  r record;
  v_planilla integer;
BEGIN
  r := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  IF TG_TABLE_NAME IN ('costo_item', 'costo_administrativo') THEN
    v_planilla := r.id_planilla;
  ELSIF TG_TABLE_NAME = 'item_componente' THEN
    SELECT id_planilla INTO v_planilla FROM costo_item WHERE id_item = r.id_item;
  ELSIF TG_TABLE_NAME = 'item_componente_recurso' THEN
    SELECT ci.id_planilla INTO v_planilla
      FROM item_componente ic JOIN costo_item ci ON ci.id_item = ic.id_item
     WHERE ic.id_item_componente = r.id_item_componente;
  END IF;
  -- Si el padre ya no existe (borrado en cascada dentro de un borrador) no hay nada que validar
  IF v_planilla IS NOT NULL THEN
    PERFORM fn_planilla_editable(v_planilla);
  END IF;
  RETURN r;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER trg_item_editable BEFORE INSERT OR UPDATE OR DELETE ON costo_item
  FOR EACH ROW EXECUTE FUNCTION fn_detalle_planilla_editable();
CREATE TRIGGER trg_item_componente_editable BEFORE INSERT OR UPDATE OR DELETE ON item_componente
  FOR EACH ROW EXECUTE FUNCTION fn_detalle_planilla_editable();
CREATE TRIGGER trg_item_componente_recurso_editable BEFORE INSERT OR UPDATE OR DELETE ON item_componente_recurso
  FOR EACH ROW EXECUTE FUNCTION fn_detalle_planilla_editable();
CREATE TRIGGER trg_costo_admin_editable BEFORE INSERT OR UPDATE OR DELETE ON costo_administrativo
  FOR EACH ROW EXECUTE FUNCTION fn_detalle_planilla_editable();

-- ------------------------------------- 2d. Servicio ↔ recurso sin ciclos ----
CREATE OR REPLACE FUNCTION fn_servicio_recurso_validar() RETURNS trigger AS $$
DECLARE
  v_tipo "TipoComponente";
  v_modo "ModoCostoServicio";
  v_ciclo boolean;
BEGIN
  SELECT tipo_componente, modo_costo INTO v_tipo, v_modo FROM componente WHERE id_componente = NEW.id_servicio;
  IF v_tipo <> 'SERVICIO' OR v_modo <> 'POR_RECURSOS' THEN
    RAISE EXCEPTION 'Solo un servicio con costo por recursos puede tener recursos asociados' USING ERRCODE = 'check_violation';
  END IF;
  -- Serializa cambios de estructura de servicios para que dos transacciones no creen un ciclo en paralelo
  PERFORM pg_advisory_xact_lock(hashtext('servicio_recurso'));
  WITH RECURSIVE descendientes(id) AS (
    SELECT NEW.id_recurso
    UNION
    SELECT sr.id_recurso FROM servicio_recurso sr JOIN descendientes d ON sr.id_servicio = d.id
  )
  SELECT EXISTS (SELECT 1 FROM descendientes WHERE id = NEW.id_servicio) INTO v_ciclo;
  IF v_ciclo THEN
    RAISE EXCEPTION 'Referencia circular: el componente % ya depende del servicio %', NEW.id_recurso, NEW.id_servicio
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER trg_servicio_recurso_validar BEFORE INSERT OR UPDATE ON servicio_recurso
  FOR EACH ROW EXECUTE FUNCTION fn_servicio_recurso_validar();

-- ------------------------- 3. Historial append-only y borrado lógico ----
CREATE OR REPLACE FUNCTION fn_solo_insercion() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'La tabla % es un historial inmutable: no admite % ', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'insufficient_privilege';
END $$ LANGUAGE plpgsql;
CREATE TRIGGER trg_auditoria_inmutable BEFORE UPDATE OR DELETE ON auditoria FOR EACH ROW EXECUTE FUNCTION fn_solo_insercion();
CREATE TRIGGER trg_historial_precio_inmutable BEFORE UPDATE OR DELETE ON historial_precio FOR EACH ROW EXECUTE FUNCTION fn_solo_insercion();
CREATE TRIGGER trg_intento_auth_inmutable BEFORE UPDATE OR DELETE ON intento_autenticacion FOR EACH ROW EXECUTE FUNCTION fn_solo_insercion();

CREATE OR REPLACE FUNCTION fn_sin_borrado_fisico() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Los registros de % no se eliminan físicamente; use desactivación o anulación', TG_TABLE_NAME
    USING ERRCODE = 'insufficient_privilege';
END $$ LANGUAGE plpgsql;
CREATE TRIGGER trg_empresa_sin_borrado BEFORE DELETE ON empresa FOR EACH ROW EXECUTE FUNCTION fn_sin_borrado_fisico();
CREATE TRIGGER trg_proyecto_sin_borrado BEFORE DELETE ON proyecto FOR EACH ROW EXECUTE FUNCTION fn_sin_borrado_fisico();
CREATE TRIGGER trg_venta_sin_borrado BEFORE DELETE ON venta FOR EACH ROW EXECUTE FUNCTION fn_sin_borrado_fisico();
CREATE TRIGGER trg_componente_sin_borrado BEFORE DELETE ON componente FOR EACH ROW EXECUTE FUNCTION fn_sin_borrado_fisico();
CREATE TRIGGER trg_usuario_sin_borrado BEFORE DELETE ON usuario FOR EACH ROW EXECUTE FUNCTION fn_sin_borrado_fisico();
CREATE TRIGGER trg_planilla_sin_borrado BEFORE DELETE ON planilla_costo FOR EACH ROW EXECUTE FUNCTION fn_sin_borrado_fisico();

-- ----------------------- 4. Motor de trazabilidad histórica de costos ----
-- Una fila por cada vez que un componente del catálogo se utilizó en una planilla,
-- con el costo aplicado, el costo de catálogo de ese momento, distribuidor, proyecto,
-- empresa, venta y los componentes que lo acompañaban en el mismo ítem
-- (ej. FortiGate 50G + FortiCare).
CREATE VIEW v_historial_costo_componente AS
SELECT
  ic.id_item_componente,
  ic.id_componente,
  ic.codigo_snapshot,
  ic.descripcion_snapshot,
  ic.marca_snapshot,
  ic.modelo_snapshot,
  ic.id_distribuidor,
  ic.distribuidor_snapshot,
  ic.cantidad,
  ic.unidad_medida_snapshot,
  ic.moneda_original,
  ic.costo_unitario_original,
  ic.costo_unitario_snapshot AS costo_unitario_usd,
  ic.moneda_catalogo,
  ic.costo_unitario_catalogo,
  ic.costo_modificado,
  ic.registro_oportunidad,
  ic.numero_registro,
  ic.costo_total AS costo_total_usd,
  ic.fecha_costo,
  ci.id_item,
  ci.codigo_item,
  ci.descripcion AS item_descripcion,
  ci.estado AS estado_item,
  pc.id_planilla,
  pc.codigo_planilla,
  pc.version,
  pc.estado AS estado_planilla,
  pc.tipo_cambio,
  pc.fecha_creacion AS fecha_planilla,
  pc.fecha_aprobacion,
  p.id_proyecto,
  p.codigo_proyecto,
  p.nombre AS proyecto_nombre,
  p.estado AS estado_proyecto,
  e.id_empresa,
  e.razon_social AS empresa,
  v.id_venta,
  v.nombre_proceso AS venta_nombre,
  tv.codigo AS tipo_venta,
  el.nombre AS entidad_licitante,
  COALESCE((
    SELECT json_agg(json_build_object(
             'idComponente', o.id_componente, 'codigo', o.codigo_snapshot, 'descripcion', o.descripcion_snapshot,
             'tipo', o.tipo_snapshot, 'cantidad', o.cantidad, 'costoUnitarioUsd', o.costo_unitario_snapshot)
           ORDER BY o.orden, o.id_item_componente)
      FROM item_componente o
     WHERE o.id_item = ic.id_item AND o.id_item_componente <> ic.id_item_componente
  ), '[]'::json) AS acompanantes
FROM item_componente ic
JOIN costo_item ci ON ci.id_item = ic.id_item
JOIN planilla_costo pc ON pc.id_planilla = ci.id_planilla
JOIN proyecto p ON p.id_proyecto = pc.id_proyecto
JOIN empresa e ON e.id_empresa = p.id_empresa
LEFT JOIN venta v ON v.id_venta = p.id_venta
LEFT JOIN tipo_venta tv ON tv.id_tipo_venta = v.id_tipo_venta
LEFT JOIN entidad_licitante el ON el.id_entidad = v.id_entidad;

-- Índices de apoyo para consultas frecuentes
CREATE INDEX idx_planilla_proyecto_codigo ON planilla_costo (id_proyecto, codigo_planilla, version DESC);
CREATE INDEX idx_historial_precio_fecha ON historial_precio (id_componente, id_distribuidor, fecha_hora DESC);
