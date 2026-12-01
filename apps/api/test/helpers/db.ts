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
      sesion, codigo_recuperacion, intento_autenticacion RESTART IDENTITY CASCADE`);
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
