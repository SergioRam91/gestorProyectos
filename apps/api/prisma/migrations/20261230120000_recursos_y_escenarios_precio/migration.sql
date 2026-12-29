-- CreateEnum
CREATE TYPE "TipoRecurso" AS ENUM ('HUMANO', 'OPERATIVO', 'TECNICO', 'MATERIAL');

-- CreateEnum
CREATE TYPE "TipoLineaPlanilla" AS ENUM ('COMPONENTE', 'RECURSO');

-- CreateEnum
CREATE TYPE "OrigenRecursoServicio" AS ENUM ('ESTANDAR', 'AGREGADO');

-- CreateEnum
CREATE TYPE "EscenarioPrecio" AS ENUM ('DIRECTO', 'INTEGRAL');

-- DropForeignKey
ALTER TABLE "recurso_interno" DROP CONSTRAINT "recurso_interno_id_componente_fkey";

-- AlterTable
-- D5: las filas existentes (análisis ya calculados) quedan en INTEGRAL, el comportamiento con el que se calcularon.
-- Se usa el DEFAULT del ADD COLUMN (no un UPDATE) para no tocar filas protegidas por los disparadores de historial.
ALTER TABLE "configuracion_financiera" ADD COLUMN     "escenario_precio" "EscenarioPrecio" NOT NULL DEFAULT 'INTEGRAL';
ALTER TABLE "configuracion_financiera" ALTER COLUMN "escenario_precio" SET DEFAULT 'DIRECTO';

-- AlterTable
ALTER TABLE "gasto_indirecto" ADD COLUMN     "deducible_renta" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "indirecto_concepto" ADD COLUMN     "deducible_renta" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "item_componente" ADD COLUMN     "id_recurso_costo" INTEGER,
ADD COLUMN     "id_recurso_interno" INTEGER,
ADD COLUMN     "tipo_linea" "TipoLineaPlanilla" NOT NULL DEFAULT 'COMPONENTE',
ADD COLUMN     "tipo_recurso_snapshot" "TipoRecurso",
ALTER COLUMN "id_componente" DROP NOT NULL;

-- AlterTable
ALTER TABLE "item_componente_recurso" ADD COLUMN     "cantidad_original" DECIMAL(14,4),
ADD COLUMN     "eliminado" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "id_recurso_costo" INTEGER,
ADD COLUMN     "id_recurso_interno" INTEGER,
ADD COLUMN     "origen" "OrigenRecursoServicio" NOT NULL DEFAULT 'ESTANDAR',
ADD COLUMN     "tipo_recurso_snapshot" "TipoRecurso",
ALTER COLUMN "id_recurso" DROP NOT NULL;

-- AlterTable
ALTER TABLE "recurso_costo" ALTER COLUMN "costo_laboral_mensual" DROP NOT NULL,
ALTER COLUMN "horas_productivas" DROP NOT NULL;

-- AlterTable
ALTER TABLE "recurso_interno" ADD COLUMN     "codigo" VARCHAR(20),
ADD COLUMN     "condicion_iva" "CondicionIva" NOT NULL DEFAULT 'NO_GRAVADO',
ADD COLUMN     "id_unidad_medida" INTEGER,
ADD COLUMN     "revision_pendiente" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "rubro_costo" "RubroCosto" NOT NULL DEFAULT 'MANO_OBRA',
ADD COLUMN     "tasa_iva" DECIMAL(5,2) NOT NULL DEFAULT 0,
ADD COLUMN     "tipo" "TipoRecurso" NOT NULL DEFAULT 'HUMANO';

-- AlterTable
ALTER TABLE "resultado_financiero" ADD COLUMN     "escenario_precio" "EscenarioPrecio",
ADD COLUMN     "margen_contribucion" DECIMAL(20,4),
ADD COLUMN     "resultado_despues_indirectos" DECIMAL(20,4);

-- AlterTable
ALTER TABLE "servicio_recurso" ADD COLUMN     "id_recurso_interno" INTEGER,
ADD COLUMN     "orden" INTEGER NOT NULL DEFAULT 1,
ALTER COLUMN "id_recurso" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "item_componente_id_recurso_interno_idx" ON "item_componente"("id_recurso_interno");

-- CreateIndex
CREATE INDEX "item_componente_recurso_id_recurso_interno_idx" ON "item_componente_recurso"("id_recurso_interno");

