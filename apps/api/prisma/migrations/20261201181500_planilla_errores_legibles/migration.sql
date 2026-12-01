-- Los conflictos de serie de planillas se informan como check_violation (23514) para que
-- el mensaje de negocio llegue intacto a la API (Prisma oculta el texto de unique_violation).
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
