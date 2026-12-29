import { PrismaClient } from '@prisma/client';
import { execSync } from 'child_process';
import { resolve } from 'path';

let seeded = false;

/** Asegura migraciones + catálogos de referencia en la BD de pruebas (una vez por proceso). */
export function prepararBd() {
  if (seeded) return;
  const cwd = resolve(__dirname, '../..');
  const env = { ...process.env, PRISMA_HIDE_UPDATE_MESSAGE: '1' };
  execSync('npx prisma migrate deploy', { cwd, env, stdio: 'pipe' });
  execSync('npx tsx prisma/seed.ts', { cwd, env, stdio: 'pipe' });
  seeded = true;
}

/**
 * Limpia los datos de negocio (no los catálogos de referencia ni el admin semilla).
 * TRUNCATE no dispara los triggers de fila que impiden borrar historial.
 */
export async function limpiarDatosNegocio(prisma: PrismaClient) {
  await prisma.$executeRawUnsafe(`
    TRUNCATE auditoria, historial_precio, item_componente_recurso, item_componente, costo_item,
      costo_administrativo, planilla_costo, proyecto_usuario, proyecto, venta, empresa,
      servicio_recurso, componente_distribuidor, componente, marca, distribuidor, tipo_cambio,
      sesion, codigo_recuperacion, intento_autenticacion, analisis_financiero, analisis_poliza, analisis_concepto,
      administracion_financiera, resultado_financiero, resultado_fiscal, configuracion_financiera,
      solicitud_idempotente, parametro_estimacion_importacion, gasto_indirecto_documento, gasto_indirecto_hora, gasto_indirecto,
      indirectos_cierre, politica_distribucion, recurso_costo, recurso_interno RESTART IDENTITY CASCADE`);
  await prisma.$executeRawUnsafe(`DELETE FROM incoterm WHERE codigo NOT IN ('EXW','FCA','FOB','CPT','CIP','CFR','CIF','DAP','DPU','DDP')`);
  await prisma.$executeRawUnsafe(`
    INSERT INTO parametro_estimacion_importacion (descripcion, modalidad, porcentaje)
    VALUES ('Estimación general de costos de importación directa (referencia editable, no es una tasa legal)', 'IMPORTACION_DIRECTA', 35)`);
  // Configuración financiera predeterminada (la crea la migración; TRUNCATE la elimina)
  await prisma.$executeRawUnsafe(`
    INSERT INTO configuracion_financiera (porcentaje_admin_interno, porcentaje_admin_externo, criterio_utilidad, porcentaje_utilidad_deseada,
      tasa_iva, tratamiento_credito, retencion_iva_aplica, porcentaje_retencion_iva, base_retencion_iva, renta_aplica, tasa_renta,
      base_renta, retencion_dncp_aplica, porcentaje_retencion_dncp, base_retencion_dncp, tratamiento_dncp)
    VALUES (1.5, 20, 'NETO_SOBRE_PRECIO_NETO', 35, 10, 'SEGUN_COMPONENTES', true, 30, 'IVA_DEBITO', true, 10,
      'RESULTADO_ANTES_IMPUESTOS', false, 0.5, 'PRECIO_VENTA_NETO', 'RETENCION_RECUPERABLE')`);
  const admin = process.env.SEED_ADMIN_EMAIL!;
  await prisma.$executeRawUnsafe(
    `DELETE FROM usuario_rol WHERE id_usuario IN (SELECT id_usuario FROM usuario WHERE email <> $1)`,
    admin,
  );
  // usuario no admite DELETE por trigger: se deshabilita solo para la limpieza de pruebas
  await prisma.$executeRawUnsafe(`ALTER TABLE usuario DISABLE TRIGGER trg_usuario_sin_borrado`);
  await prisma.$executeRawUnsafe(`DELETE FROM usuario WHERE email <> $1`, admin);
  await prisma.$executeRawUnsafe(`ALTER TABLE usuario ENABLE TRIGGER trg_usuario_sin_borrado`);
  await prisma.$executeRawUnsafe(
    `UPDATE usuario SET estado='PENDIENTE_MFA', mfa_habilitado=false, mfa_secret_cifrado=NULL, mfa_ultimo_paso=NULL,
       intentos_fallidos=0, bloqueado_hasta=NULL WHERE email = $1`,
    admin,
  );
}