-- Recursos existentes (personas del módulo de indirectos): tipo HUMANO, unidad hora, código RH-nnn
UPDATE recurso_interno SET codigo = 'RH-' || lpad(id_recurso::text, 3, '0'),
  id_unidad_medida = (SELECT id_unidad FROM unidad_medida WHERE abreviatura = 'h' ORDER BY id_unidad LIMIT 1);
ALTER TABLE "recurso_interno" ALTER COLUMN "codigo" SET NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "recurso_interno_codigo_key" ON "recurso_interno"("codigo");

-- CreateIndex
CREATE INDEX "recurso_interno_tipo_estado_idx" ON "recurso_interno"("tipo", "estado");

-- CreateIndex
CREATE INDEX "servicio_recurso_id_recurso_interno_idx" ON "servicio_recurso"("id_recurso_interno");

-- CreateIndex
CREATE UNIQUE INDEX "servicio_recurso_id_servicio_id_recurso_interno_key" ON "servicio_recurso"("id_servicio", "id_recurso_interno");

-- AddForeignKey
ALTER TABLE "servicio_recurso" ADD CONSTRAINT "servicio_recurso_id_recurso_interno_fkey" FOREIGN KEY ("id_recurso_interno") REFERENCES "recurso_interno"("id_recurso") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_componente" ADD CONSTRAINT "item_componente_id_recurso_interno_fkey" FOREIGN KEY ("id_recurso_interno") REFERENCES "recurso_interno"("id_recurso") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_componente" ADD CONSTRAINT "item_componente_id_recurso_costo_fkey" FOREIGN KEY ("id_recurso_costo") REFERENCES "recurso_costo"("id_recurso_costo") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_componente_recurso" ADD CONSTRAINT "item_componente_recurso_id_recurso_interno_fkey" FOREIGN KEY ("id_recurso_interno") REFERENCES "recurso_interno"("id_recurso") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_componente_recurso" ADD CONSTRAINT "item_componente_recurso_id_recurso_costo_fkey" FOREIGN KEY ("id_recurso_costo") REFERENCES "recurso_costo"("id_recurso_costo") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurso_interno" ADD CONSTRAINT "recurso_interno_id_componente_fkey" FOREIGN KEY ("id_componente") REFERENCES "componente"("id_componente") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurso_interno" ADD CONSTRAINT "recurso_interno_id_unidad_medida_fkey" FOREIGN KEY ("id_unidad_medida") REFERENCES "unidad_medida"("id_unidad") ON DELETE RESTRICT ON UPDATE CASCADE;



-- =============================================================================
-- Migración de datos (D2): los componentes usados hoy como recursos de servicios pasan a tener un recurso
-- del catálogo de recursos que los REFERENCIA (sin copiar su costo), marcado para revisión.
-- Las composiciones existentes NO se modifican: siguen apuntando al componente y calculando igual.
-- =============================================================================
INSERT INTO recurso_interno (codigo, tipo, nombre, id_unidad_medida, rubro_costo, condicion_iva, tasa_iva,
                             revision_pendiente, id_componente, estado, observaciones, creado_por, fecha_actualizacion)
SELECT
  (CASE t.tipo WHEN 'HUMANO' THEN 'RH' WHEN 'MATERIAL' THEN 'RM' ELSE 'RO' END) || '-C' || t.id_componente,
  t.tipo::"TipoRecurso", left(t.descripcion, 200), t.id_unidad, t.rubro_costo, t.condicion_iva, t.tasa_iva,
  true, t.id_componente, t.estado, 'Creado por la migración desde el componente ' || t.codigo_componente || ' usado como recurso de servicios',
  (SELECT min(id_usuario) FROM usuario), now()
FROM (
  SELECT DISTINCT c.id_componente, c.codigo_componente, c.descripcion, c.id_unidad_medida AS id_unidad, c.rubro_costo,
         c.condicion_iva, c.tasa_iva, c.estado,
         CASE WHEN c.tipo_componente = 'BIEN' THEN 'MATERIAL'
              WHEN um.abreviatura IN ('h', 'jor') THEN 'HUMANO'
              ELSE 'OPERATIVO' END AS tipo
    FROM servicio_recurso sr
    JOIN componente c ON c.id_componente = sr.id_recurso
    JOIN unidad_medida um ON um.id_unidad = c.id_unidad_medida
   WHERE c.modo_costo IS DISTINCT FROM 'POR_RECURSOS'                 -- los servicios anidados no son recursos
     AND NOT EXISTS (SELECT 1 FROM recurso_interno ri WHERE ri.id_componente = c.id_componente)
) t;

