-- Formación del precio sobre costos directos como predeterminado de los análisis NUEVOS (decisión D5).
-- Las configuraciones predeterminada y de proyecto son de solo inserción (trigger fn_conf_historial): no se modifican;
-- se registra una NUEVA vigencia con los mismos parámetros y escenario DIRECTO. Las copias propias de los análisis
-- existentes conservan INTEGRAL, por lo que sus resultados no cambian.
DO $$
DECLARE cols text;
BEGIN
  SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position) INTO cols
  FROM information_schema.columns
  WHERE table_schema = current_schema() AND table_name = 'configuracion_financiera'
    AND column_name NOT IN ('id_configuracion', 'escenario_precio', 'fecha_vigencia', 'fecha_creacion', 'observaciones');
  EXECUTE format(
    'INSERT INTO configuracion_financiera (%1$s, escenario_precio, observaciones)
     SELECT %1$s, ''DIRECTO'', ''Nueva vigencia: el precio se forma sobre los costos directos (predeterminado de los análisis nuevos)''
     FROM configuracion_financiera c
     WHERE c.id_analisis IS NULL AND c.escenario_precio = ''INTEGRAL''
       AND NOT EXISTS (SELECT 1 FROM configuracion_financiera n
                       WHERE n.id_analisis IS NULL AND n.id_proyecto IS NOT DISTINCT FROM c.id_proyecto
                         AND (n.fecha_vigencia, n.id_configuracion) > (c.fecha_vigencia, c.id_configuracion))',
    cols);
END $$;
