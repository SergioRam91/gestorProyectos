-- =============================================================================
-- Correcciones de la auditoría QA del 2026-12-02 (no destructiva)
--  DEF-019 contador de códigos de ítem · DEF-015 período de gracia del refresh token
--  DEF-013 idempotencia de altas · OBS-03 índices en claves foráneas sin índice
-- =============================================================================

-- AlterTable
ALTER TABLE "planilla_costo" ADD COLUMN     "ultimo_codigo_item" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "sesion" ADD COLUMN     "refresh_anterior_hash" TEXT,
ADD COLUMN     "rotado_en" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "solicitud_idempotente" (
    "id_usuario" INTEGER NOT NULL,
    "clave" VARCHAR(100) NOT NULL,
    "metodo" VARCHAR(10) NOT NULL,
    "ruta" VARCHAR(300) NOT NULL,
    "estado_http" INTEGER NOT NULL,
    "respuesta" JSONB NOT NULL,
    "fecha_creacion" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "solicitud_idempotente_pkey" PRIMARY KEY ("id_usuario","clave")
);

-- CreateIndex
CREATE INDEX "solicitud_idempotente_fecha_creacion_idx" ON "solicitud_idempotente"("fecha_creacion");

-- CreateIndex
CREATE INDEX "componente_id_unidad_medida_idx" ON "componente"("id_unidad_medida");

-- CreateIndex
CREATE INDEX "componente_moneda_referencia_idx" ON "componente"("moneda_referencia");

-- CreateIndex
CREATE INDEX "componente_id_pais_procedencia_idx" ON "componente"("id_pais_procedencia");

-- CreateIndex
CREATE INDEX "componente_distribuidor_id_distribuidor_idx" ON "componente_distribuidor"("id_distribuidor");

-- CreateIndex
CREATE INDEX "componente_distribuidor_moneda_idx" ON "componente_distribuidor"("moneda");

-- CreateIndex
CREATE INDEX "costo_administrativo_id_base_calculo_idx" ON "costo_administrativo"("id_base_calculo");

-- CreateIndex
CREATE INDEX "historial_precio_id_usuario_idx" ON "historial_precio"("id_usuario");

-- CreateIndex
CREATE INDEX "historial_precio_moneda_idx" ON "historial_precio"("moneda");

-- CreateIndex
CREATE INDEX "historial_precio_id_distribuidor_idx" ON "historial_precio"("id_distribuidor");

-- CreateIndex
CREATE INDEX "item_componente_id_distribuidor_idx" ON "item_componente"("id_distribuidor");

-- CreateIndex
CREATE INDEX "item_componente_recurso_id_item_componente_idx" ON "item_componente_recurso"("id_item_componente");

-- CreateIndex
CREATE INDEX "item_componente_recurso_id_recurso_idx" ON "item_componente_recurso"("id_recurso");

-- CreateIndex
CREATE INDEX "planilla_costo_creado_por_idx" ON "planilla_costo"("creado_por");

-- CreateIndex
CREATE INDEX "planilla_costo_aprobado_por_idx" ON "planilla_costo"("aprobado_por");

-- CreateIndex
CREATE INDEX "planilla_costo_anulado_por_idx" ON "planilla_costo"("anulado_por");

-- CreateIndex
CREATE INDEX "proyecto_creado_por_idx" ON "proyecto"("creado_por");

-- CreateIndex
CREATE INDEX "proyecto_usuario_id_rol_idx" ON "proyecto_usuario"("id_rol");

-- CreateIndex
CREATE INDEX "rol_permiso_id_permiso_idx" ON "rol_permiso"("id_permiso");

-- CreateIndex
CREATE INDEX "usuario_rol_id_rol_idx" ON "usuario_rol"("id_rol");

-- CreateIndex
CREATE INDEX "venta_moneda_monto_idx" ON "venta"("moneda_monto");


-- DEF-019: el contador parte del mayor código existente de cada planilla (columna nueva: no
-- forma parte del control de inmutabilidad, por eso puede completarse también en planillas cerradas)
UPDATE planilla_costo p SET ultimo_codigo_item = t.maximo
  FROM (SELECT id_planilla, max(CASE WHEN codigo_item ~ '^[0-9]+$' THEN codigo_item::int ELSE 0 END) AS maximo
          FROM costo_item GROUP BY id_planilla) t
 WHERE t.id_planilla = p.id_planilla;