-- =============================================================================
-- Reglas de integridad
-- =============================================================================
ALTER TABLE recurso_costo DROP CONSTRAINT ck_recurso_costo_valores;
ALTER TABLE recurso_costo ADD CONSTRAINT ck_recurso_costo_valores CHECK (
  costo_hora >= 0
  AND (costo_laboral_mensual IS NULL) = (horas_productivas IS NULL)
  AND (costo_laboral_mensual IS NULL OR (costo_laboral_mensual >= 0 AND horas_productivas > 0 AND horas_productivas <= 744)));
ALTER TABLE recurso_interno ADD CONSTRAINT ck_recurso_interno_iva CHECK (tasa_iva BETWEEN 0 AND 100 AND (condicion_iva = 'GRAVADO' OR tasa_iva = 0));
ALTER TABLE servicio_recurso ADD CONSTRAINT ck_servicio_recurso_destino CHECK (num_nonnulls(id_recurso, id_recurso_interno) = 1);
ALTER TABLE item_componente ADD CONSTRAINT ck_ic_tipo_linea CHECK (
  (tipo_linea = 'COMPONENTE' AND id_componente IS NOT NULL AND id_recurso_interno IS NULL)
  OR (tipo_linea = 'RECURSO' AND id_recurso_interno IS NOT NULL AND id_componente IS NULL));
ALTER TABLE item_componente_recurso ADD CONSTRAINT ck_icr_destino CHECK (num_nonnulls(id_recurso, id_recurso_interno) = 1);
ALTER TABLE item_componente_recurso ADD CONSTRAINT ck_icr_cantidad_original CHECK (
  (cantidad_original IS NULL OR cantidad_original > 0) AND (origen = 'ESTANDAR' OR cantidad_original IS NULL));

-- La trazabilidad histórica de costos del catálogo maestro solo considera líneas de componentes
CREATE OR REPLACE VIEW v_historial_costo_componente AS
SELECT
  ic.id_item_componente, ic.id_componente, ic.codigo_snapshot, ic.descripcion_snapshot, ic.marca_snapshot, ic.modelo_snapshot,
  ic.id_distribuidor, ic.distribuidor_snapshot, ic.cantidad, ic.unidad_medida_snapshot, ic.moneda_original,
  ic.costo_unitario_original, ic.costo_unitario_snapshot AS costo_unitario_usd, ic.moneda_catalogo, ic.costo_unitario_catalogo,
  ic.costo_modificado, ic.registro_oportunidad, ic.numero_registro, ic.costo_total AS costo_total_usd, ic.fecha_costo,
  ci.id_item, ci.codigo_item, ci.descripcion AS item_descripcion, ci.estado AS estado_item,
  pc.id_planilla, pc.codigo_planilla, pc.version, pc.estado AS estado_planilla, pc.tipo_cambio,
  pc.fecha_creacion AS fecha_planilla, pc.fecha_aprobacion,
  p.id_proyecto, p.codigo_proyecto, p.nombre AS proyecto_nombre, p.estado AS estado_proyecto,
  e.id_empresa, e.razon_social AS empresa, v.id_venta, v.nombre_proceso AS venta_nombre, tv.codigo AS tipo_venta,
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
LEFT JOIN entidad_licitante el ON el.id_entidad = v.id_entidad
WHERE ic.tipo_linea = 'COMPONENTE';

-- =============================================================================
-- Permiso del catálogo de recursos (los roles existentes no se recompletan con la semilla)
-- =============================================================================
INSERT INTO permiso (codigo, descripcion, modulo, solo_global) VALUES
  ('catalogo.recurso.administrar', 'Administrar el catálogo de recursos (humanos, operativos, técnicos y materiales) y sus costos no laborales', 'catalogo', true)
ON CONFLICT (codigo) DO NOTHING;
INSERT INTO rol_permiso (id_rol, id_permiso)
SELECT DISTINCT rp.id_rol, p.id_permiso
  FROM rol_permiso rp
  JOIN permiso pe ON pe.id_permiso = rp.id_permiso AND pe.codigo IN ('catalogo.componente.editar', 'indirectos.configurar')
  JOIN rol r ON r.id_rol = rp.id_rol
  CROSS JOIN permiso p
 WHERE p.codigo = 'catalogo.recurso.administrar'
ON CONFLICT DO NOTHING;
